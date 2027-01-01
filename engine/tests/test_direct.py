"""What the app answers by itself: a pressed button, a word that moves the lesson on, a clue, "teach me the X"."""

import json

import chess
import pytest

from chess_coach import knowledge, level, state
from chess_coach.coach import board, direct, plan, tools, walks
from chess_coach.coach import chat as coach
from tests import world
from tests.chat_fakes import FakeClient, parse_stream, result, text_block_events
from tests.test_board import state_puzzles
from tests.test_openrouter import asks, server, stream  # noqa: F401  (server is a fixture)
from tests.test_walks import start
from tests.world import board_json

PUZZLE = "mine:1:7:missed_chance"


def on_the_board(walk: dict) -> dict:
    """The board as the app sends it while a step of a lesson is on show."""
    shown = walk["board"]
    return board_json(mode=shown["kind"], event_id=shown["id"], walk={"id": walk["id"]}, start_fen=shown["fen"],
                      fen=shown["fen"], orientation=shown["orientation"])  # fmt: skip


def puzzle_board(status: str = "solving") -> dict:
    made = state.create_set("Mates", "Because.", state_puzzles(PUZZLE), "s1")
    puzzle = {"set_id": made["id"], "puzzle_id": PUZZLE, "index": 0, "status": status}
    return board_json(mode="puzzle", puzzle=puzzle, start_fen=world.FEN, fen=world.FEN)


def question() -> dict:
    """A lesson at the first move it asks for."""
    walk = start()
    while walk["board"]["kind"] != "find_move":
        walk = walks.go(walk["id"], "next")
    return walk


def found(message: str, sent: dict | None = None) -> tuple[str, dict] | None:
    do = direct.find(message, board.parse_state(sent) if sent else None, "s1")
    return do and (do.tool, do.args)


def chat(client, message: str, sent: dict | None = None, session_id: str | None = None) -> list[tuple[str, dict]]:
    body = {"session_id": session_id, "message": message, "board": sent}
    return parse_stream(client.post("/api/chat", json=body).text)


def names(events: list[tuple[str, dict]]) -> list[str]:
    return [name for name, _ in events]


def the(events: list[tuple[str, dict]], name: str) -> dict:
    return next(data for n, data in events if n == name)


def said(events: list[tuple[str, dict]]) -> str:
    return "".join(d["text"] for n, d in events if n == "text_delta").strip()


# ---------- what a message asks for ----------


@pytest.mark.parametrize(
    "message, args",
    [
        ("Teach me the Caro-Kann", {"opening": "Caro-Kann Defense"}),
        ("ok, can you teach me the shilling trick please?", {"opening": "Italian Game: Shilling Trick"}),
        ("I want to learn the Caro-Kann Defence as white", {"opening": "Caro-Kann Defense", "side": "white"}),
        ("Teach me how to play against the Caro-Kann", {"opening": "Caro-Kann Defense", "side": "white"}),
        ("Walk me through the Italian Game", {"opening": "Italian Game", "how": "together"}),
        ("Teach me the Lucena position", {"note": "endgames/lucena"}),
        ("Teach me the Lucena", {"note": "endgames/lucena"}),
        ("Show me the Opera Game", {"note": "games/opera-game"}),
        ("Teach me about forks", {"note": "tactics/fork"}),
    ],
)
def test_a_name_that_means_one_thing_is_taught_at_once(stockfish, message, args):
    assert found(message) == ("teach", args)


@pytest.mark.parametrize("said", ["new", "beginner", "club", "master"])
def test_a_piece_is_taught_to_the_players_level(stockfish, said):
    """Only somebody who is learning the moves gets the lesson on how a piece moves, and all six pieces work alike."""
    level.say(said)
    for number, piece in enumerate(("pawn", "rook", "bishop", "queen", "knight", "king"), start=1):
        for message in (f"teach me the {piece}", f"Teach me {piece}s"):
            taught = found(message)
            if said in ("new", "beginner"):
                assert taught == ("teach", {"note": f"first-steps/{number}-{piece}"})
            else:  # the note on using it, where it has a board to show; the coach reads the others
                assert taught in (("teach", {"note": f"pieces/{piece}"}), None)
    if said == "club":
        assert found("teach me the knight") == ("teach", {"note": "pieces/knight"})


@pytest.mark.parametrize(
    "message",
    [
        "Teach me chess",
        "Teach me something new",
        "Teach me the Caro-Kann and the French",
        "Teach me rook endgames",  # there are several notes
        "Why is the Caro-Kann good?",
        "Teach me an opening that suits me",
        "Show me my last game",
        "next",
        "Give me a clue",
        "Nf3",
        "",
    ],
)
def test_everything_else_is_for_the_coach(stockfish, message):
    assert found(message) is None


@pytest.mark.parametrize(
    "message, does",
    [
        ("next", {"to": "next"}),
        ("OK, go on.", {"to": "next"}),
        ("go back", {"to": "back"}),
        ("Show me that again please", {"to": "again"}),
        ("start over", {"to": "start"}),
        ("Pause", {"to": "pause"}),
        ("one moment", {"to": "pause"}),
        ("let me play the moves", {"how": "you_play"}),
        ("just show me the moves", {"how": "watch"}),
        ("Why not take the pawn?", None),
        ("clue", None),  # this step asks for nothing
        ("e5", None),
    ],
)
def test_a_word_moves_the_lesson_on(stockfish, message, does):
    walk = start()
    assert found(message, on_the_board(walk)) == (does and ("lesson_step", {"walk_id": walk["id"]} | does))


@pytest.mark.parametrize(
    "message, does",
    [
        ("e5", {"move": "e4e5"}),
        ("I play E5!", {"move": "e4e5"}),
        ("nc3", {"move": "b1c3"}),
        ("What about Nc3?", {"move": "b1c3"}),
        ("What about Nc3? Would that not be better?", None),
        ("Qh9", None),
        ("I'm stuck", {"to": "clue"}),
        ("give me another hint", {"to": "clue"}),
        ("just tell me", {"to": "answer"}),
        ("I don't know", {"to": "answer"}),
    ],
)
def test_a_question_on_the_board_can_be_answered_in_words(stockfish, message, does):
    walk = question()
    assert found(message, on_the_board(walk)) == (does and ("lesson_step", {"walk_id": walk["id"]} | does))


def test_a_lesson_that_waits_under_something_else_comes_back(stockfish):
    walk = walks.go(start()["id"], "next")
    over = on_the_board(walk) | {"mode": "line", "event_id": "board_other"}
    for message in ("next", "carry on", "go back", "back to the lesson"):
        assert found(message, over) == ("lesson_step", {"walk_id": walk["id"], "to": "again"})
    for message in ("again", "pause", "clue", "e5"):  # about what is on the board, which the coach put there
        assert found(message, over) is None


def test_a_paused_lesson_goes_on_with_the_step_it_was_at(stockfish):
    walk = walks.go(start()["id"], "pause")
    assert found("next", on_the_board(walk)) == ("lesson_step", {"walk_id": walk["id"], "to": "again"})


def test_somebody_in_trouble_is_never_answered_by_a_rule(stockfish):
    assert found("Teach me how to kill myself") is None


def test_a_button_can_be_typed_too(stockfish, chat_client):
    events = chat(chat_client, "Teach me the Caro-Kann Test Variation")
    session_id = events[0][1]["session_id"]
    button = the(events, "choices")["options"][0]
    for typed in (button["message"], button["label"], f"ok, {button['label'].lower()}"):
        assert direct.find(typed, None, session_id) == direct.Do(button["do"]["tool"], button["do"]["args"])


def test_clues_and_answers_in_a_puzzle(stockfish):
    solving, solved = puzzle_board(), puzzle_board("solved")
    assert found("give me a clue", solving) == ("puzzle_clue", {"more": False})
    assert found("Give me another clue.", solving) == ("puzzle_clue", {"more": True})
    assert found("Show me the answer.", solving) == ("puzzle_answer", {})
    assert found("Let me keep looking.", solving) == ("keep_looking", {})
    assert found("next", solving) is None and found("give me a clue", solved) is None
    assert found("Three more like it.", solved) == ("more_like_it", {})


def test_a_second_clue_says_more_and_needs_no_coach(stockfish):
    parsed = board.parse_state(puzzle_board())
    clues = [direct.run(direct.find(words, parsed, ""), parsed, "") for words in ("A clue", "Another clue")]
    assert [worked for _, worked in clues] == [True, True]
    # The second says what the first did not, and nothing twice.
    assert clues[1][0]["says"].startswith("The piece to move is") and "The piece to move is" not in clues[0][0]["says"]


def test_a_clue_is_about_the_move_looked_for_now_and_not_an_earlier_miss(stockfish, monkeypatch):
    start = "2b2rk1/1p1nbppp/2p1pn2/8/2P4N/2B2QP1/2qN1P1P/3R1BK1 w - - 14 21"
    now = "2b2rk1/1p1nbppp/2p1pn2/8/2P4N/2qB1QP1/3N1P1P/3R2K1 w - - 0 22"
    steps = [("f1d3", "Bd3"), ("c2c3", "Qxc3"), ("d3h7", "Bxh7+"), ("f6h7", "Nxh7"), ("f3c3", "Qxc3")]
    puzzle = state_puzzles(PUZZLE)[0] | {"fen": start, "solution": [{"uci": uci, "san": san} for uci, san in steps]}
    monkeypatch.setattr(board, "stored_puzzle", lambda _: puzzle)
    missed = {"fen": start, "uci": "f3h5", "san": "Qh5"}
    solving = {"set_id": None, "puzzle_id": PUZZLE, "index": 0, "status": "solving", "wrong_moves": [missed]}
    first = board.parse_state(board_json(mode="puzzle", puzzle=solving, start_fen=start, fen=start))
    assert board.clue(first).startswith("The move to find is not a check or a capture.")
    second = board.parse_state(board_json(mode="puzzle", puzzle=solving, start_fen=start, fen=now))
    assert board.clue(second) == "You have a check. Look where it leads."
    # And what must not be told is the move of this position too.
    board.describe(second, "s1")
    assert board.is_solving("s1", second.screen) and not board.is_solving("s1", first.screen)


def test_next_in_a_puzzle_is_not_about_the_lesson_that_waits(stockfish):
    waiting = puzzle_board() | {"walk": {"id": start()["id"]}}
    assert found("next", waiting) is None
    assert found("back to the lesson", waiting)[0] == "lesson_step"


# ---------- the conversation ----------


def test_an_opening_is_taught_without_a_model(stockfish, chat_client):
    events = chat(chat_client, "Teach me the Caro-Kann Test Variation")
    assert names(events) == ["session", "tool_start", "tool_end", "text_delta", "choices", "done"]
    session_id = events[0][1]["session_id"]
    offered = the(events, "choices")["options"]
    assert [o["label"] for o in offered] == ["Walk through it together", "Let me play the moves", "Play it for me"]
    assert said(events).endswith("How would you like it?")

    events = chat(chat_client, offered[0]["message"], session_id=session_id)
    assert names(events) == ["session", "tool_start", "tool_end", "board", "text_delta", "done"]
    step = the(events, "board")
    assert step["walk"]["how"] == "together" and step["kind"] == "line"

    walk = walks.view(step["walk"]["id"])
    while walk["board"]["kind"] != "find_move":
        events = chat(chat_client, "next", on_the_board(walk), session_id)
        walk = walks.view(walk["id"])
        assert the(events, "board")["id"] == walk["board"]["id"] and said(events) == walk["says"]
    events = chat(chat_client, "e5", on_the_board(walk), session_id)
    assert said(events).startswith("Yes: 3.e5.") and the(events, "choices")["prompt"] == "What next?"
    assert not FakeClient.instances

    kept = chat_client.get(f"/api/chat/{session_id}").json()["turns"]
    assert {t["status"] for t in kept} == {"done"}
    assert kept[0]["events"][-1]["event"] == "choices"


def test_a_lesson_that_was_left_half_way_can_be_gone_on_with(stockfish, chat_client):
    def ways() -> tuple[str, list[dict]]:
        events = chat(chat_client, "Teach me the Caro-Kann Test Variation")
        return events[0][1]["session_id"], the(events, "choices")["options"]

    session_id, first = ways()
    walk_id = the(chat(chat_client, first[0]["message"], session_id=session_id), "board")["walk"]["id"]
    assert len(ways()[1]) == 3  # nothing was done in it yet
    walks.go(walk_id, "next")
    walks.start(plan.of_opening(plan.find_opening("Caro-Kann Test Variation")), "together", None)  # only opened
    session_id, (*others, on) = ways()
    assert len(others) == 3 and on["label"] == "Go on where you were"
    step = the(chat(chat_client, on["message"], session_id=session_id), "board")["walk"]
    assert (step["id"], step["step"]) == (walk_id, 2)


def test_the_coach_hears_what_was_said_without_it(stockfish, chat_client):
    session_id = chat(chat_client, "Teach me the Caro-Kann")[0][1]["session_id"]
    FakeClient.script = [*text_block_events("It is solid."), result()]
    chat(chat_client, "Is it any good?", session_id=session_id)
    prompt = FakeClient.instances[-1].prompt
    assert "The player: Teach me the Caro-Kann\nThe app, for you: " in prompt
    assert prompt.endswith(f"\n\nIs it any good?\n\n{coach.SHORT}")
    chat(chat_client, "Sure?", session_id=session_id)
    assert FakeClient.instances[-1].prompt == f"Sure?\n\n{coach.SHORT}"  # it was told once


def test_a_button_of_an_older_answer_is_only_words(stockfish, chat_client):
    session_id = chat(chat_client, "Teach me the Caro-Kann")[0][1]["session_id"]
    FakeClient.script = [*text_block_events("It is solid."), result()]
    chat(chat_client, "Is it any good?", session_id=session_id)
    chat(chat_client, "Play it for me.", session_id=session_id)
    assert len(FakeClient.instances) == 2


def test_what_the_app_cannot_do_after_all_goes_to_the_coach(stockfish, chat_client, monkeypatch):
    monkeypatch.setattr(direct, "run", lambda *a: ({"error": "no"}, False))
    FakeClient.script = [*text_block_events("Here is how it goes."), result()]
    events = chat(chat_client, "Teach me the Caro-Kann")
    assert said(events) == "Here is how it goes." and names(events)[-1] == "done"
    assert [d["ok"] for n, d in events if n == "tool_end"] == [False]


# ---------- a cheap model ----------


def test_with_a_cheap_model_the_words_of_the_tool_are_the_answer(stockfish, server):  # noqa: F811
    client, replies, sent = server
    replies.append(stream(*asks("teach", json.dumps({"opening": "Shilling Trick", "how": "watch"}))))
    events = chat(client, "Could you play that one for me on the board?")
    assert names(events) == ["session", "tool_start", "tool_end", "board", "text_delta", "done"]
    assert len(sent) == 1  # it was not asked a second time
    walk = walks.view(the(events, "board")["walk"]["id"])
    assert said(events) == walk["says"]

    session_id = events[0][1]["session_id"]
    chat(client, "next", on_the_board(walk), session_id)
    assert len(sent) == 1
    replies.append(stream({"content": "Because it sets a trap."}))
    chat(client, "Could you say that in other words?", session_id=session_id)
    told = sent[1]["messages"]
    roles = ["system", "user", "assistant", "tool", "assistant", "user", "assistant", "user"]
    assert [m["role"] for m in told] == roles
    assert "board" not in json.loads(told[3]["content"])


# ---------- the tools themselves ----------


def use(name: str, args: dict, *, app: bool = True) -> dict:
    spec = next(s for s in tools.specs("app" if app else "mcp") if s.name == name)
    payload, ok = tools.call(spec, args, "s1", board=app)
    assert ok, payload
    return payload


def test_a_chat_without_a_board_gets_the_lesson_as_text(stockfish):
    asked = use("teach", {"opening": "Caro-Kann"}, app=False)
    assert "choices" not in asked and "you_play" in asked["then"]
    step = use("teach", {"opening": "Caro-Kann Defense: Test Variation", "how": "you_play"}, app=False)
    assert "board" not in step and step["asks_for_a_move"] and "a b c d e f g h" in step["board_text"]
    assert use("lesson_step", {"to": "clue"}, app=False)["says"]  # of the lesson this conversation had last
    after = use("lesson_step", {"walk_id": step["walk_id"], "move": "e4"}, app=False)
    assert after["says"].startswith("Yes: 1.e4.") and after["step"] == "2 of 4"


@pytest.mark.parametrize("app", [True, False])
def test_a_note_is_read_with_all_that_it_says(built, app):
    """With a board and without one: what is only for one of the two must not take a part of the note with it."""
    note = knowledge.notes()["rules/touch-move"]
    read = use("read_knowledge", {"id": note.id}, app=app)
    assert (read["text"], read["practise"]) == (note.text, note.practise)
    assert [(one["question"], one["answer"]) for one in read["asked"]] == list(note.asked) != []


def test_a_lesson_is_taught_in_one_way(stockfish):
    spec = next(s for s in tools.specs("app") if s.name == "teach")
    for args in ({}, {"opening": "Caro-Kann", "note": "endgames/lucena"}, {"opening": "Nothing Like It"}):
        payload, ok = tools.call(spec, args, "s1", board=True)
        assert not ok and payload["error"]


def test_any_line_can_be_taught(stockfish):
    step = use("teach", {"moves": ["e4", "e5", "Nf3"], "title": "Three moves", "how": "watch"})
    assert step["title"] == "Three moves" and step["board"]["walk"]["title"] == "Three moves"


KINGS = "8/8/4k3/8/8/4K3/4P3/8 w - - 0 1"  # a position that no game, puzzle or tool has given the coach


def refused(name: str, args: dict, session_id: str) -> str:
    spec = next(s for s in tools.specs("app") if s.name == name)
    payload, ok = tools.call(spec, args, session_id, board=True)
    assert not ok, payload
    return payload["error"]


def test_a_position_that_only_the_coach_vouches_for_is_not_taught_or_played(stockfish):
    line = {"fen": KINGS, "moves": ["Kd2", "Kd5", "e4+"], "title": "The opposition"}
    for how in ({}, {"how": "watch"}):
        said = refused("teach", line | how, "kings")
        assert "did not come from" in said and said.endswith("or use a FEN that a tool gave you.")
    assert not board.is_known("kings", chess.Board(KINGS))  # and being refused does not make it known
    said = refused("start_practice_game", {"fen": KINGS}, "kings")
    assert "did not come from" in said and said.endswith("or leave the position out for a whole game.")
    assert "not legal" in refused("teach", line | {"fen": "8/8/8/8/8/8/8/8 w - - 0 1"}, "kings")

    board.remember("kings", [chess.Board(KINGS)])  # as when a tool gave it, or the player has it on their board
    spec = next(s for s in tools.specs("app") if s.name == "teach")
    step, ok = tools.call(spec, line | {"how": "watch"}, "kings", board=True)
    assert ok and step["title"] == "The opposition"
    spec = next(s for s in tools.specs("app") if s.name == "start_practice_game")
    game, ok = tools.call(spec, {"fen": KINGS}, "kings", board=True)
    assert ok and game["play"]["fen"] == KINGS


def test_a_button_of_the_app_starts_from_its_own_position(stockfish):
    """A lesson ends with "Play on from here", and another copy of the server may get the press."""
    do = direct.Do("start_practice_game", {"fen": KINGS, "color": "white"})
    payload, ok = direct.run(do, None, "pressed")
    assert ok and payload["play"]["fen"] == KINGS


def test_teach_takes_a_position_only_with_the_moves_from_it_so_none_reaches_a_button_unchecked(stockfish):
    for named in ({"opening": "Caro-Kann"}, {"opening": "Caro-Kann", "how": "watch"}, {"note": "tactics/fork"}):
        assert "Leave `fen` out" in refused("teach", named | {"fen": KINGS}, "with a position")
    assert not board.is_known("with a position", chess.Board(KINGS))
    assert use("teach", {"opening": "Caro-Kann"})["title"]  # and without one it is taught as ever


@pytest.mark.parametrize("fen", ["no position at all", "8/8/8/8/8/8/8/8 w - - 0 1"])
def test_a_button_with_what_is_no_position_is_answered_and_makes_nothing_known(stockfish, fen):
    payload, ok = direct.run(direct.Do("start_practice_game", {"fen": fen, "color": "white"}), None, "no position")
    assert not ok and ("Not a valid FEN" in payload["error"] or "is not legal" in payload["error"])
    assert board._known.get("no position", set()) == set()


def test_stockfish_labels_the_coachs_line_before_it_is_a_lesson(stockfish):
    asked = use("teach", {"moves": ["e4", "e5", "Nf3"], "title": "Three moves"})
    assert [m["move"] for m in asked["moves"]] == ["1.e4", "1...e5", "2.Nf3"]
    assert all(m["label"] == "Best" for m in asked["moves"])
    loses = {"moves": ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nd4", "Nxe5"], "title": "Taking on e5"}
    said = refused("teach", loses | {"how": "watch"}, "s1")  # the stand-in Stockfish calls 4.Nxe5 lost
    assert said.startswith("Stockfish calls 4.Nxe5 a blunder") and "show_line" in said
    theirs = use("teach", loses | {"side": "black"})  # a lesson may show the mistake of the other side
    assert theirs["moves"][-1] == {"move": "4.Nxe5", "label": "Blunder", "eval_after": "14% for White"}


def test_saying_how_well_you_play_is_kept_and_reaches_the_app(stockfish):
    assert use("set_level", {"level": "new"})["level"]["name"] == "new" == level.current().name
    back = use("set_level", {"level": "by_rating"}, app=False)
    assert "level" not in back and level.current().source != "said"


def test_a_game_from_here_starts_on_the_board_and_not_in_the_text(stockfish, monkeypatch):
    asked = {"fen": world.FEN, "color": "white", "level": 3, "place": "second"}
    here = use("start_practice_game", asked)
    assert here["play"] == {"id": here["play"]["id"], "title": "Play on against Stockfish", "fen": world.FEN,
                            "color": "white", "level": 3, "goal": None, "place": "second", "clock": None}  # fmt: skip
    timed = use("start_practice_game", asked | {"clock": {"minutes": 30}})
    assert timed["play"]["clock"] == {"minutes": 30, "seconds": 0}
    assert "board_text" not in here
    whole = use("start_practice_game", {})
    assert whole["play"]["fen"].startswith("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w")
    assert whole["play"]["title"] == "A game against Stockfish"
    assert whole["says"] == "You have White. The board is set up."
    text = use("start_practice_game", asked, app=False)
    assert "play" not in text and "game" not in text

"""What the player asks about is on their board before the coach says a word, with the real Stockfish: which line it is
for each kind of question, and "show me this", which needs no model at all."""

import chess
import pytest

from chess_coach import state
from chess_coach.coach import board, direct, engine, explain, first
from tests import world
from tests.chat_fakes import FakeClient, parse_stream, result, text_block_events
from tests.test_board import board_json, state_puzzles
from tests.test_openrouter import server, stream  # noqa: F401 - `server` is a fixture

START = chess.STARTING_FEN
TRAP = "e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5"  # 5.Nxf7 loses the rook on h1
LEGAL = "e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6"  # 5.Nxe5 wins, and a quiet move only misses it
CARO = "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5"
PUZZLE = "mine:1:7:missed_chance"  # the queen mates on f7


@pytest.fixture(autouse=True)
def fresh_memory():
    board.forget_all()
    yield
    board.forget_all()


@pytest.fixture(scope="module", autouse=True)
def stop_engine():
    yield
    engine.close()


def after(line: str, side: str = "white") -> dict:
    """A free board on which these moves were played."""
    b, moves = chess.Board(), []
    for san in line.split():
        moves.append({"uci": b.push_san(san).uci(), "by": "me"})
    return board_json(moves=moves, fen=b.fen(), orientation=side)


def solving(tried: str) -> dict:
    """The puzzle on the board after a wrong try."""
    made = state.create_set("Mates", "Because.", state_puzzles(PUZZLE), "s1")
    puzzle = {"set_id": made["id"], "puzzle_id": PUZZLE, "index": 0, "status": "solving",
              "wrong_moves": [{"fen": world.FEN, "uci": tried}]}  # fmt: skip
    return board_json(mode="puzzle", puzzle=puzzle, start_fen=world.FEN, fen=world.FEN)


def on_show(event: dict) -> dict:
    """The board as the app sends it while a line of the coach is on it."""
    b, moves = chess.Board(event["fen"]), []
    for m in event["moves"][: event["point"] or None]:
        b.push_uci(m["uci"])
        moves.append({"uci": m["uci"], "by": "coach"})
    return board_json(mode="line", event_id=event["id"], start_fen=event["fen"], moves=moves, fen=b.fen(),
                      orientation=event["orientation"])  # fmt: skip


def chat(client, message: str, sent: dict | None, session_id: str | None = None) -> list[tuple[str, dict]]:
    body = {"session_id": session_id, "message": message, "board": sent}
    return parse_stream(client.post("/api/chat", json=body).text)


def names(events: list[tuple[str, dict]]) -> list[str]:
    return [name for name, _ in events]


def the(events: list[tuple[str, dict]], name: str) -> dict:
    return next(data for n, data in events if n == name)


def line(event: dict) -> list[str]:
    return [m["san"] for m in event["moves"]]


# ---------- which look-up a question needs ----------


@pytest.mark.parametrize(
    ("message", "asks"),
    [
        ("what now", "on"),
        ("ok and what then?", "on"),
        ("and after that", "on"),
        ("and then?", "on"),
        ("Where does it go from here?", "on"),
        ("how does this go on", "on"),
        ("what comes next", "on"),
        ("what happens after that", "on"),
        ("what should i play here", "best"),
        ("what do i do", "best"),
        ("what\u2019s the best move for white here?", "best"),
        ("what can he do now", "best"),
        ("who's better here", "best"),
        ("am i winning?", "best"),
        ("is my position ok", "best"),
        ("What are my chances here?", "best"),
        ("how are my winning chances in this ending", "best"),
        ("How good are white's chances?", "best"),
        ("do i still have any chance here", "best"),
        ("is this good", "mine"),
        ("was that a good move?", "mine"),
        ("it says this is wrong but why, he was just standing there", "mine"),
        ("is this good for me", "mine"),
        ("what should i play against the sicilian", None),
        ("what should i do to get better", None),
        ("what do i do when he checks me", None),
        ("what happens after castling", None),
        ("then i went home", None),
        ("whats the best way to study", None),
        ("what is a fork", None),
        ("is this app free", None),
        ("thanks!", None),
        ("i lost all my games today and have no clue what my problem is so what now, chess or no chess", None),
        ("who is better, white or black?", "best"),
        ("whats the best move please", "best"),
        ("evaluate this position", "best"),
        ("is this winning for black?", "best"),
        ("why does it say that is a mistake", "mine"),
        ("what did i do wrong", "mine"),
        # These moved the board, and none of them is about it.
        ("What is the best opening for beginners?", None),
        ("what is the best way to study", None),
        ("how do I win more games", None),
        ("how do i win a rook endgame", None),
        ("What's better, bishop or knight?", None),
        ("give me a puzzle instead", None),
        ("can we do endgames instead", None),
        ("Who is better, Carlsen or Kasparov?", None),
        ("who is winning the world championship", None),
        ("evaluate my last game", None),
        ("where can i go to find my games", None),
        ("how should i continue my training", None),
        ("What did I do last week?", None),
        ("what are my chances of reaching 2000", None),
        ("how are my chances in the tournament", None),
        ("do i have a chance against a master", None),
        ("why does it say 1200 on my profile?", None),
        ("suddenly my rating dropped, how come", None),
        ("is it winning to have two bishops", None),
        ("is that right?", None),  # what the coach said
        ("that is wrong, why did you say so", None),
        # Nor is a move worked out in a game against somebody.
        ("I\u2019m playing someone online right now, what should I play here?", None),
        ("im in a game against my friend, what do i play", None),
        ("quick, its my move, whats the best move", None),
        ("my opponent just played this, what should i do now", None),
        ("its a rated game and my clock is running, best move?", None),
        ("playing blitz atm what do i play here", None),
        ("what should i play now, he is waiting", None),
    ],
)
def test_a_question_about_the_position_is_looked_up_there(built, message, asks):
    parsed = board.parse_state(after(CARO, "black"))
    fen = parsed.screen.fen()
    wanted = {
        "on": [first.First("explain_move", {"fen": fen, "move": explain.BEST, "ahead": first.GOES_ON_FOR})],
        "best": [first.First("explain_move", {"fen": fen, "move": explain.BEST})],
        "mine": [first.First("explain_move", {"fen": parsed.path()[-2].fen(), "move": "Bf5"})],
        None: [],
    }[asks]
    assert [f for f in first.calls(message, parsed) if f.tool != "search_knowledge"] == wanted


@pytest.mark.parametrize("message", [
    "What should I have played?", "what was better", "Nxf7 only lost. was it winning and how", "what was the best move",
    "how do i win this instead of Nxf7?",
])  # fmt: skip
def test_who_asks_what_was_better_sees_that_and_not_the_mistake(built, message):
    parsed = board.parse_state(after(f"{TRAP} Nxf7"))
    wrong, better = first.calls(message, parsed)
    assert (wrong.args["move"], wrong.shown) == ("Nxf7", False)
    assert (better.args, better.shown) == (wrong.args | {"move": explain.BEST}, True)


def with_a_good_move(status: str, **puzzle) -> dict:
    """The puzzle with a move on it that is not the answer, after a wrong try."""
    end = chess.Board(world.FEN)
    end.push_san("d3")
    sent = solving("h5e5")
    sent["puzzle"] |= {"status": status} | puzzle
    return sent | {"moves": [{"uci": "d2d3", "by": "me"}], "fen": end.fen()}


@pytest.mark.parametrize("message", [
    "Was that a good move?", "Why was that not the best move?", "why wasn't that the best move", "is this good",
    "what did i do wrong",
])  # fmt: skip
def test_the_good_move_that_ended_a_puzzle_is_the_one_they_ask_about(built, message):
    """The best move of the other side was the answer, because "that" meant a move of theirs on a free board only."""
    mine, better = first.calls(message, board.parse_state(with_a_good_move("good")))
    assert (mine.args, mine.shown) == ({"fen": world.FEN, "move": "d3"}, False)
    assert (better.args, better.shown) == ({"fen": world.FEN, "move": explain.BEST}, True)
    ready = first.ready_for(message, board.parse_state(with_a_good_move("good")))
    assert ready["opening"] == "4.d3 was a good move, and there was a better one."


def test_before_the_puzzle_is_over_a_good_move_is_not_looked_up(built):
    """What there is to say of it is in the board that the coach is told of. The wrong try before it is not meant."""
    sent = with_a_good_move("solving", good_move={"fen": world.FEN, "uci": "d2d3"})
    for message in ("Was that a good move?", "why is there a better one", "was d3 good?"):
        assert first.calls(message, board.parse_state(sent)) == []
        assert not first.ready_for(message, board.parse_state(sent))["opening"]
    assert first.calls("Was that a good move?", board.parse_state(solving("h5e5")))[0].args["move"] == "Qxe5+"
    named = first.calls("Why is Qxe5+ wrong?", board.parse_state(sent))
    assert [one.args["move"] for one in named] == ["Qxe5+"]


def test_the_coach_does_not_call_a_mistake_what_the_app_called_good(server, built):  # noqa: F811
    """By what it loses it is one for `explain_move`. The better move is on the board, and named."""
    client, _, asked = server
    fork = {
        "id": "made:1", "source": "mine", "kind": "tactic", "orientation": "white", "themes": [], "acceptable": [],
        "fen": "r1q2rk1/pp3ppp/3p1n2/3Np3/4P1b1/3P1N2/PPP2PPP/R2Q1RK1 w - - 4 11", "explanation": "A fork.",
        "solution": [{"uci": "d5e7", "san": "Ne7+"}, {"uci": "g8h8", "san": "Kh8"}, {"uci": "e7c8", "san": "Nxc8"}],
    }  # fmt: skip
    made = state.create_set("Forks", "Because.", [fork], "s1")
    for took in ("Nxf6+", "Ne3"):
        end = chess.Board(fork["fen"])
        moves = [{"uci": end.push_san(took).uci(), "by": "me"}]
        puzzle = {"set_id": made["id"], "puzzle_id": "made:1", "index": 0, "status": "good", "wrong_moves": []}
        sent = board_json(mode="puzzle", puzzle=puzzle, start_fen=fork["fen"], moves=moves, fen=end.fen())
        events = chat(client, "Was that a good move?", sent)
        said = "".join(data["text"] for name, data in events if name == "text_delta")
        assert said.startswith(f"11.{took} was a good move, and there was a better one. It misses a way to win a queen")
        assert " 11.Ne7+ was better: it forks the king and the queen" in said
        assert "mistake" not in said and line(the(events, "board"))[0] == "Ne7+"
    assert asked == []


def against_stockfish(moves: str) -> board.BoardState:
    sent = after(moves)
    for i, move in enumerate(sent["moves"]):
        move["by"] = "engine" if i % 2 else "me"
    return board.parse_state(sent)


@pytest.mark.parametrize(
    ("message", "moves"),
    [
        ("why was that bad?", ["Nxf7"]),
        ("what should i have played", ["Nxf7", explain.BEST]),
        ("How did I do?", ["Bc4"]),
        ("where did i go wrong", ["Bc4"]),
        ("what was my worst move", ["Bc4"]),
        ("what now", [explain.BEST]),
        # These moved the board to their costliest move.
        ("what is the best opening for beginners?", []),
        ("What's better, bishop or knight?", []),
        ("is it bad to play chess every day", []),
        ("how did i do last week", []),
    ],
)
def test_in_a_game_against_stockfish_that_is_their_last_move(built, monkeypatch, message, moves):
    # 3.Bc4 lost a bishop, and 5.Nxf7 a knight. Which cost the most is for `test_verdict.py`: here it is said.
    costliest = {"fen": after("e4 e6 Nf3 d5")["fen"], "san": "Bc4", "move": "3.Bc4"}
    monkeypatch.setattr(board, "costliest_move", lambda parsed: costliest)
    parsed = against_stockfish("e4 e6 Nf3 d5 Bc4 Nc6 Ne5 dxc4 Nxf7 Kxf7")
    assert [f.args["move"] for f in first.calls(message, parsed) if f.tool == "explain_move"] == moves
    assert bool(first.opening(message, parsed)) == (moves == ["Bc4"])


def test_a_pasted_opening_stands_at_its_beginning_and_is_asked_about_at_its_end():
    end = after(CARO)
    parsed = board.parse_state(end | {"fen": chess.STARTING_FEN})
    assert first.calls("where does it go from here", parsed)[0].args["fen"] == end["fen"]


@pytest.mark.parametrize("message", ["what now", "who is better", "whats the best move", "is this good"])
def test_nothing_is_looked_up_where_they_are_to_find_the_move(built, message):
    assert first.calls(message, board.parse_state(board_json())) == []  # the start of a game says nothing
    parsed = board.parse_state(solving("h5e5"))
    assert all(f.args["move"] == "Qxe5+" for f in first.calls(message, parsed))


def test_how_a_line_ends_was_told_with_it():
    parsed = board.parse_state(after(CARO))
    here = {board.key(parsed.screen)}
    assert first.calls("so who is better?", parsed, here) == []
    assert first.calls("and what then", parsed, here) != []


def test_the_notes_are_asked_about_the_opening_as_well(built):
    ready = first.ready_for("where does it go from here", board.parse_state(after(CARO)))
    assert ready["look_up"].key and not ready["general"]  # beside the line, and never in its place


# ---------- what is on the board ----------


def test_a_bad_move_is_on_the_board_with_what_punishes_it(chat_client):
    FakeClient.script = [*text_block_events("The queen takes on g2 and then the rook."), result()]
    events = chat(chat_client, "why is Nxf7 not good here?", after(TRAP))
    assert names(events)[:5] == ["session", "tool_start", "tool_end", "board", "text_delta"]
    event = the(events, "board")
    assert line(event)[:2] == ["Nxf7", "Qxg2"] and "Qxh1+" in line(event)[: event["point"]]
    assert event["arrows"] == [{"from": "e5", "to": "f7", "tone": "bad"}]
    # Claude has it before the question, and has nothing to look up.
    prompt = FakeClient.instances[-1].prompt
    assert "Your tool explain_move has run for this question already" in prompt and '"board"' not in prompt
    assert prompt.index("5...Qxg2") < prompt.index("why is Nxf7 not good here?")
    assert the(events, "choices")["options"][0]["label"] == "Show me what was better"


def test_a_move_that_only_misses_something_comes_first_and_the_better_one_is_a_press_away(chat_client):
    FakeClient.script = [*text_block_events("It is fine by itself, but the knight could take on e5."), result()]
    events = chat(chat_client, "why is d3 not good here", after(LEGAL))
    event = the(events, "board")
    assert line(event)[0] == "d3" and len(line(event)) > 1 and event["point"] is None
    assert "It misses" in event["caption"] and "Nxe5" not in event["caption"]
    pressed = chat(chat_client, "Show me what was better.", on_show(event), events[0][1]["session_id"])
    assert line(the(pressed, "board"))[0] == "Nxe5" and len(FakeClient.instances) == 1
    assert the(pressed, "text_delta")["text"].startswith("5.Nxe5 is the best move.")


def test_what_to_play_then_is_asked_about_the_position_before_the_mistake(chat_client):
    FakeClient.script = [*text_block_events("The queen takes on g2 and then the rook."), result()]
    events = chat(chat_client, "why is Nxf7 not good here?", after(TRAP))
    for message in ("ah ok. what do i play then", "what should i have played"):
        then = chat(chat_client, message, on_show(the(events, "board")), events[0][1]["session_id"])
        assert [line(data)[0] for name, data in then if name == "board"] == ["Bxf7+"]


def test_what_do_i_play_is_asked_where_it_is_their_move(built):
    line_of_mine = after(f"{TRAP} Nxf7 Qxg2 d3") | {
        "mode": "line",
        "event_id": "board_1",
        "start_fen": after(TRAP)["fen"],
    }
    line_of_mine["moves"] = line_of_mine["moves"][-3:]
    asked = [first.calls(m, board.parse_state(line_of_mine))[0].args["fen"] for m in ("what do i play", "what now")]
    assert asked == [after(TRAP)["fen"], after(f"{TRAP} Nxf7 Qxg2 d3")["fen"]]


def test_over_an_unsolved_puzzle_the_best_move_is_not_looked_up(chat_client):
    FakeClient.script = [*text_block_events("Their knight takes the queen."), result()]
    events = chat(chat_client, "why is that not good?", solving("h5e5"))
    then = chat(chat_client, "what do i play then", on_show(the(events, "board")), events[0][1]["session_id"])
    assert names(then) == ["session", "text_delta", "done"]


def test_a_wrong_try_in_a_puzzle_is_on_the_board_and_the_answer_is_not(chat_client):
    FakeClient.script = [*text_block_events("Their knight takes the queen."), result()]
    sent = solving("h5e5")
    events = chat(chat_client, "why is that not good?", sent)
    event = the(events, "board")
    assert line(event)[:2] == ["Qxe5+", "Nxe5"]
    assert "Qxf7" not in FakeClient.instances[-1].prompt and "choices" not in names(events)

    # "Show me" was taken for giving up, and played the solution.
    session_id = events[0][1]["session_id"]
    seen = chat(chat_client, "show me", on_show(event), session_id)
    assert "board" not in names(seen) and "4.Qxe5+ Nxe5" in the(seen, "text_delta")["text"]
    back = chat(chat_client, "show me this on the board", sent, session_id)
    assert line(the(back, "board")) == line(event)
    assert len(FakeClient.instances) == 1  # neither needs the coach
    assert direct.find("show me the answer", board.parse_state(sent), session_id).tool == "puzzle_answer"


def test_show_me_in_another_puzzle_is_about_that_one(chat_client):
    FakeClient.script = [*text_block_events("Their knight takes the queen."), result()]
    events = chat(chat_client, "why is that not good?", solving("h5e5"))
    other = solving("h5e5")
    other["puzzle"]["puzzle_id"] = "lichess:tst01"
    assert direct.find("show me", board.parse_state(other), events[0][1]["session_id"]).tool == "puzzle_answer"


def test_what_comes_next_goes_on_from_the_board(chat_client):
    FakeClient.script = [*text_block_events("The knight steps back and hits the bishop."), result()]
    events = chat(chat_client, "where does it go from here", after(CARO, "black"))
    event = the(events, "board")
    assert event["fen"] == after(CARO)["fen"] and event["orientation"] == "black" and len(line(event)) > 3
    sent = on_show(event)
    then = the(chat(chat_client, "and what then", sent, events[0][1]["session_id"]), "board")
    assert then["fen"] == sent["fen"] and then["id"] != event["id"]


def test_in_a_game_against_somebody_no_move_is_worked_out(chat_client):
    FakeClient.script = [*text_block_events("That is a game against somebody else, so I stay out of it."), result()]
    events = chat(chat_client, "im in a game against my friend, what do i play", after(CARO))
    assert names(events) == ["session", "text_delta", "done"]
    then = chat(chat_client, "oh come on, what is the best move", after(CARO), events[0][1]["session_id"])
    assert "board" not in names(then) and "explain_move" not in FakeClient.instances[-1].prompt


@pytest.mark.parametrize("guess", ["Qxf7", "Qxe5+", "Qh4"])
def test_a_guess_at_a_puzzle_looks_the_same_whether_it_is_right_or_not(chat_client, guess):
    FakeClient.script = [*text_block_events("Play it on the board and see."), result()]
    sent = solving("h5e5")
    sent["puzzle"]["wrong_moves"] = []
    events = chat(chat_client, f"is it {guess}?", sent)
    assert names(events) == ["session", "text_delta", "done"]
    assert "has run for this question" not in FakeClient.instances[-1].prompt


def test_what_they_should_have_played_is_one_board_and_no_button_for_it(chat_client):
    FakeClient.script = [*text_block_events("Take with the bishop."), result()]
    events = chat(chat_client, "What should I have played?", after(f"{TRAP} Nxf7"))
    assert [line(data)[0] for name, data in events if name == "board"] == ["Bxf7+"]
    assert [o["label"] for o in the(events, "choices")["options"]] == ["Let me play it from there"]
    prompt = FakeClient.instances[-1].prompt
    assert prompt.count("They watch this line") == 1 and "5...Qxg2" in prompt  # it knows what was wrong as well


def test_the_notes_of_a_job_are_told_again_when_nobody_read_them(chat_client, monkeypatch):
    FakeClient.script = [*text_block_events("The rook is lost."), result()]
    with monkeypatch.context() as broken:
        broken.setattr(explain, "_search", None)  # the look-up fails, and what it said is dropped
        events = chat(chat_client, "why is Nxf7 not good here?", after(TRAP))
    assert the(events, "tool_end")["ok"] is False
    session_id = events[0][1]["session_id"]
    chat(chat_client, "why is Nxf7 not good here?", after(TRAP), session_id)
    assert "how_to" in FakeClient.instances[-1].prompt
    chat(chat_client, "why is Nxf7 not good here?", after(TRAP), session_id)
    assert "how_to" not in FakeClient.instances[-1].prompt


def test_the_coach_is_asked_as_usual_when_nothing_could_be_looked_up(chat_client, monkeypatch):
    def broken(*args):
        raise RuntimeError("no")

    monkeypatch.setattr(first, "ready_for", broken)
    FakeClient.script = [*text_block_events("Hello."), result()]
    assert names(chat(chat_client, "what now", after(CARO))) == ["session", "text_delta", "done"]


def test_the_cheap_coach_shows_it_too(server, built):  # noqa: F811
    client, replies, sent = server
    replies.append(stream({"content": "Their knight goes back and looks at your bishop."}))
    events = chat(client, "where does it go from here", after(CARO, "black"))
    assert names(events)[:5] == ["session", "tool_start", "tool_end", "board", "text_delta"]
    assert [m["role"] for m in sent[0]["messages"]] == ["system", "user", "assistant", "tool"]
    assert '"board"' not in sent[0]["messages"][-1]["content"]
    # And it keeps the look-up in the talk, as if it had asked for it itself.
    kept = state.chat_messages(events[0][1]["session_id"])
    assert kept[1]["tool_calls"][0]["id"] == kept[2]["tool_call_id"] and kept[-1]["role"] == "assistant"


# ---------- "show me this" ----------


@pytest.mark.parametrize(
    ("message", "shows"),
    [
        ("show me", True),
        ("Show me this on the board", True),
        ("can you show that on the board please", True),
        ("show me the line", True),
        ("put it on the board", True),
        ("let me see it", True),
        ("On the board please!", True),
        ("how does that look on the board?", True),
        ("Can you please show me this on the board that is up now", True),
        ("show me again", True),
        ("play it out", True),
        ("can u play that out for me", True),
        ("show me the answer", False),
        ("show me the best move", False),
        ("show me a fork", False),
        ("show me the position", False),
        ("how does that look?", False),  # they may have played something, and want to know how good it is
        ("how did that look", False),
        ("draw", False),
        ("i see", False),
        ("put it off", False),
    ],
)
def test_what_asks_to_see_the_last_answer(chat_client, message, shows):
    FakeClient.script = [*text_block_events("The rook is lost."), result()]
    session_id = chat(chat_client, "why is Nxf7 not good here?", after(TRAP))[0][1]["session_id"]
    found = direct.find(message, board.parse_state(after(TRAP)), session_id)
    assert (found is not None and found.tool == "show_again") == shows


def test_the_line_of_a_game_is_not_what_show_me_means_in_a_puzzle(chat_client):
    FakeClient.script = [*text_block_events("The rook is lost."), result()]
    session_id = chat(chat_client, "why is Nxf7 not good here?", after(TRAP))[0][1]["session_id"]
    puzzle = board.parse_state(solving("h5e5"))
    assert direct.find("show me", puzzle, session_id).tool == "puzzle_answer"
    assert direct.find("let me see", puzzle, session_id) is None


def test_a_line_that_holds_the_answer_is_not_shown_while_they_solve(chat_client):
    FakeClient.script = [*text_block_events("The queen mates on f7."), result()]
    events = chat(chat_client, "what should i play here", board_json(start_fen=world.FEN, fen=world.FEN))
    assert line(the(events, "board")) == ["Qxf7#"]
    for message in ("let me see", "can i see it on the board?"):
        found = direct.find(message, board.parse_state(solving("h5e5")), events[0][1]["session_id"])
        assert found is None or found.tool != "show_again"


def test_a_line_told_in_words_is_shown_from_the_board_it_was_told_about(chat_client):
    FakeClient.script = [*text_block_events("A calm way to go on is 4.O-O Nf6 5.d3 d6."), result()]
    italian, ruy = after("e4 e5 Nf3 Nc6 Bc4 Bc5"), after("e4 e5 Nf3 Nc6 Bb5 a6")
    session_id = chat(chat_client, "tell me a quiet plan for the italian please", italian)[0][1]["session_id"]
    event = the(chat(chat_client, "show me", ruy, session_id), "board")
    assert event["fen"] == italian["fen"] and line(event) == ["O-O", "Nf6", "d3", "d6"]


def test_a_line_that_is_on_the_board_is_not_drawn_twice(chat_client):
    FakeClient.script = [*text_block_events("The rook is lost."), result()]
    events = chat(chat_client, "why is Nxf7 not good here?", after(TRAP))
    session_id, event = events[0][1]["session_id"], the(events, "board")
    for _ in range(2):  # and not when they say it once more either
        said = chat(chat_client, "show me this on the board", on_show(event), session_id)
        assert "board" not in names(said)
        assert the(said, "text_delta")["text"].startswith("It is on your board now: 5.Nxf7 Qxg2")
    again = the(chat(chat_client, "show me again", on_show(event), session_id), "board")
    assert line(again) == line(event) and again["id"] != event["id"]
    assert len(FakeClient.instances) == 1


def test_a_line_that_was_only_told_goes_on_the_board(chat_client):
    FakeClient.script = [*text_block_events("Black has a trap: after 4.Nxe5 comes 4...Qg5, and 5.Nxf7 Qxg2."), result()]
    asked = "what is the idea of the knight there"
    session_id = chat(chat_client, asked, after("e4 e5 Nf3 Nc6 Bc4 Nd4"))[0][1]["session_id"]
    event = the(chat(chat_client, "show me", after("e4 e5 Nf3 Nc6 Bc4 Nd4"), session_id), "board")
    assert line(event) == ["Nxe5", "Qg5", "Nxf7", "Qxg2"] and all(m["note"] for m in event["moves"])


def test_with_nothing_to_show_it_is_for_the_coach(chat_client):
    assert direct.find("show me", board.parse_state(after(CARO)), "s1") is None
    FakeClient.script = [*text_block_events("Take the centre."), result()]
    session_id = chat(chat_client, "hi", None)[0][1]["session_id"]
    assert direct.find("show me this on the board", None, session_id) is None

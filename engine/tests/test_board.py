"""The shared Practice board: the board the app sends, how the coach reads it, and the coach's board tools.

The find-the-move answers and the line labels come from the real Stockfish, as they do in the app.
"""

import chess
import pytest

from chess_coach import knowledge, level, queries, state
from chess_coach.coach import board, chat, engine, first, tools
from chess_coach.coach.sse import Translator
from tests import games, world
from tests.chat_fakes import FakeClient, parse_stream, result, text_block_events, tool_call

TWO_MATES = "6k1/5ppp/8/8/8/8/5PPP/R3R1K1 w - - 0 1"  # Ra8# and Re8#
FREE_QUEEN = "4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1"  # Qxd5 wins the queen


@pytest.fixture(autouse=True)
def fresh_memory():
    board.forget_all()
    yield
    board.forget_all()


@pytest.fixture(scope="module", autouse=True)
def stop_engine():
    yield
    engine.close()


def board_json(**kw) -> dict:
    base = {
        "mode": "free",
        "event_id": None,
        "puzzle": None,
        "orientation": "white",
        "start_fen": world.START,
        "moves": [],
        "fen": world.START,
        "answer": None,
    }
    return base | kw


def moves(*pairs: tuple[str, str]) -> list[dict]:
    return [{"uci": u, "san": "", "by": by} for u, by in pairs]


AFTER_E4_E5 = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"


# ---------- the board the app sends ----------


def test_parse_state_reads_the_moves_and_who_played_them():
    parsed = board.parse_state(board_json(moves=moves(("e2e4", "me"), ("e7e5", "coach")), fen=AFTER_E4_E5))
    assert [(m.uci(), by) for m, by in parsed.moves] == [("e2e4", "me"), ("e7e5", "coach")]
    assert parsed.path()[-1].fen() == AFTER_E4_E5 and parsed.screen.fen() == AFTER_E4_E5


@pytest.mark.parametrize(
    "bad",
    [
        {"start_fen": "not a fen at all"},
        {"start_fen": "4k3/8/8/8/8/8/8/4K2K w - - 0 1"},  # two white kings
        {"fen": "P3k3/8/8/8/8/8/8/4K3 w - - 0 1"},  # a pawn on the last rank
        {"moves": moves(("e2e5", "me"))},  # not a legal move
        {"moves": moves(("e2e4", "me"), ("e2e4", "me"))},  # legal once, not twice
        {"moves": [{"uci": "zz99", "san": "", "by": "me"}]},
        {
            "mode": "puzzle",
            "puzzle": {
                "set_id": None,
                "puzzle_id": "x",
                "status": "solving",
                "hints": 0,
                "revealed": False,
                "wrong_moves": [{"fen": world.START, "uci": "e1e2", "san": "Ke2"}],
            },
        },
    ],
)
def test_parse_state_refuses_illegal_positions_and_moves(bad):
    with pytest.raises(board.BoardError):
        board.parse_state(board_json(**bad))


def test_an_answer_needs_a_known_position_to_solve(data_dir):
    answer = {"event_id": "board_nope", "uci": "e2e4", "san": "e4"}
    with pytest.raises(board.BoardError, match="not known"):
        board.parse_state(board_json(mode="find_move", answer=answer))


def test_describe_a_free_board():
    parsed = board.parse_state(board_json(moves=moves(("e2e4", "me"), ("e7e5", "coach")), fen=AFTER_E4_E5))
    text = board.describe(parsed, "s1")
    assert text.startswith("[The Practice board") and text.endswith("]")
    assert "the player's own board, for free play" in text
    assert 'The player has White: "you" and "your" mean White' in text
    assert f"from {world.START}: 1.e4 (the player), 1...e5 (shown by the coach)." in text
    assert f"On screen: {AFTER_E4_E5}, your move (White). You have 1 queen" in text and "level in points." in text
    assert "Stockfish on that position: it is about level." in text
    assert "—" not in text


def test_the_coach_is_not_told_the_answer_of_a_puzzle_in_progress(built):
    """Told never to say it, it said it when it was asked which of three moves is right."""
    s = state.create_set("Mates", "Because.", [*state_puzzles("mine:1:7:missed_chance")], "s1")
    puzzle = {"set_id": s["id"], "puzzle_id": "mine:1:7:missed_chance", "index": 0, "status": "solving"}
    shown = board_json(mode="puzzle", puzzle=puzzle, start_fen=world.FEN, fen=world.FEN)
    text = board.describe(board.parse_state(shown), "s1")
    assert "Qxf7" not in text and "f7" not in text.partition("On screen")[0].replace(world.FEN, "")
    assert "You are not told its answer" in text and "There is a mate here. Look at every check you have." in text
    assert board.is_solving("s1", chess.Board(world.FEN))
    assert board.unsolved_of("s1").moves[0][1].uci() == "h5f7"
    shown["puzzle"] |= {"status": "solved"}
    assert "4.Qxf7#" in board.describe(board.parse_state(shown), "s1") and board.unsolved_of("s1") is None


def test_the_coach_knows_which_move_the_app_has_called_good(built):
    """Told only that they were still solving, it could be coy about what stands on the board beside it."""
    s = state.create_set("Mates", "Because.", [*state_puzzles("mine:1:7:missed_chance")], "s1")
    good = {"fen": world.FEN, "uci": "d2d3", "san": "d3"}
    puzzle = {"set_id": s["id"], "puzzle_id": "mine:1:7:missed_chance", "index": 0, "status": "solving"}
    end = chess.Board(world.FEN)
    end.push_uci("d2d3")
    choosing = board_json(mode="puzzle", puzzle=puzzle | {"good_move": good}, start_fen=world.FEN,
                          moves=moves(("d2d3", "me")), fen=end.fen())  # fmt: skip
    looking = board_json(mode="puzzle", puzzle=puzzle | {"good_move": good}, start_fen=world.FEN, fen=world.FEN)
    said = "The app has told them that 4.d3 is a good move and that there is a better one."
    for sent in (choosing, looking):
        text = board.describe(board.parse_state(sent), "s1")
        assert f"{said} Of this move you may say so too. Do not say which one is better." in text and "Qxf7" not in text
        assert said not in board.describe(board.parse_state(sent | {"puzzle": puzzle}), "s1")
        ended = sent["puzzle"] | {"status": "good"}
        assert said not in board.describe(board.parse_state(sent | {"puzzle": ended}), "s1")
    seen = choosing | {"puzzle": choosing["puzzle"] | {"revealed": True}}
    assert f"{said}\n" in board.describe(board.parse_state(seen), "s1")
    for bad in ({"uci": "d2d5"}, {"uci": "zz"}, {"fen": "8/8/8/8/8/8/8/8 w - - 0 1"}):
        with pytest.raises(board.BoardError):
            board.parse_state(choosing | {"puzzle": puzzle | {"good_move": good | bad}})


def test_the_coach_knows_that_a_good_move_ended_the_puzzle(built):
    s = state.create_set("Mates", "Because.", [*state_puzzles("mine:1:7:missed_chance")], "s1")
    puzzle = {"set_id": s["id"], "puzzle_id": "mine:1:7:missed_chance", "index": 0, "status": "good"}
    text = board.describe(board.parse_state(board_json(mode="puzzle", puzzle=puzzle, fen=world.FEN)), "s1")
    assert "ended it with a good move, which is not the answer: there is a better one" in text and "4.Qxf7#" in text


def test_describe_a_game_played_on_from_a_position(built):
    """Every move by its owner, and the one that cost the most, so nobody has to work out who played what."""
    level.say("club")
    played = moves(("h5e5", "me"), ("c6e5", "engine"))
    hangs = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
    end = chess.Board(hangs)
    for uci in ("h5e5", "c6e5"):
        end.push_uci(uci)
    text = board.describe(board.parse_state(board_json(start_fen=hangs, moves=played, fen=end.fen())), "s1")
    assert "every move of White is the player's and every move of Black is Stockfish's: 3.Qxe5+ Nxe5." in text
    assert "3.Qxe5+: your queen takes their pawn on e5, check; 3...Nxe5: their knight takes your queen on e5." in text
    assert "The player's move that cost the most: 3.Qxe5+, a blunder. Lets them win a queen for a pawn" in text


def lost_a_rook() -> tuple[list[dict], str]:
    """An adult's first game: the rook goes to a3, is taken, and nobody says a word."""
    b, played = chess.Board(), []
    for san in games.A_ROOK_LOST.split():
        by = "me" if b.turn else "engine"
        played.append((b.push_san(san).uci(), by))
    return moves(*played), b.fen()


def test_a_beginner_hears_first_of_the_piece_they_lost(built):
    """By win chance 4.h4 cost more, but the rook is what they lost and what they ask about."""
    played, end = lost_a_rook()
    parsed = board.parse_state(board_json(moves=played, fen=end))
    level.say("beginner")
    text = board.describe(parsed, "s1")
    assert "6...Bxa3: their bishop takes your rook on a3" in text
    assert "The move that lost the player the most material: 6.Ra3. With 6...Bxa3 they won a rook." in text
    assert "Only if they ask for more: by win chance 4.h4 cost more." in text
    assert first.opening("why is my position so bad?", parsed) == "6.Ra3 cost you the most."
    level.say("club")
    assert "The player's move that cost the most: 4.h4, a mistake." in board.describe(parsed, "s1")


def test_somebody_new_is_told_of_the_piece_that_can_be_taken_next(built):
    """The pawn that took theirs now attacks the knight, and "is it bad that he took my pawn?" does not see it."""
    b, played = chess.Board(), []
    for san in ("e4", "d5", "Nf3", "dxe4"):
        played.append(("me" if b.turn else "engine", b.push_san(san).uci()))
    parsed = board.parse_state(board_json(moves=moves(*((uci, by) for by, uci in played)), fen=b.fen()))
    level.say("new")
    assert "In danger now: their pawn on e4 can take your knight on f3." in board.describe(parsed, "s1")
    level.say("club")
    assert "In danger now" not in board.describe(parsed, "s1")


def test_describe_says_when_he_stepped_back():
    played = moves(("e2e4", "me"), ("e7e5", "me"))
    text = board.describe(board.parse_state(board_json(moves=played, fen=world.AFTER_E4)), "s1")
    assert "the player stepped back to the position after 1.e4" in text
    text = board.describe(board.parse_state(board_json(moves=played, fen=world.START)), "s1")
    assert "before the moves above" in text


def test_describe_a_failed_puzzle_with_his_wrong_tries(built):
    s = state.create_set("Mates", "Because.", [*state_puzzles("mine:1:7:missed_chance")], "s1")
    puzzle = {
        "set_id": s["id"],
        "puzzle_id": "mine:1:7:missed_chance",
        "index": 0,
        "status": "failed",
        "wrong_moves": [{"fen": world.FEN, "uci": "h5f3", "san": "Qf3"}],
        "hints": 1,
        "revealed": True,
    }
    parsed = board.parse_state(
        board_json(
            mode="puzzle",
            puzzle=puzzle,
            start_fen=world.BEFORE,
            moves=moves(("g8f6", "puzzle"), ("h5f7", "puzzle")),
            fen=world.FEN,
        )
    )
    text = board.describe(parsed, "s1")
    assert 'puzzle 1 of 1 in the set "Mates"' in text
    assert "the player did not solve it and the solution was shown" in text
    assert "(1 hint)" in text and "Its puzzle_id is mine:1:7:missed_chance." in text
    assert "The answer: 4.Qxf7#: your queen takes their pawn on f7, checkmate." in text
    assert "THE ANSWER" not in text and "It is from the player's own game" in text
    assert "The player's wrong tries, which never stayed on the board: 4.Qf3." in text
    assert "About 4.Qf3: " in text
    assert "3...Nf6 (the puzzle), 4.Qxf7# (the puzzle)" in text
    assert "the player stepped back to the position after 3...Nf6" in text


def test_a_wrong_try_is_judged_with_the_move_before_it_as_the_app_judges_it(monkeypatch):
    asked = []

    def runs_into(*given):
        asked.append(given)
        return {"comment": "Leaves you a knight down."}

    monkeypatch.setattr("chess_coach.verdict.runs_into", runs_into)
    puzzle = {"set_id": None, "puzzle_id": None, "index": 0, "status": "solving",
              "wrong_moves": [{"fen": world.FEN, "uci": "h5f3", "san": "Qf3"}]}  # fmt: skip
    led = board_json(
        mode="puzzle", puzzle=puzzle, start_fen=world.BEFORE, moves=moves(("g8f6", "puzzle")), fen=world.FEN
    )
    assert "About 4.Qf3: Leaves you a knight down." in board.describe(board.parse_state(led), "s1")
    alone = board_json(mode="puzzle", puzzle=puzzle, start_fen=world.FEN, fen=world.FEN)
    board.describe(board.parse_state(alone), "s1")
    assert asked == [(world.FEN, "h5f3", "g8f6", world.BEFORE), (world.FEN, "h5f3")]


def test_a_solved_puzzle_carries_the_words_the_app_shows_and_not_the_ones_stored_with_the_set(built):
    stored = [p | {"explanation": "An older text."} for p in state_puzzles("mine:1:7:missed_chance")]
    s = state.create_set("Mates", "Because.", stored, "s1")
    puzzle = {"set_id": s["id"], "puzzle_id": stored[0]["id"], "index": 0, "status": "solved"}
    text = board.describe(board.parse_state(board_json(mode="puzzle", puzzle=puzzle)), "s1")
    shown = queries.puzzle_set(s["id"])["puzzles"][0]["explanation"]
    assert shown in text and "An older text." not in text


def test_a_question_from_a_review_names_its_game(built):
    text = board.describe(board.parse_state(board_json(game={"game_id": "1", "ply": 7})), "s1")
    assert "It is game_id 1 against" in text and "at ply 7" in text
    gone = board.describe(board.parse_state(board_json(game={"game_id": "nope", "ply": 7})), "s1")
    assert "the player's own board, for free play" in gone


def state_puzzles(*ids: str) -> list[dict]:
    from chess_coach import queries

    found = queries.get_puzzles(list(ids))
    return [found[i] for i in ids]


# ---------- the coach's board tools ----------


def test_show_position_by_puzzle_and_by_game(built):
    out = board.show_position({"puzzle_id": "mine:1:7:missed_chance", "caption": "Your move 4."}, "s1")
    event = out["board"]
    assert event["kind"] == "position" and event["fen"] == world.FEN and event["orientation"] == "white"
    assert event["moves"] == [] and event["answers"] == [] and event["prompt"] is None
    assert state.get_board_event(event["id"]) == event
    assert "eval" in out["stockfish"] and out["summary"] == "Put the position on the board"

    by_game = board.show_position({"game_id": "1", "ply": 2, "caption": "After 1.e4."}, "s1")["board"]
    assert by_game["fen"] == world.AFTER_E4 and by_game["orientation"] == "white"
    after_last = board.show_position({"game_id": "1", "ply": 3, "caption": "After 1...e5."}, "s1")["board"]
    assert after_last["fen"] == AFTER_E4_E5
    arrows = [{"from": "D1", "to": "h5", "tone": "bad"}, {"from": "g1", "to": "f3"}]
    decorated = board.show_position(
        {"game_id": "1", "ply": 1, "caption": "Start.", "arrows": arrows, "highlights": ["e4", "e4", "d4"]}, "s1"
    )["board"]
    assert decorated["arrows"] == [{"from": "d1", "to": "h5", "tone": "bad"}, {"from": "g1", "to": "f3",
                                   "tone": "neutral"}]  # fmt: skip
    assert decorated["highlights"] == ["e4", "d4"]


def test_a_position_must_come_from_somewhere_he_or_a_tool_gave(built):
    unknown = "4k3/8/8/8/8/8/3Q4/4K3 w - - 0 1"
    with pytest.raises(board.Refused, match="did not come from"):
        board.show_position({"fen": unknown, "caption": "x"}, "s1")
    # The databases know his games' positions and the puzzles'.
    assert board.show_position({"fen": world.FEN, "caption": "x"}, "s1")["board"]["fen"] == world.FEN
    # The board he sent makes its positions known for the rest of the conversation, and only that one.
    board.describe(board.parse_state(board_json(start_fen=unknown, fen=unknown)), "s1")
    assert board.show_position({"fen": unknown, "caption": "x"}, "s1")["board"]["fen"] == unknown
    with pytest.raises(board.Refused):
        board.show_position({"fen": unknown, "caption": "x"}, "s2")


@pytest.mark.parametrize(
    ("args", "match"),
    [
        ({"caption": "x"}, "exactly one way"),
        ({"puzzle_id": "mine:1:7:missed_chance", "game_id": "1", "ply": 1, "caption": "x"}, "exactly one way"),
        ({"puzzle_id": "lichess:nope", "caption": "x"}, "no puzzle"),
        ({"game_id": "1", "caption": "x"}, "give ply"),
        ({"game_id": "1", "ply": 9, "caption": "x"}, "ends after|no game"),
        ({"puzzle_id": "mine:1:7:missed_chance"}, "caption"),
        ({"puzzle_id": "mine:1:7:missed_chance", "caption": "x" * 121}, "121 characters"),
        ({"puzzle_id": "mine:1:7:missed_chance", "caption": "x", "moves": ["Ke3"]}, "not legal"),
        ({"puzzle_id": "mine:1:7:missed_chance", "caption": "x", "arrows": [{"from": "z9", "to": "e4"}]}, "square"),
        ({"puzzle_id": "mine:1:7:missed_chance", "caption": "x", "arrows": [{"from": "e4", "to": "e4"}]}, "itself"),
        ({"puzzle_id": "mine:1:7:missed_chance", "caption": "x", "arrows": [{"from": "e2", "to": "e4",
          "tone": "pink"}]}, "tone"),
        ({"puzzle_id": "mine:1:7:missed_chance", "caption": "x", "orientation": "red"}, "orientation"),
    ],
)  # fmt: skip
def test_show_position_refuses_what_it_cannot_check(built, args, match):
    with pytest.raises(board.Refused, match=match):
        board.show_position(args, "s1")


def test_a_game_waiting_for_its_analysis_has_positions_too(built):
    """The coach talks about a new game from its first look, before the full analysis is stored."""
    seen = board.show_position({"game_id": "2", "ply": 2, "caption": "After 1.e4."}, "s1")["board"]
    assert seen["fen"] == world.AFTER_E4 and seen["orientation"] == "white"


def test_a_library_puzzle_may_be_named_as_lichess_names_it(built):
    seen = board.show_position({"puzzle_id": "tst01", "caption": "A mate."}, "s1")["board"]
    assert seen["fen"] == queries.get_puzzles(["lichess:tst01"])["lichess:tst01"]["fen"]


def test_a_position_from_a_note_can_go_on_the_board(built):
    note = knowledge.notes()["tactics/fork"]
    fen = note.boards[0].start
    args = {"fen": fen, "caption": "From the note."}
    with pytest.raises(board.Refused):
        board.show_position(args, "s1")
    tools.read_knowledge({"id": note.id}, "s1")
    assert board.show_position(args, "s1")["board"]["fen"] == fen


def test_a_line_from_the_first_move_needs_no_position(built):
    """ "Show me the moves" of an opening: given as the line they were refused, and one position was shown."""
    event = board.show_line({"line": ["e4", "e5", "Nf3", "Nc6", "c3"], "caption": "The Ponziani."}, "s1")["board"]
    assert event["fen"] == world.START and [m["san"] for m in event["moves"]] == ["e4", "e5", "Nf3", "Nc6", "c3"]
    with pytest.raises(board.Refused, match="Name the position"):  # a line from the middle of a game
        board.show_line({"line": ["Nxe5", "Nxe5", "d4"], "caption": "x"}, "s1")


def test_show_line_checks_every_move_and_labels_it(built):
    out = board.show_line(
        {"game_id": "1", "ply": 1, "line": ["e4", "e5", "Qh5", "Ke7"], "notes": ["The centre.", None, "Early."],
         "caption": "A bad idea for Black."},
        "s1",
    )  # fmt: skip
    event = out["board"]
    assert event["kind"] == "line" and event["fen"] == world.START
    assert [(m["uci"], m["san"], m["note"]) for m in event["moves"]] == [
        ("e2e4", "e4", "The centre."), ("e7e5", "e5", None), ("d1h5", "Qh5", "Early."), ("e8e7", "Ke7", None)
    ]  # fmt: skip
    labels = {m["move"]: m["label"] for m in out["moves"]}
    assert labels["2...Ke7"] in ("Mistake", "Blunder") and "eval_after" in out["moves"][0]
    # Every position along the line may be shown again later.
    end = chess.Board(world.START)
    for u in ("e2e4", "e7e5", "d1h5", "e8e7"):
        end.push_uci(u)
    assert board.is_known("s1", end)
    with pytest.raises(board.Refused, match="not legal"):
        board.show_line({"game_id": "1", "ply": 1, "line": ["e4", "e4"], "caption": "x"}, "s1")
    with pytest.raises(board.Refused, match="1 to 16"):
        board.show_line({"game_id": "1", "ply": 1, "line": [], "caption": "x"}, "s1")
    with pytest.raises(board.Refused, match="one note per move"):
        board.show_line({"game_id": "1", "ply": 1, "line": ["e4"], "notes": ["a", "b"], "caption": "x"}, "s1")


def test_find_move_answers_follow_the_puzzle_rules(data_dir):
    answers, kind = board.find_answers(chess.Board(TWO_MATES))
    assert kind == "best" and sorted(a["san"] for a in answers) == ["Ra8#", "Re8#"]
    answers, kind = board.find_answers(chess.Board(FREE_QUEEN))
    assert kind == "best" and [a["san"] for a in answers] == ["Qxd5"] and answers[0]["win"] > 90
    with pytest.raises(board.Refused, match="no move to find"):
        board.find_answers(chess.Board(world.START))
    # A puzzle keeps its own answers.
    safe = {"kind": "safe_move", "acceptable": [{"uci": "e2e4", "san": "e4", "win": 55.0}]}
    assert board.find_answers(chess.Board(world.START), safe) == ([{"uci": "e2e4", "san": "e4", "win": 55.0}], "safe")


def test_set_find_move_stores_the_answers_with_the_event(built):
    out = board.set_find_move(
        {"puzzle_id": "mine:1:7:missed_chance", "prompt": "Finish it.", "caption": "Your game, move 4."}, "s1"
    )
    event = out["board"]
    assert event["kind"] == "find_move" and event["prompt"] == "Finish it." and event["answer_kind"] == "best"
    assert [a["uci"] for a in event["answers"]] == ["h5f7"] and out["answers"] == ["Qxf7#"]
    assert state.get_board_event(event["id"])["answers"] == event["answers"]
    with pytest.raises(board.Refused, match="prompt"):
        board.set_find_move({"puzzle_id": "mine:1:7:missed_chance", "caption": "x"}, "s1")
    with pytest.raises(board.Refused, match="game is over"):
        board.set_find_move({"puzzle_id": "mine:1:7:missed_chance", "moves": ["Qxf7#"], "prompt": "p",
                             "caption": "x"}, "s1")  # fmt: skip


def test_the_stream_sends_a_board_event_after_the_tool():
    event = {"id": "board_1", "kind": "position", "fen": world.FEN}
    tr = Translator()
    out = []
    for m in tool_call("t1", "show_position", {"board": event, "summary": "Put the position on the board"}):
        out += tr.feed(m)
    assert out == [
        ("tool_start", {"id": "t1", "name": "show_position", "label": "Setting up the board"}),
        ("tool_end", {"id": "t1", "ok": True, "summary": "Put the position on the board"}),
        ("board", event),
    ]
    failed = Translator()
    out = []
    for m in tool_call("t2", "show_line", {"error": "x", "summary": "x"}, is_error=True):
        out += failed.feed(m)
    assert [name for name, _ in out] == ["tool_start", "tool_end"]


# ---------- the chat endpoint ----------


def test_the_board_goes_to_the_coach_before_the_message(chat_client):
    FakeClient.script = [result()]
    body = {"message": "What if I take here?", "board": board_json(moves=moves(("e2e4", "me")), fen=world.AFTER_E4)}
    assert chat_client.post("/api/chat", json=body).status_code == 200
    prompt = FakeClient.instances[0].prompt
    assert prompt.startswith("[The Practice board") and prompt.endswith(f"]\n\nWhat if I take here?\n\n{chat.SHORT}")
    assert "1.e4 (the player)" in prompt


@pytest.mark.parametrize(
    "body",
    [
        {"message": "hi", "board": board_json(moves=moves(("e2e5", "me")))},
        {"message": "hi", "board": board_json(fen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNK w - - 0 1")},
        {"message": "", "board": board_json()},
        {"message": "", "board": board_json(answer={"event_id": "board_nope", "uci": "e2e4", "san": "e4"})},
        {"message": "hi", "board": board_json(mode="chess960")},
    ],
)
def test_the_chat_refuses_a_board_that_is_not_legal(chat_client, body):
    resp = chat_client.post("/api/chat", json=body)
    assert resp.status_code == 400 and resp.json()["error"]["code"] == "bad_request"
    assert not FakeClient.instances


def test_his_answer_is_graded_by_the_backend(chat_client):
    event = board.set_find_move(
        {"puzzle_id": "mine:1:7:missed_chance", "prompt": "Finish it.", "caption": "Move 4."}, None
    )["board"]
    for uci, verdict in (("d2d3", "That is not one of the accepted moves."), ("h5f7", "That is the answer.")):
        FakeClient.script = [*text_block_events("Right."), result()]
        played = board_json(mode="find_move", event_id=event["id"], start_fen=world.FEN, moves=moves((uci, "me")))
        after = chess.Board(world.FEN)
        after.push_uci(uci)
        played["fen"] = after.fen()
        played["answer"] = {"event_id": event["id"], "uci": uci, "san": ""}
        resp = chat_client.post("/api/chat", json={"message": "", "board": played})
        assert [e[0] for e in parse_stream(resp.text)] == ["session", "text_delta", "done"]
        prompt = FakeClient.instances[-1].prompt
        assert "The player answered your set_find_move" in prompt and verdict in prompt
        assert "Mode: the move you asked the player to find with set_find_move" in prompt
        assert "Accepted (best): Qxf7#" in prompt


def test_words_on_the_board_must_match_the_pieces():
    b = chess.Board("6k1/8/8/7q/6N1/7Q/8/6K1 w - - 0 1")
    event = {"orientation": "white", "caption": "Their queen on h5 is loose.", "prompt": None, "moves": []}
    board._check_words(event, [b])
    for wrong in ("Their queen on h3 was never safe.", "Your knight on f6 forks.", "Black's queen on h3."):
        with pytest.raises(board.Refused, match="The player is White"):
            board._check_words(event | {"moves": [{"note": wrong}]}, [b])
    after = b.copy()
    after.push_san("Nf6+")
    board._check_words(event | {"moves": [{"note": "Your knight on f6 forks."}]}, [b, after])

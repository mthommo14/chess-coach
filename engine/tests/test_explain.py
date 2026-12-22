"""Why a move is good or bad, with the real Stockfish, as the coach asks for it."""

import chess
import pytest

from chess_coach import db, state
from chess_coach.coach import board, engine, explain, tools
from chess_coach.coach.sse import Translator
from tests import world
from tests.chat_fakes import tool_call

# White's queen can take a pawn that a knight guards.
HANGS = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"


@pytest.fixture(autouse=True)
def fresh_memory():
    board.forget_all()
    yield
    board.forget_all()


@pytest.fixture(scope="module", autouse=True)
def stop_engine():
    yield
    engine.close()


def known(fen: str) -> str:
    board.remember("s1", [chess.Board(fen)])
    return fen


def test_a_bad_move_comes_with_what_it_loses(built):
    out = explain.explain_move({"fen": known(HANGS), "move": "Qxe5+"}, "s1", show=True)
    assert out["move"] == "3.Qxe5+" and out["played_by"] == "White" and out["label"] == "Blunder"
    assert out["win_chance_after"] < out["win_chance_before"] - 20
    assert out["step_by_step"][0]["does"] == "takes the pawn on e5, check"
    assert out["step_by_step"][1] == {"move": "3...Nxe5", "does": "takes the queen on e5"}
    assert out["over_the_line"].startswith("White loses")
    assert out["material_before"]["lead"] == "level in points"
    assert out["material_at_the_end"]["lead"].startswith("Black is ahead by")
    assert "queen" in out["material_before"]["White"] and "queen" not in out["material_at_the_end"]["White"]
    assert out["how_it_ends"].startswith("the line stops here with")
    assert out["best"]["move"] != out["move"]


def test_the_line_goes_on_the_board_five_moves_ahead(built):
    out = explain.explain_move({"fen": known(HANGS), "move": "h5e5"}, "s1", show=True)
    event = out["board"]
    assert event == state.get_board_event(event["id"])
    assert event["kind"] == "line" and event["fen"] == HANGS and len(event["moves"]) == 1 + 2 * explain.AHEAD
    assert event["moves"][1]["note"] == "Black takes the queen on e5."
    assert event["arrows"] == [{"from": "h5", "to": "e5", "tone": "bad"}]
    assert event["caption"].startswith("3.Qxe5+ is a blunder.")
    # The answer is for the coach to give or keep: nothing on the board names it.
    assert out["best"]["move"] not in event["caption"]
    b = chess.Board(HANGS)
    for m in event["moves"]:
        assert b.san(chess.Move.from_uci(m["uci"])) == m["san"]
        b.push_uci(m["uci"])
    assert board.is_known("s1", b)


@pytest.mark.parametrize("ahead, plies", [(1, 3), (99, 15)])
def test_how_far_to_look_is_the_players_choice(built, ahead, plies):
    out = explain.explain_move({"fen": known(HANGS), "move": "Qxe5+", "ahead": ahead}, "s1")
    assert len(out["step_by_step"]) == plies


def test_a_good_move_is_not_talked_down(built):
    out = explain.explain_move({"fen": known(world.FEN), "move": "Qxf7#"}, "s1", show=True)
    assert out["label"] == "Best" and out["best"] is None and out["win_chance_after"] == 100
    assert out["step_by_step"] == [{"move": "4.Qxf7#", "does": "takes the pawn on f7, checkmate"}]
    assert out["how_it_ends"] == "checkmate"
    assert out["board"]["arrows"][0]["tone"] == "good"


def test_every_mate_is_the_best_move(built):
    fen = known("6k1/5ppp/8/8/8/8/5PPP/3RR1K1 w - - 0 1")  # both rooks mate on the back rank
    for move in ("Rd8", "Re8"):
        out = explain.explain_move({"fen": fen, "move": move}, "s1")
        assert out["label"] == "Best" and out["best"] is None


def test_black_to_move_is_told_from_blacks_side(built):
    # 1.e4 e5 2.Qh5 Ke7: the king walks into Qxe5 mate.
    fen = known("rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2")
    out = explain.explain_move({"fen": fen, "move": "Ke7"}, "s1", show=True)
    assert out["played_by"] == "Black" and out["label"] == "Blunder" and out["win_chance_after"] == 0
    assert out["what_happens"] == "2...Ke7 3.Qxe5#" and out["eval_after"] == "White mates in 1"
    assert out["board"]["orientation"] == "black"
    assert out["board"]["moves"][-1]["note"] == "White takes the pawn on e5, checkmate."


def test_a_move_that_is_not_there_is_refused_and_not_guessed(built):
    spec = next(s for s in tools.specs("app") if s.name == "explain_move")
    out, ok = tools.call(spec, {"fen": known(HANGS), "move": "Nd5"}, "s1")
    assert not ok and "Nd5 is not legal" in out["error"] and "White is to move" in out["error"]
    out, ok = tools.call(spec, {"fen": "8/8/8/8/8/2k5/8/K6R w - - 0 1", "move": "Rh3+"}, "s1")
    assert not ok and "did not come from" in out["error"]


def test_only_the_app_gets_a_board(built):
    app, mcp = (next(s for s in tools.specs(w) if s.name == "explain_move") for w in ("app", "mcp"))
    args = {"fen": known(HANGS), "move": "Qxe5+", "ahead": 1}
    assert "board" in tools.call(app, args, "s1")[0]
    assert "board" not in tools.call(mcp, args, "s1")[0]
    assert len(tools.tool_names()) == len(set(tools.tool_names()))


def test_the_stream_sends_its_board_to_the_app():
    event = {"id": "board_1", "kind": "line", "fen": HANGS}
    tr = Translator()
    out = [e for m in tool_call("t1", "explain_move", {"board": event, "summary": "x"}) for e in tr.feed(m)]
    assert [name for name, _ in out] == ["tool_start", "tool_end", "board"]


def test_a_line_that_stops_before_the_mate_says_so():
    b = chess.Board("6k1/8/8/8/8/8/8/RR4K1 w - - 0 1")
    assert "the mate comes later" in explain._end(b, explain.MATE_CP - 3)
    assert "mate" not in explain._end(b, 900)


def test_the_board_stops_where_the_move_has_cost_what_it_costs(built):
    event = explain.explain_move({"fen": known(HANGS), "move": "Qxe5+"}, "s1", show=True)["board"]
    assert event["point"] == 2  # the queen is taken on the reply; the rest is there to step through


def test_the_coach_quotes_the_numbers_of_the_review(built):
    with db.connect() as con:
        cur = con.execute("SELECT * FROM moves ORDER BY ply LIMIT 1")
        row = dict(zip([c[0] for c in cur.description], cur.fetchone(), strict=True))
    out = explain.explain_move({"game_id": row["game_id"], "ply": row["ply"], "move": row["san"]}, "s1")
    assert out["win_chance_before"] == round(row["mover_win_before"])
    assert out["win_chance_after"] == round(row["mover_win_after"])
    assert out["label"] == row["cls"]


def test_a_note_is_written_to_the_player(built):
    with pytest.raises(tools.ToolError, match='as "you"'):
        tools.remember({"kind": "goal", "text": "Wants to reach 1300. Feels he loses good games."})


def test_a_position_the_player_pasted_is_theirs(built):
    """Over MCP the server never sees the message, so the first question about a pasted position was refused."""
    assert explain.explain_move({"fen": HANGS, "move": "Qxe5+"}, "s1")["label"] == "Blunder"
    board.forget_all()
    board.remember_typed("s1", f"White to move here: {HANGS}\nwhat about Qxe5?")
    assert board.is_known("s1", chess.Board(HANGS))

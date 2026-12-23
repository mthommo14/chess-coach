"""Stockfish's verdict on moves that no review has, with the real engine."""

import chess
import pytest

from chess_coach import play, state, verdict
from chess_coach.coach import engine

# White's queen can take a pawn that a knight guards.
HANGS = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"


@pytest.fixture(scope="module", autouse=True)
def stop_engine():
    yield
    engine.close()


@pytest.fixture
def practice(data_dir):
    """A practice game with these moves already played."""
    state.init()

    def made(fen: str, color: str, *sans: str) -> dict:
        b = chess.Board(fen)
        ucis = [b.push_san(s).uci() for s in sans]
        sim = state.add_simulation(fen, color, 3, None, None)
        assert state.save_simulation(sim["id"], ucis, None, expected=[])
        return play.compare(sim["id"])

    return made


def test_the_costliest_move_is_named_with_its_reason(practice):
    out = practice(HANGS, "white", "Nf3", "Nf6", "Qxe5+", "Nxe5", "Nxe5", "d6", "a3", "dxe5")
    worst = out["costliest"]
    assert out["color"] == "white"
    assert (worst["index"], worst["move"], worst["label"]) == (2, "4.Qxe5+", "Blunder")
    assert worst["comment"].startswith("Lets them win") and "Your win chance went from" in worst["comment"]
    assert worst["win_after"] < worst["win_before"] - 20
    assert [m["san"] for m in worst["line"][:2]] == ["Qxe5+", "Nxe5"]
    assert [m["does"] for m in worst["line"][:2]] == ["takes the pawn on e5, check", "takes the queen on e5"]
    b = chess.Board(worst["fen"])
    assert worst["best_line"][0]["uci"] != worst["uci"]
    for m in worst["line"]:
        assert b.san_and_push(chess.Move.from_uci(m["uci"])) == m["san"]


def test_the_moves_of_the_other_side_are_not_the_players(practice):
    assert practice(HANGS, "black", "Qxe5+", "Nxe5")["costliest"] is None
    # White gives the queen, Black does not take it: each side has a bad move, and each player hears of their own.
    assert practice(HANGS, "black", "Qxe5+", "Be7")["costliest"]["move"] == "3...Be7"
    assert practice(HANGS, "white", "Qxe5+", "Be7")["costliest"]["move"] == "3.Qxe5+"


def test_a_game_without_a_bad_move_says_so(practice):
    out = practice(chess.STARTING_FEN, "white", "e4", "e5", "Nf3", "Nc6")
    assert out["costliest"] is None and 45 < out["win_now"] < 60
    assert practice(chess.STARTING_FEN, "white")["costliest"] is None


def test_only_the_worst_suspects_are_searched_in_full(monkeypatch):
    searched = []

    def evaluate(b, depth, game_id):
        searched.append(depth)
        return (-300 if b.turn == chess.BLACK else 300), None, []  # every move of White's looks terrible

    monkeypatch.setattr(verdict, "evaluate", evaluate)
    b = chess.Board()
    for _ in range(10):
        for san in ("Nf3", "Nf6", "Ng1", "Ng8"):
            b.push_san(san)
    verdict.costliest(b, "white")
    assert searched.count(verdict.DEPTH) <= 2 * verdict.SUSPECTS + 2

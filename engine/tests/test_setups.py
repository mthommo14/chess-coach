"""Endgames that are set up to be played out: what they are called, and that they hold what they promise."""

import random

import chess
import chess.engine
import pytest

from chess_coach import path, queries
from chess_coach.coach import setups

ROOKS = "8/5pk1/6p1/8/1P6/5KP1/R7/1r6 w - - 0 1"


@pytest.fixture
def library(monkeypatch):
    """One rook endgame, whatever is asked for. `asked` is what was."""
    asked = []

    def search(themes, **more):
        asked.append((themes, more))
        return [{"fen": ROOKS, "orientation": "white"}], 1

    monkeypatch.setattr(queries, "search_library", search)
    monkeypatch.setattr(setups.training, "rating_band", lambda: (900, 1300))
    return asked


def test_a_rook_endgame_to_win(library, monkeypatch):
    monkeypatch.setattr(setups, "_holds", lambda board, goal: True)
    found = setups.find("rook")
    assert (found.title, found.fen, found.color, found.goal) == ("Win the rook endgame", ROOKS, "white", "win")
    assert library[0][0] == ["rookEndgame", "crushing"] and library[0][1]["rating_min"] == 900


def test_one_that_does_not_hold_is_never_given(library, monkeypatch):
    monkeypatch.setattr(setups, "_holds", lambda board, goal: False)
    with pytest.raises(setups.SetupError, match="no rook endgame to draw"):
        setups.find("rook", "draw")
    assert [more["rating_min"] for _, more in library] == [900, None]  # and then at any strength


@pytest.mark.parametrize("kind, goal", [("bishops", "win"), ("rook", "lose"), ("rook_mate", "draw")])
def test_what_there_is_not_is_said(kind, goal):
    with pytest.raises(setups.SetupError):
        setups.find(kind, goal)


def test_the_game_with_pawns_only_is_the_one_of_the_path():
    found = setups.find("pawn_game")
    of_the_path = path.step("pawn")["play"][0]
    assert (found.fen, found.color, found.goal) == (of_the_path["fen"], of_the_path["color"], of_the_path["until"])


@pytest.mark.parametrize("kind", setups.MATES)
def test_a_basic_mate_is_a_fair_start(kind, monkeypatch):
    monkeypatch.setattr(setups, "_holds", lambda board, goal: True)
    name, pieces = setups.MATES[kind]
    for seed in range(20):
        found = setups._mate(name, pieces, random.Random(seed))
        board = chess.Board(found.fen)
        assert board.is_valid() and board.turn == chess.WHITE and found.title == f"Mate with {name}"
        assert sorted(p.piece_type for p in board.piece_map().values() if p.color) == sorted((*pieces, chess.KING))
        assert not any(board.is_attacked_by(chess.BLACK, s) for s in board.piece_map() if board.color_at(s)
                       and board.piece_type_at(s) != chess.KING)  # fmt: skip


def test_two_bishops_stand_on_both_colours():
    same = chess.Board("7k/8/8/8/8/8/8/K1B1B3 w - - 0 1")
    squares = [chess.C1, chess.E1]
    assert not setups._fair(same, squares, (chess.BISHOP, chess.BISHOP))


def test_stockfish_has_the_last_word_on_a_position(monkeypatch):
    # By depth alone: in a second and a half a full computer may not get far enough to see that the rook wins.
    monkeypatch.setattr(setups, "LIMIT", chess.engine.Limit(depth=setups.LIMIT.depth))
    assert setups._holds(chess.Board("8/8/8/4k3/8/8/8/R3K3 w - - 0 1"), "win")
    assert not setups._holds(chess.Board("8/8/8/4k3/8/8/8/R3K3 w - - 0 1"), "draw")
    # Winning, but because a rook is taken at once: that is a puzzle, and not an endgame to play out.
    assert not setups._holds(chess.Board("4k3/8/8/3r4/8/8/3R4/3RK3 w - - 0 1"), "win")

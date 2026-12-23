"""A pawn near the last rank: how far it has to go, and when nothing can stop it."""

import chess
import pytest

from chess_coach import passed


@pytest.mark.parametrize(
    ("fen", "square", "left"),
    [
        ("r5k1/3p4/2bp1Bpp/p3p1N1/8/n2K4/5P1P/6R1 b - - 0 29", "h6", None),  # it is Black's
        ("r5k1/3p4/2bp1BpP/p3p1N1/8/n2K4/5P1P/6R1 b - - 0 29", "h6", 2),
        ("6k1/7P/8/8/8/8/8/6K1 b - - 0 1", "h7", None),  # the king takes it
        ("6k1/7P/6K1/8/8/8/8/8 b - - 0 1", "h7", 1),
        ("6k1/6p1/7P/8/8/8/8/6K1 w - - 0 1", "h6", None),  # a pawn beside its way
        ("6k1/8/8/7P/8/8/8/6K1 b - - 0 1", "h5", None),  # still far away
        ("6k1/8/8/8/8/p7/8/6K1 w - - 0 1", "a3", 2),
    ],
)
def test_how_far_a_passed_pawn_has_to_go(fen, square, left):
    assert passed.to_go(chess.Board(fen), chess.parse_square(square)) == left


@pytest.mark.parametrize(
    ("fen", "square", "sure"),
    [
        ("6k1/8/1P6/8/8/7p/7P/7K b - - 0 1", "b6", True),
        ("4k3/8/1P6/8/8/7p/7P/7K b - - 0 1", "b6", False),  # the king is near enough
        ("6k1/8/1P6/8/8/7p/r6P/7K b - - 0 1", "b6", False),  # the rook goes behind it, or gives check
        ("6k1/1P6/8/8/8/7p/7P/7K b - - 0 1", "b7", True),
        ("6k1/1P6/8/8/8/6bp/7P/7K b - - 0 1", "b7", False),  # the bishop takes the new queen
    ],
)
def test_only_what_the_rules_settle_cannot_be_stopped(fen, square, sure):
    assert passed.cannot_be_stopped(chess.Board(fen), chess.parse_square(square)) is sure

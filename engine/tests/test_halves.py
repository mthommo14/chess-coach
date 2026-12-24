"""Whose half of the board a square is in, in the words of an answer."""

import chess
import pytest

from chess_coach.coach.halves import Halves, put_right

# After 1.d4 Nc6 2.Bd2 Nxd4 3.Nh3 e6 4.Be3 Nb5 5.Nd2 Bd6: Black's knight stands on b5.
BOARD = chess.Board("r1bqk1nr/pppp1ppp/3bp3/1n6/8/4B2N/PPPNPPPP/R2QKB1R w KQkq - 4 6")
DEEP = chess.Board("r1bqk1nr/pppp1ppp/3bp3/8/8/n3B2N/PPPNPPPP/R2QKB1R w KQkq - 4 6")


def white(text: str) -> str:
    return put_right(text, chess.WHITE, BOARD)


def test_a_square_is_in_the_half_it_is_in():
    assert white("Their knight on b5 is deep in your half.") == "Their knight on b5 is in their half."
    assert white("The knight on b5, which sits in White's half,") == "The knight on b5, which sits in Black's half,"
    for right in ("Their knight on b5 is in their half.", "Their knight on b3 is stuck deep in your half."):
        assert white(right) == right
    assert put_right("The knight on b5 is in your half.", chess.BLACK, BOARD) == "The knight on b5 is in your half."


def test_a_piece_that_does_not_stand_there_is_not_said_to():
    said = "When an enemy piece is sitting deep in your half, ask what it can do next."
    assert white(said) == "When an enemy piece is sitting out in the open, ask what it can do next."
    assert put_right(said, chess.WHITE, DEEP) == said
    assert put_right(said, chess.WHITE, chess.Board()) == said  # a question about chess, with no game on the board


@pytest.mark.parametrize(
    "said",
    [
        "Put your knight deep in their half.",
        "An outpost is a square in their half that no pawn can attack.",
        "Your bishop on b2 looks at the weak squares in their half.",
        "Black has more room in the center.",
    ],
)
def test_what_can_be_about_any_square_is_left_alone(said):
    assert white(said) == said


def test_without_a_side_nobody_is_you():
    said = "The knight on b5 is in your half."
    assert put_right(said, None, BOARD) == said
    assert put_right("The knight on b5 is in White's half.", None, BOARD) == "The knight on b5 is in Black's half."


def test_only_letters_that_may_become_such_words_wait():
    halves = Halves(chess.WHITE, BOARD)
    assert halves.feed("The knight on b5 is") == "The knight on b5 is"
    assert halves.feed(" deep in") == " "
    assert halves.feed(" your ha") == ""
    assert halves.feed("lf.") == "in their half."
    assert halves.feed(" It is in d") == " It is in "
    assert halves.feed("anger, and that is it") == "danger, and that is it"
    assert halves.end() == ""
    letters = Halves(chess.WHITE, BOARD)
    said = "Their knight on b5 is deep in your half."
    assert "".join(map(letters.feed, said)) + letters.end() == "Their knight on b5 is in their half."

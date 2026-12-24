"""Every numbered line of an answer is played through while it is written (`coach/lines.py`)."""

import json

import chess
import pytest

from chess_coach.coach import lines
from chess_coach.coach.halves import Halves

FEN = "8/5kpp/4p3/r2b1pP1/5p2/3B2P1/5P1K/R7 w - - 0 38"
TOLD = json.dumps({"lines": [{"line": "38.Rxa5 fxg3+ 39.Kxg3 e5 40.Bxf5 g6 41.Bc2"}], "fen": FEN})


def read(answer: str, *told: str, size: int = 1) -> str:
    """The answer as the player gets it when it arrives `size` letters at a time."""
    reader = lines.Reader()
    for one in told:
        reader.learn(one)
    pieces = [answer[i : i + size] for i in range(0, len(answer), size)]
    return "".join([*map(reader.feed, pieces), reader.end()])


@pytest.mark.parametrize("size", [1, 3, 7, 500])
def test_a_line_that_can_be_played_is_not_touched(size):
    for answer in (
        "The key is 38.Rxa5 fxg3+ 39.Kxg3 e5 40.Bxf5 g6 41.Bc2. White has a rook more.",
        "**38.Rxa5** fxg3+\n39.Kxg3, and then 39...e5 40.Bxf5!? holds. At move 12.",
        "1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 is the Ruy Lopez, 1. d4 is not. You had 45% at 1200, and 3.5 points.",
        "1. Develop your knights.\n2. Castle.\n3. Look at every check.",
        "First 1.e4 c5 (1...e5 2.Nf3) 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 a6 6.Be2 e6 7.O-O",
    ):
        assert read(answer, TOLD, size=size) == answer


def test_whose_half_a_square_is_in_is_read_too():
    reader = lines.Reader()
    reader.halves = Halves(chess.WHITE, chess.Board(FEN))
    said = "The rook on a5 is deep in your half. After 1.e4 e5 the pawn on e5 is in their half"
    assert "".join(map(reader.feed, said)) + reader.end() == said.replace("deep in your half", "in their half", 1)


@pytest.mark.parametrize("size", [1, 4, 500])
def test_a_move_copied_wrongly_is_put_right_from_the_line_it_is_from(size):
    said = "38.Rxa5 fxg3+ 39.Kxg3 e5 40.Bxf5 g6 41.Bh8. It is over."
    assert read(said, TOLD, size=size) == "38.Rxa5 fxg3+ 39.Kxg3 e5 40.Bxf5 g6 41.Bc2. It is over."


@pytest.mark.parametrize("size", [1, 4, 500])
def test_a_line_that_breaks_ends_where_it_breaks(size):
    said = "It goes 38.Rxa5 fxg3+ 39.Kxg3 e5 40.Rxf5 g6 41.Bc2 Kg7. The rook decides."
    assert read(said, TOLD, size=size) == "It goes 38.Rxa5 fxg3+ 39.Kxg3 e5. The rook decides."
    assert read("**1.e4 e5 2.Ke3 Nf6** and so on", size=size) == "**1.e4 e5** and so on"


def test_a_line_from_a_place_nobody_told_of_is_left_alone():
    said = "38.Rxa5 fxg3+ 39.Kxg3 e5 40.Rxf5 g6"
    assert read(said) == said


def test_a_square_after_a_move_is_a_word():
    said = "After 1.e4 e5 2.Nf3 e5 falls."
    assert read(said) == said
    assert read("After 1.e4 e5 2.Nf3 e5.") == "After 1.e4 e5 2.Nf3."


@pytest.mark.parametrize("size", [1, 3, 500])
def test_a_square_after_a_move_stays_a_word_where_the_line_it_is_from_goes_on(size):
    """Black's pawn stands on d5, and the line the coach was given goes on with another pawn."""
    fen = "r1bqrnk1/ppp1bppp/5n2/3p2B1/3P4/2NBPN2/PPQ2PPP/R4RK1 b - - 0 10"
    told = json.dumps({"lines": [{"line": "10...Ng6 11.Rab1 c6 12.b4 Bd6"}], "fen": fen})
    for said in (
        "After 11.Rab1 d5 is still the pawn to watch.",
        "After 10...Ng6 11.Rab1 d5 is still the pawn to watch, and 11...c6 holds it.",
    ):
        assert read(said, told, size=size) == said
    assert read("It goes 10...Ng6 11.Rab1 d5 12.b4 Bd6 and so on.", told, size=size) == (
        "It goes 10...Ng6 11.Rab1 c6 12.b4 Bd6 and so on."
    )


@pytest.mark.parametrize("size", [1, 3, 500])
def test_a_piece_move_that_cannot_be_played_is_put_right_before_a_word_as_before_a_full_stop(size):
    """No bishop can go to b6 there. Only a bare square after a move can be a word of the sentence."""
    fen = "r1bqrnk1/ppp1bppp/5n2/3p2B1/3P4/2NBPN2/PPQ2PPP/R4RK1 b - - 0 10"
    told = json.dumps({"lines": [{"line": "10...Ng6 11.Rab1 c6 12.b4 Bd6"}], "fen": fen})
    right = "It goes 10...Ng6 11.Rab1 c6 12.b4 Bd6"
    said = "It goes 10...Ng6 11.Rab1 c6 12.b4 Bb6"
    assert read(f"{said} and Black is fine.", told, size=size) == f"{right} and Black is fine."
    assert read(f"{said}. Black is fine.", told, size=size) == f"{right}. Black is fine."


def test_a_line_can_go_on_from_one_in_the_same_answer():
    said = "After 1.d4 Nf6 2.c4 e6 3.Nf3 b5 White takes: 4.cxb5 a6 5.Nxe5 axb5."
    assert read(said) == "After 1.d4 Nf6 2.c4 e6 3.Nf3 b5 White takes: 4.cxb5 a6."


def test_nothing_waits_but_the_letters_that_may_still_be_a_move():
    reader = lines.Reader()
    assert reader.feed("The point is that ") == "The point is that "
    assert reader.feed("after 1.") == "after "
    assert reader.feed("e4") == ""
    assert reader.feed(" e") == "1.e4"
    assert reader.feed("5 ") == " e5"
    assert reader.feed("you are fine") == " you are fine"


def test_a_move_told_in_a_list_is_known_as_well():
    told = json.dumps({"fen": FEN, "what_follows": ["38.Rxa5: takes the rook", "38...fxg3+: a check"]})
    assert read("38.Rxa5 fxg3+ 39.Rh1", told) == "38.Rxa5 fxg3+"

"""What a move gave up, read off the board."""

import chess
import pytest

from chess_coach.coach import undid
from chess_coach.coach.facts import Voice


def at(moves: str) -> chess.Board:
    board = chess.Board()
    for san in moves.split():
        board.push_san(san)
    return board


def played(board: chess.Board, *sans: str) -> list[chess.Move]:
    board, out = board.copy(), []
    for san in sans:
        out.append(board.push_san(san))
    return out


CORNER = chess.Board("r5k1/5ppp/8/8/8/8/R4PPP/3R2K1 b - - 0 1")
FOOL = at("f3 e5")
GAMBIT = at("d4 d5 c4 dxc4 e3 b5 a4 c6 axb5")
SCHOLAR = at("e4 e5 Qh5 Nc6 Bc4")


@pytest.mark.parametrize(
    "board, sans, said",
    [
        (CORNER, ("Rxa2", "Rd8#"), "Until then your rook on a8 guarded d8."),
        (FOOL, ("g4", "Qh4#"), "From g2 your pawn could still have stepped in between, on g3."),
        (GAMBIT, ("cxb5", "Qf3"), "Until then your pawn on c6 blocked the line to your rook on a8."),
        (SCHOLAR, ("Nf6", "Qxf7#"), ""),  # it was mate before this move too
    ],
)
def test_what_the_piece_did_where_it_stood(board, sans, said):
    move, reply = played(board, *sans)
    assert undid.sentence(board, move, reply, Voice(board.turn)) == said


def test_a_piece_that_stood_in_the_way():
    board = chess.Board("3r2k1/5ppp/8/8/8/8/3N1PPP/3K4 w - - 0 1")
    after = chess.Board("3r2k1/5ppp/8/8/8/3B4/5PPP/3Q2K1 w - - 0 1")
    assert undid.sentence(board, *played(board, "Kc1", "Rxd2"), Voice(True)) == ""  # nothing is said of a king
    assert (
        undid.sentence(after, *played(after, "Bb5", "Rxd1+"), Voice(True))
        == "Until then your bishop on d3 was in the way."
    )


def test_a_line_that_the_reply_opens():
    board = at("e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 Bd3 cxd4 cxd4 Nxd4 Nxd4 Qxd4")
    line = [m.uci() for m in played(board, "Bb5+", "Kd8", "Qxd4")]
    assert undid.opens(board, line, Voice(False)) == "9.Bb5+ opens the line from their queen on d1 to your queen on d4."
    assert undid.opens(board, line[:1], Voice(False)) == ""

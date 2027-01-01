"""What a move is for: right about the board, and without the answer in a hint."""

import chess
import pytest

from chess_coach import openings
from chess_coach.coach import ideas


def last(pgn: str, you: chess.Color = chess.WHITE) -> ideas.Idea:
    return ideas.line(chess.STARTING_FEN, openings.parse_pgn_moves(pgn)[0], you)[-1]


@pytest.mark.parametrize(
    ("pgn", "says"),
    [
        ("1. e4", "Your pawn goes to e4, takes space in the middle and lets the bishop and "
         "queen out."),
        ("1. e4 e5 2. Nf3 Nc6 3. Bc4", "Your bishop comes out and looks at f7, beside their king."),
        ("1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O", "You castle: your king is safer, and your rook comes to the middle."),
        ("1. d4 Nf6 2. c4 e6 3. Nc3 d5 4. Bg5", "Your bishop comes out and pins their knight on f6: behind it stands "
         "the queen."),
        ("1. e4 e5 2. f4", "You offer your pawn on f4."),
        ("1. e4 c5 2. Nf3 d6", "Their pawn on d6 keeps an eye on e5."),
        ("1. e4 e5 2. Nf3 Nc6", "Their knight comes out and looks at d4 and e5."),
    ],
)  # fmt: skip
def test_a_quiet_opening_move_says_what_it_is_for(pgn, says):
    found = last(pgn)
    assert found.says == says


def test_a_piece_that_can_take_what_holds_it_is_not_called_pinned():
    """Their bishop on e7 stands before the queen, and can simply take the bishop that looks at it."""
    faced = last("1. d4 d5 2. Nf3 e6 3. h4 Be7 4. Nc3 c6 5. Bg5")
    assert "pins" not in faced.says and "g5" in faced.says
    held = last("1. e4 e5 2. Nf3 d6 3. Bc4 Nc6 4. O-O Bg4")  # a knight cannot take a bishop that way
    assert held.says == "Their bishop comes out and pins your knight on f3: behind it stands the queen."


def test_a_sacrifice_says_what_is_given_and_why_the_king_should_not_take():
    found = last("1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Nf6 5. Ng5 h6 6. Nxf7")
    assert found.says == "You give your knight for their pawn on f7. If their king takes, it can never castle."
    assert found.gives and found.concrete


def test_a_gambit_pawn_that_comes_back_is_said_to_be_back():
    scotch = "1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Bc4 Nf6 5. e5 d5 6. Bb5 Ne4 7. Nxd4"
    assert last(scotch).says == "You have your pawn back."
    assert last(scotch, chess.BLACK).says == "They have their pawn back."
    assert "back" not in last("1. e4 e5 2. Nf3 Nc6 3. Nxe5").says  # it was not short of one
    assert "pawn back" not in last("1. d4 d5 2. c4 dxc4 3. e3 b5 4. a4 c6 5. axb5 cxb5 6. Qf3 Nc6 7. Bxc4").says


def test_a_rook_has_an_open_file_only_while_there_are_pawns_of_its_own():
    assert "none of your pawns is in its way" in ideas.line("4k3/7p/8/8/8/8/P7/R3K3 w - - 0 1", ["a1d1"], True)[0].says
    assert "pawns" not in ideas.line("4k3/7p/8/8/8/8/8/R3K3 w - - 0 1", ["a1d1"], True)[0].says


def test_mate_is_said_before_what_it_costs():
    found = last("1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#")
    assert found.says.startswith("Checkmate") and not found.gives


def test_the_same_move_is_told_to_either_side():
    assert last("1. e4 e5 2. f4", chess.BLACK).says == "They offer their pawn on f4."


def test_a_hint_for_a_quiet_move_points_and_does_not_name():
    board = chess.Board()
    for san in ("e4", "e5", "Nf3", "Nc6"):
        board.push_san(san)
    assert ideas.hint(board, board.parse_san("Bc4")) == "One of your bishops is still at home. Bring it out."
    assert ideas.hint(chess.Board(), chess.Move.from_uci("e2e4")) == "Take space in the middle."


def test_a_move_with_something_to_find_has_no_quiet_hint():
    board = chess.Board()
    for san in ("e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6"):
        board.push_san(san)
    assert ideas.hint(board, board.parse_san("Qxf7#")) is None


def test_a_mate_that_takes_the_gambit_pawn_back_is_said_to_be_mate():
    assert last("1. e4 e5 2. f4 Bc5 3. fxe5 Qh4+ 4. Ke2 Qxe4#", chess.BLACK).says == "Checkmate. You win."
    assert last("1. e4 e5 2. f4 Bc5 3. fxe5 Qh4+ 4. Ke2 Qxe4#").says == "That is checkmate."

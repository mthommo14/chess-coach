"""What a capture wins when each side takes back as it likes (`exchange.py`)."""

import chess

from chess_coach import exchange


def test_a_pawn_taken_in_passing_is_a_pawn_won():
    free = chess.Board("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1")
    assert exchange.gain(free.copy(), chess.D6) == 1 and exchange.offered(free) == 1
    guarded = chess.Board("4k3/2p5/8/3pP3/8/8/8/4K3 w - d6 0 1")
    assert exchange.gain(guarded.copy(), chess.D6) == 0  # their other pawn takes back


def test_the_count_waits_for_a_pawn_that_can_be_taken_in_passing():
    before = chess.Board("4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1")
    assert exchange.settled(before, ["d7d5"]) == []
    assert [ply for ply, _ in exchange.settled(before, ["d7d5", "e5d6"])] == [2]
    assert exchange.swing(before, ["d7d5", "e5d6"], chess.WHITE).last == 1


def test_a_pawn_that_takes_on_the_last_rank_makes_a_queen():
    b = chess.Board("1n5k/P7/8/8/8/8/8/K7 w - - 0 1")
    assert exchange._capture(b, chess.B8) == chess.Move.from_uci("a7b8q")
    assert exchange.gain(b.copy(), chess.B8) == 3 + 8  # their knight, and a queen for a pawn
    held = chess.Board("1n2r2k/P7/8/8/8/8/8/K7 w - - 0 1")
    assert exchange.gain(held.copy(), chess.B8) == 3 - 1  # their rook takes the new queen: a knight for a pawn


def test_a_new_queen_each_is_an_even_trade():
    race = chess.Board("8/P6k/8/8/8/1n6/p1P5/7K w - - 0 1")
    assert exchange.won(race, ["a7a8q"], chess.WHITE) == "a new queen"
    assert exchange.won(race, ["c2b3", "a2a1q"], chess.BLACK) == "a new queen for a knight"
    assert exchange.won(race, ["a7a8q", "a2a1q", "h1g2", "h7g7", "c2b3"], chess.WHITE) == "a knight"


def test_what_could_be_taken_if_nothing_were_done():
    # White is to move and its pawn on d4 hangs. Protected by the other pawn, it does not.
    assert exchange.at_risk(chess.Board("4k3/8/3r4/8/3P4/8/8/4K3 w - - 0 1")) == 1
    assert exchange.at_risk(chess.Board("4k3/8/3r4/8/3P4/4P3/8/4K3 w - - 0 1")) == 0

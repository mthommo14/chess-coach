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


def test_what_is_taken_back_on_the_same_square_is_no_second_catch():
    """A rook takes a queen that a pawn guards: that wins four, and nothing else can be taken."""
    guarded = chess.Board("3r2k1/5ppp/8/3Q4/4P3/8/5PPP/3R2K1 b - - 0 1")
    assert exchange.plain_capture(guarded, 400, 2) == chess.Move.from_uci("d8d5")
    assert exchange.in_turn(guarded, chess.D5) == ["d8d5", "e4d5"]


def test_a_capture_that_leaves_as_much_to_be_taken_somewhere_else_is_not_plain():
    free = chess.Board("6k1/1b3ppp/8/q2R4/8/8/6PP/6K1 b - - 0 1")
    assert exchange.plain_capture(free, 900, 2) == chess.Move.from_uci("b7d5")
    free.set_piece_at(chess.B3, chess.Piece.from_symbol("N"))  # and now the queen on a5 can be taken
    assert exchange.plain_capture(free, 900, 2) is None


def test_a_capture_that_lets_a_pawn_become_a_queen_is_not_plain():
    b = chess.Board("6k1/1P3pp1/7p/p7/8/7P/1r2BPP1/6K1 b - - 0 1")
    assert exchange.plain_capture(b, 320, 2) is None  # the rook leaves the b-file, and b8=Q comes with check
    b.set_piece_at(chess.E5, chess.Piece.from_symbol("b"))  # now the new queen would only be taken
    assert exchange.plain_capture(b, 620, 2) == chess.Move.from_uci("b2e2")
    b.remove_piece_at(chess.E5)
    b.remove_piece_at(chess.B7)
    assert exchange.plain_capture(b, 420, 2) == chess.Move.from_uci("b2e2")


def test_a_trade_whose_end_lets_a_pawn_become_a_queen_is_not_plain():
    """Rxd5, exd5, Rxd5: only then has the last rook left the rank where the pawn on a7 would be taken."""
    b = chess.Board("3r2k1/P2r1ppp/8/3Q4/4P3/8/5PPP/6K1 b - - 0 1")
    assert exchange.in_turn(b, chess.D5) == ["d7d5", "e4d5", "d8d5"]
    assert exchange.plain_capture(b, 400, 2) is None
    b.remove_piece_at(chess.A7)
    assert exchange.plain_capture(b, 400, 2) == chess.Move.from_uci("d7d5")

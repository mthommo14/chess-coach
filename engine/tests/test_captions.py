import chess

from chess_coach import verdict
from chess_coach.captions import captions

FORK = "r1b1r1k1/ppq2ppp/2p5/4n3/3p4/1B4P1/PPP1NP1P/R2QR1K1 w - - 0 19"


def line(fen: str, *sans: str) -> list[str]:
    b = chess.Board(fen)
    return [b.push_san(san).uci() for san in sans]


def says(fen: str, you: chess.Color, *sans: str) -> list[str]:
    return [c["says"] for c in captions(fen, line(fen, *sans), you)]


def test_a_blunder_is_told_step_by_step_from_the_players_side():
    sans = ("Qxd4", "Nf3+", "Kg2", "Nxd4", "Nxd4", "Bd7")
    assert says(FORK, chess.WHITE, *sans) == [
        "Your queen takes their pawn on d4.",
        "One knight attacks your king and queen.",
        "You have to answer the check first.",
        "The knight takes your queen on d4.",
        "You get a knight for your queen.",
        "They have won a queen for a knight.",
    ]
    fork = captions(FORK, line(FORK, *sans), chess.WHITE)[1]
    assert sorted(fork["attacks"]) == ["d4", "g1"]


def test_the_same_line_from_the_other_side():
    assert says(FORK, chess.BLACK, "Qxd4", "Nf3+", "Kg2", "Nxd4") == [
        "The queen takes your pawn on d4.",
        "Your knight attacks their king and queen.",
        "They have to answer the check first.",
        "Your knight takes their queen on d4.",
    ]


def test_a_line_from_a_game_of_others_is_told_of_white_and_black():
    assert says(FORK, None, "Qxd4", "Nf3+", "Kg2", "Nxd4", "Nxd4", "Bd7") == [
        "The queen takes Black's pawn on d4.",
        "The knight attacks White's king and queen.",
        "White has to answer the check first.",
        "The knight takes White's queen on d4.",
        "White gets a knight for their queen.",
        "Black has won a queen for a knight.",
    ]


def test_mates_trades_and_promotions():
    assert says("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", chess.WHITE, "Ra8#") == ["Checkmate. You win."]
    assert says("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", chess.BLACK, "Ra8#") == ["That is checkmate."]
    start = chess.STARTING_FEN
    trade = ("e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Bxc6", "dxc6")
    assert says(start, chess.WHITE, *trade)[-2:] == ["Your bishop takes their knight on c6.", "They take back on c6."]
    assert says("8/P6k/8/8/8/8/8/K7 w - - 0 1", chess.WHITE, "a8=Q") == ["Your pawn becomes a queen."]


def test_every_move_has_a_sentence_and_none_is_long():
    """A whole game with both kinds of castling, an en passant capture and quiet moves."""
    opening = ["e4", "e6", "e5", "d5", "exd6", "Bxd6", "Nf3", "Nf6", "Be2", "O-O"]
    sans = [*opening, "d4", "b6", "Bf4", "Bb7", "Nc3", "Nbd7", "Qd2", "Qe7", "O-O-O", "Rad8"]
    for you in chess.COLORS:
        out = says(chess.STARTING_FEN, you, *sans)
        assert len(out) == len(sans) and all(text and text.endswith(".") and len(text) < 90 for text in out)
        assert out[4].endswith("pawn on d6.")


def test_two_knights_for_one_are_one_knight_and_not_an_error():
    """An even trade is left out one piece at a time. Leaving out both knights for the one stopped the review of the
    whole game from opening."""
    start = "r2qkb1r/pp1N1ppp/2p1b3/3n4/2B5/5Q2/PPPP1PPP/RNB2RK1 b kq - 0 8"
    line = ["b1c3", "f8c5", "c3d5", "c6d5", "c4b3"]
    led = "d8d7"  # the queen takes the knight, and the line is what follows that mistake
    told = captions(start, [led, *line], chess.BLACK)
    assert told[-1]["says"] == "You have won a knight."


def test_the_check_of_a_castling_is_the_rooks():
    """A king never gives check. The piece that does is another one when a side castles and in a discovered check."""
    fen = "2n5/p5pp/2B1k3/8/8/8/1r3PPP/R3K3 w Q - 0 1"
    assert says(fen, chess.WHITE, "Bd7+", "Kxd7", "O-O-O+")[-1] == "You castle, and your rook gives check."
    assert says(fen, chess.BLACK, "Bd7+", "Kxd7", "O-O-O+")[-1] == "They castle, and the rook gives check."
    assert says(fen, None, "Bd7+", "Kxd7", "O-O-O+")[-1] == "White castles, and the rook gives check."
    discovered = "4k3/8/8/8/8/8/4N3/4RK2 w - - 0 1"
    assert says(discovered, chess.WHITE, "Nc3+") == ["Your knight moves, and your rook gives check."]
    assert says(discovered, chess.BLACK, "Nc3+") == ["The knight moves, and the rook gives check."]
    assert says(discovered, chess.WHITE, "Nd4+") == ["Your knight moves, and your rook gives check."]


def test_a_pawn_that_becomes_a_knight_attacks_as_a_knight():
    fen = "8/p1q1Pkb1/1p3p2/8/1B6/8/PP6/1K4R1 w - - 0 1"
    told = captions(fen, line(fen, "Rxg7+", "Kxg7", "e8=N+"), chess.WHITE)[-1]
    assert told["says"] == "Your pawn becomes a knight and attacks their king and queen."
    assert sorted(told["attacks"]) == ["c7", "g7"]
    assert says(fen, chess.BLACK, "Rxg7+", "Kxg7", "e8=N+")[-1] == (
        "The pawn becomes a knight and attacks your king and queen."
    )
    takes = "3r4/1qP2k2/8/8/8/8/8/6K1 w - - 0 1"
    assert says(takes, chess.WHITE, "cxd8=N+") == [
        "Your pawn takes their rook, becomes a knight and attacks their king and queen."
    ]


def test_a_pawn_that_becomes_a_queen_with_check_says_so():
    assert says("7k/P7/8/8/8/8/8/K7 w - - 0 1", chess.WHITE, "a8=Q+") == ["Your pawn becomes a queen, with check."]


def test_a_new_queen_that_is_taken_was_a_pawn():
    fen = "4r1k1/5ppp/2rPN3/8/5q2/Q7/PP3PPP/4R1K1 w - - 0 1"
    sans = ("d7", "Rcxe6", "dxe8=Q+", "Rxe8")
    assert says(fen, chess.WHITE, *sans)[-1] == "The rook takes your new queen on e8."
    assert says(fen, chess.BLACK, *sans)[-1] == "Your rook takes their new queen on e8."


def test_a_trade_is_counted_from_where_it_began():
    """The bishop went for a knight, and the pawn that it takes back comes on top: it was not given for the pawn."""
    fen = "r2qk3/1p6/2n5/1B6/8/8/8/2Q1K3 w - - 0 1"
    assert says(fen, chess.WHITE, "Bxc6+", "bxc6", "Qxc6+")[-1] == (
        "You get a knight and a pawn for your bishop, with check."
    )
    assert says(fen, chess.BLACK, "Bxc6+", "bxc6", "Qxc6+")[-1] == (
        "They get a knight and a pawn for their bishop, with check."
    )
    assert says(fen, None, "Bxc6+", "bxc6", "Qxc6+")[-1] == (
        "White gets a knight and a pawn for their bishop, with check."
    )
    # The queens come off, and then a rook is won for nothing.
    fen = "r2qk3/8/8/8/8/8/3Q4/3RK3 w - - 0 1"
    assert says(fen, chess.WHITE, "Qxd8+", "Rxd8", "Rxd8+", "Kxd8")[1:] == [
        "They take back on d8.",
        "Your rook takes their rook on d8, with check.",
        "They take back on d8.",
    ]


def test_a_line_that_begins_in_the_middle_of_a_trade_counts_all_of_it():
    """Their bishop has just taken a knight. Taking it back wins nothing, whoever counts from after the first half."""
    before = "rnbqk1nr/pppp1ppp/4p3/8/1bPP4/P1N5/1P2PPPP/R1BQKBNR b KQkq - 0 3"
    after = "rnbqk1nr/pppp1ppp/4p3/8/2PP4/P1b5/1P2PPPP/R1BQKBNR w KQkq - 0 4"
    reply = line(after, "bxc3", "Nf6")
    assert captions(after, reply, chess.WHITE)[-1]["says"] == "You have won a bishop."
    told = verdict.told(after, reply, chess.WHITE, [(before, "b4c3")])
    assert [m["san"] for m in told] == ["bxc3", "Nf6"]
    assert told[-1]["says"] == "They play the knight to f6."


def test_a_mate_that_is_threatened_is_said_before_what_the_line_has_cost():
    """The knight was given for this: to say who has it, with the mate still to come, is to say that the trap failed."""
    trap = ("e4", "e5", "Nf3", "Nc6", "Bb5", "Nf6", "O-O", "Ng4", "h3", "h5", "hxg4", "hxg4", "Ne1", "Qh4")
    assert says(chess.STARTING_FEN, chess.BLACK, *trap)[-1] == "You threaten mate."
    assert says(chess.STARTING_FEN, chess.WHITE, *trap)[-1] == "They threaten mate."


def test_a_queen_is_not_counted_as_won_by_a_side_that_can_be_mated_at_once():
    fen = "4r1k1/5ppp/8/8/8/8/1q3PPP/1Q4K1 w - - 0 1"
    assert says(fen, chess.WHITE, "Qxb2", "h6", "h3")[-1] == "You have won a queen."
    assert says(fen, chess.WHITE, "Qxb2", "h6", "Qb7")[-1] == "You play your queen to b7."


def test_a_rook_that_castling_takes_away_is_not_called_protected():
    assert says("4k2r/8/8/8/8/8/1B6/4K3 b k - 0 1", chess.WHITE, "O-O") == ["They castle."]


def test_a_line_that_ends_with_a_new_piece_is_not_summed_up_without_it():
    """The count is of the pieces that are gone. With a new knight on the board that is half of the news."""
    assert says("7k/2P5/8/8/8/8/6r1/4K2B w - - 0 1", chess.WHITE, "Bxg2", "Kg7", "c8=N", "Kh6", "Kd2")[-1] == (
        "You play your king to d2."
    )


def test_a_line_is_not_summed_up_while_a_new_piece_makes_up_for_one_that_was_traded():
    """The queens or the knights were traded, and a pawn has become another: by the count none of them is missing."""
    queens = "3qk3/1P4pp/8/8/8/8/5PPP/3Q2K1 w - - 0 1", "Qxd8+", "Kxd8", "b8=Q+", "Ke7", "h3"
    knights = "4k3/2P2ppp/5n2/8/4N3/8/5PPP/6K1 w - - 0 1", "Nxf6+", "gxf6", "c8=N", "Kf8", "h3"
    for fen, *sans in (queens, knights):
        assert says(fen, chess.WHITE, *sans)[-1] == "You play your pawn to h3."
        assert says(fen, None, *sans)[-1] == "White plays the pawn to h3."

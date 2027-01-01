from datetime import UTC, datetime

import chess
import pytest

from chess_coach import classify
from chess_coach import events as ev


@pytest.mark.parametrize(
    ("prev_loss", "loss", "before", "after", "kind"),
    [
        (0.10, 0.05, 50, 45, "missed_chance"),  # thresholds are inclusive
        (0.09, 0.05, 50, 45, None),  # opponent's move not bad enough, and his loss below the error band
        (0.30, 0.04, 50, 46, None),  # he punished it well enough
        (None, 0.10, 50, 40, "error"),
        (0.0, 0.25, 60, 35, "error"),
        (0.20, 0.30, 70, 40, "missed_chance"),  # both: missed_chance wins
        (None, 0.40, 14.9, 1, None),  # already lost before the move
        (None, 0.12, 99, 85.1, None),  # still clearly winning after it
        (None, 0.12, 99, 85.0, "error"),  # 85 is not "over 85"
        (None, 0.12, 15.0, 3, "error"),  # 15 is not "under 15"
    ],
)
def test_event_kind(prev_loss, loss, before, after, kind):
    assert ev.event_kind(prev_loss, loss, before, after) == kind


@pytest.mark.parametrize(
    ("move_no", "non_pawn", "expected"),
    [(1, 62, "opening"), (10, 20, "opening"), (11, 26, "endgame"), (11, 27, "middlegame"), (30, 40, "middlegame")],
)
def test_phase(move_no, non_pawn, expected):
    assert ev.phase(move_no, non_pawn, False) == expected


def test_bands():
    assert [ev.clock_band(s) for s in (None, 59.9, 60, 180, 180.1)] == [
        "unknown", "under_1m", "1_to_3m", "1_to_3m", "over_3m",
    ]  # fmt: skip
    assert [ev.spent_band(s) for s in (None, 0.5, 3, 20, 20.1)] == ["unknown", "instant", "normal", "normal", "long"]
    assert [ev.standing(w) for w in (15, 39.9, 40, 59.9, 60, 84.9, 85)] == [
        "losing", "losing", "equal", "equal", "winning", "winning", "clearly_won",
    ]  # fmt: skip


def test_move_traits():
    # White: Qd1, Nf3, pawn e5 ... black pawn d6 can be taken, Bb5 gives check.
    board = chess.Board("rnbqkbnr/ppp2ppp/3p4/4P3/8/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 4")
    assert ev.move_traits(board, chess.Move.from_uci("e5d6")) == {"capture": True, "check": False, "quiet": False}
    assert ev.move_traits(board, chess.Move.from_uci("f1b5")) == {"capture": False, "check": True, "quiet": False}
    assert ev.move_traits(board, chess.Move.from_uci("b1c3")) == {"capture": False, "check": False, "quiet": True}
    promo = chess.Board("8/4P3/8/8/8/8/k7/4K3 w - - 0 1")
    assert ev.move_traits(promo, chess.Move.from_uci("e7e8q"))["quiet"] is False


def _hung(fen: str, mine: str, reply: str | None) -> bool:
    return ev.hung_moved_piece(
        chess.Board(fen), chess.Move.from_uci(mine), chess.Move.from_uci(reply) if reply else None
    )


def _balance(fen: str, mine: str, reply: str) -> int:
    return ev.exchange_balance(chess.Board(fen), chess.Move.from_uci(mine), chess.Move.from_uci(reply))


def test_piece_simply_taken_for_nothing_is_hung():
    # Nc3-d5 with nothing defending d5: the e6 pawn takes the knight.
    fen = "4k3/8/4p3/8/8/2N5/8/4K3 w - - 0 1"
    assert _hung(fen, "c3d5", "e6d5") is True
    assert _balance(fen, "c3d5", "e6d5") == -3
    assert _hung(fen, "c3d5", "e8d7") is False  # the best reply does not capture
    assert _hung(fen, "c3d5", None) is False


def test_pawn_trade_is_not_hung():
    # 2.d4 exd4 and the queen recaptures: a pawn for a pawn.
    fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"
    assert _hung(fen, "d2d4", "e5d4") is False
    assert _balance(fen, "d2d4", "e5d4") == 0


def test_even_trade_is_not_hung():
    # Rook takes rook and the king recaptures (the Rxg7+ Kxg7 case from the spot check).
    fen = "6k1/6r1/8/8/8/8/8/K5R1 w - - 0 1"
    assert _hung(fen, "g1g7", "g8g7") is False
    assert _balance(fen, "g1g7", "g8g7") == 0


def test_taking_a_defended_pawn_is_hung():
    # Nxe5 wins a pawn but the d6 pawn takes the knight: two points down.
    fen = "4k3/8/3p4/4p3/8/5N2/8/4K3 w - - 0 1"
    assert _hung(fen, "f3e5", "d6e5") is True
    assert _balance(fen, "f3e5", "d6e5") == -2


def test_winning_capture_retaken_is_not_hung():
    # Bxd8 wins the queen and the rook takes the bishop back: six points up.
    fen = "r2qk3/8/8/6B1/8/8/8/4K3 w - - 0 1"
    assert _hung(fen, "g5d8", "a8d8") is False
    assert _balance(fen, "g5d8", "a8d8") == 6


def test_exchange_continues_after_the_first_capture():
    # Rd2 walks into Bxd2; the king recaptures the bishop, but a rook for a bishop is still two points down.
    fen = "4k3/8/8/8/8/2P1b3/8/3RK3 w - - 0 1"
    assert _hung(fen, "d1d2", "e3d2") is True
    assert _balance(fen, "d1d2", "e3d2") == -2


def test_left_piece_hanging():
    # The queen leaves d1, so the knight on d4 is no longer defended and the black queen takes it.
    board = chess.Board("3qk3/8/8/8/3N4/8/8/3QK3 w - - 0 1")
    move = chess.Move.from_uci("d1c2")
    board.push(move)
    take = chess.Move.from_uci("d8d4")
    assert ev.left_piece_hanging(board, move, take) is True
    assert ev.hung_moved_piece(chess.Board("3qk3/8/8/8/3N4/8/8/3QK3 w - - 0 1"), move, take) is False
    # With the queen staying on the d-file the knight is defended by the queen and attacked by a queen: not hanging.
    board2 = chess.Board("3qk3/8/8/8/3N4/8/8/3QK3 w - - 0 1")
    move2 = chess.Move.from_uci("d1d2")
    board2.push(move2)
    assert ev.left_piece_hanging(board2, move2, take) is False


def test_left_piece_hanging_cheaper_attacker():
    # A defended rook attacked by a knight still counts: the knight is the cheaper piece.
    board = chess.Board("4k3/8/8/2n5/8/1R6/1R6/4K3 w - - 0 1")
    move = chess.Move.from_uci("e1d1")
    board.push(move)
    assert ev.left_piece_hanging(board, move, chess.Move.from_uci("c5b3")) is True


@pytest.mark.parametrize(
    ("name", "family"),
    [
        ("Sicilian Defense Dragon Variation", "Sicilian Defense"),
        ("Kings Pawn Opening 1...e5", "Kings Pawn Opening"),
        ("Kings Pawn Opening Kings Knight Variation", "Kings Pawn Opening"),
        ("Italian Game", "Italian Game"),
        ("Queens Gambit Declined", "Queens Gambit"),
        ("Queens Pawn Opening Accelerated London System", "Queens Pawn Opening"),
        ("Caro Kann Defense 2.Nf3 d5 3.exd5 cxd5", "Caro Kann Defense"),
        ("Something Odd", "Something Odd"),
        (None, None),
    ],
)
def test_opening_family(name, family):
    assert ev.opening_family(name) == family


def test_line_ucis():
    assert ev.line_ucis(chess.STARTING_FEN, "e4 e5 Nf3") == ["e2e4", "e7e5", "g1f3"]
    assert ev.line_ucis(chess.STARTING_FEN, "1. e4 e5 2. Nf3") == ["e2e4", "e7e5", "g1f3"]
    assert ev.line_ucis(chess.STARTING_FEN, "e4 Qxe8") == ["e2e4"]
    assert ev.line_ucis(chess.STARTING_FEN, None) == []


def test_line_ucis_reads_a_line_that_starts_with_black():
    """python-chess joins the number to Black's first move ("1...e5"), which used to empty the whole line."""
    board = chess.Board()
    board.push_san("e4")
    line = [chess.Move.from_uci(uci) for uci in ("e7e5", "g1f3", "b8c6")]
    assert board.variation_san(line) == "1...e5 2. Nf3 Nc6"
    assert ev.line_ucis(board.fen(), board.variation_san(line)) == ["e7e5", "g1f3", "b8c6"]


def test_theme_line():
    line = ["a", "b", "c", "d", "e"]
    assert ev.theme_line(line, mate=False) == ["a", "b", "c"]
    assert ev.theme_line(line, mate=True) == line


# A missed mate: Black blundered with ...Nf6 and the player (White) played Qf3 instead of Qxf7#.
BEFORE_PREV = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3"
BEFORE_MINE = "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4"
AFTER_MINE = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 5 4"
GAME = {"game_id": "g", "end_time": datetime(2026, 11, 2, tzinfo=UTC), "eco": "C20",
        "opening": "Kings Pawn Opening Wayward Queen Attack"}  # fmt: skip


def _row(**kw):
    base = {"game_id": "g", "mate_before": None, "clock_s": 300.0, "spent_s": 5.0, "non_pawn": 62, "best_line": None}
    return base | kw


def test_build_event_missed_mate():
    prev = _row(ply=6, move_no=3, color="b", mine=False, fen_before=BEFORE_PREV, uci="g8f6", san="Nf6",
                loss=0.6, best_uci="g7g6", best_line="g6")  # fmt: skip
    mine = _row(ply=7, move_no=4, color="w", mine=True, fen_before=BEFORE_MINE, uci="h5f3", san="Qf3",
                best_uci="h5f7", best_san="Qxf7#", best_line="Qxf7#", mate_before=1, loss=0.45, cls="Blunder",
                mover_win_before=84.0, mover_win_after=55.0, eval_before_cp=9999, eval_after_cp=30)  # fmt: skip
    nxt = _row(ply=8, move_no=4, color="b", mine=False, fen_before=AFTER_MINE, uci="f8c5", san="Bc5",
               best_uci="c6d4", best_line="Nd4 Qd3 d5")  # fmt: skip
    e = ev.build_event(GAME, prev, mine, nxt)
    assert e["kind"] == "missed_chance"
    assert e["event_id"] == "g:7"
    assert e["phase"] == "opening" and e["standing"] == "winning" and e["piece"] == "queen"
    assert e["played_quiet"] and not e["played_capture"] and not e["played_check"]
    assert e["best_is_mate"] and e["best_is_capture"] and e["best_is_check"] and not e["best_is_quiet"]
    assert "mateIn1" in e["missed_themes"] and "mate" in e["missed_themes"]
    assert not e["walked_into_mate"] and not e["hung_moved_piece"]
    assert e["opening_family"] == "Kings Pawn Opening"
    assert e["prev_uci"] == "g8f6" and e["prev_fen"] == BEFORE_PREV
    assert "kind_missed_chance" in e["features"] and "missed_mateIn1" in e["features"]
    assert e["features"] == sorted(e["features"])


def test_build_event_walked_into_mate():
    # Black (the player) plays ...g5?? and White mates with Qh5#.
    before = "rnbqkbnr/ppppp1pp/5p2/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq - 0 2"
    after = "rnbqkbnr/ppppp2p/5p2/6p1/3PP3/8/PPP2PPP/RNBQKBNR w KQkq g6 0 3"
    mine = _row(ply=4, move_no=2, color="b", mine=True, fen_before=before, uci="g7g5", san="g5",
                best_uci="b8c6", best_san="Nc6", best_line="Nc6", loss=0.6, cls="Blunder",
                mover_win_before=40.0, mover_win_after=0.0, eval_before_cp=100, eval_after_cp=9999)  # fmt: skip
    nxt = _row(ply=5, move_no=3, color="w", mine=False, fen_before=after, uci="d1h5", san="Qh5#",
               best_uci="d1h5", best_line="Qh5#", mate_before=1)  # fmt: skip
    e = ev.build_event(GAME, None, mine, nxt)
    assert e["kind"] == "error" and e["walked_into_mate"]
    assert "mateIn1" in e["allowed_themes"]
    assert e["missed_themes"] == []  # no previous move to use as the lead-in
    assert e["standing"] == "equal" and e["piece"] == "pawn"


def test_a_queen_given_away_with_the_last_move_is_filed_as_that():
    fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
    last = _row(ply=5, move_no=3, color="w", mine=True, fen_before=fen, uci="h5h7", san="Qxh7", best_uci="g1f3",
                best_san="Nf3", best_line="Nf3 Nf6 Qh4", loss=0.44, cls="Blunder", mover_win_before=48.0,
                mover_win_after=4.0, eval_before_cp=-20, eval_after_cp=-850)  # fmt: skip
    found = ev.build_event(GAME, None, last, None)
    assert found["hung_moved_piece"] and found["punish_line"] is None  # nobody has searched it
    assert classify.pattern(found, *classify.gains(found)) == "hung_moved_piece"


@pytest.mark.parametrize(("fen", "uci", "best", "lost", "kind"), [
    ("3r2k1/5ppp/8/8/4P3/8/3Q1PPP/3R2K1 w - - 0 1", "d2d5", "Qe2 Rxd1+ Qxd1", 4, "hung_moved_piece"),
    ("r2r2k1/4bppp/8/8/4P3/8/3Q1PPP/3R2K1 w - - 0 1", "d2d5", "Qe2 Rxd1+ Qxd1", 4, "hung_moved_piece"),
    ("r2r2k1/4bppp/8/3Q4/4P3/8/5PPP/3R2K1 w - - 0 1", "h2h3", "Qb3 Rxd1+ Qxd1", 4, "left_piece_hanging"),
    # Something else can be taken after it: the pawn on a2, the pawn on b7, the knight on b4.
    ("r2r2k1/4bppp/8/3Q4/4P3/8/P4PPP/3R2K1 w - - 0 1", "h2h3", "Qb3 Rxd1+ Qxd1", 4, "left_piece_hanging"),
    ("3r1rk1/1p3ppp/2p5/3Q4/8/8/1R3PPP/1R4K1 w - - 0 1", "h2h3", "Qb3 b5 h3", 9, "left_piece_hanging"),
    ("3r1rk1/5ppp/2p5/3Q4/1n6/8/1R3PPP/4R1K1 w - - 0 1", "h2h3", "Qb3 Nd5 h3", 9, "left_piece_hanging"),
    # The bishop takes back with check.
    ("1r2r3/2n2ppk/8/8/8/5B2/4QPPP/6K1 w - - 0 1", "e2e4", "Qd2 Ne6 h3", 4, "hung_moved_piece"),
])  # fmt: skip
def test_a_queen_left_to_be_taken_with_the_last_move_is_no_quiet_mistake(fen, uci, best, lost, kind):
    move = chess.Move.from_uci(uci)
    last = _row(ply=61, move_no=31, color="w", mine=True, fen_before=fen, uci=uci, san=chess.Board(fen).san(move),
                best_line=best, best_uci=ev.line_ucis(fen, best)[0], best_san=best.split()[0], loss=0.3, cls="Blunder",
                mover_win_before=50.0, mover_win_after=20.0, eval_before_cp=0, eval_after_cp=-400)  # fmt: skip
    found = ev.build_event(GAME, None, last, None)
    assert classify.gains(found) == (0, -lost)
    assert classify.pattern(found, *classify.gains(found)) == kind


def test_a_bishop_that_cannot_be_taken_without_letting_a_pawn_become_a_queen_was_not_left_hanging():
    fen = "6k1/1P3pp1/7p/p7/8/8/1r2BPPP/6K1 w - - 0 1"  # after h3 Rxe2 comes b8=Q+
    last = _row(ply=61, move_no=31, color="w", mine=True, fen_before=fen, uci="h2h3", san="h3", best_line="Bf3 a4 h3",
                best_uci="e2f3", best_san="Bf3", loss=0.26, cls="Blunder", mover_win_before=50.0, mover_win_after=24.0,
                eval_before_cp=0, eval_after_cp=-320)  # fmt: skip
    found = ev.build_event(GAME, None, last, None)
    assert not found["left_piece_hanging"] and classify.gains(found) == (0, 0)
    assert classify.pattern(found, *classify.gains(found)) == "quiet_mistake"


def test_compute_skips_non_events_and_needs_his_moves():
    import polars as pl

    from chess_coach.schemas import GAMES, MOVES

    game = {c: None for c in GAMES} | GAME
    prev = _row(ply=6, move_no=3, color="b", mine=False, fen_before=BEFORE_PREV, uci="g8f6", san="Nf6",
                loss=0.6, best_uci="g7g6", best_line="g6")  # fmt: skip
    mine = _row(ply=7, move_no=4, color="w", mine=True, fen_before=BEFORE_MINE, uci="h5f7", san="Qxf7#",
                best_uci="h5f7", best_san="Qxf7#", best_line="Qxf7#", mate_before=1, loss=0.0, cls="Best",
                mover_win_before=84.0, mover_win_after=100.0, eval_before_cp=9999, eval_after_cp=10000)  # fmt: skip
    moves = pl.DataFrame([{c: None for c in MOVES} | r for r in (prev, mine)], schema=MOVES)
    out = ev.compute(moves, pl.DataFrame([game], schema=GAMES))
    assert out.height == 0

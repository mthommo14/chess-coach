"""What the review says about each move: fixed rules, and nothing the stored lines do not show."""

import chess
import pytest

from chess_coach import brilliant, commentary, exchange, verdict, words
from chess_coach.stockfish import MATE_CP, win_pct


def row(
    fen: str,
    uci: str,
    before: int,
    after: int,
    best: str = "",
    ply: int = 21,
    mine: bool = True,
    cls: str | None = None,
) -> dict:
    """A stored move. Scores are the mover's, in centipawns; `best` is Stockfish's line in SAN."""
    board = chess.Board(fen)
    sign = 1 if board.turn else -1
    first = commentary.events.line_ucis(fen, best)
    win_before, win_after = win_pct(before), win_pct(after)
    loss = max(0.0, win_before - win_after) / 100
    label = cls or ("Best" if first[:1] == [uci] else "Excellent" if loss < 0.02 else "Good" if loss < 0.05
                    else "Inaccuracy" if loss < 0.10 else "Mistake" if loss < 0.20 else "Blunder")  # fmt: skip
    return {
        "fen_before": fen, "uci": uci, "san": board.san(chess.Move.from_uci(uci)), "ply": ply,
        "move_no": (ply + 1) // 2, "mine": mine, "cls": label, "loss": loss,
        "best_line": best, "best_uci": first[0] if first else None,
        "eval_before_cp": sign * before, "eval_after_cp": sign * after, "mover_win_before": win_before,
        "mover_win_after": win_after, "non_pawn": 40,
    }  # fmt: skip


def after(r: dict, best: str) -> dict:
    """The next move's row, which carries Stockfish's line after `r`."""
    board = chess.Board(r["fen_before"])
    board.push_uci(r["uci"])
    first = commentary.events.line_ucis(board.fen(), best)
    return row(board.fen(), first[0], 0, 0, best, r["ply"] + 1, not r["mine"])


def say(r: dict, prev: dict | None = None, nxt: dict | None = None) -> dict:
    rows = [x for x in (prev, r, nxt) if x]
    return commentary.comment(rows, 1 if prev else 0)


DEFENDED = "4k3/8/4p3/3p4/8/2N5/8/4K3 w - - 0 1"
HANGS = "4k3/8/8/3p4/8/2N5/8/4K3 w - - 0 1"  # Nxd5 wins a pawn; Ne4 loses the knight to the pawn


def test_a_capture_counts_only_when_nothing_takes_back():
    r = row(HANGS, "c3d5", 300, 300, "Nxd5 Kd7 Kd2")
    assert say(r, None, after(r, "Kd7 Kd2"))["comment"] == "Wins a pawn."
    board = chess.Board(HANGS)
    assert exchange.swing(board, ["c3d5"], chess.WHITE).last == 1  # nothing can take back
    assert exchange.swing(chess.Board(DEFENDED), ["c3d5"], chess.WHITE).ply == 0  # the line stops mid-trade


def test_a_bad_move_says_what_it_allows_and_stops_the_review():
    r = row(HANGS, "c3e4", 300, -300, "Nxd5 Kd7 Kd2")
    out = say(r, None, after(r, "dxe4 Kd2 Ke7"))
    assert out["comment"].startswith(
        "Lets them win a knight: the pawn on d5 guarded e4. Your win chance went from 75% to 25%."
    )
    assert out["stop"] and [m["san"] for m in out["best_line"]] == ["Nxd5", "Kd7", "Kd2"]
    assert [m["san"] for m in out["reply_line"]] == ["dxe4", "Kd2", "Ke7"]


def test_the_better_move_is_hinted_at_and_not_named():
    r = row(HANGS, "e1d2", 100, 0, "Kf2 Kd7")
    text = say(r, None, after(r, "Kd7 Kd3"))["comment"]
    assert text.startswith("There was a quiet move that was better.") and "Kf2" not in text


@pytest.mark.parametrize(("mine", "who"), [(True, "Your"), (False, "Their")])
def test_the_words_follow_the_side(mine, who):
    r = row(HANGS, "e1d2", MATE_CP - 3, 0, "Kf2 Kd7", mine=mine)
    assert say(r, None, after(r, "Kd7 Kd3"))["comment"].startswith(f"Misses mate in 3. {who} win chance")


def test_a_brilliant_move_says_what_can_be_taken():
    # 25...Qg3: the knight can take the rook on d8, and Black is still well ahead.
    fen = "2kr1r2/p1p2p2/1pNp4/7p/4Pp1q/2QP4/P5P1/5RK1 b - - 1 25"
    r = row(fen, "h4g3", 390, 375, "Qg5 d4 Rg8", ply=50)
    found = brilliant.describe(fen, "h4g3")
    out = say(r | {"brilliant": found}, None, after(r, "Rc1 Qe3+ Kf1"))
    assert out["mark"] == "brilliant" and out["stop"] and out["brilliant"] == found
    assert out["comment"] == "You leave the rook to be taken, and taking it does not help."
    # Giving something up is not enough: whether it is the best move and a sound one takes a search.
    assert say(r)["mark"] is say(r)["brilliant"] is None


def test_a_brilliant_move_that_mates_and_one_that_was_missed_say_so():
    # Edward Lasker against Thomas, London 1912: 11.Qxh7+ and mate.
    fen = "rn3rk1/pbppq1pp/1p2pb2/4N2Q/3PN3/3B4/PPP2PPP/R3K2R w KQ - 4 11"
    found = brilliant.describe(fen, "h5h7")
    r = row(fen, "h5h7", MATE_CP - 7, MATE_CP - 7, "Qxh7+ Kxh7 Nxf6+", ply=21) | {"brilliant": found}
    assert say(r, None, after(r, "Kxh7 Nxf6+ Kh6"))["comment"] == "You leave the queen to be taken, and it still works."
    near = r | {"eval_after_cp": MATE_CP - 3}
    assert say(near, None, after(r, "Kxh7"))["comment"] == "You leave the queen to be taken, and it is mate in 3."
    missed = row(fen, "e1g1", MATE_CP - 7, 50, "Qxh7+ Kxh7 Nxf6+", ply=21) | {"missed_brilliant": found}
    text = commentary.best_comment([missed], 0)
    assert text == "A brilliant move: you leave the queen to be taken, and it still works."


def test_checkmate_ends_it():
    r = row("6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1", "a1a8", MATE_CP - 1, MATE_CP, "Ra8#")
    assert say(r) | {"comment": "Checkmate.", "stop": True, "reply_line": []} == say(r)


def test_book_moves_are_named_until_the_game_leaves_it(monkeypatch):
    from chess_coach import openings

    ucis, sans = openings.parse_pgn_moves("1. e4 e5 2. Nc3")
    book = openings.Book([openings.Opening("C25", "Vienna Game", tuple(ucis), tuple(sans))])
    monkeypatch.setattr(openings, "book", lambda: book)
    assert commentary.book_names(["e2e4", "e7e5", "b1c3", "a7a6"]) == [None, None, "Vienna Game", None]


TRADE = "4k3/8/8/3p4/4n3/2N5/1P6/4K3 b - - 0 1"  # Black takes the knight on c3, and White can take back
AFTER_TRADE = "4k3/8/8/3p4/8/2n5/1P6/4K3 w - - 0 2"


def test_finishing_a_trade_is_not_winning_material():
    took = row(TRADE, "e4c3", 0, 0, "Nxc3 bxc3", mine=False)
    r = row(AFTER_TRADE, "b2c3", 0, 0, "bxc3 Kd7", ply=22)
    assert say(r, took, after(r, "Kd7 Kd2"))["comment"] == "Takes back."


@pytest.mark.parametrize(("fen", "uci", "score", "best", "said"), [
    # 1.Rxg7+ gives a rook for a bishop, and the new knight takes the queen.
    ("8/p1q1Pkb1/1p6/8/1B6/8/PK6/6R1 w - - 0 1", "g1g7", 600, "Rxg7+ Kxg7 e8=N+ Kf7 Nxc7 a5 Bd6", "Wins material."),
    # The king takes a pawn, and the other pawn becomes a queen.
    ("8/8/p7/6P1/Pk3K2/8/8/8 b - - 0 44", "b4a4", -629, "Kxa4 g6 a5 g7 Kb4 g8=Q a4",
     "The game is already lost here."),
])  # fmt: skip
def test_what_is_behind_at_first_and_ahead_later_is_no_even_trade(fen, uci, score, best, said):
    r = row(fen, uci, score, score, best)
    assert say(r, None, after(r, best.split(" ", 1)[1]))["comment"] == said


def test_a_capture_on_another_square_does_not_take_back():
    """5.Nxf7 Qxg2: the knight still stands on f7, and the queen took another pawn."""
    took = row("r1b1kbnr/pppp1ppp/8/4N1q1/2BnP3/8/PPPP1PPP/RNBQK2R w KQkq - 1 5", "e5f7", 0, -300, mine=False)
    r = row("r1b1kbnr/pppp1Npp/8/6q1/2BnP3/8/PPPP1PPP/RNBQK2R b KQkq - 0 5", "g5g2", 604, 604, "Qxg2 Nc3 Qxh1+", ply=10)
    told = say(r, took, after(r, "Nc3 Qxh1+ Bf1 Nf3+ Qxf3 Qxf3 Nxh8 d5"))["comment"]
    assert told == "Takes the pawn on g2, and comes out ahead."


def test_not_taking_back_is_named():
    took = row(TRADE, "e4c3", 0, 0, "Nxc3 bxc3", mine=False)
    r = row(AFTER_TRADE, "b2b4", 0, -400, "bxc3 Kd7", ply=22)
    text = say(r, took, after(r, "Nb5 Kd2"))["comment"]
    assert text.startswith("Your opponent took on c3, and you did not take back.")


def test_a_mate_the_move_allowed_is_not_called_unavoidable():
    fen = "6k1/8/8/P6P/8/6q1/r7/5K2 w - - 0 1"
    allowed = row(fen, "a5a6", -900, -(MATE_CP - 1), "", cls="Good")
    out = say(allowed, None, after(allowed, "Qf2#"))
    assert out["comment"] == "Allows mate in 1, starting with 1...Qf2#." and out["stop"]
    assert out["mark"] == "allowed_mate"
    already = row(fen, "a5a6", -(MATE_CP - 1), -(MATE_CP - 1), "", cls="Excellent")
    assert say(already, None, after(already, "Qf2#"))["comment"] == "Mate in 1 was already on the board."


def test_a_missed_mate_in_one_is_said_even_when_the_game_is_still_won():
    r = row("6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1", "a1a7", MATE_CP - 1, MATE_CP - 4, "Ra8#")
    out = say(r, None, after(r, "Kf8 Kd2"))
    assert out["comment"] == "Misses mate in 1." and out["stop"] and out["mark"] == "missed_mate"


def test_a_fork_is_called_a_fork():
    r = row("r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1", "d5c7", 500, 500, "Nc7+ Kd7 Nxa8 Kc6")
    assert say(r, None, after(r, "Kd7 Nxa8 Kc6 Kd2"))["comment"].startswith("Forks the king and the rook")


def test_the_last_move_says_how_the_game_ended():
    r = row(HANGS, "e1d2", 0, 0, "Kd2 Kd7")
    assert commentary.comments([r], "You ran out of time here.")[-1]["comment"].endswith("You ran out of time here.")


FORKS = "2kr1r2/ppp2p2/3p4/N6p/4Pp1q/2QP4/P5P1/5RK1 b - - 3 24"


def test_what_the_last_move_gives_away_is_named_though_no_move_came_after_it():
    """3.Qxh7 and White gives up: the rook takes the queen. Nothing is stored about the position after it."""
    fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
    out = commentary.comment([row(fen, "h5h7", -20, -850, "Nf3 Nf6 Qh4", ply=5)], 0, ending="You resigned here.")
    assert out["comment"].startswith("Lets them win a queen for a pawn: the rook on h8 guarded h7. Your win chance")
    assert [m["san"] for m in out["reply_line"]] == ["Rxh7"]


@pytest.mark.parametrize(("now", "why"), [
    (-50, "the score says that there is a catch in taking it"), (-MATE_CP + 3, "the mate is what matters"),
])  # fmt: skip
def test_the_last_move_gives_nothing_away_that_the_score_does_not_know_of(now, why):
    fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
    out = commentary.comment([row(fen, "h5h7", 300, now, "Nf3 Nf6 Qh4", ply=5)], 0)
    assert "queen" not in out["comment"] and out["reply_line"] == [], why


@pytest.mark.parametrize(("fen", "uci", "best", "said", "answer"), [
    # The pawn on e4 takes back, on the same square.
    ("r2r2k1/4bppp/8/8/4P3/8/3Q1PPP/3R2K1 w - - 0 1", "d2d5", "Qe2 Rxd1+ Qxd1",
     "Lets them win a queen for a rook: the rook on d8 guarded d5. ", ["Rxd5", "exd5"]),
    ("r2r2k1/4bppp/8/3Q4/4P3/8/5PPP/3R2K1 w - - 0 1", "h2h3", "Qb3 Rxd1+ Qxd1",
     "Lets them win a queen for a rook, starting with 1...Rxd5. ", ["Rxd5", "exd5"]),
    ("r5k1/4bppp/1nn5/8/4P3/5N2/3Q1PPP/3RR1K1 w - - 0 1", "d2d5", "Qe2 Rd8 h3",
     "Lets them win a queen for a knight: the knight on b6 guarded d5. ", ["Nxd5", "exd5"]),
    # The rook can take the pawn on a2 after that.
    ("r2r2k1/4bppp/8/3Q4/4P3/8/P4PPP/3R2K1 w - - 0 1", "h2h3", "Qb3 Rxd1+ Qxd1",
     "Lets them win a queen for a rook, starting with 1...Rxd5. ", ["Rxd5", "exd5"]),
    # The bishop takes back with check.
    ("1r2r3/2n2ppk/8/8/8/5B2/4QPPP/6K1 w - - 0 1", "e2e4", "Qd2 Ne6 h3",
     "Lets them win a queen for a rook: the rook on e8 guarded e4. ", ["Rxe4", "Bxe4+"]),
    # Nothing takes back on d5, and a pawn can be taken on b7.
    ("3r1rk1/1p3ppp/2p5/3Q4/8/8/1R3PPP/1R4K1 w - - 0 1", "h2h3", "Qb3 b5 h3",
     "Lets them take your queen on d5 for nothing with 1...cxd5. ", ["cxd5"]),
    # A knight can be taken on b4, so it is not for nothing.
    ("3r1rk1/5ppp/2p5/3Q4/1n6/8/1R3PPP/4R1K1 w - - 0 1", "h2h3", "Qb3 Nd5 h3",
     "Lets them take your queen on d5 with 1...cxd5. ", ["cxd5"]),
])  # fmt: skip
def test_a_queen_that_the_last_move_leaves_to_be_taken_is_named(fen, uci, best, said, answer):
    out = commentary.comment([row(fen, uci, 100, -300, best, ply=61)], 0)
    assert out["comment"].startswith(said)
    assert [m["san"] for m in out["reply_line"]] == answer


def test_a_knight_that_cannot_be_taken_without_being_mated_is_not_given_away():
    fen = "4r1k1/5ppp/5n2/8/8/8/5PPP/3Q2K1 b - - 0 20"  # after 20...Nd5 21.Qxd5 Re1 is mate
    out = commentary.comment([row(fen, "f6d5", 0, -250, "h6 Qd2", ply=40)], 0)
    assert "knight" not in out["comment"] and out["reply_line"] == []


def test_a_bishop_that_cannot_be_taken_without_letting_a_pawn_become_a_queen_is_not_given_away():
    fen = "6k1/1P3pp1/7p/p7/8/8/1r2BPPP/6K1 w - - 0 1"  # after h3 Rxe2 comes b8=Q+
    out = commentary.comment([row(fen, "h2h3", 0, -320, "Bf3 a4 h3", ply=61)], 0)
    assert "Lets them" not in out["comment"] and "Rxe2" not in out["comment"] and out["reply_line"] == []


def test_a_quiet_mistake_is_explained_by_the_reply_it_allows():
    slip = row(FORKS, "b7b6", 580, 340, "Qg5 d4", mine=True)
    nxt = after(slip, "Nc6 Qg5 d4 Rg8")
    out = commentary.comments([slip, nxt])
    assert out[0]["comment"].startswith("Allows 25.Nc6, which attacks the rook on d8 and the pawn on a7.")
    assert out[1]["comment"] == "The right answer to your mistake: it attacks the rook on d8 and the pawn on a7."
    assert out[1]["stop"]  # the review stops at the move that shows the mistake


def test_what_the_reply_takes_is_said_before_what_it_attacks():
    """A rook attacks the queen, and the player moves a rook. Stockfish's choice loses as much, so nothing is said to be
    lost by it."""
    fen = "6k1/2N5/2nq1pp1/Pp1p1n2/1P1P3p/2P2p1P/3QrPP1/1K2R3 w - - 1 33"
    r = row(fen, "e1c1", -505, -1200, "Rxe2 fxe2 Qxe2 Qxc7 Qxb5 Nfe7 a6 Qa7", ply=65)
    text = say(r, None, after(r, "Rxd2 Ne8 Qe7 Nxf6+ Kf7 Nxd5 Qe4+"))["comment"]
    assert text.startswith("Does nothing about 33...Rxd2, which takes the queen on d2 and attacks the pawn on f2.")
    # Once the rook has taken on d5, taking it is a new move, though the bishop could go there before.
    r = row("r2r2k1/5ppp/8/3R4/8/1B6/5PPP/6K1 b - - 0 1", "d8d5", 0, -120, "Rdb8 Bc4", cls="Mistake")
    text = say(r, None, after(r, "Bxd5 Rb8 Kf1"))["comment"]
    assert text.startswith("Allows 2.Bxd5, which takes the rook on d5 and attacks the rook on a8.")


def test_a_threat_counts_only_when_it_is_new_and_the_piece_is_safe():
    board = chess.Board(FORKS)
    board.push_uci("b7b6")
    knight = chess.Move.from_uci("a5c6")
    assert [chess.square_name(s) for s in exchange.threats(board, knight)] == ["d8", "a7"]
    board.pop()
    assert exchange.threats(exchange._other_to_move(board), knight) == []  # the b7 pawn would take it


def test_a_piece_brought_to_safety():
    board = chess.Board("4k3/8/8/3p4/4N3/8/8/4K3 w - - 0 1")
    assert exchange.saves(board, chess.Move.from_uci("e4g3")) == chess.E4
    assert exchange.saves(board, chess.Move.from_uci("e1d1")) is None


@pytest.mark.parametrize("fen, takes", [
    ("4k3/8/8/3p4/4N3/8/8/4K3 w - - 0 1", ["d5e4"]),
    ("4k3/8/8/3p4/4N3/3P4/8/4K3 w - - 0 1", ["d5e4"]),  # guarded, and still a knight for a pawn
    ("4k3/4r3/8/8/4N3/3P4/8/4K3 w - - 0 1", []),  # a rook for a guarded knight is no danger
    ("3qk3/8/8/3p4/R3N3/8/8/3QK3 w - - 0 1", ["d5e4"]),  # the rook and the queen are not attacked for nothing
    ("8/8/8/k2p3R/4N3/8/8/4K3 w - - 0 1", []),  # the pawn is pinned to its king
    ("4k3/8/8/3p4/4N3/8/4r3/4K3 w - - 0 1", []),  # in check: that comes first
])  # fmt: skip
def test_the_pieces_that_could_be_taken_next(fen, takes):
    assert [m.uci() for m in exchange.in_danger(chess.Board(fen))] == takes


def test_a_mate_threat_is_only_named_when_the_move_makes_it():
    board = chess.Board("6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1")
    assert not exchange.threatens_mate(board, chess.Move.from_uci("h2h3"))  # Rd8 was mate already
    board = chess.Board("6k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1")
    assert not exchange.threatens_mate(board, chess.Move.from_uci("h7h6"))
    quiet = chess.Board("6k1/5ppp/8/8/8/7R/5PPP/6K1 w - - 0 1")
    assert exchange.threatens_mate(quiet, chess.Move.from_uci("h3d3"))


def test_the_best_move_is_not_told_of_a_faster_mate():
    fen = "7k/8/5K2/8/8/8/8/6Q1 w - - 0 1"
    r = row(fen, "f6f7", MATE_CP - 2, MATE_CP - 2, "Kf7 Kh7 Qg7#")
    assert say(r)["comment"] == "You have mate in 2."


def test_a_pawn_that_only_comes_back_is_not_won():
    # Black has just taken a pawn on d4. Taking back is a trade, so missing it is not "a way to win a pawn".
    fen = "4k3/8/8/4p3/3P4/2P5/8/4K3 b - - 0 1"
    took = row(fen, "e5d4", 0, 0, "exd4 cxd4", mine=False)
    r = row(took_board(took), "e1d2", 0, -300, "cxd4 Kd7", ply=22)
    text = say(r, took, after(r, "dxc3+ Kxc3"))["comment"]
    assert "Misses a way to win" not in text and text.startswith("Your opponent took on d4")


def took_board(r: dict) -> str:
    board = chess.Board(r["fen_before"])
    board.push_uci(r["uci"])
    return board.fen()


@pytest.mark.parametrize(
    ("start", "end", "said"),
    [
        ("3qk3/8/8/8/8/8/8/3QK3", "3qk3/8/8/8/8/8/8/4K3", "a queen"),
        ("3rk3/8/8/8/8/8/8/3BK3", "3rk3/8/8/8/8/8/8/3BK3", "material"),
        ("3bk3/8/8/8/8/8/P7/R3K3", "4k3/8/8/8/8/8/8/4K3", "a rook and a pawn for a bishop"),
        ("4k3/8/8/8/8/8/PP6/4K3", "4k3/8/8/8/8/8/8/4K3", "two pawns"),
        ("1n1qk3/8/8/8/8/8/P7/R2QK3", "4k3/8/8/8/8/8/8/3QK3", "material"),
    ],
)
def test_what_was_won_is_said_in_pieces(start, end, said):
    assert exchange.haul(chess.Board(f"{start} w - - 0 1"), chess.Board(f"{end} w - - 0 1"), chess.BLACK) == said


def test_a_wrong_answer_that_misses_a_mate_hears_of_the_mate_first():
    """A mate in one was missed by taking a bishop, and the words were "Does nothing about 16.Bc4"."""
    fen = "r4Bk1/ppp2ppp/4b3/q7/5Qn1/8/PPP2PPP/2K1RB1R b - - 0 15"
    r = row(fen, "a8f8", 9999, -100, "Qxe1#")
    assert commentary.runs_into([r, after(r, "Bc4 Bxc4")], 0) == (
        "That takes a bishop. There was checkmate.", 2, "That takes a bishop. There was checkmate."
    )  # fmt: skip
    worse = row("6k1/5ppp/8/8/8/8/1Q3PPP/R5K1 w - - 0 1", "b2g7", 9999, -300, "Ra8#")
    said, plies, why = commentary.runs_into([worse, after(worse, "Kxg7 h3 h6")], 0)
    assert said.startswith("That takes a pawn. There was checkmate. Lets them win a queen for a pawn") and plies == 2
    assert said == f"{why} Your win chance would be 25%."
    mates = row(fen, "a5e1", 9999, 10000, "Qxe1#")
    assert commentary.runs_into([mates], 0)[0] == "Checkmate."
    walks_in = row("r5k1/5ppp/8/8/8/8/1R3PPP/6K1 w - - 0 1", "b2b7", 0, -9999, "h3")
    for numbers, said in ((False, "Allows mate in 1."), (True, "Allows mate in 1. Your win chance would be 0%.")):
        assert commentary.runs_into([walks_in, after(walks_in, "Ra1#")], 0, numbers=numbers)[0] == said
    assert words.ideas(["hangingPiece", "mate", "mateIn1", "oneMove"]) is None
    assert words.ideas(["hangingPiece", "mate", "backRankMate"]) == "a back-rank mate"


TAKES_AND_MAKES_A_QUEEN = "rn4k1/1P3ppp/8/8/8/3q4/3r1PPP/4R1K1 w - - 0 2"


def test_a_pawn_that_becomes_a_queen_has_not_taken_one():
    """Taking a rook with it was "takes a queen and a rook for a pawn", with Black's queen still on the board."""
    r = row(TAKES_AND_MAKES_A_QUEEN, "b7a8q", 9999, -500, "Re8#")
    said = commentary.runs_into([r, after(r, "h6 h3 Rd1")], 0).comment
    assert said.startswith("That takes a rook. There was checkmate.")
    best = row(TAKES_AND_MAKES_A_QUEEN, "b7a8q", 500, 500, "bxa8=Q h6 h3")
    assert say(best, None, after(best, "h6 h3 Kh7"))["comment"] == "Wins a rook and a new queen."


@pytest.mark.parametrize(("fen", "uci", "line", "said"), [
    # Nothing is set up: the pawn is a queen, and there is no other that could become one.
    ("8/1P3pkp/6p1/8/8/2r5/2p3PP/2R3K1 w - - 0 2", "b7b8q", "b8=Q Kh6 Qf4+ Kg7 Kf2 g5", "The pawn becomes a queen."),
    # She is taken at once, and takes a rook with her.
    ("8/8/7p/7P/8/8/3pk3/1K5R b - - 0 53", "d2d1q", "d1=Q+ Rxd1 Kxd1 Ka2 Kd2 Kb3",
     "The pawn becomes a queen, which wins a rook for a pawn."),
])  # fmt: skip
def test_a_promotion_is_told_as_one(fen, uci, line, said):
    led = row("8/1P3p1p/5kp1/8/8/2r5/2p3PP/2R3K1 b - - 0 1", "f6g7", 0, 0, mine=False)
    r = row(fen, uci, 900, 900, line)
    assert say(r, led, after(r, line.split(" ", 1)[1]))["comment"] == said


def test_a_move_that_is_the_tactic_does_not_set_it_up():
    board = chess.Board("1k6/4r3/8/4N3/8/8/8/4R1K1 b - - 0 1")
    led = row(board.fen(), "e7e8", 0, -500, mine=False)
    board.push_uci("e7e8")
    r = row(board.fen(), "e5d7", 500, 500, "Nd7+ Kc7 Rxe8 Kxd7 Re3", ply=22)
    said = say(r, led, after(r, "Kc7 Rxe8 Kxd7 Re3"))["comment"]
    assert said == "Wins a rook for a knight with a discovered attack."


def test_a_pawn_of_theirs_that_gets_through_is_a_new_queen_and_not_one_they_won():
    """The player had no queen, and heard that a move lets them win a queen."""
    r = row("8/8/8/8/1p6/1k6/8/7K w - - 0 1", "h1g1", 0, -900, "Kg2 Kc2")
    line = [r, after(r, "Kc2 Kf1 b3 Ke1 b2 Ke2 b1=Q Ke3")]
    told = "Lets them win a new queen, starting with 1...Kc2."
    assert commentary.runs_into(line, 0).comment.startswith(told)
    assert commentary.comment(line, 0)["comment"].startswith(told)
    taking = row("8/8/8/8/1p6/8/1kP5/7K w - - 0 1", "h1g1", 0, -900, "Kg2")
    said = commentary.comment([taking, after(taking, "Kxc2 Kf1 b3 Ke1 b2 Ke2 b1=Q Ke3")], 0)["comment"]
    assert said.startswith("Lets them win a pawn and a new queen, starting with 1...Kxc2.")


def test_the_best_move_says_what_it_would_have_done():
    r = row(HANGS, "c3e4", 300, -300, "Nxd5 Kd7 Kd2")
    assert commentary.best_comment([r, after(r, "dxe4 Kd2 Ke7")], 0) == "Wins a pawn."
    quiet = row(HANGS, "e1d2", 100, 0, "Kf2 Kd7")
    assert commentary.best_comment([quiet, after(quiet, "Kd7 Kd3")], 0) is None  # nothing particular to say
    played = row(HANGS, "c3d5", 300, 300, "Nxd5 Kd7 Kd2")
    assert commentary.best_comment([played], 0) is None


ATTACKS_A_KNIGHT = "r1b1kb1r/ppB2p1p/4pp2/2n5/q7/2P3P1/PP2QPBP/R3K1NR w KQkq - 0 14"


@pytest.mark.parametrize(("before", "missed", "better"), [
    # The line ends with a rook in hand, and Stockfish has White half a pawn better: Black gets it back, or as much.
    (51, "There was a move that attacked the knight on c5.", "Attacks the knight on c5."),
    # Where the score agrees that a rook is won, it is said, and the line is shown up to there.
    (420, "Misses a way to win a rook.", "Wins a rook."),
])  # fmt: skip
def test_a_win_the_score_does_not_bear_out_is_not_said_to_be_missed(before, missed, better):
    """14.Qf3 was told that it misses a way to win a rook, and 14.b4 only attacks a knight."""
    r = row(ATTACKS_A_KNIGHT, "e2f3", before, -141, "b4 Qd7 Ba5 Nd3+ Kf1 b6 Bxa8 Ba6")
    rows = [r, after(r, "Qc4 Ne2 Bd7 Nd4 Rc8")]
    said = commentary.comment(rows, 0)
    assert said["comment"].startswith(missed) and len(said["best_line"]) == (8 if before > 300 else 5)
    assert commentary.best_comment(rows, 0) == better


@pytest.mark.parametrize(("fen", "lead", "uci", "best", "said"), [
    # The rook on h4 stands free. The pin is on the other side of the board, and was there all along.
    ("4k2r/ppp2pp1/2n5/1B6/3P4/6B1/PPP2PPP/4K3 b k - 0 1", "h8h4", "e1d2", "Bxh4 a6 Bxc6+ bxc6",
     "Misses a way to win a rook."),
    # Here the pin is the reason: the pawn on e6 looks at the knight and may not take it back.
    ("4k3/p7/4p3/3b4/8/2N5/8/4R1K1 b - - 0 1", "a7a5", "g1f2", "Nxd5 Kd7 Nc3",
     "Misses a way to win a bishop with a pin."),
    # Castling checks with the rook while the king attacks the one on b2. Nothing was in the way of either.
    ("4k3/p5pp/8/8/8/8/1r3PPP/R3K3 b Q - 0 1", "e8d8", "a1a3", "O-O-O+ Kc7 Kxb2 Kc6", "Misses a way to win a rook. "),
    # A fork: the king goes, and the knight takes the rook.
    ("r3k3/8/p7/3N4/8/8/8/6K1 b - - 0 1", "a6a5", "g1f1", "Nc7+ Kd7 Nxa8 a4",
     "Misses a way to win a rook with a fork."),
])  # fmt: skip
def test_a_tactic_is_named_only_where_it_wins_something(fen, lead, uci, best, said):
    board = chess.Board(fen)
    led = row(fen, lead, 0, -400, mine=False)
    board.push_uci(lead)
    r = row(board.fen(), uci, 500, 0, best, ply=22)
    board.push_uci(uci)
    assert say(r, led, after(r, board.san(next(iter(board.legal_moves)))))["comment"].startswith(said)


@pytest.mark.parametrize("cp", [0, 480])
def test_what_they_let_go_and_what_was_missed_are_held_to_the_same_score(cp):
    """By the line 19.Qc3 lets Black win a rook and a bishop for a knight, and by the score the game is level."""
    fen = "r1q1r1k1/1ppbbpp1/2n2n1p/p2Np3/B1P1P3/5N1P/PPQ2PP1/R1B1R1K1 w - - 0 19"
    slip = row(fen, "c2c3", 92, -cp, "Bxc6 bxc6 Nxe7+", mine=False)
    line = "Bb4 Nxf6+ gxf6 Qe3 Bxe1 Bxc6 Bxc6 Nh4"
    miss = row(after(slip, line)["fen_before"], "c6b4", cp, -59, line, ply=22)
    told = commentary.comments([slip, miss, after(miss, "Bxd7 Nxd7 Nxe7+")])
    said = [told[0]["comment"], told[1]["comment"], told[1]["best_comment"]]
    haul = "a rook and a bishop for a knight"
    assert [haul in (words or "") for words in said] == [cp > 200] * 3


def test_a_better_capture_that_the_score_does_not_bear_out_is_not_said_to_win_a_piece():
    fen = "4k3/8/8/3b4/8/2N5/8/4K3 w - - 0 1"
    for cp, said in ((400, "Wins a bishop."), (50, None)):
        r = row(fen, "e1e2", cp, cp - 100, "Nxd5 Kd7 Ke2")
        assert commentary.best_comment([r, after(r, "Bc6 Ke3")], 0) == said


def test_a_loss_that_the_score_does_not_bear_out_is_said_only_where_the_move_cost_as_much():
    """After 30...Rh5 a rook goes and Black is still well ahead, so the score alone does not show it."""
    fen, line = "4rk2/pp3pp1/1n1b3P/3r4/6P1/PN2P3/K4P2/7R b - - 0 30", "hxg7+ Kxg7 Rxh5 f6 Ra5 a6 g5 Kg6"
    for before, told in ((858, True), (500, False)):
        r = row(fen, "d5h5", before, 428, "gxh6 Rxh6 Be5", cls="Mistake")
        said = say(r, None, after(r, line))["comment"]
        assert said.startswith("Lets them win a rook, starting with 31.hxg7+.") == told


@pytest.mark.parametrize(
    "fen, uci, reply, said",
    [
        # The knight stood between the bishop and the rook.
        ("7r/8/3k1n2/8/8/8/1B6/6K1 b - - 0 1", "f6e4", "Bxh8 Kd5", "Lets them take your rook on h8 for nothing with "
         "2.Bxh8: the knight on f6 was in its way."),
        ("6k1/8/2n5/4N3/8/5N2/6P1/6K1 w - - 0 1", "f3h4", "Nxe5 Kf2", "Lets them take your knight on e5 for nothing "
         "with 1...Nxe5: the knight on f3 was guarding e5."),
        # The rook left the pawn that falls two moves later.
        ("6k1/8/4p3/8/7R/2r4P/8/K7 w - - 0 1", "h4e4", "Rxh3 Kb2", "Lets them win a pawn, starting with 1...Rxh3: the "
         "rook on h4 was guarding h3."),
        # The bishop was pinned to the king, so it could not have taken back on h4.
        ("3q2k1/p4ppp/1p1p4/2b5/7N/2P5/PP1Q1BPP/6K1 w - - 0 1", "f2d4", "Qxh4 Qe3 h6", "Lets them take your knight on "
         "h4 for nothing with 1...Qxh4."),
        # The bishop guards the pawn that the queen takes, so the king could not have taken back.
        ("6k1/8/3b4/8/7q/8/3P2PP/3Q2K1 w - - 0 1", "g1f1", "Qxh2 d3 Kf7", "Lets them win a pawn, starting with "
         "1...Qxh2. "),
        # The king did nothing for the knight, so there is no reason to give.
        ("4k3/8/8/4p3/8/5N1B/8/4K3 w - - 0 1", "e1d1", "e4 Ke2 exf3+ Kxf3", "Lets them win a knight for "
         "a pawn, starting with 1...e4. "),
    ],
)  # fmt: skip
def test_a_piece_that_falls_comes_with_the_reason(fen, uci, reply, said):
    r = row(fen, uci, 0, -400)
    assert commentary.runs_into([r, after(r, reply)], 0)[0].startswith(said)


def runs_into(fen, uci, before, now, best, reply, lead=None, **more) -> commentary.RunsInto:
    """What a wrong answer hears. `lead` is the other side's last move, played from `fen`."""
    rows, board = [], chess.Board(fen)
    if lead:
        rows = [{"fen_before": fen, "uci": lead, "san": board.san_and_push(chess.Move.from_uci(lead))}]
    r = row(board.fen(), uci, before, now, best) | more
    return commentary.runs_into([*rows, r, after(r, reply)], len(rows))


@pytest.mark.parametrize(
    ("fen", "before", "now", "reply", "said"),
    [
        # A pawn goes too, and is not the reason: the knight that they took is still missing.
        ("7k/5ppp/5n2/3Np3/8/8/5PPP/6K1 w - - 0 1", 0, -700, "Ng4 Kg8 Nxe5 Kf8", "Leaves you a knight down."),
        # What is down is a pawn, and what was not taken back is a queen.
        ("1n5k/5ppp/5q2/3N4/8/8/P4PPP/6K1 w - - 0 1", 200, -60, "Ne4 Nc6 Kf1", "Does not get your queen back."),
        # They had one less before, so nothing is down.
        ("7k/5ppp/5n2/3Np3/8/8/1n3PPP/6K1 w - - 0 1", 300, -20, "Ng4 Kg8 Kf1", "There was a piece to win."),
    ],
)  # fmt: skip
def test_a_piece_that_is_not_taken_back_is_the_reason(fen, before, now, reply, said):
    """12...Kh8 was told that it lets them win a pawn, at 89% to 9%: what it left was a knight."""
    found = runs_into(fen, "h7h6", before, now, "gxf6 Kf1", reply, lead="d5f6")
    assert found.why == said and found.comment.startswith(f"{said} Your win chance would be ")
    unknown = chess.Board(fen)
    unknown.push_uci("d5f6")  # a position alone does not tell that anything was taken
    assert runs_into(unknown.fen(), "h7h6", before, now, "gxf6 Kf1", reply).why == "There was a piece to win."


@pytest.mark.parametrize(
    ("fen", "uci", "before", "now", "best", "reply", "said"),
    [
        # Two pieces can take the bishop, so to name it does not tell which move is the answer.
        ("6k1/5pp1/8/3b4/8/2N5/5PPP/3R2K1 w - - 0 1", "h2h3", 500, 150, "Nxd5 Kf8 Kf1", "Bb7 Kf1 Kf8",
         "Lets their bishop get away."),
        ("6k1/5pp1/8/3b4/8/8/5PPP/3R2K1 w - - 0 1", "h2h3", 500, 0, "Rxd5 Kf8 Kf1", "Bb7 Kf1 Kf8",
         "There was a piece to win."),
        ("6k1/5pp1/8/p2b4/8/8/5PPP/R2R2K1 w - - 0 1", "a1a5", 700, 200, "Rxd5 Kf8 Kf1", "Bb7 Kf1 Kf8",
         "There was more to win."),
        # "There was a queen to win" would say which move it is.
        ("6k1/8/1P6/8/8/8/6PP/6K1 w - - 0 1", "h2h3", 900, 0, "b7 Kf7 b8=Q Ke6", "Kf7 b7 Ke6 b8=Q", None),
        # The bishop on d5 stays, and what it takes is a pawn: that is not worth ten.
        ("r5k1/5pp1/8/3b4/8/1P6/5PPP/3R2K1 w - - 0 1", "d1e1", 500, -500, "Kf1 Kf8", "Bxb3 Kf1 Kf8", None),
    ],
)  # fmt: skip
def test_what_the_right_move_would_have_won_is_a_reason_that_does_not_tell_it(fen, uci, before, now, best, reply, said):
    assert runs_into(fen, uci, before, now, best, reply).why == said


def test_the_right_move_can_give_a_pawn_up_and_the_wrong_one_still_loses_a_knight():
    fen = "Qn2k1nr/p4ppp/4p3/1p6/2p5/1P6/3B1PPP/q2BK2R b Kk - 1 14"
    found = runs_into(fen, "a7a6", 258, -826, "Qe5+ Be3 Nf6 O-O O-O bxc4 bxc4", "Qxb8+ Kd7 Qb7+ Kd8 O-O")
    assert found.why == "Lets them take your knight on b8 for nothing with 15.Qxb8+."


@pytest.mark.parametrize(("non_pawn", "why"), [
    (6, "Lets them win a pawn, starting with 50.Kxd5: the king on c6 was guarding d5."), (40, None),
])  # fmt: skip
def test_a_pawn_is_the_reason_for_a_great_fall_where_there_are_few_pieces(non_pawn, why):
    fen, best = "5b2/8/2k4p/p2p2p1/P2K2P1/4NP1P/8/8 b - - 6 49", "Bc5+ Kd3 Bxe3 Kxe3 Kc5 f4 d4+ Ke4"
    assert runs_into(fen, "c6b6", 603, -452, best, "Kxd5 Kb7", non_pawn=non_pawn).why == why


def test_a_queen_put_where_it_is_taken_is_named_though_the_line_never_comes_to_rest():
    fen = "r4rk1/pp4bp/4q1p1/2p1p3/1P2Q3/P3P1PP/8/2KR1BR1 w - - 0 23"
    best, reply = "Bc4 Qxc4+ Qxc4+ Kh8 Rd7 cxb4 Qxb4", "Rxf5 Bb5 cxb4 Rd2 Rc8+ Kd1"
    assert runs_into(fen, "e4f5", 560, -1500, best, reply).why == (
        "Lets them win a queen: the rook on f8 guarded f5."
    )  # fmt: skip


BISHOPS = "rn3Bk1/ppp4p/6p1/3pP1b1/3P2p1/2Pb4/P1P1N2P/R2K3R w - - 0 17"
QUEENS = "1k5r/1q5P/1Q2p3/4Pp2/5n2/P1p5/2P3P1/2KR4 w - - 0 29"


@pytest.mark.parametrize(("fen", "uci", "now", "best", "reply", "why"), [
    # One piece that is attacked can be saved, so that does not take 80% to 37%.
    (BISHOPS, "f8c5", -143, "cxd3 Kxf8 Rb1 b6 Rf1+ Ke7", "Be4 Rf1 Nc6 Ba3 Bh4 Rf4 Bf3", None),
    (BISHOPS, "f8c5", 280, "cxd3 Kxf8 Rb1 b6 Rf1+ Ke7", "Be4 Rf1 Nc6 Ba3 Bh4 Rf4 Bf3",
     "Does nothing about 17...Be4, which attacks the rook on h1."),
    (QUEENS, "b6d6", -609, "Rd8+ Rxd8 Qxd8+ Ka7 Qa5+ Qa6 Qxa6+ Kxa6", "Ka8 Qb4 Qxb4 axb4 Rxh7 Rd8+ Kb7",
     "Allows 29...Ka8, which threatens mate."),
    ("r1b5/2R5/PP3k1p/KB1r1Pp1/3p4/6P1/7P/R7 b - - 2 48", "d5d8", -670, "Rxa6+ Kb4",
     "b7 Bxb7 Rxb7 Kxf5 Rf1+ Ke5 Bd3 Rd5+ Kb4 Rxa6 Bxa6 d3 Bxd3 Rxd3 Rb5+ Kd4 Rb6",
     "Does nothing about 49.b7, which attacks the rook on a8 and the bishop on c8."),
    # The queen that threatens mate is taken by the pawn on c2.
    (QUEENS, "b6b3", -650,
     "Rd8+ Rxd8 Qxd8+ Ka7 Qa5+ Qa6 Qxa6+ Kxa6", "Qxb3 cxb3 Rxh7 Rd8+ Kc7 Ra8 Kb7", None),
])  # fmt: skip
def test_what_a_move_allows_is_the_reason_for_a_great_fall_only_when_it_is_serious(fen, uci, now, best, reply, why):
    assert runs_into(fen, uci, 375, now, best, reply).why == why


def test_a_pawn_about_to_queen_is_the_reason_when_it_is_taken():
    """That it could queen is not told, and that it is gone is."""
    fen, best = "8/4PR1p/8/1pk1r3/1p6/7P/P7/6K1 w - - 1 48", "Rf5 Rxf5 e8=Q Rd5 Qe7+ Kb6 Qxb4 Kc6"
    found = runs_into(fen, "f7f8", 572, -338, best, "Rxe7 Kf1 Kc4 Rf5 Ra7 Rf2 Ra3", non_pawn=10)
    assert found.why == "Lets them win a pawn, starting with 48...Rxe7: the rook on f7 was guarding e7."
    assert runs_into(fen, "a2a4", 572, -511, best, "Kc4 Rf4+ Kc3 Rf3+ Kc2", non_pawn=10).why is None


@pytest.mark.parametrize(("before", "now", "said"), [
    (100, 40, "Loses nothing at once, but it is not strong enough. Your win chance would be 54%."),
    (40, -400, "Leaves you much worse off. Your win chance would be 19%."),
])  # fmt: skip
def test_nothing_is_said_to_be_lost_only_where_little_is(before, now, said):
    """The words were "Loses nothing at once, but it is not strong enough" for a move that took 61% to 10%."""
    fen = "r5k1/5pp1/8/3b4/8/1P6/5PPP/3R2K1 w - - 0 1"
    assert runs_into(fen, "h2h3", before, now, "Kf1 Kf8", "Kf8 Kf1") == (said, 2, None)


ROOK_FOR_BISHOP = "r1bq1rk1/p1ppbpp1/2p2n1p/6B1/3Q4/2P2N2/PP3PPP/RN2R1K1 w - - 0 11"
KEPT_BISHOP = "r1bqkb1r/ppp2ppp/2n2n2/3p4/2BpP3/5N2/PPP2PPP/RNBQ1RK1 w kq - 0 6"


@pytest.mark.parametrize(
    ("fen", "uci", "before", "now", "reply", "said"),
    [
        # At the end of the line a rook is gone for a knight. What they saw is that it took a bishop.
        (ROOK_FOR_BISHOP, "e1e7", -160, -470, "Qxe7 Bxf6 Qxf6 Qxf6 gxf6",
         "Takes their bishop, but 11...Qxe7 takes your rook."),
        # The queen behind the pawn attacks something as well, and still the bishop is simply taken.
        (KEPT_BISHOP, "f3d4", 20, -300, "dxc4 Nxc6 Qxd1 Rxd1 bxc6",
         "Takes their pawn, but 6...dxc4 takes your bishop on c4."),
        ("6k1/5ppp/8/3p4/2B5/8/5PPP/6K1 w - - 0 1", "h2h3", 300, -100, "dxc4 Kf1 Kf8",
         "Lets them take your bishop on c4 for nothing with 1...dxc4."),
        # When what was seen is what is counted, it also says what guarded the square.
        ("r1bqkb1r/pppp1ppp/2n2n2/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 0 3", "h5e5", 30, -900, "Nxe5 d4 Nc6",
         "Lets them win a queen for a pawn: the knight on c6 guarded e5."),
    ],
)  # fmt: skip
def test_a_loss_is_told_as_it_is_seen_on_the_board(fen, uci, before, now, reply, said):
    r = row(fen, uci, before, now)
    assert say(r, None, after(r, reply))["comment"].startswith(said)


H_PAWN = "r5k1/3p4/2bp1Bp1/p3p1NP/2n5/P2K4/5P1P/6R1 b - - 2 28"


def test_a_passed_pawn_that_decides_the_game_is_what_is_wrong_with_the_move():
    r = row(H_PAWN, "c4a3", 52, -766)
    short = after(r, "h6 Bb5+ Kc3 Rc8+ Kb3 a4+ Kxa3 Rc3+")
    assert say(r, None, short)["comment"].startswith(
        "Lets their pawn run: after 29.h6 it is two moves from becoming a queen. "
    )
    longer = after(r, "h6 e4+ Kd2 Kf8 h7 e3+ Kc1 Bd5 h8=Q+ Bg8")
    assert "after 29.h6 it becomes a queen with 33.h8=Q+." in say(r, None, longer)["comment"]
    alone = row("7k/8/8/1P6/8/7p/7P/7K b - - 0 1", "h8g8", 0, -900)
    assert (
        "after 2.b6 nothing can stop it from becoming a queen." in say(alone, None, after(alone, "b6 Kf8"))["comment"]
    )
    level = row(H_PAWN, "c4a3", 52, -150)  # by the score the pawn does not decide anything
    assert "run" not in say(level, None, short)["comment"]


@pytest.mark.parametrize(
    ("before", "now", "said"),
    [(900, -550, "Turns a won game into a lost one."), (900, -200, "Turns a won game into a bad one."),
     (900, 0, "Turns a won game into a level one."), (200, -550, "Turns a good game into a lost one."),
     (200, 0, "Gives your advantage away.")],
)  # fmt: skip
def test_how_bad_a_move_is_follows_from_the_two_numbers(before, now, said):
    r = row("4k3/pp6/8/8/8/8/PP6/4K3 w - - 0 1", "e1e2", before, now, "Kd2 Kd7")
    nxt = after(r, "Kd7 Kd3")
    assert say(r, None, nxt)["comment"].startswith(said)
    assert commentary.runs_into([r, nxt], 0)[0].startswith(said)


def test_a_review_does_not_stop_at_taking_what_has_just_moved():
    slip = row(HANGS, "c3e4", 300, -300, "Nxd5 Kd7 Kd2")
    takes = after(slip, "dxe4 Kd2 Ke7")
    rest = after(takes, "Kd2 Ke7")
    told = commentary.comments([slip, takes, rest])
    assert [t["stop"] for t in told] == [True, False, True]
    assert commentary.good_moments([slip, takes, rest], told) == []


def test_the_good_moments_are_two_at_most_and_brilliant_ones_first():
    slip = row(FORKS, "b7b6", 580, 340, "Qg5 d4", mine=False)
    answer = after(slip, "Nc6 Qg5 d4 Rg8")
    rows = [slip, answer, after(answer, "Qg5 d4 Rg8"), after(after(answer, "Qg5 d4 Rg8"), "d4 Rg8")]
    told = commentary.comments(rows)
    assert commentary.good_moments(rows, told) == [22]
    told[2]["mark"] = "brilliant"
    assert commentary.good_moments(rows, told) == [23, 22]
    theirs = [r | {"mine": not r["mine"]} for r in rows]  # what is said of my mistake tells the answer to it already
    assert commentary.good_moments(theirs, commentary.comments(theirs)) == []
    told[3]["mark"] = "brilliant"
    assert commentary.good_moments(rows, told) == [23, 24]


def test_a_piece_given_for_less_and_rightly_gets_a_word():
    greek = row("rnbq1rk1/pp2bppp/8/3pP3/2pP4/2PB1N2/P1P3PP/R1BQ1RK1 w - - 0 10", "d3h7", 50, 50, "Bxh7+ Kxh7 Ng5+ Kg6")
    out = say(greek, None, after(greek, "Kxh7 Ng5+ Kg6 h4"))
    assert out["comment"] == "Gives your bishop for a pawn, and nothing is better." and out["stop"]
    declined = say(greek, None, after(greek, "Kh8 Ng5 g6"))
    assert not declined["comment"].startswith("Gives")


def test_a_chance_is_told_as_the_bar_shows_it():
    """100 is a mate and nothing else, and a game begins at 50 and 50 whatever Stockfish thinks of the first move."""
    thrown = row(HANGS, "c3e4", 1500, -1500, "Nxd5 Kd7 Kd2")
    said = say(thrown, None, after(thrown, "dxe4 Kd2 Ke7"))["comment"]
    assert said.endswith("Your win chance went from 99% to 1%.")
    first = row(chess.STARTING_FEN, "g2g4", 26, -120, "e4")
    assert say(first, None, after(first, "d5"))["comment"].endswith("Your win chance went from 50% to 39%.")


def test_somebody_new_reads_no_number():
    slip = row(HANGS, "c3e4", 300, -300, "Nxd5 Kd7 Kd2")
    said = commentary.runs_into([slip, after(slip, "dxe4 Kd2 Ke7")], 0, numbers=False)[0]
    assert said == "Lets them win a knight: the pawn on d5 guarded e4."


def test_a_game_from_a_set_up_position_develops_nothing():
    """It has no opening, whatever the number of its moves."""
    ending = "4k3/pppp4/8/8/8/8/4PPPP/1N2K3 w - - 0 1"
    usual = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"
    quiet = {"cls": "Good"}
    played = row(ending, "b1c3", 40, 40, "1. Kf1", ply=1) | quiet
    slip = row(ending, "e1f1", 100, -100, "1. Nc3", ply=1)
    assert slip["cls"] in commentary.BAD
    for r in (played, slip):
        assert "evelop" in commentary.comment([r], 0)["comment"]
        assert "evelop" not in commentary.comments([r])[0]["comment"]
    assert commentary.best_comment([slip], 0) == "Develops the knight."
    assert commentary.comments([slip])[0]["best_comment"] is None
    # A few moves from the middle of a usual game do not show how it began.
    later = row(usual, "b1c3", 40, 40, "2. Nf3", ply=3) | quiet
    assert commentary.comments([later])[0]["comment"] == "Develops the knight."


# ---------- what was found by holding every sentence against the board ----------


def test_a_pawn_that_is_won_back_much_later_is_no_trade():
    """The Berlin Defence: Black takes a pawn with 4...Nxe4, and White has it back after four more moves."""
    fen = "r1bqkb1r/pppp1ppp/2n2n2/1B2p3/4P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 5 4"
    r = row(fen, "f6e4", -20, -20, "Nxe4 d4 Nd6", ply=8)
    nxt = after(r, "d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8")
    assert say(r, None, nxt)["comment"] == "Takes a pawn, which is won back later."


def test_two_rooks_that_take_each_other_are_no_fork():
    r = row("2r3k1/5pp1/7p/8/8/8/4RPPP/4R1K1 w - - 0 30", "e2e8", 0, 0, "Re8+ Rxe8 Rxe8+ Kh7", ply=59)
    assert "Fork" not in say(r, None, after(r, "Rxe8 Rxe8+ Kh7 Kf1 Kg6"))["comment"]
    board = chess.Board("2r3k1/5pp1/7p/8/1b6/8/4RPPP/4R1K1 w - - 0 30")
    assert exchange.forks(board, chess.Move.from_uci("e2e8")) == []


def test_one_more_guard_is_no_reason_where_it_changes_nothing():
    """After the queens are off the bishop takes on f3 and the pawn takes back, with the queen on d1 or without it."""
    fen = "r2r2k1/5pp1/1p5p/2bb4/1B2R3/5BqP/P5P1/1R1Q3K w - - 0 30"
    r = row(fen, "d1e1", -82, -510, "Rg4 Qe5 Bxd5 Rxd5", ply=59, mine=False)
    said = say(r, None, after(r, "Qxe1+ Rexe1 Bxf3 gxf3 Rxa2 Bxc5 bxc5 Red1"))["comment"]
    assert said.startswith("Lets you win a pawn, starting with 30...Qxe1+. ")


def test_a_better_capture_is_not_called_a_move_that_attacks():
    """20...Qxa2 takes a pawn and attacks another, in a game of the made-up player."""
    fen = "r2r2k1/p3bppp/1p6/4P3/2qB4/2P2Q1P/PP4P1/3R1RK1 b - - 0 20"
    r = row(fen, "h7h6", -42, -192, "Qxa2 e6 f6 Rfe1 Qxb2 Bf2 Rxd1 Rxd1", ply=40)
    said = say(r, None, after(r, "e6 f6 Qg4 Rd6 Rde1 Rad8"))["comment"]
    assert said.startswith("There was a capture that attacked the pawn on b2.")


def test_all_of_the_material_is_not_some_of_it():
    """A rook for a knight, and by the end of the line two pawns for the rest."""
    fens = ("1rb2rk1/p1p2p2/7p/1p1p2p1/4Pn1N/PP6/1P3RPP/3R2K1 w - - 0 22",
            "1rb2rk1/p1p2p2/7p/1p1p2p1/4PR1N/PP6/1P4PP/3R2K1 b - - 0 22",
            "1rb2rk1/p1p2p2/7p/1p1p4/4Pp1N/PP6/1P4PP/3R2K1 w - - 0 23")  # fmt: skip
    r = row(fens[2], "d1d5", -607, -607, "Rxd5 Rb6", ply=45)
    rows = [row(fens[0], "f2f4", -607, -607, "Rxf4", ply=43),
            row(fens[1], "g5f4", 607, 607, "gxf4", ply=44, mine=False),
            r, after(r, "Rb6 Rc5 Rd8 Rxc7 Rbd6 Nf3 Bg4")]  # fmt: skip
    assert commentary.comment(rows, 2)["comment"] == "Gets the material back."


# ---------- a pawn that has just become a queen, and is taken ----------

GUARDED_QUEEN = "r7/1P3ppk/7p/8/8/8/5PPP/1R4K1 w - - 0 1"  # b8=Q, and the rook on b1 takes back
FREE_QUEEN = "r7/1P3ppk/7p/8/8/8/5PPP/3R2K1 w - - 0 1"


def played(fen: str, *moves: tuple[str, int, int, str], white: bool = True) -> list[dict]:
    """The rows of a game from `fen`: each move with the scores before and after it and Stockfish's line."""
    board, rows = chess.Board(fen), []
    for ply, (san, before, now, best) in enumerate(moves, 61):
        move = board.parse_san(san)
        rows.append(row(board.fen(), move.uci(), before, now, best, ply, board.turn == white))
        board.push(move)
    return rows


def told(rows: list[dict], i: int, line: str) -> list[str]:
    """The words of `best_line` or `reply_line`, as the review gives them."""
    moves = [m["uci"] for m in commentary.comment(rows, i)[line]]
    led = [rows[i]["uci"]] if line == "reply_line" else []
    earlier = [(r["fen_before"], r["uci"]) for r in reversed(rows[:i])]
    you = chess.Board(rows[i]["fen_before"]).turn == rows[i]["mine"]
    return [m["says"] for m in verdict.told(rows[i]["fen_before"], [*led, *moves], you, earlier)[len(led) :]]


def test_a_new_queen_that_is_taken_back_was_a_pawn_in_the_comment_and_in_its_line():
    """White gives a pawn and wins a rook, and every move of the review counts that from the same place."""
    rest = "Rxb8 h5 h3 g6 g3"
    rows = played(GUARDED_QUEEN, ("b8=Q", 500, 500, f"b8=Q Rxb8 {rest}"), ("Rxb8", -500, -500, f"Rxb8 {rest}"),
                  ("Rxb8", 500, 500, rest), ("h5", -500, -500, "h5 h3 g6 g3"))  # fmt: skip
    assert [commentary.comment(rows, i)["comment"] for i in range(3)] == [
        "The pawn becomes a queen, which wins a rook for a pawn.",
        "Takes the new queen on b8.",
        "Takes back, and comes out ahead.",
    ]
    assert told(rows, 0, "reply_line")[0] == "The rook takes your new queen on b8."
    assert told(rows, 1, "reply_line")[0] == "Your rook takes their rook on b8."
    assert [told(rows, i, "reply_line")[-1] for i in range(3)] == ["You have won a rook."] * 3


def test_a_new_queen_that_nobody_guards_is_worth_the_pawn_that_it_was():
    rows = played(FREE_QUEEN, ("b8=Q", 100, -20, "Rb1 Rb8"), ("Rxb8", 20, 20, "Rxb8 h3 h5 g3"),
                  ("h3", -20, -20, "h3 h5 g3"), white=False)  # fmt: skip
    assert commentary.comment(rows, 1)["comment"] == "Takes the new queen on b8, and comes out a pawn ahead."
    assert told(rows, 1, "reply_line")[-1] == "They play the pawn to g3."


@pytest.mark.parametrize(("fen", "best", "words"), [
    (GUARDED_QUEEN, "Rxb8 Rxb8 h5 h3 g6", ["Your rook takes their new queen on b8.", "The rook takes your rook on b8.",
                                           "They have won a rook."]),
    (FREE_QUEEN, "Rxb8 h3 h5 g3", ["Your rook takes their new queen on b8.", "They play the pawn to h3.",
                                   "They play the pawn to g3."]),
])  # fmt: skip
def test_a_new_queen_that_was_not_taken_is_not_a_queen_that_was_missed(fen, best, words):
    rows = played(fen, ("b8=Q", 100, 100, "b8=Q"), ("h5", -100, -900, best), ("Qxa8", 900, 900, "Qxa8 g6 h3"),
                  white=False)  # fmt: skip
    said = commentary.comment(rows, 1)["comment"]
    assert said.startswith("Your opponent made a queen on b8, and you did not take it. Your win chance went from ")
    assert commentary.best_comment(rows, 1).startswith("Takes the new queen on b8")
    line = told(rows, 1, "best_line")
    assert [*line[:2], line[-1]] == words


def test_a_wrong_answer_that_leaves_a_new_queen_is_not_told_of_a_piece_that_it_took():
    rows = played(FREE_QUEEN, ("b8=Q", 100, 100, "b8=Q"), ("h5", -100, -900, "Rxb8 h3 h5 g3"),
                  ("Qe5", 900, 900, "Qe5 Re8 Qf4"), white=False)  # fmt: skip
    assert commentary.runs_into(rows, 1).why == "There was a piece to win."
    rows[2] = after(rows[1], "Qxa8 g6 h3")
    assert commentary.runs_into(rows, 1).why == "Lets them take your rook on a8 for nothing with 2.Qxa8."

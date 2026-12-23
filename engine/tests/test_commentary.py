"""What the review says about each move: fixed rules, and nothing the stored lines do not show."""

import chess
import pytest

from chess_coach import brilliant, commentary, exchange, words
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


def test_a_quiet_mistake_is_explained_by_the_reply_it_allows():
    slip = row(FORKS, "b7b6", 580, 340, "Qg5 d4", mine=True)
    nxt = after(slip, "Nc6 Qg5 d4 Rg8")
    out = commentary.comments([slip, nxt])
    assert out[0]["comment"].startswith("Allows 25.Nc6, which attacks the rook on d8 and the pawn on a7.")
    assert out[1]["comment"] == "The right answer to your mistake: it attacks the rook on d8 and the pawn on a7."
    assert out[1]["stop"]  # the review stops at the move that shows the mistake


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
    assert commentary.runs_into([r, after(r, "Bc4 Bxc4")], 0) == ("That takes a bishop. There was checkmate.", 2)
    worse = row("6k1/5ppp/8/8/8/8/1Q3PPP/R5K1 w - - 0 1", "b2g7", 9999, -300, "Ra8#")
    said, plies = commentary.runs_into([worse, after(worse, "Kxg7 h3 h6")], 0)
    assert said.startswith("That takes a pawn. There was checkmate. Lets them win a queen for a pawn") and plies == 2
    mates = row(fen, "a5e1", 9999, 10000, "Qxe1#")
    assert commentary.runs_into([mates], 0)[0] == "Checkmate."
    walks_in = row("r5k1/5ppp/8/8/8/8/1R3PPP/6K1 w - - 0 1", "b2b7", 0, -9999, "h3")
    for by_number, said in ((True, "Allows mate in 1."), (False, "Allows mate in 1. Your win chance would be 0%.")):
        assert commentary.runs_into([walks_in, after(walks_in, "Ra1#")], 0, by_number=by_number)[0] == said
    assert words.ideas(["hangingPiece", "mate", "mateIn1", "oneMove"]) is None
    assert words.ideas(["hangingPiece", "mate", "backRankMate"]) == "a back-rank mate"


def test_the_best_move_says_what_it_would_have_done():
    r = row(HANGS, "c3e4", 300, -300, "Nxd5 Kd7 Kd2")
    assert commentary.best_comment([r, after(r, "dxe4 Kd2 Ke7")], 0) == "Wins a pawn."
    quiet = row(HANGS, "e1d2", 100, 0, "Kf2 Kd7")
    assert commentary.best_comment([quiet, after(quiet, "Kd7 Kd3")], 0) is None  # nothing particular to say
    played = row(HANGS, "c3d5", 300, 300, "Nxd5 Kd7 Kd2")
    assert commentary.best_comment([played], 0) is None


@pytest.mark.parametrize(
    "fen, uci, reply, said",
    [
        # The knight stood between the bishop and the rook.
        ("7r/8/3k1n2/8/8/8/1B6/6K1 b - - 0 1", "f6e4", "Bxh8 Kd5", "Lets them win a rook, starting with 2.Bxh8: the "
         "knight on f6 was in its way."),
        ("6k1/8/2n5/4N3/8/5N2/6P1/6K1 w - - 0 1", "f3h4", "Nxe5 Kf2", "Lets them win a knight, starting with "
         "1...Nxe5: the knight on f3 was guarding e5."),
        # The rook left the pawn that falls two moves later.
        ("6k1/8/4p3/8/7R/2r4P/8/K7 w - - 0 1", "h4e4", "Rxh3 Kb2", "Lets them win a pawn, starting with 1...Rxh3: the "
         "rook on h4 was guarding h3."),
        # The king did nothing for the knight, so there is no reason to give.
        ("4k3/8/8/4p3/8/5N1B/8/4K3 w - - 0 1", "e1d1", "e4 Ke2 exf3+ Kxf3", "Lets them win a knight for "
         "a pawn, starting with 1...e4. "),
    ],
)  # fmt: skip
def test_a_piece_that_falls_comes_with_the_reason(fen, uci, reply, said):
    r = row(fen, uci, 0, -400)
    assert commentary.runs_into([r, after(r, reply)], 0)[0].startswith(said)

"""What the review says about each move: fixed rules, and nothing the stored lines do not show."""

import chess
import pytest

from chess_coach import commentary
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
    return commentary.comment(r, prev, nxt, None)


HANGS = "4k3/8/8/3p4/8/2N5/8/4K3 w - - 0 1"  # Nxd5 wins a pawn; Ne4 loses the knight to the pawn


def test_a_capture_counts_only_when_nothing_takes_back():
    r = row(HANGS, "c3d5", 300, 300, "Nxd5 Kd7 Kd2")
    assert say(r, None, after(r, "Kd7 Kd2"))["comment"] == "Wins a pawn."
    board = chess.Board(HANGS)
    assert commentary.gain(board, ["c3d5"], chess.WHITE) == 0  # the line stops before anyone could answer


def test_a_bad_move_says_what_it_allows_and_stops_the_review():
    r = row(HANGS, "c3e4", 300, -300, "Nxd5 Kd7 Kd2")
    out = say(r, None, after(r, "dxe4 Kd2 Ke7"))
    assert out["comment"].startswith("Lets them win material. Your win chance went from 75% to 25%.")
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


def test_a_quiet_queen_move_that_lets_a_rook_go_is_brilliant():
    # 25...Qg3: the knight can take the rook on d8, and Black is still well ahead.
    fen = "2kr1r2/p1p2p2/1pNp4/7p/4Pp1q/2QP4/P5P1/5RK1 b - - 1 25"
    r = row(fen, "h4g3", 390, 375, "Qg5 d4 Rg8", ply=50)
    out = say(r, None, after(r, "Rc1 Qe3+ Kf1"))
    assert out["mark"] == "brilliant" and out["stop"]
    assert "leave material" in out["comment"]
    assert say(row(fen, "h4g3", 390, 150, "Qg5 d4 Rg8", ply=50), None, None)["mark"] is None  # not a sound one


def test_checkmate_ends_it():
    r = row("6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1", "a1a8", MATE_CP - 1, MATE_CP, "Ra8#")
    assert say(r) | {"comment": "Checkmate.", "stop": True, "reply_line": []} == say(r)


def test_book_moves_are_named_until_the_game_leaves_it(monkeypatch):
    from chess_coach import openings

    ucis, sans = openings.parse_pgn_moves("1. e4 e5 2. Nc3")
    book = openings.Book([openings.Opening("C25", "Vienna Game", tuple(ucis), tuple(sans))])
    monkeypatch.setattr(openings, "book", lambda: book)
    assert commentary.book_names(["e2e4", "e7e5", "b1c3", "a7a6"]) == [None, None, "Vienna Game", None]

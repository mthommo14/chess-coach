"""Stockfish's verdict on moves that no review has: the player's own in a practice game, and a wrong answer.

The label, the sentence and the words for each move of a line come from the same rules as the game review and the
coach's explanations, and searches are shared with the coach, so all of them say the same about the same position.
"""

from functools import lru_cache

import chess
import chess.pgn

from chess_coach import analyse, captions, commentary, db, events, quick, triage, words
from chess_coach.coach import board as practice
from chess_coach.coach import explain
from chess_coach.config import coach_db
from chess_coach.stockfish import MATE_CP

DEPTH = explain.DEPTH  # as deep as the game review, so the two can be compared
SUSPECTS = 5  # moves of a practice game searched in full, because the player is waiting for the answer
FEWEST = 3  # searched in full even when the scan finds nothing: it misses a mistake now and then
SHOWN = 1 + 2 * 3  # the move itself, then the best three moves by each side
LONGEST = 1 + 2 * 5  # a wrong answer's line goes on until the damage is done, a mate in 5 at the most


class VerdictError(ValueError):
    """A move that cannot be judged, in words the player can read."""


def _reviewed(b: chess.Board, game_id: str | None) -> tuple | None:
    """What the review of a game says about this position: `game_id`'s when it has it, else the newest."""
    if not coach_db().exists():
        return None
    with db.connect() as con:
        return con.execute(
            "SELECT eval_before_cp, mate_before, best_uci, best_line FROM moves "
            "WHERE fen_before = ? AND eval_before_cp IS NOT NULL "
            "ORDER BY game_id = ? DESC, game_id DESC LIMIT 1",
            [b.fen(), game_id or ""],
        ).fetchone()


def evaluate(b: chess.Board, depth: int = DEPTH, game_id: str | None = None) -> tuple:
    """(centipawns, mate, line) from White's side, as `analyse.evaluate` gives them: from the player's analysed games
    when the position is in one, `game_id` first, else searched and kept."""
    if b.is_checkmate():
        return (-MATE_CP if b.turn == chess.WHITE else MATE_CP), None, []
    if b.is_game_over():
        return 0, None, []
    if depth == DEPTH and (stored := _reviewed(b, game_id)):
        cp, mate, best, line = stored
        return cp, mate, [chess.Move.from_uci(u) for u in events.line_ucis(b.fen(), line) or [best] if u]
    found = explain._search(b, depth)
    score = found["score"].white()
    return score.score(mate_score=MATE_CP), score.mate(), list(found.get("pv", []))


def told(fen: str, ucis: list[str], you: chess.Color, start: str | None = None) -> list[dict]:
    """The moves of a line, each with a sentence for the player (`you`) about what it does. See `captions.py`.

    Kept, because a review has hundreds of lines. The caller gets the kept list, so it must not change it."""
    return _told(fen, tuple(ucis), you, start)


@lru_cache(maxsize=4096)
def _told(fen: str, ucis: tuple[str, ...], you: chess.Color, start: str | None) -> list[dict]:
    b = chess.Board(fen)
    said = captions.captions(fen, list(ucis), you, start)
    sans = [b.san_and_push(chess.Move.from_uci(uci)) for uci in ucis]
    return [{"uci": uci, "san": san} | one for uci, san, one in zip(ucis, sans, said, strict=True)]


def _as_game(b: chess.Board, color: chess.Color) -> dict:
    """The moves on `b` as a game of the player's, for the code that makes rows from games."""
    return {"game_id": "practice", "pgn": str(chess.pgn.Game.from_board(b)), "my_color": "w" if color else "b",
            "base_s": None, "inc_s": None}  # fmt: skip


def runs_into(fen: str, text: str) -> dict:
    """What a wrong answer to a puzzle runs into. Nothing in it names the better move or plays it."""
    try:
        b = chess.Board(fen)
    except ValueError as err:
        raise VerdictError(f"Not a valid FEN: {err}.") from err
    if not b.is_valid():
        raise VerdictError("That position is not legal.")
    if b.is_game_over():
        raise VerdictError("The game is over in that position.")
    try:
        move = practice.parse_move(b, text)
    except ValueError as err:
        raise VerdictError(f"{text} is not a legal move there.") from err
    best = evaluate(b)
    b.push(move)
    after = evaluate(b)
    row = analyse.move_rows(g := _as_game(b, not b.turn), *analyse.read_positions(g), [best, after], [DEPTH] * 2)[0]
    reply = {"fen_before": b.fen(), "best_line": b.variation_san(after[2]) if after[2] else None, "san": ""}
    comment, enough = commentary.runs_into([row, reply], 0)
    line = [move.uci(), *(m.uci() for m in after[2])][: max(2, min(enough, LONGEST))]
    # The better move often still works a move later, and the line must not play it for a player who is looking for it.
    answer = best[2][0].uci() if best[2] else None
    line = next((line[:i] for i in range(2, len(line), 2) if line[i] == answer), line)
    return {
        "uci": row["uci"], "san": row["san"], "fen": b.fen(), "label": row["cls"],
        "win_before": round(row["mover_win_before"], 1), "win_after": round(row["mover_win_after"], 1),
        "comment": comment, "line": told(fen, line, not b.turn),
    }  # fmt: skip


def _played(b: chess.Board, color: str, game_id: str | None) -> list[dict]:
    """Review rows for the moves that led to `b`. As in `quick`, a scan of every position finds the moves worth a full
    search; here those are only the player's own, the worst FEWEST to SUSPECTS of them."""

    def suspects(rows: list[dict]) -> list[int]:
        mine = sorted((i for i, r in enumerate(rows) if r["mine"]), key=lambda i: rows[i]["loss"], reverse=True)
        flagged = sum(rows[i]["mine"] for i in triage.flagged(rows))
        return mine[: min(SUSPECTS, max(FEWEST, flagged))]

    return quick.look(_as_game(b, color == "white"), lambda p, depth: evaluate(p, depth, game_id), suspects)


def smallest_slip(b: chess.Board, color: str, game_id: str | None = None) -> dict | None:
    """For a game with no bad move: the one of `color` that gave the most away, and how many points of win chance."""
    rows = [r for r in _played(b, color, game_id) if r["mine"] and r["depth"] == DEPTH]
    worst = max(rows, key=lambda r: r["loss"], default=None)
    if worst is None or worst["loss"] < 0.01:
        return None
    return {"move": words.numbered(worst["fen_before"], [worst["uci"]]), "san": worst["san"],
            "fen": worst["fen_before"], "cost": round(100 * worst["loss"])}  # fmt: skip


def costliest(b: chess.Board, color: str, game_id: str | None = None) -> dict | None:
    """The move of `color` that lost the most on the way to `b`, or None when none was worse than Good.

    `b` carries the moves that led to it, and `game_id` is the game the practice game started from."""
    rows = _played(b, color, game_id)
    bad = [i for i, r in enumerate(rows) if r["mine"] and r["depth"] == DEPTH and r["cls"] in commentary.BAD]
    if not bad:
        return None
    i = max(bad, key=lambda n: rows[n]["loss"])
    row = rows[i]
    said = commentary.comment(rows, i)
    before = chess.Board(row["fen_before"])
    after = before.copy(stack=False)
    after.push_uci(row["uci"])
    reply = [m.uci() for m in evaluate(after, DEPTH, game_id)[2]]
    best = [m.uci() for m in evaluate(before, DEPTH, game_id)[2]]
    return {
        "index": i, "move": words.numbered(row["fen_before"], [row["uci"]]), "uci": row["uci"], "san": row["san"],
        "fen": row["fen_before"], "label": row["cls"], "win_before": round(row["mover_win_before"], 1),
        "win_after": round(row["mover_win_after"], 1), "comment": said["comment"],
        "line": told(row["fen_before"], [row["uci"], *reply][:SHOWN], color == "white"),
        "best_line": told(row["fen_before"], best[:SHOWN], color == "white"),
    }  # fmt: skip

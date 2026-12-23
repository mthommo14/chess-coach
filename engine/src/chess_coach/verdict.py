"""Stockfish's verdict on moves that no review has: the player's own in a practice game.

The label, the sentence and the words for each move of a line come from the same rules as the game review and the
coach's explanations, and searches are shared with the coach, so all of them say the same about the same position.
"""

import chess
import chess.pgn

from chess_coach import commentary, db, events, quick, triage, words
from chess_coach.coach import explain
from chess_coach.config import coach_db
from chess_coach.stockfish import MATE_CP

DEPTH = explain.DEPTH  # as deep as the game review, so the two can be compared
SUSPECTS = 5  # moves of a practice game searched in full, because the player is waiting for the answer
SHOWN = 1 + 2 * 3  # the move itself, then the best three moves by each side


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


def told(fen: str, ucis: list[str]) -> list[dict]:
    """The moves of a line with a few words on what each does on the board, or null when there is nothing to see."""
    b, out = chess.Board(fen), []
    for fact in explain._facts(b, ucis):
        out.append({"uci": fact["uci"], "san": b.san_and_push(chess.Move.from_uci(fact["uci"])), "does": fact["does"]})
    return out


def costliest(b: chess.Board, color: str, game_id: str | None = None) -> dict | None:
    """The move of `color` that lost the most on the way to `b`, or None when none was worse than Good.

    `b` carries the moves that led to it. As in `quick`, a scan of every position finds the moves worth a full search;
    here those are only the player's own, and at most the worst SUSPECTS of them. `game_id` is the game
    the practice game started from."""
    game = {"game_id": "practice", "pgn": str(chess.pgn.Game.from_board(b)), "my_color": color[0],
            "base_s": None, "inc_s": None}  # fmt: skip

    def suspects(rows: list[dict]) -> list[int]:
        mine = [i for i in triage.flagged(rows) if rows[i]["mine"]]
        return sorted(mine, key=lambda i: rows[i]["loss"], reverse=True)[:SUSPECTS]

    rows = quick.look(game, lambda p, depth: evaluate(p, depth, game_id), suspects)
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
        "line": told(row["fen_before"], [row["uci"], *reply][:SHOWN]),
        "best_line": told(row["fen_before"], best[:SHOWN]),
    }  # fmt: skip

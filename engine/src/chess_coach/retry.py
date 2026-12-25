"""Another try at a move of a reviewed game: the same label and the same kind of sentence as the review gives.

Only a move the game did not see needs a search. The move that was played and Stockfish's choice are stored.
"""

import chess
import chess.engine

from chess_coach import brilliant, brilliant_games, commentary, events, review, triage
from chess_coach.analyse import classify
from chess_coach.coach import board as practice
from chess_coach.coach import engine
from chess_coach.stockfish import MATE_CP, win_pct

DEPTH = 18  # as deep as the review it is compared with, and deeper in an ending (`triage.depth_of`)
SECONDS = 8.0


class RetryError(ValueError):
    """A move that cannot be tried, in words the player can read."""


def try_move(game_id: str, ply: int, text: str) -> dict:
    """What the review would have said had `text` been played at `ply`. Blocking for a second or so."""
    by_ply = {r["ply"]: r for r in review.rows_around(game_id, ply)}
    row = by_ply.get(ply)
    if row is None:
        raise RetryError("That game has no analysed move there.")
    start = chess.Board(row["fen_before"])
    try:
        move = practice.parse_move(start, text)
    except ValueError as err:
        raise RetryError(f"{text} is not a legal move there.") from err

    after = start.copy(stack=False)
    after.push(move)
    sign = 1 if start.turn == chess.WHITE else -1
    if move.uci() == row["uci"]:
        # The review has already said what it thinks of this one, with the whole game to go by.
        said = next(m for m in review.review(game_id)["moves"] if m["ply"] == ply)
        kept = ("san", "uci", "label", "mark", "brilliant", "eval_cp", "comment", "reply_line")
        return {k: said[k] for k in kept} | {"fen": after.fen(), "played": True}
    if after.is_game_over():
        cp, line = (sign * MATE_CP if after.is_checkmate() else 0), None
    elif move.uci() == row["best_uci"]:
        cp = row["eval_before_cp"]
        rest = events.line_ucis(row["fen_before"], row["best_line"])[1:]
        line = after.variation_san([chess.Move.from_uci(u) for u in rest]) if rest else None
    else:
        depth = max(triage.depth_of(b, DEPTH) for b in (start, after))
        limit = chess.engine.Limit(depth=depth, time=SECONDS)
        found = engine.analyse(after, limit)
        cp = found["score"].white().score(mate_score=MATE_CP)
        line = after.variation_san(found["pv"][:8]) if found.get("pv") else None
        if depth > DEPTH:  # the review may not have looked as far, and then the two could not be compared
            stood = engine.analyse(start, limit)["score"].white().score(mate_score=MATE_CP)
            row = row | {"eval_before_cp": stood, "mover_win_before": round(win_pct(sign * stood), 2)}

    before, win = row["mover_win_before"], win_pct(sign * cp)
    # Two searches of nearly the same position can disagree a little; a move cannot improve on the best one.
    loss = max(0.0, (before - win) / 100)
    best = move.uci() == row["best_uci"] or after.is_checkmate()
    found = _brilliant(row, by_ply.get(ply - 1), move) if loss < brilliant.AS_GOOD / 100 else None
    tried = row | {
        "uci": move.uci(), "san": start.san(move), "eval_after_cp": cp, "mover_win_after": min(win, before),
        "loss": loss, "cls": classify(loss, best), "brilliant": found,
    }  # fmt: skip
    reply = {"fen_before": after.fen(), "best_line": line, "san": ""}
    around = [r for r in (by_ply.get(ply - 1), tried, reply) if r]
    others = review.of_others(game_id) is not None
    set_up = events.is_set_up(review.review(game_id)["moves"])
    said = commentary.comment(around, 1 if ply - 1 in by_ply else 0, others=others, set_up=set_up)
    return {
        "san": tried["san"], "uci": tried["uci"], "fen": after.fen(), "label": tried["cls"], "mark": said["mark"],
        "brilliant": said["brilliant"], "eval_cp": cp, "comment": said["comment"], "reply_line": said["reply_line"],
        "played": False,
    }  # fmt: skip


def _brilliant(row: dict, before: dict | None, move: chess.Move) -> dict | None:
    """What makes `move` brilliant, when it is as good as the best one. The analysis has settled that one."""
    if move.uci() == row["best_uci"]:
        return brilliant_games.in_game(row["game_id"]).get(row["ply"], {}).get("missed_brilliant")
    lead = (before["fen_before"], before["uci"]) if before else None
    limit = chess.engine.Limit(depth=DEPTH, time=SECONDS)
    verdict = brilliant.judge(
        brilliant.set_up(row["fen_before"], lead), move, lambda b, multipv: engine.analyse(b, limit, multipv=multipv)
    )
    return brilliant.describe(row["fen_before"], move.uci(), lead) if verdict.fails is None else None

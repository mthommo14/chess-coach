"""Which step of Stockfish's strength gives away about as much a move as the player does.

`levels.json` holds how much win chance each step of `play.LEVELS` gives away a move, measured by
`experiments/strength.py`. The player's own number comes from their analysed rapid games, counted the same way. It is a
step to start from, not a rating: Stockfish's small mistakes are not of the same kind as a person's.
"""

import json
import math
from pathlib import Path

from chess_coach import db

TABLE = Path(__file__).with_name("levels.json")
GAMES_NEEDED = 10
# Only moves with something still to play for (win chance before the move): in a won or lost position even a bad move
# gives away next to nothing.
LOWEST, HIGHEST = 10, 90


def given_away() -> dict[int, float]:
    return {int(level): loss for level, loss in json.loads(TABLE.read_text())["given_away"].items()}


def nearest(loss: float, steps: dict[int, float]) -> int:
    """The step whose number is closest. Two that are equally close give the easier one."""
    return min(sorted(steps), key=lambda level: abs(steps[level] - loss))


def confidence(loss: float, spread: float, steps: dict[int, float]) -> str:
    """How surely it is this step: how many steps the 95% range of the player's own average reaches over."""
    reach = nearest(max(loss - 1.96 * spread, 0), steps) - nearest(loss + 1.96 * spread, steps)
    return "good" if reach == 0 else "fair" if reach == 1 else "low"


def average(games: list[tuple[int, float]]) -> tuple[float, float]:
    """The average loss a move and its standard error, from (moves, loss in all) of each game.

    Whole games are the sample, because the moves of one game go well or badly together."""
    moves = sum(n for n, _ in games)
    loss = sum(total for _, total in games) / moves
    off = sum((total - loss * n) ** 2 for n, total in games)
    return loss, math.sqrt(off * len(games) / (len(games) - 1)) / moves


def player() -> dict:
    with db.connect() as con:
        games = con.execute(
            "SELECT count(*), sum(m.loss) FROM moves m JOIN games g USING (game_id) "
            "WHERE m.mine AND g.time_class = 'rapid' AND m.mover_win_before BETWEEN ? AND ? GROUP BY m.game_id",
            [LOWEST, HIGHEST],
        ).fetchall()
    found = {"level": None, "confidence": None, "games": len(games), "games_needed": GAMES_NEEDED}
    if len(games) < GAMES_NEEDED:
        return found
    (loss, spread), steps = average(games), given_away()
    return found | {"level": nearest(loss, steps), "confidence": confidence(loss, spread, steps)}

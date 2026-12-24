"""Which step of Stockfish's strength gives away about as much a move as the player does.

`levels.json` holds how much win chance each step of `steps.LEVELS` gives away a move, and people by their rating, both
measured by `experiments/strength.py`. The player's own number comes from their analysed games of the kind they play
most, counted the same way. It is a step to start from, not a rating: Stockfish's small mistakes are not of the same
kind as a person's.
"""

import contextlib
import json
import math
from pathlib import Path

from chess_coach import config, db
from chess_coach.level import LICHESS_ABOVE

TABLE = Path(__file__).with_name("levels.json")
GAMES_NEEDED = 10  # with fewer, the step comes from the player's level
# Only moves with something still to play for (win chance before the move): in a won or lost position even a bad move
# gives away next to nothing.
LOWEST, HIGHEST = 10, 90


def given_away() -> dict[int, float]:
    return {int(level): loss for level, loss in json.loads(TABLE.read_text())["given_away"].items()}


def of_people(rating: int) -> float:
    """How much people about this rating, on Chess.com's scale, give away a move. The table goes by Lichess ratings."""
    known = {int(middle): loss for middle, loss in json.loads(TABLE.read_text())["people"].items()}
    return known[min(known, key=lambda middle: abs(middle - LICHESS_ABOVE - rating))]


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


def _from_level() -> int:
    """The step for a player whose own games do not say it yet."""
    level = config.level()
    if level.name == "new":
        return min(given_away())  # no rating says how somebody plays who has never played
    return nearest(of_people(level.rating), given_away())


def player() -> dict:
    games = _losses()
    found = {"games": len(games), "games_needed": GAMES_NEEDED}
    if len(games) < GAMES_NEEDED:
        return found | {"level": _from_level(), "confidence": None}
    (loss, spread), steps = average(games), given_away()
    return found | {"level": nearest(loss, steps), "confidence": confidence(loss, spread, steps)}


def _losses() -> list[tuple[int, float]]:
    """How many moves counted in each of the player's games, and what they gave away in all."""
    with contextlib.suppress(db.DatabaseMissingError), db.connect() as con:
        return con.execute(
            "SELECT count(*), sum(m.loss) FROM moves m JOIN games g USING (game_id) "
            "WHERE m.mine AND g.time_class = ? AND m.mover_win_before BETWEEN ? AND ? GROUP BY m.game_id",
            [config.time_class(), LOWEST, HIGHEST],
        ).fetchall()
    return []

"""How accurate each side was in a game, from 0 to 100: close to the number that Chess.com publishes, and not the same.

It is plain arithmetic on Stockfish's scores, so the same game always gets the same number.

1. Every score becomes a chance to win, by a curve of its own (`_chance`).
2. The game is read from its end. A position is worth at least what it was worth after the move that was played, and
   exactly that when the move was Stockfish's first choice. So a first choice costs nothing, also when the search of the
   next position says something else, and nobody pays for two searches that disagree.
3. A move costs what it gave away of that chance, put through Lichess's formula for one move (`analyse.kept`).
4. The accuracy of a side, or of a side in one phase, is 100 less `SCALE` times what its moves cost on average.

The numbers below were chosen on games whose accuracy Chess.com has published, and tested on others.
There were few bullet games among them, and few players rated over 1200. The accuracy can be further off in games with
many mistakes. The conventions in `engine/README.md` say how close it came.

The accuracy of one move in the table `moves` is something else: Lichess's formula over Lichess's win chance.
"""

import math
from collections.abc import Iterable, Sequence
from typing import NamedTuple

from chess_coach.analyse import kept
from chess_coach.stockfish import MATE_FROM

# Which rule this is. A stored accuracy says by which one it was made (`classify.rescore`), so this goes up whenever the
# same moves would get another number. The first rule was the plain average of the moves' own accuracy, and left no
# number. The second doubled what that average is short of 100, and never went out.
ACCURACY_RULE = 3

EDGE = 10.0  # the chance stays this far from 0 and 100 until a mate is forced, because no lead is sure to win
STEEP_CP = 220.0  # the lead, in centipawns, around which a little more of it changes the chance the most
BEND = 1.5  # above 1 a small lead counts for little; at 1 the first pawn would count the most, as in Lichess's curve
LEAST_LOST = 0.5  # what a move that is not the first choice gives away at the least, as Chess.com's numbers suggest
SCALE = 2.34  # most moves of any game are easy, so an average cost is small; this brings it to Chess.com's scale


class Played(NamedTuple):
    """One move, as far as its cost goes. The scores are Stockfish's in centipawns, from White's side."""

    white: bool  # who moved
    before_cp: float
    after_cp: float
    first_choice: bool  # whether it is the move that Stockfish would have played


def costs(game: Sequence[Played]) -> list[float]:
    """What each move takes off, from 0 to 100. It needs every move of the game and in their order, because what a
    position was worth depends on what came after it. Only then are they divided into sides and phases."""
    found = []
    worth = _chance(game[-1].after_cp) if game else 0.0  # White's chance after the move that is looked at
    for move in reversed(game):
        if move.first_choice:
            found.append(0.0)
            continue
        here = _chance(move.before_cp)
        lost = here - worth if move.white else worth - here
        found.append(100 - kept(max(LEAST_LOST, lost)))
        worth = max(here, worth) if move.white else min(here, worth)
    return found[::-1]


def costs_of(rows: Sequence[dict]) -> list[float]:
    """The same from a game's rows of the table `moves`: all of them, in order."""
    return costs([Played(r["color"] == "w", r["eval_before_cp"], r["eval_after_cp"], r["uci"] == r["best_uci"])
                  for r in rows])  # fmt: skip


def accuracy(cost: Iterable[float]) -> float | None:
    """The accuracy of whoever played the moves with these costs, not rounded. None without a move, which is not a 0."""
    some = list(cost)
    return max(0.0, 100 - SCALE * sum(some) / len(some)) if some else None


def _chance(cp: float) -> float:
    """White's chance to win from 0 to 100, as far as accuracy goes. What people are told is `stockfish.win_pct`."""
    if abs(cp) > MATE_FROM:
        return 100.0 if cp > 0 else 0.0
    bent = math.copysign((abs(cp) / STEEP_CP) ** BEND, cp)
    return EDGE + (100 - 2 * EDGE) / (1 + math.exp(-bent))

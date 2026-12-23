"""How well the chosen player plays, in five steps, from what they said or from their rating.

What has to suit the player asks `config.level()`: how the coach explains, how hard the puzzles are, and which step of
Stockfish to offer. The ratings are on Chess.com's rapid scale.
"""

from dataclasses import asdict, dataclass
from typing import Literal

from chess_coach import config, queries, state

SETTING = "level"  # what the player said, in their own saved work, so that it can be changed on a hosted copy too


@dataclass(frozen=True)
class Step:
    lowest: int
    highest: int
    typical: int  # what to work with when there is no rating


STEPS: dict[str, Step] = {
    "new": Step(100, 599, 400),  # never played, or learning how the pieces move: only when they say so
    "beginner": Step(100, 999, 800),
    "club": Step(1000, 1599, 1300),
    "strong": Step(1600, 2199, 1850),
    "master": Step(2200, 4000, 2350),
}
UNKNOWN = "beginner"  # nothing said and no rating: too easy puts fewer people off than too hard
BY_NUMBER = ("strong", "master")  # they think in pawns, so for them the score comes first and the word follows from it
# Lichess ratings run higher. Players of both report from about 100 points to over 300, so this is a rough middle.
LICHESS_ABOVE = 250


@dataclass(frozen=True)
class Level:
    name: str  # one of STEPS
    source: Literal["said", "rating", "unknown"]
    rating: int  # always there, inside the step
    by_rating: str | None  # the step their account's rating would give

    def as_dict(self) -> dict:
        return asdict(self)


def on_one_scale(rating: int, site: str | None) -> int:
    return rating - LICHESS_ABOVE if site == config.LICHESS else rating


def of_rating(rating: int) -> str:
    """The step a rating is in. Nobody is taken for new to the game because of a low one."""
    by_rating = {name: step for name, step in STEPS.items() if name != "new"}
    return next((name for name, step in by_rating.items() if rating <= step.highest), "master")


def current() -> Level:
    known = queries.rating()
    rating = on_one_scale(known["value"], known["site"]) if known else None
    by_rating = of_rating(rating) if rating is not None else None
    said = state.get_setting(SETTING)
    name = said or by_rating or UNKNOWN
    step = STEPS[name]
    works_with = step.typical if rating is None else min(max(rating, step.lowest), step.highest)
    return Level(name, "said" if said else "rating" if by_rating else "unknown", works_with, by_rating)


def reads_scores() -> bool:
    return current().name in BY_NUMBER


def say(name: str | None) -> None:
    """Keep the step the player says they are on, or go back to their rating with None."""
    if name is not None and name not in STEPS:
        raise ValueError(f"A level is one of {', '.join(STEPS)}.")
    state.set_setting(SETTING, name)

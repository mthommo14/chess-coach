"""How well the chosen player plays, in five steps, from what they said or from their rating.

They can say a step or a rating. A step they say always counts, because it is about how they want to be spoken to. A
rating they say is a measure, and there is a better one as soon as `ENOUGH_GAMES` rated games of theirs are here: until
then it takes the place of the account's, and after that it is kept and no longer used.

What has to suit the player asks `config.level()`: how the coach explains, how hard the puzzles are, and which step of
Stockfish to offer. The ratings are on Chess.com's rapid scale.
"""

import re
from dataclasses import asdict, dataclass
from typing import Literal

from chess_coach import config, queries, state

SETTING = "level"  # what the player said, in their own saved work, so that it can be changed on a hosted copy too
SAID_RATING = "said_rating"  # the rating they said they have, on Chess.com's scale
ENOUGH_GAMES = 20  # with so many the account's rating moves by a few points a game, and is right to about 100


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
BY_NUMBER = ("club", "strong", "master")  # the chance comes first for them, and the word after it
STRONG = ("strong", "master")  # they weigh up lines themselves, so for them there are more of them, and deeper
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


def said() -> dict[str, str]:
    """What the player said about how well they play, as it is kept: the step, the rating, both or nothing."""
    return state.get_settings(SETTING, SAID_RATING)


def said_rating() -> int | None:
    """The rating they said they have, while there are too few rated games of theirs to know better."""
    return _while_it_counts(state.get_setting(SAID_RATING))


def _while_it_counts(said: str | None) -> int | None:
    known = queries.rating() if said else None
    enough = known is not None and queries.rated_games(known["time_class"]) >= ENOUGH_GAMES
    return int(said) if said and not enough else None


def current(kept: dict[str, str] | None = None) -> Level:
    """`kept` is what `said()` gave, from a caller who had more to ask of the player's saved work at the same time."""
    kept = said() if kept is None else kept
    known = queries.rating()
    theirs = on_one_scale(known["value"], known["site"]) if known else None
    by_rating = of_rating(theirs) if theirs is not None else None
    said_step, said_number = kept.get(SETTING), _while_it_counts(kept.get(SAID_RATING))
    rating = theirs if said_number is None else said_number
    name = said_step or (of_rating(rating) if rating is not None else UNKNOWN)
    step = STEPS[name]
    works_with = step.typical if rating is None else min(max(rating, step.lowest), step.highest)
    source = "said" if said_step or said_number is not None else "rating" if by_rating else "unknown"
    return Level(name, source, works_with, by_rating)


def reads_numbers() -> bool:
    return current().name in BY_NUMBER


def is_strong() -> bool:
    return current().name in STRONG


def say(name: str | None) -> None:
    """Keep the step the player says they are on, or go back to their rating with None. A rating they said before goes
    when it does not fit."""
    if name is not None and name not in STEPS:
        raise ValueError(f"A level is one of {', '.join(STEPS)}.")
    state.set_setting(SETTING, name)
    before = state.get_setting(SAID_RATING)
    if before and (name is None or of_rating(int(before)) != name):
        state.set_setting(SAID_RATING, None)


def scale_of(site: str | None) -> str | None:
    """The site a rating is from: the one they named, or else where they play."""
    return site or (config.site() if queries.rating() else config.CHESS_COM)


def say_rating(rating: int, site: str | None) -> bool:
    """Keep the rating the player says they have. Whether it counts now. When it does, it says the step too, and one
    they said before is over."""
    state.set_setting(SAID_RATING, str(on_one_scale(rating, scale_of(site))))
    if said_rating() is None:
        return False
    state.set_setting(SETTING, None)
    return True


def is_kept(rating: int, site: str | None) -> bool:
    return state.get_setting(SAID_RATING) == str(on_one_scale(rating, scale_of(site)))


_RATED = (
    r"(?:i'?m|i am|my (?:own |current )?(?:chess |elo |rapid |blitz |lichess |fide )?(?:rating|elo) is)"
    r"(?: currently)?(?: rated)?(?: about| around| roughly| at| now)?(?: an?)? (?P<rating>[1-9]\d{2,3})"
    r"(?: elo| fide| rapid| blitz| rated| rating)*(?: (?:on|in|at) (?P<site>lichess|chess\.?com))?"
)
_IN_PASSING = re.compile(rf"\b{_RATED}(?=\s*(?:$|[,.;:!?)]|(?:and|but|so|who|with|player)\b))", re.I)


def named(message: str, *, alone: bool = False) -> tuple[int, str | None] | None:
    """The rating somebody says is their own in a message, or as all of it (`alone`), and the site it is from."""
    text = " ".join(message.replace("\u2019", "'").split())
    found = re.fullmatch(_RATED, text.strip(" .!"), re.I) if alone else _IN_PASSING.search(text)
    if not found or not STEPS["new"].lowest <= int(found["rating"]) <= 3000:
        return None
    site = (found["site"] or "").lower().replace("chesscom", config.CHESS_COM)
    return int(found["rating"]), site or None

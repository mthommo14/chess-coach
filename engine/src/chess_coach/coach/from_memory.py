"""The lines of an opening that a player keeps and plays from memory, for the button at the end of its lesson.

They are made without a model: `lessons.py` picks the moves and `ideas.py` says what each is for. The coach can make
such a lesson as well, in its own words, when somebody asks for one.
"""

import chess

from chess_coach import ceilings, lessons, openings, state
from chess_coach.coach import facts, ideas, plan
from chess_coach.config import hosted
from chess_coach.stockfish import EngineFailedError

SECONDS = 150.0  # then three lines are enough
HOSTED_SECONDS = ceilings.ONE_DAY_SECONDS / 2  # the same on the hosted copy: half of what an account has for a day


def kept(name: str, side: str) -> dict | None:
    """The newest lesson with lines of this opening for this side."""
    return next((x for x in state.list_lessons() if x["opening"]["name"] == name and x["side"] == side), None)


def lines_of(name: str, side: str, session_id: str) -> dict:
    """What the button gives back: the lines there are, or else new ones. It is only a sentence when there can be none
    now, because a tool that fails hands the message to the coach."""
    try:
        found = kept(name, side) or _make(name, side, session_id)
    except _TooFewError as err:
        says = f"{err} That is too little to practise from memory. You know its moves now, so try them in a game."
        return {"says": says, "summary": "Found too few lines"}
    except (EngineFailedError, openings.BookMissingError, state.FullError) as err:  # their words are for the player
        return {"says": f"I could not make its lines. {err}", "summary": "The lines could not be made"}
    says = "Here are its lines. Play each of them from memory, and it comes back to you after some days."
    return {"lesson": found, "says": says, "summary": f'Opened "{found["title"]}"'}


class _TooFewError(Exception):
    """An opening with too few lines for a lesson, in words for the player."""


def _make(name: str, side: str, session_id: str) -> dict:
    opening = _the(name)
    try:
        draft = lessons.draft(name, side, seconds=HOSTED_SECONDS if hosted() else SECONDS)
    except lessons.TooDeepError:
        why = "is a long line by itself, so there is no room for other answers after it."
        raise _TooFewError(f"{facts.capital(opening)} {why}") from None
    draft["lines"] = [one for one in draft["lines"] if len(one["moves"]) >= lessons.MIN_PLIES]
    if (n := len(draft["lines"])) < lessons.MIN_LINES:
        lines = f"only {n} line{'' if n == 1 else 's'}" if n else "no line"
        raise _TooFewError(f"I found {lines} of {opening} worth knowing by heart.")
    return kept(name, side) or lessons.store(_in_words(draft), session_id)  # it may have been pressed twice


def _the(name: str) -> str:
    """The opening in the middle of a sentence."""
    title = plan.title_of(lessons.find_opening(name))
    return f"the {title[4:]}" if title.startswith("The ") else title


def _in_words(draft: dict) -> dict:
    """The draft with a title, an intro and a sentence for each move."""
    color = lessons.color_of(draft["side"])
    voice = lessons.voice_for(draft["side"])
    for line in draft["lines"]:
        moves = line["moves"]
        told = ideas.line(chess.STARTING_FEN, [m["uci"] for m in moves], color)
        for move, idea in zip(moves, told, strict=True):
            move["note"] = idea.says
        stands = facts.capital(facts.standing(moves[-1]["win"], voice, color))
        moves[-1]["note"] = f"{moves[-1]['note']} {stands}."
    differ = "another way to play it, or another answer" if draft["choice"] else "another answer"
    intro = [f"You have {'White' if color else 'Black'}, and each line shows {differ} that you can meet."]
    if draft["your_record"]:
        intro.append("What your opponents have played most comes first after the main line.")
    intro.append("The moves are from the book of named openings, and after that from Stockfish.")
    title = plan.title_of(openings.book().by_name(draft["opening"]["name"]))
    return draft | {"title": title[: lessons.MAX_TITLE], "intro": " ".join(intro)}

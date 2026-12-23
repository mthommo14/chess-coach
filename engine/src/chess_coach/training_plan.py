"""The plan the player and the coach made together: what each day is for. There is one at a time.

The coach gives the days in their order and where the first one falls. The dates are worked out here, and so is what the
plan says for today and tomorrow, because a model that counts weekdays by itself gets them wrong.
"""

import json
from datetime import date, datetime, timedelta

from chess_coach import config, state

MOST_DAYS = 60
MOST_LETTERS = 300  # for one day


class PlanError(ValueError):
    """What is wrong with a plan, for the coach to put right."""


def _today() -> date:
    return datetime.now(config.time_zone()).date()


def _said(day: date) -> str:
    return f"{day:%A} {day.day} {day:%B}"


def keep(title: str, days: list[str], starts: str = "today", repeats: bool = False) -> dict:
    """A new plan, in the place of the one there was."""
    days = [" ".join(d.split()) for d in days]
    if not 1 <= len(days) <= MOST_DAYS or not all(days):
        raise PlanError(f"Give one text for each day, 1 to {MOST_DAYS} of them. A day off is a day too: Rest.")
    if too_long := next((d for d in days if len(d) > MOST_LETTERS), None):
        raise PlanError(f"A day takes {MOST_LETTERS} letters at most: {too_long[:40]}...")
    try:
        first = _today() + timedelta(days=("today", "tomorrow").index(starts)) if starts in ("today", "tomorrow") \
            else date.fromisoformat(starts)  # fmt: skip
    except ValueError as err:
        raise PlanError("`starts` is today, tomorrow or a date like 2027-01-31.") from err
    state.keep_plan(" ".join(title.split()), json.dumps({"days": days, "first": f"{first}", "repeats": repeats}))
    found = current()
    assert found is not None
    return found


def current() -> dict | None:
    """The plan with a date for each day. One that repeats is told from the week it is in."""
    row = state.current_plan()
    if row is None:
        return None
    kept = json.loads(row["days_json"])
    first, count = date.fromisoformat(kept["first"]), len(kept["days"])
    if kept["repeats"] and (gone := (_today() - first).days) >= count:
        first += timedelta(days=gone // count * count)
    dates = [first + timedelta(days=i) for i in range(count)]
    return {
        "id": row["id"], "title": row["title"], "repeats": kept["repeats"], "created_at": row["created_at"],
        "days": [{"on": f"{on}", "what": what} for on, what in zip(dates, kept["days"], strict=True)],
        "today": f"{_today()}",
    }  # fmt: skip


def on(plan: dict, ahead: int = 0) -> str | None:
    """What the plan has for today, or for the day so many days ahead."""
    asked = _today() + timedelta(days=ahead)
    days = plan["days"]
    if plan["repeats"] and asked >= date.fromisoformat(days[0]["on"]):
        return days[(asked - date.fromisoformat(days[0]["on"])).days % len(days)]["what"]
    return next((d["what"] for d in days if d["on"] == f"{asked}"), None)


def _sentence(text: str) -> str:
    return text if text[-1] in ".!?" else f"{text}."


def says(plan: dict, ahead: int = 0) -> str:
    """What it has for that day, in words that are right as they stand."""
    what, day = on(plan, ahead), _today() + timedelta(days=ahead)
    name = {0: "Today", 1: "Tomorrow"}.get(ahead, "Then")
    if what:
        return f"{name}, {_said(day)}: {_sentence(what)}"
    first, last = (date.fromisoformat(plan["days"][i]["on"]) for i in (0, -1))
    if day < first:
        return f'Your plan "{plan["title"]}" begins on {_said(first)}: {_sentence(plan["days"][0]["what"])}'
    return f'Your plan "{plan["title"]}" ended on {_said(last)}.'


def whole(plan: dict) -> str:
    """All of it, one line for each day."""
    lines = [f"- **{_said(date.fromisoformat(d['on']))}** {_sentence(d['what'])}" for d in plan["days"]]
    again = "\n\nThen it starts over." if plan["repeats"] else ""
    return f"{plan['title'].rstrip('.')}:\n\n" + "\n".join(lines) + again

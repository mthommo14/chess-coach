"""What somebody with an account of their own may use of the hosted copy, which everyone shares, and the words for it
when that is used up. The owner's players are not in here: they have the whole of what is left.

**The coach's money.** A question costs up to 0.27 cents and usually half of that, and a cent at the least is set aside
before each call (`coach/paid.py`), so a day of 3 cents is some 8 to 15 questions.

**Stockfish on the server.** Vercel's free plan has 4 processor hours a month, which is 480 seconds a day for everything
the site does, and the whole site can stop when they are gone. `engine/README.md` has what one visit takes: 10 to 17
seconds of Stockfish and 7 to 10 of Python, on a laptop. So 300 seconds of Stockfish leave Python its part of the 480.
Nobody but the owner gets the last 100 of them, and one account has enough for three visits, or for one or two on a
processor half as fast.
"""

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from chess_coach import words

DAYS = 30  # what a month is here: today and the 29 days before it, from midnight UTC

ONE_DAY_USD = 0.03  # one account
ONE_MONTH_USD = 0.20
ALL_DAY_USD = 0.10  # all accounts but the owner's together
ALL_MONTH_USD = 1.50

ONE_DAY_SECONDS = 60.0  # one account
ALL_DAY_SECONDS = 200.0  # all accounts but the owner's together
SITE_DAY_SECONDS = 300.0  # with the owner


class OverBudgetError(RuntimeError):
    """There is no money left for a call of a model, until `until`. The words are for the player."""

    def __init__(self, says: str, until: datetime, zone: ZoneInfo) -> None:
        super().__init__(f"{says} It is back {words.moment(until, zone)}.")
        self.until = until


def midnight(days: int = 1) -> datetime:
    """When the day that is so many days from today begins, in UTC, by which every day here goes."""
    return datetime.combine(datetime.now(UTC).date() + timedelta(days), time(), UTC)


def first_day() -> date:
    """The first day that still counts for the month."""
    return datetime.now(UTC).date() - timedelta(DAYS - 1)


def is_over(spent: float, more: float, most: float) -> bool:
    """Whether `more` does not fit any longer. Ten cents can add up to a hair above ten cents."""
    return round(spent + more - most, 9) > 0


def room_again(spent: dict[str, float], more: float, most: float) -> datetime | None:
    """When `more` fits under `most` for the month, or None when it does now. `spent` is what each day took, by its date
    as YYYY-MM-DD."""
    if not is_over(sum(spent.values()), more, most):
        return None
    for days in range(1, DAYS):
        counts = f"{first_day() + timedelta(days)}"
        if not is_over(sum(usd for day, usd in spent.items() if day >= counts), more, most):
            return midnight(days)
    return midnight(DAYS)


def find_money(own: dict[str, float], everyone: dict[str, float], usd: float, zone: ZoneInfo, day_usd: float) -> None:
    """Raise OverBudgetError unless a call of `usd` fits under every ceiling of an account. `own` is what each day of
    the month took for this account, `everyone` for all accounts but the owner's, and `day_usd` is the most that these
    may have today."""
    today = f"{datetime.now(UTC).date()}"
    reached = []
    if is_over(own.get(today, 0), usd, ONE_DAY_USD):
        reached.append((midnight(), "You have used your part of the coach for today."))
    if until := room_again(own, usd, ONE_MONTH_USD):
        reached.append((until, f"You have used your part of the coach for {DAYS} days."))
    if is_over(everyone.get(today, 0), usd, min(ALL_DAY_USD, day_usd)):
        reached.append((midnight(), "Everyone here together has used up the coach for today."))
    if until := room_again(everyone, usd, ALL_MONTH_USD):
        reached.append((until, f"Everyone here together has used up the coach for {DAYS} days."))
    if reached:
        until, says = max(reached, key=lambda one: one[0])
        raise OverBudgetError(says, until, zone)

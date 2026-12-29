"""Puzzles that went wrong come back after a while, and later again each time they are solved.

This is spaced repetition kept simple: four waits, worked out from the recorded attempts, so there is nothing more to
store. A puzzle is wrong when it was not solved at the first try. A good move that is not the answer is not wrong.
"""

from datetime import UTC, datetime, time, timedelta

from chess_coach import config

WAITS = (1, 3, 7, 21)  # days after it went wrong, and after each time it was solved
MORNING = time(4)  # when a day begins, so that one evening is not two days for who plays past midnight


def schedule(attempts: list[dict]) -> dict[str, datetime]:
    """When each puzzle that went wrong comes back, from `state.attempts()`. One that was solved after every wait is
    done with. Solving it before it is due proves little, so that changes nothing, and neither does skipping it. When
    one that was due ended with a good move, it comes back after the same wait again.

    It is due from the morning of its day on: who comes at nine in the evening and then at eight has slept on it."""
    zone, night = config.time_zone(), timedelta(hours=MORNING.hour)

    def after(wait: int, at: datetime) -> datetime:
        day = (at.astimezone(zone) - night).date() + timedelta(days=WAITS[wait])
        return datetime.combine(day, MORNING, zone)

    back: dict[str, tuple[int, datetime]] = {}  # puzzle id: which wait it is in, and when that is over
    for one in attempts:
        puzzle, at = one["puzzle_id"], datetime.fromisoformat(one["created_at"])
        if one["result"] == "skipped":
            continue
        is_due, good = puzzle in back and at >= back[puzzle][1], one["result"] == "good"
        if not good and not one["first_try"]:
            wait = 0
        elif is_due:
            wait = back[puzzle][0] + (0 if good else 1)
        else:
            continue
        back.pop(puzzle, None)  # it goes to the end, so that those of one morning stand in the order they were tried
        if wait < len(WAITS):
            back[puzzle] = (wait, after(wait, at))
    return {puzzle: due for puzzle, (_, due) in back.items()}


def due(back: dict[str, datetime]) -> list[str]:
    """The puzzles whose wait is over, the longest overdue first, and those of one morning as they were tried."""
    now = datetime.now(UTC)
    return sorted((puzzle for puzzle, at in back.items() if at <= now), key=back.__getitem__)


def next_after(back: dict[str, datetime]) -> datetime | None:
    """When the next puzzle that is still waiting is due."""
    now = datetime.now(UTC)
    return min((at for at in back.values() if at > now), default=None)

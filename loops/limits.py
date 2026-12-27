"""How much of the Claude plan is used, and when the loops stop so that the owner keeps some for himself.

T3 Code writes what Claude says about the limit into its event log. The newest of those lines is read, and nothing else
of the log.
"""

import json
import re
import time
from datetime import datetime
from pathlib import Path

LOGS = Path.home() / ".t3" / "userdata" / "logs" / "provider"
STOP = 0.85  # of the week: the rest is the owner's
SPREAD = 0.12  # how far the loops may be ahead of an even week
WEEK = 7 * 86400
INFO = re.compile(r'"unifiedWindows":\{"seven_day":\{"utilization":([\d.]+),"resetsAt":(\d+)')


def newest() -> tuple[float, float, float] | None:
    """The share of the week that is used, when the week ends, and when Claude said so."""
    files = sorted(LOGS.glob("events.*"), key=lambda f: -f.stat().st_mtime)[:12] if LOGS.exists() else []
    best = None
    for file in files:
        with file.open("rb") as f:
            f.seek(max(0, file.stat().st_size - 20_000_000))
            text = f.read().decode("utf-8", "replace")
        for m in INFO.finditer(text):
            said = re.search(r'"written_at":"([^"]+)"', text[m.end() : m.end() + 1500])
            at = datetime.fromisoformat(said[1]).timestamp() if said else 0.0
            if best is None or at > best[2]:
                best = (float(m[1]), float(m[2]), at)
    return best


def too_much(now: float | None = None) -> str:
    """Why no round may start, or nothing. An unknown limit stops nothing: T3 has not heard of one lately."""
    now, found = now or time.time(), newest()
    if found is None or now > found[1]:
        return ""
    used, ends, _ = found
    gone = 1 - (ends - now) / WEEK
    if used >= STOP:
        return f"{used:.0%} of the week's limit is used. The rest is the owner's: no round until {_day(ends)}."
    if used > gone + SPREAD:
        return f"{used:.0%} of the week's limit is used and {gone:.0%} of the week is over. Wait for it to catch up."
    return ""


def words() -> str:
    found = newest()
    return f"{found[0]:.0%} used, new on {_day(found[1])}" if found else "not known"


def _day(at: float) -> str:
    return f"{datetime.fromtimestamp(at):%d %b, %H:%M}"


if __name__ == "__main__":
    print(json.dumps({"newest": newest(), "words": words(), "stop": too_much()}))

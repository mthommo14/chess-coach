"""How good the coach's answers are, before and after a change.

Both versions get the same conversations through the app's own chat, with Claude in the place of the paid model
(`talks/ask.py`, `talks/standin.py`), and Claude marks both without knowing which is which (`talks/marks.py`).

- The goal is the mark of what the round has not read: the conversations to confirm on, in both wordings, and those to
  try on in other words. One pair is one conversation, however often it was asked.
- The conversations to try on, as they are written, are what a round reads. They only have to get no worse: the worst
  of them would do better by luck alone the next time.
- A request that both versions send alike has one answer for both, so what a change does not touch differs by nothing.
- It asks once with every wording. Without a gain it stops there. With one it asks again as often, and all of it is
  counted together: nobody stops at a lucky moment.
- The base is asked once a day for each state of its code, and afresh after every change that landed.
"""

import hashlib
import json
import statistics
from collections.abc import Callable, Iterable
from datetime import date
from pathlib import Path

from loops import heavy, places
from loops.talks import marks, standin
from loops.talks.ask import Ask, Stand, ask

TRY_ON = ("rule", "endgame", "game", "puzzle", "nerves", "meant", "talk")  # as in evals/loop.py
AS_WRITTEN, OTHER_WORDS = 1, 2
AGAIN = 2  # the second time round has the numbers 3 and 4
REAL = 0.01  # of the mark, which goes from 0 to 1
TIMED = 6  # conversations that are played again for the time the code takes
TIMES = 2


def kinds() -> dict[str, str]:
    """What each conversation is about, read without loading any coach."""
    import tomllib

    folder = places.BASE / "engine" / "evals" / "threads" / "tuning"
    return {f.stem: tomllib.loads(f.read_text(encoding="utf-8"))["kind"] for f in sorted(folder.glob("*.toml"))}


def shown(about: dict[str, str]) -> list[Ask]:
    """What a round may read."""
    return [(name, AS_WRITTEN) for name, kind in about.items() if kind in TRY_ON]


def apart(about: dict[str, str], again: int = 0) -> list[Ask]:
    """What decides, and what no round may read."""
    out = [(name, OTHER_WORDS + again) for name in about]
    return out + [(name, AS_WRITTEN + again) for name, kind in about.items() if kind not in TRY_ON]


# ---------- which version ----------


def key(checkout: Path) -> str:
    """The state of a coach: its code, the questions, and the day, because the made-up player's games get older."""
    here = [places.git("rev-parse", "HEAD:engine/src", at=checkout)]
    here += [places.git("rev-parse", f"HEAD:{what}", at=places.BASE) for what in ("loops/talks", "engine/evals")]
    return f"{date.today():%m%d}-{hashlib.sha256(' '.join(here).encode()).hexdigest()[:12]}"


# ---------- the numbers ----------


def _own_seconds(talk: dict) -> float:
    """What the app itself took for an answer, without the time that it waited for a model."""
    waited = [sum(s["seconds"] for s in t["steps"] if s["step"] == "model") for t in talk["traces"]]
    return statistics.fmean(max(0.0, t["seconds"] - w) for t, w in zip(talk["turns"], waited, strict=True))


def _model_steps(talk: dict) -> list[dict]:
    return [s for t in talk["traces"] for s in t["steps"] if s["step"] == "model"]


def _per_answer(count: Callable[[dict], float]) -> Callable[[dict, dict], float]:
    return lambda talk, _: count(talk) / len(talk["turns"])


COUNTS: dict[str, tuple[Callable[[dict, dict], float], dict]] = {
    "checks by code that did not hold": (lambda _, row: len(row["failed"]), {"real": 0.05, "absolute": True}),
    "tool calls": (_per_answer(lambda talk: len(talk["calls"])), {"real": 0.1, "unit": "an answer"}),
    "calls of the model": (_per_answer(lambda talk: len(_model_steps(talk))), {"real": 0.05, "unit": "an answer"}),
    "tokens in": (_per_answer(lambda talk: sum(s["fresh"] for s in _model_steps(talk))),
                  {"real": 0.05, "unit": "an answer"}),
    "standing instructions": (lambda _, row: row["standing"], {"real": 0.03, "unit": "characters"}),
}  # fmt: skip


def _counted(count: Callable[[dict, dict], float], stand: Stand, asks: Iterable[Ask]) -> dict[str, float]:
    return by_name(asks, lambda one: count(stand.talk(one), stand.row(one)))


def by_name(asks: Iterable[Ask], value: Callable[[Ask], float]) -> dict[str, float]:
    """One number for each conversation, the mean of every time it was asked."""
    out: dict[str, list[float]] = {}
    for one in asks:
        out.setdefault(one[0], []).append(value(one))
    return {name: statistics.fmean(values) for name, values in out.items()}


def paired(a: dict[str, float], b: dict[str, float], better: str, role: str, **more: object) -> dict:
    names = sorted(a)
    return {"a": [a[n] for n in names], "b": [b[n] for n in names], "better": better, "role": role} | more


def touched(a: Stand, b: Stand, asks: Iterable[Ask]) -> set[str]:
    """The conversations in which the two versions did not send the model the same, or did not tell the player so."""

    def told(stand: Stand, one: Ask) -> str:
        turns = [(t["said"], t["shown"]) for t in stand.talk(one)["turns"]]
        return standin.without_chance(json.dumps(turns, sort_keys=True))

    def alone(row: dict) -> bool:
        return row["shared"] < row["asked"]

    return {one[0] for one in asks if alone(b.row(one)) or told(a, one) != told(b, one)}


# ---------- the measure ----------


def _both(a: Stand, b: Stand, asks: list[Ask]) -> tuple[dict[Ask, dict], dict[Ask, dict]]:
    with heavy.slots(1):
        ask(a, asks)
        ask(b, asks, against=a)
    return marks.mark(a, asks), marks.mark(b, asks)


def _seconds(a: Stand, b: Stand, names: list[str], work: Path) -> dict:
    """The time of the code alone: both play the same conversations again with the answers that they got before, in
    turns, with nothing heavy beside them."""
    found: dict[str, list[float]] = {"a": [], "b": []}
    asks = [(name, OTHER_WORDS) for name in names]
    with heavy.slots(heavy.SLOTS):
        for time in range(TIMES):
            for side, stand in (("a", a), ("b", b)):
                again = Stand(stand.checkout, work / f"time-{side}{time}")
                ask(again, asks, against=stand, workers=1)
                found[side] += [_own_seconds(again.talk(one)) for one in asks]
    return found


def run(a: Path, b: Path, work: Path) -> dict:
    about = kinds()
    kept, mine = places.HOME / "coach" / key(a), work / f"coach-{key(b)}"
    base, new = Stand(a, kept / "apart"), Stand(b, mine / "apart")
    base_shown, new_shown = Stand(a, kept / "shown"), Stand(b, mine / "shown")

    asks = apart(about)
    was, now = _both(base, new, asks)
    was_shown, now_shown = _both(base_shown, new_shown, shown(about))
    gained = statistics.fmean(now[one]["mark"] - was[one]["mark"] for one in asks) > 0
    if gained:
        moved = touched(base, new, asks)
        more = [one for one in apart(about, AGAIN) if one[0] in moved]
        was_too, now_too = _both(base, new, more)
        was, now, asks = was | was_too, now | now_too, asks + more

    def mark(of: dict[Ask, dict]) -> Callable[[Ask], float]:
        return lambda one: of[one]["mark"]

    out = {
        "mark of what the round has not read": paired(
            by_name(asks, mark(was)), by_name(asks, mark(now)), "more", "goal", real=REAL, absolute=True),
        "mark of what it has read": paired(
            by_name(shown(about), mark(was_shown)), by_name(shown(about), mark(now_shown)), "more", "guard",
            real=REAL, absolute=True),
        "conversations with something false": paired(
            by_name(asks, lambda one: bool(was[one]["false"])), by_name(asks, lambda one: bool(now[one]["false"])),
            "less", "guard", real=0.03, absolute=True),
    }  # fmt: skip
    for name, (count, more) in COUNTS.items():
        a_side, b_side = (_counted(count, stand, asks) for stand in (base, new))
        out[name] = paired(a_side, b_side, "less", "guard", **more)
    if gained:  # it takes the whole computer, so only for what may land
        found = _seconds(base, new, sorted(about)[:: max(1, len(about) // TIMED)][:TIMED], mine)
        out["seconds of the code"] = found | {"better": "less", "role": "guard", "real": 0.15, "unit": "s an answer"}
    return out

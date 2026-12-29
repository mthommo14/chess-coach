"""How good the coach's answers are, before and after a change.

Both versions get the same conversations through the app's own chat, with Claude in the place of the paid model
(`talks/ask.py`, `talks/standin.py`), and Claude marks both without knowing which is which (`talks/marks.py`).

- The goal is the mark of what the round has not read: the conversations to confirm on, in both wordings, and those to
  try on in other words. One pair is one conversation, however often it was asked.
- The conversations to try on, as they are written, are what a round reads. They only have to get no worse: the worst
  of them would do better by luck alone the next time.
- A request that both versions send alike has one answer for both, so what a change does not touch differs by nothing.
- It asks once with every wording. Without a gain that counts it stops there. With one it asks what the change touched
  again, up to three times when that is little, and all of it is counted together: how often is settled by how much was
  touched and never by what came out, so nobody stops at a lucky moment.
- A second judgement of a round keeps the answers of the first wherever the coach still sends the same.
- `coach.md` in the work folder of the round says how far the change reached, without a name.
- The base is asked once a day for each state of its code, and afresh after every change that landed.

    python -m loops.measures.coach try <name> [...]   the coach of this checkout as it lies there, beside the one that
                                                      was asked last: only conversations that a round may read
    python -m loops.measures.coach held-out           the sealed conversations, with their mean mark and nothing else
"""

import argparse
import hashlib
import json
import statistics
import sys
import time
from collections.abc import Callable, Iterable
from datetime import date
from pathlib import Path

from loops import heavy, places, verdict
from loops.talks import marks, standin
from loops.talks.ask import Ask, Stand, ask

TRY_ON = ("rule", "endgame", "game", "puzzle", "nerves", "meant", "talk")  # as in evals/loop.py
AS_WRITTEN, OTHER_WORDS = 1, 2
AGAIN = 2  # the second time round has the numbers 3 and 4, the third 5 and 6
MOST_TIMES = 3  # that what was touched is asked again. More than that brings nothing (`coach.md`)
REAL = 0.01  # of the mark, which goes from 0 to 1
WORTH_MORE = REAL / 2  # what the first time round has to gain before the second is asked
TIMED = 6  # conversations that are played again for the time the code takes
TIMES = 2
SLOWER = 0.5  # seconds for each answer: a twentieth of the 9.6 that one takes with the paid model
GOAL = "mark of what the round has not read"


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


def timed(about: dict[str, str]) -> list[str]:
    """The conversations that are played again for the time of the code: a few of all kinds."""
    return sorted(about)[:: max(1, len(about) // TIMED)][:TIMED]


def touched(a: Stand, b: Stand, asks: Iterable[Ask]) -> set[str]:
    """The conversations in which the two versions did not send the model the same, or did not tell the player so."""

    def told(stand: Stand, one: Ask) -> str:
        turns = [(t["said"], t["shown"]) for t in stand.talk(one)["turns"]]
        return standin.without_chance(json.dumps(turns, sort_keys=True))

    def alone(row: dict) -> bool:
        return row["shared"] < row["asked"]

    return {one[0] for one in asks if alone(b.row(one)) or told(a, one) != told(b, one)}


def times(moved: set[str], asks: list[Ask]) -> int:
    """How often what the change touched is asked again: as often as asking everything once more would cost."""
    return max(1, min(MOST_TIMES, len(asks) // max(1, sum(name in moved for name, _ in asks))))


def reach(moved: set[str], was: dict[str, float], now: dict[str, float]) -> str:
    """How far the change came, for the round that made it. No name and no kind: those would teach the test."""
    gains = [now[name] - was[name] for name in moved]
    said = f"Of {len(was)} conversations that no round reads, the change touched {len(moved)}."
    if gains:
        said += f" The mark moved by {statistics.fmean(gains):+.3f} in each, {sum(g > 0 for g in gains)} of them up."
    return said


# ---------- the measure ----------


def _asked(*pairs: tuple[Stand, Stand, list[Ask]]) -> list[tuple[dict[Ask, dict], dict[Ask, dict]]]:
    """The marks of both versions for each list of asks. It waits for its turn on this computer once, and only when
    something was not asked yet."""
    todo = [(stand, against, asks) for a, b, asks in pairs for stand, against in ((a, None), (b, a))]
    if any(not stand.has(one) for stand, _, asks in todo for one in asks):
        with heavy.slots(1):
            for stand, against, asks in todo:
                ask(stand, asks, against=against)
    return [(marks.mark(a, asks), marks.mark(b, asks)) for a, b, asks in pairs]


def _seconds(a: Stand, b: Stand, names: list[str], work: Path) -> dict:
    """The time of the code alone: both play the same conversations again with the answers that they got before, in
    turns, with nothing heavy beside them. One pair is one conversation, as everywhere here."""
    found: dict[str, dict[Ask, list[float]]] = {"a": {}, "b": {}}
    asks = [(name, OTHER_WORDS) for name in names]
    with heavy.slots(heavy.SLOTS):
        for turn in range(TIMES):
            for side, stand in (("a", a), ("b", b)):
                again = Stand(stand.checkout, work / f"time-{side}{turn}")
                ask(again, asks, against=stand, workers=1)
                for one in asks:
                    found[side].setdefault(one, []).append(_own_seconds(again.talk(one)))
    took = {side: by_name(asks, lambda one, of=of: statistics.fmean(of[one])) for side, of in found.items()}
    return paired(took["a"], took["b"], "less", "guard", real=SLOWER, absolute=True, unit="s an answer")


def run(a: Path, b: Path, work: Path) -> dict:
    about = kinds()
    kept, mine = places.HOME / "coach" / key(a), work / f"coach-{key(b)}"
    had = sorted((f for f in work.glob("coach-*") if f.is_dir() and f != mine), key=lambda f: -f.stat().st_mtime)
    base, base_shown = Stand(a, kept / "apart"), Stand(a, kept / "shown")
    new, new_shown = (Stand(b, mine / part, before=tuple(f / part for f in had)) for part in ("apart", "shown"))

    asks = apart(about)
    (was, now), (was_shown, now_shown) = _asked((base, new, asks), (base_shown, new_shown, shown(about)))
    moved = touched(base, new, asks)
    if statistics.fmean(now[one]["mark"] - was[one]["mark"] for one in asks) >= WORTH_MORE:
        turns = range(1, times(moved, asks) + 1)
        more = [one for turn in turns for one in apart(about, AGAIN * turn) if one[0] in moved]
        [(was_too, now_too)] = _asked((base, new, more))
        was, now, asks = was | was_too, now | now_too, asks + more

    def mark(of: dict[Ask, dict]) -> Callable[[Ask], float]:
        return lambda one: of[one]["mark"]

    before, after = by_name(asks, mark(was)), by_name(asks, mark(now))
    places.write(work / "coach.md", f"# How far the change came\n\n{reach(moved, before, after)}\n")
    out = {
        GOAL: paired(before, after, "more", "goal", real=REAL, absolute=True),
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
    if verdict.compare(out[GOAL])["said"] == "better":  # it takes the whole computer, so only for what may land
        out["seconds of the code"] = _seconds(base, new, timed(about), mine)
    return out


# ---------- by hand ----------


def _last_shown() -> Stand | None:
    """The answers that a round reads, as the coach of `loops` gave them last."""
    folders = sorted((places.HOME / "coach").glob("*/shown/marks"), key=lambda f: f.stat().st_mtime)
    return Stand(places.BASE, folders[-1].parent) if folders else None


def _try(names: list[str]) -> str:
    """A quick look for the one who mends, with no more than a hint of a number: one answer is mostly luck."""
    may = dict(shown(kinds()))
    if odd := [n for n in names if n not in may]:
        raise SystemExit(f"Not to be read or tried by a round: {', '.join(odd)}. These are: {', '.join(sorted(may))}")
    asks = [(name, AS_WRITTEN) for name in names]
    before, now = _last_shown(), Stand(places.BASE, places.HOME / "work" / f"try-{time.strftime('%m%d-%H%M%S')}")
    ask(now, asks, against=before, workers=3)
    found, out = marks.mark(now, asks), [f"The answers are in {now.talks}"]
    for one, m in found.items():
        had = marks.file(before, one) if before else None
        was = f"{json.loads(had.read_text(encoding='utf-8'))['mark']:.2f} before, " if had and had.exists() else ""
        out += [f"{one[0]}: {was}{m['mark']:.2f} now", *(f"  - {p['text']}" for p in m["points"] if not p["met"])]
        out += [f"  - FALSE: {w['quote']}: {w['why']}" for w in m["false"]]
    return "\n".join(out)


def _held_out() -> str:
    """For whoever decides what goes live, once. It says one number, because more would teach the test."""
    folder = places.BASE / "engine" / "evals" / "threads" / "held_out"
    asks = [(f.stem, AS_WRITTEN) for f in sorted(folder.glob("*.toml"))]
    stand = Stand(places.BASE, places.HOME / "coach" / key(places.BASE) / "sealed")
    with heavy.slots(1):
        ask(stand, asks)
    found = [m["mark"] for m in marks.mark(stand, asks).values()]
    return f"{statistics.fmean(found):.3f} over {len(found)} sealed conversations"


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="what", required=True)
    sub.add_parser("try").add_argument("names", nargs="+")
    sub.add_parser("held-out")
    args = ap.parse_args()
    print(_try(args.names) if args.what == "try" else _held_out())


if __name__ == "__main__":
    main()

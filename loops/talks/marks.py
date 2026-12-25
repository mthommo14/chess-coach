"""Claude's marks for conversations that were asked (`ask.py`): which points each answer met, and whether all of it is
true. The points and the words that ask for them are those of `evals/marking.py` and `evals/judge.py`.

- Every conversation is marked twice, and a third time where the two do not agree about a point. Then the point has
  what most of them say: a marker changes its mind about close calls.
- A conversation in which the judge finds something false is judged again, and counts as false only when it is found
  twice.
- What was marked once is kept by what the marker was shown, so two versions of the coach that said the same have the
  same mark, and nobody pays twice for it.

For every conversation it leaves `marks/<name>.<n>.json` in the folder of the run.
"""

import argparse
import asyncio
import hashlib
import json
import statistics
import sys
import time
from collections.abc import Iterable
from pathlib import Path

from loops import places
from loops.talks import child, spent, standin
from loops.talks.ask import Ask, Stand

KEPT = places.HOME / "marks"  # what Claude said, by a checksum of what it was shown
AT_ONCE = 8


def mark(stand: Stand, asks: Iterable[Ask]) -> dict[Ask, dict]:
    """The marks of these conversations, made where they are missing."""
    asks = list(asks)
    todo = {"home": str(stand.home), "asks": [a for a in asks if not file(stand, a).exists()],
            "questions": str(stand.questions)}  # fmt: skip
    if todo["asks"] and child.run("marks", todo, stand.home):
        raise child.BrokenError(f"Not everything could be marked. See {stand.home / 'marks.log'}.")
    return {a: json.loads(file(stand, a).read_text(encoding="utf-8")) for a in asks}


def file(stand: Stand, ask: Ask) -> Path:
    return stand.home / "marks" / f"{ask[0]}.{ask[1]}.json"


# ---------- what most of them say ----------


def differ(a: list[dict], b: list[dict]) -> bool:
    """Whether two readings of one conversation do not agree about some point."""
    return any(bool(x[at]) != bool(y[at]) for x, y in zip(a, b, strict=True) for at in x)


def most(readings: list[list[dict]]) -> list[dict]:
    """What most readings say of each point: the words that one of them gave for a yes, or False."""
    out = []
    for turn in zip(*readings, strict=True):
        said = {at: [one[at] for one in turn] for at in turn[0]}
        out.append({at: next(filter(None, all_)) if sum(map(bool, all_)) * 2 > len(all_) else False
                    for at, all_ in said.items()})  # fmt: skip
    return out


# ---------- the program that marks ----------


def _sum(*shown: str) -> str:
    """Of what Claude is shown, without the names and times that code made up while the coach ran."""
    return hashlib.sha256(standin.without_chance("\n".join(shown)).encode()).hexdigest()[:24]


class Kept:
    """What Claude said about one text, in a file of its own."""

    def __init__(self, kind: str, *shown: str):
        self.file = KEPT / kind / f"{_sum(*shown)}.json"
        self.said: list = json.loads(self.file.read_text(encoding="utf-8")) if self.file.exists() else []

    def add(self, one: object) -> None:
        self.said.append(one)
        places.write(self.file, json.dumps(self.said, ensure_ascii=False, indent=1))


async def _readings(thread: object, talk: dict) -> list[list[dict]]:
    from evals import marking, threads

    turns = range(len(talk["turns"]))
    states, asked = [marking.given(thread, talk, i) for i in turns], [threads.points(thread, i) for i in turns]
    kept = Kept("points", marking.MODEL, marking.FOR_CLAUDE, marking.paper(states, asked))
    while len(kept.said) < 2 or (len(kept.said) == 2 and differ(*kept.said)):
        kept.add(await marking.by_claude(states, asked, marking.MODEL, thread.name))
    return kept.said


async def _wrong(talk: dict) -> list[dict]:
    """What is false in it, in words of the coach: seen by two judges, or nothing."""
    from evals import judge, marking

    kept = Kept("truth", marking.MODEL, judge.SYSTEM, judge.brief(talk))
    while not kept.said or (len(kept.said) < 2 and not kept.said[0]["true"]):
        kept.add(await judge.judge(talk, marking.MODEL))
    said = [one for one in kept.said if not one["true"]]
    return said[-1]["wrong"] if len(said) == 2 else []


async def _one(home: Path, name: str, n: int, gate: asyncio.Semaphore) -> None:
    from evals import marking, threads

    talk = json.loads((home / "talks" / f"{name}.{n}.json").read_text(encoding="utf-8"))
    thread = threads.threads_by_name()[name]
    async with gate:
        readings = await _readings(thread, talk)
    async with gate:
        wrong = await _wrong(talk)
    points, turns = [], []
    for i, yes in enumerate(most(readings)):
        found = marking.marks(thread, i, yes)
        turns.append(marking.of_turn(found))
        whole = sum(m.point.weight for m in found if not m.never)
        for at, one in zip(yes, found, strict=True):
            part = marking.NEVER_COSTS if one.never else 1 / whole
            points.append({"turn": i, "at": at, "text": one.point.text, "never": one.never, "own": one.own,
                           "met": one.good, "words": yes[at] or "", "cost": one.point.weight * part / len(talk["turns"])
                           if not one.good else 0.0})  # fmt: skip
    out = {"mark": statistics.fmean(turns), "turns": turns, "points": points, "false": wrong,
           "readings": len(readings), "differed": differ(*readings[:2])}  # fmt: skip
    places.write(home / "marks" / f"{name}.{n}.json", json.dumps(out, ensure_ascii=False, indent=1))
    print(f"{out['mark']:.2f}  {name}.{n}{'  FALSE' if wrong else ''}", flush=True)


async def _all(home: Path, asks: list[Ask]) -> None:
    gate = asyncio.Semaphore(AT_ONCE)
    done = await asyncio.gather(*(_one(home, *ask, gate) for ask in asks), return_exceptions=True)
    if bad := [err for err in done if err]:
        raise bad[0]


def main() -> None:
    from chess_coach.coach import engine
    from evals import world

    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("todo", type=Path)
    todo = json.loads(ap.parse_args().todo.read_text(encoding="utf-8"))
    child.read_from(todo["questions"])
    data, home, began = places.HOME / "marks" / "data", Path(todo["home"]), time.time()
    data.mkdir(parents=True, exist_ok=True)
    world.use(data)  # for the engine that the judge may ask
    spent.count(home / "tokens.jsonl")
    try:
        asyncio.run(_all(home, [tuple(a) for a in todo["asks"]]))
    finally:
        engine.close()  # or this program would wait for the judge's Stockfish for ever
    print(f"{len(todo['asks'])} marked in {time.time() - began:.0f} s", flush=True)


if __name__ == "__main__":
    main()

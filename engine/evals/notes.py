"""Does the coach get the right notes for a question? The two measures of that which cost next to nothing, because no
coach is asked.

    uv run python -m evals.notes choosing      what Jev lets in, of the passages that the search found
    uv run python -m evals.notes finding       whether the passage that answers is among those that Jev looks at

`choosing.jsonl` has 46 questions with 28 passages each. Which of them answer the question, and which have a part of the
answer, was marked by hand before Jev had seen one. A question gets 1 when a passage that answers it goes in, or when
none goes in where none answers. Every passage that goes in and says nothing of what was asked takes a quarter off.
A passage of a note stands there by its id and a checked answer by its question, so one that was reworded since is left
out. `finding` takes the questions of `finding.py`, which says more about the search.

Jev is asked as in the app, for less than a cent, with the OPENROUTER_API_KEY and CHESS_COACH_JEV=1. `--out` writes the
points of every question, for `loop.py` to hold two versions of the harness against each other.
"""

import argparse
import asyncio
import hashlib
import json
import statistics
import sys
import tempfile
from pathlib import Path

from chess_coach import state
from chess_coach.coach import jev, streams
from chess_coach.shelf import passages
from chess_coach.shelf.finding import Found
from evals import finding, money, world
from evals.bank_cases import set_level

HERE = Path(__file__).with_name("choosing.jsonl")
USELESS_COSTS = 0.25
TIMES = 5  # that Jev may be late before this gives up


def found() -> dict:
    places = finding.run()["joined", "all"]
    return {"scores": [float(at is not None and at <= streams.CANDIDATES) for at in places], "seen": places}


def points(taken: set[str], right: set[str], part: set[str]) -> float:
    """For what went in, where `right` answers the question and `part` says a part of the answer."""
    good = bool(taken & right) if right else not taken
    return good - USELESS_COSTS * len(taken - right - part)


async def chosen() -> dict:
    """The choice of `streams.gather` itself, over the passages that the search had found when they were marked. `asked`
    is a mark of everything that Jev was sent, so that a change which Jev never sees can be told from one it does."""
    notes = passages.of_notes()
    by_name = notes | {p.title: p for p in notes.values() if p.kind == "answer"}
    decide, sent = jev.decide, set()
    there: list[Found] = []

    async def listening(about, questions, **more):
        sent.add(json.dumps([about, questions], sort_keys=True))
        return await decide(about, questions, **more)

    jev.decide, streams.shelf.find = listening, lambda *_, **__: there
    scores, seen = [], []
    for row in map(json.loads, HERE.read_text(encoding="utf-8").splitlines()):
        set_level(row["level"])
        there = [Found(by_name[name], 0.0) for name in row["found"] if name in by_name]
        right, part = ({by_name[name].id for name in row[of] if name in by_name} for of in ("answers", "a_part"))
        for _ in range(TIMES):
            context = await streams.gather(streams.Asked(row["q"], tuple(row["before"]) if "before" in row else None))
            if context and context.chosen:
                break
        else:
            sys.exit(f"Jev did not answer {TIMES} times in a row.")
        taken = {p.id for p in context.passages}
        scores.append(points(taken, right, part))
        seen.append(sorted(taken))
    return {"scores": scores, "seen": seen, "asked": hashlib.sha256("".join(sorted(sent)).encode()).hexdigest()}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["choosing", "finding"])
    ap.add_argument("--data", type=Path, help="a data folder with the shelf, which `finding` needs")
    ap.add_argument("--out", type=Path)
    args = ap.parse_args()
    world.use(args.data or Path(tempfile.mkdtemp()))
    state.init()
    before = state.spent_today()
    told = found() if args.what == "finding" else asyncio.run(chosen())
    usd = state.spent_today() - before
    money.pay(usd)
    print(f"{statistics.mean(told['scores']):.3f} of {len(told['scores'])} questions, for {100 * usd:.2f} cents")
    if args.out:
        args.out.write_text(json.dumps(told | {"usd": usd}), encoding="utf-8")


if __name__ == "__main__":
    main()

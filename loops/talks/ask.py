"""Asks one version of the coach a list of conversations, through the app's own chat (`evals.run --door app`), with
Claude in the place of the paid model (`standin.py`).

The questions and the way they are asked are always those of the branch `loops`; only `engine/src` is of the checkout
that is asked. Every ask has a number: the odd ones have the words as they are written in `evals/threads/`, the even
ones the same questions in other words (`evals/threads/other_words/`).

What it leaves in the folder of a run is what `evals.run` leaves: a file for each conversation, `<name>.<n>.json`.
"""

import argparse
import asyncio
import json
import multiprocessing
import shutil
import sys
import tomllib
from collections import deque
from collections.abc import Iterable, Sequence
from concurrent.futures import FIRST_COMPLETED, Future, ProcessPoolExecutor, wait
from dataclasses import dataclass
from pathlib import Path

from loops import places
from loops.stand import player
from loops.talks import child, spent, standin

WORKERS = 6
TRIES = 2  # for a conversation that ended in an error
MOST_BROKE = 0.2  # of the conversations: when more break, nobody can say that it is the coach
GIVE_UP = 6  # conversations in a row that end in an error: then it is the program, and not the questions

Ask = tuple[str, int]  # the name of a conversation, and which ask of it this is


@dataclass(frozen=True)
class Stand:
    """One version of the coach, and where its answers are kept."""

    checkout: Path
    home: Path  # `talks/` the conversations, `replies/` what the model said in each
    questions: Path = places.BASE / "engine" / "evals" / "threads"  # where the conversations are written
    before: tuple[Path, ...] = ()  # the homes of earlier versions of this one, the newest first

    @property
    def talks(self) -> Path:
        return self.home / "talks"

    def talk(self, ask: Ask) -> dict:
        return json.loads(self._file(ask).read_text(encoding="utf-8"))

    def row(self, ask: Ask) -> dict:
        """What `evals.run` counted in it: the checks that did not hold, the tools, the words."""
        return json.loads((self.home / "rows" / f"{ask[0]}.{ask[1]}.json").read_text(encoding="utf-8"))

    def has(self, ask: Ask) -> bool:
        return self._file(ask).exists()

    def replies(self, ask: Ask) -> Path:
        return self.home / "replies" / f"{ask[0]}.{ask[1]}.json"

    def _file(self, ask: Ask) -> Path:
        return self.talks / f"{ask[0]}.{ask[1]}.json"


def in_other_words(n: int) -> bool:
    return n % 2 == 0


def ask(stand: Stand, asks: Iterable[Ask], against: Stand | None = None, workers: int = WORKERS) -> None:
    """Asks what was not asked yet. A conversation in which the coach itself broke, twice, was answered with nothing:
    it must not look as good as one that was answered. Where many broke, or the model did not answer, it is more likely
    the computer, and `BrokenError` says so."""
    asks = list(asks)
    for _ in range(TRIES):
        if not (missing := [a for a in asks if not stand.has(a)]):
            return
        _child(stand, missing, against, workers)
    missing = [a for a in asks if not stand.has(a)]
    broke = [a for a in missing if (stand.home / "rows" / f"{a[0]}.{a[1]}.json").exists() and not stand.row(a)["fatal"]]
    if len(broke) < len(missing) or len(broke) > MOST_BROKE * len(asks):
        raise child.BrokenError(f"{len(missing)} of {len(asks)} conversations have no answer, such as "
                          f"{missing[0][0]}. See {stand.home / 'ask.log'}.")  # fmt: skip
    for one in broke:
        places.write(stand.talks / f"{one[0]}.{one[1]}.json", json.dumps(_nothing(stand, one), indent=1))


def _nothing(stand: Stand, one: Ask) -> dict:
    """A conversation in which the player got no answer, in the shape in which `evals.run` keeps one."""
    [file] = (f for f in stand.questions.glob(f"*/{one[0]}.toml") if f.parent.name != "other_words")
    told = tomllib.loads(file.read_text(encoding="utf-8"))
    turns = [{"asked": t["says"], "sent": t["says"], "said": "", "last": "", "seconds": 0.0, "shown": []}
             for t in told["turn"]]  # fmt: skip
    return {"case": one[0], "about": {"level": told["level"]}, "turns": turns, "calls": [],
            "traces": [{"steps": []} for _ in turns], "broke": stand.row(one)["failed"]["ran"]}  # fmt: skip


def _child(stand: Stand, asks: Sequence[Ask], against: Stand | None, workers: int) -> None:
    source = stand.checkout / "engine" / "src" / "chess_coach"
    harness = stand.home / "harness"
    shutil.rmtree(harness, ignore_errors=True)
    standin.without_hurry(source / "harness", source / "coach" / "playbook", harness)
    todo = {"home": str(stand.home), "asks": asks, "workers": workers, "against": str(against.home) if against else "",
            "questions": str(stand.questions), "before": [str(home) for home in stand.before],
            "player": str(player(stand.checkout))}  # fmt: skip
    child.run("ask", todo, stand.home, coach=stand.checkout, CHESS_COACH_HARNESS=str(harness))


# ---------- the program that asks ----------

_stand_in = standin.StandIn()


def _ready(home: Path, questions: str) -> None:
    child.read_from(questions)
    standin.take_over(_stand_in)
    spent.count(home / "tokens.jsonl")


def _one(home: Path, data: Path, against: Path | None, before: Sequence[Path], name: str, n: int) -> tuple[dict, str]:
    """One conversation, in a process that asks several, one after the other."""
    from chess_coach.coach import openrouter
    from evals import run, threads

    thread = threads.threads_by_name()[name]
    if in_other_words(n):
        thread = threads.in_other_words(thread)
    file = f"replies/{name}.{n}.json"
    replies = standin.Replies(home / file, against / file if against else None, [had / file for had in before])
    _stand_in.begin(replies)
    standin.same_chance(f"{name}.{n}")
    asked = run.run_case(threads._case(thread), data, home / "talks", "app", openrouter.DEFAULT_MODEL, None, None, n)
    row = asyncio.run(asked) | {"asked": replies.asked, "shared": replies.shared}
    row |= {"standing": sum(_stand_in.standing.values()), "fatal": bool(_stand_in.fatal)}
    if _stand_in.fatal:  # the coach went on without the model, which is no answer of this coach
        row["failed"] = {**row["failed"], "ran": repr(_stand_in.fatal)[:300]}
        (home / "talks" / f"{name}.{n}.json").unlink(missing_ok=True)
    places.write(home / "rows" / f"{name}.{n}.json", json.dumps(row, indent=1))
    return row, "used up" if isinstance(_stand_in.fatal, child.PlanUsedUpError) else ""


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("todo", type=Path)
    todo = json.loads(ap.parse_args().todo.read_text(encoding="utf-8"))
    home, against = Path(todo["home"]), Path(todo["against"]) if todo["against"] else None
    before = [Path(had) for had in todo["before"]]
    (home / "talks").mkdir(parents=True, exist_ok=True)
    left, running, broken = deque(todo["asks"]), set[Future](), 0
    spawn = multiprocessing.get_context("spawn")
    with ProcessPoolExecutor(todo["workers"], spawn, _ready, (home, todo["questions"]), max_tasks_per_child=12) as pool:
        while left or running:
            while left and len(running) < todo["workers"]:
                running.add(pool.submit(_one, home, Path(todo["player"]), against, before, *left.popleft()))
            done, running = wait(running, return_when=FIRST_COMPLETED)
            for one in done:
                row, ended = one.result()
                broken = broken + 1 if "ran" in row["failed"] else 0
                print(f"{'NO ' if 'ran' in row['failed'] else 'ok '} {row['case']}.{row['n']} {row['seconds']}s an "
                      f"answer, {row['calls']} tools, {row['shared']} of {row['asked']} answers shared", flush=True)  # fmt: skip  # noqa: E501
                if ended:
                    pool.shutdown(cancel_futures=True)
                    sys.exit(child.USED_UP)
                if broken == GIVE_UP:
                    sys.exit(f"{GIVE_UP} conversations in a row ended in an error.")


if __name__ == "__main__":
    from loops.talks import ask as itself  # the module that the workers import, and not a second copy of it

    itself.main()

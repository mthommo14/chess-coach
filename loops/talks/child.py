"""Starts a part of the measure as a program of its own, because Python can hold only one version of the coach.

The parts are always those of the branch `loops`. Which coach they load is up to the caller: the one that is asked, or
for all that marks and judges the one of `loops`.
"""

import json
import os
import subprocess
import threading
from pathlib import Path

from loops import heavy, places

USED_UP = 75  # how such a program ends when the Claude plan has nothing left


class BrokenError(RuntimeError):
    """The coach could not be asked, or not be marked. That is no mark for it, good or bad."""


class PlanUsedUpError(RuntimeError):
    """The Claude plan has nothing left for now. Nobody is to be marked for that."""


def read_from(questions: str) -> None:
    """From here on this program reads the conversations of another checkout, such as those that a round has added."""
    from evals import threads

    threads.HERE, threads.OTHER_WORDS = Path(questions), Path(questions) / "other_words"


def run(part: str, todo: dict, home: Path, coach: Path = places.BASE, **env: str) -> int:
    """One of the modules beside this one, with its orders in a file. What it says is in `<part>.log`."""
    home.mkdir(parents=True, exist_ok=True)
    order, log = home / f"{part}.todo.json", home / f"{part}.log"
    places.write(order, json.dumps(todo))
    paths = [coach / "engine" / "src", places.BASE / "engine", places.BASE]
    env = places.environment(coach, PYTHONPATH=os.pathsep.join(map(str, paths)), **env)
    with log.open("a", encoding="utf-8") as out:
        command = [places.python(places.BASE), "-m", f"loops.talks.{part}", str(order)]
        child = subprocess.Popen(command, cwd=places.BASE, env=env, stdout=out, stderr=subprocess.STDOUT,
                                 creationflags=places.QUIET)  # fmt: skip
        over = threading.Event()
        if os.name == "nt":
            threading.Thread(target=heavy.fast, args=(child, over), daemon=True).start()
        try:
            child.wait()
        finally:
            over.set()
            if child.poll() is None:
                child.kill()
    if child.returncode == USED_UP:
        raise PlanUsedUpError("The Claude plan has nothing left for now.")
    return child.returncode

"""Whether somebody learns more and gets to the board sooner: eight made-up learners use both versions for a week.

Each of them does the same with the same luck in both, so a number moves only when the app did something else. What the
numbers mean, and what they cannot tell, is in `loops/learn.md`.
"""

import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import duckdb

from loops import places, stand
from loops.learning import count
from loops.learning.cast import CAST
from loops.learning.claims import Claims

PORT = 8150  # and as many after it as there are learners at once; rounds and proofs have others
AT_ONCE = 4
PATIENCE = 20 * 60  # seconds for one learner

# For each number: which way is better, the smallest difference that matters, and what it is for.
WHAT = {
    "presses until a piece moves": ("less", 0.5, "goal", "presses"),
    "own slips put right": ("more", 0.08, "goal", "of slips"),
    "own game mistakes practised": ("more", 1.0, "goal", "mistakes"),
    "learned and kept": ("more", 0.5, "goal", "puzzles"),
    "neighbours with another idea": ("more", 0.08, "goal", "of pairs"),
    "puzzles that fit": ("more", 0.08, "goal", "of puzzles"),
    "visits with a next step": ("more", 0.15, "goal", "of visits"),
    "moves for each press": ("more", 0.3, "guard", "moves"),
    "seconds until a piece moves": ("less", 10.0, "guard", "s"),
    "dead ends": ("less", 0.15, "guard", "a visit"),
    "same puzzle again that day": ("less", 0.08, "guard", "of puzzles"),
    "words on the page": ("less", 8.0, "guard", "words"),
    "false claims": ("less", 1.0, "guard", "of 100"),
    "errors": ("less", 0.5, "guard", ""),
}


def _week(checkout: Path, who: str, port: int, out: Path) -> dict:
    """The log of one learner, from a program of its own: the browser wants one, and so does the clock."""
    base = places.BASE
    command = ["uv", "run", "--no-sync", "--project", "engine", "--with", "playwright==1.57.0",
               "python", "-m", "loops.learning.visits", str(checkout), str(port), who, str(out)]  # fmt: skip
    out.mkdir(parents=True, exist_ok=True)
    with (out / "said.log").open("w", encoding="utf-8") as said:
        done = subprocess.run(command, cwd=base, env=places.environment(base), stdout=said, stderr=subprocess.STDOUT,
                              check=False, timeout=PATIENCE, creationflags=places.QUIET)  # fmt: skip
    if done.returncode:
        words = (out / "said.log").read_text(encoding="utf-8")[-1200:]
        raise RuntimeError(f"The learner `{who}` did not get through the week in {checkout}:\n{words}")
    return json.loads((out / "log.json").read_text(encoding="utf-8"))


def _weeks(a: Path, b: Path, work: Path) -> dict[str, list[dict]]:
    """Every learner in both versions, the two of a pair one right after the other."""
    stand.built(a), stand.built(b)
    ports = list(range(PORT, PORT + AT_ONCE))

    def one(asked: tuple[str, Path, str]) -> dict:
        side, checkout, who = asked
        port = ports.pop()
        try:
            return _week(checkout, who, port, work / side / who)
        finally:
            ports.append(port)

    asked = [(side, checkout, who) for who in CAST for side, checkout in (("a", a), ("b", b))]
    with ThreadPoolExecutor(AT_ONCE) as pool:
        logs = list(pool.map(one, asked))
    return {"a": logs[::2], "b": logs[1::2]}


def their_games() -> dict[str, list[str]]:
    with duckdb.connect(str(places.HOME / "world" / "coach.duckdb"), read_only=True) as con:
        rows = con.execute("SELECT list(uci ORDER BY ply) FROM moves GROUP BY game_id ORDER BY game_id").fetchall()
    return count.game_places([moves for (moves,) in rows])


def numbers(logs: dict[str, list[dict]], games: dict[str, list[str]], work: Path) -> dict[str, dict]:
    """The numbers of all learners side by side. One that somebody has nothing to count for in either version is left
    out for that learner."""
    checker, counted, wrong = Claims(), {}, {}
    try:
        for side, weeks in logs.items():
            counted[side] = []
            for log in weeks:
                said = count.claims(log, games, checker)
                wrong[f"{side} {log['who']}"] = {"checked": said.many, "wrong": said.wrong}
                counted[side].append(count.numbers(log) | {"false claims": 100 * len(said.wrong) / max(1, said.many)})
    finally:
        checker.close()
    places.write(work / "claims.json", json.dumps(wrong, indent=1, ensure_ascii=False))
    out = {}
    for name, (better, real, role, unit) in WHAT.items():
        pairs = [(a[name], b[name]) for a, b in zip(counted["a"], counted["b"], strict=True)]
        pairs = [(a, b) for a, b in pairs if a is not None and b is not None]
        if pairs:
            out[name] = {"a": [a for a, _ in pairs], "b": [b for _, b in pairs], "better": better, "real": real,
                         "absolute": True, "role": role, "unit": unit}  # fmt: skip
    return out


def run(a: Path, b: Path, work: Path) -> dict[str, dict]:
    """Takes one of the two heavy slots for the whole time, because browsers and servers are slow without it."""
    out = work / f"week-{places.git('rev-parse', '--short', 'HEAD', at=b)}"
    command = [*places.heavy(), places.python(places.BASE), "-m", "loops.measures.learn", str(a), str(b), str(out)]
    done = subprocess.run(command, cwd=places.BASE, env=places.environment(places.BASE), check=False,
                          creationflags=places.QUIET)  # fmt: skip
    if done.returncode:
        raise RuntimeError(f"The week did not end. What each learner said is in {out}.")
    return json.loads((out / "numbers.json").read_text(encoding="utf-8"))


if __name__ == "__main__":
    first, second, folder = (Path(x).resolve() for x in sys.argv[1:])
    places.write(
        folder / "numbers.json", json.dumps(numbers(_weeks(first, second, folder), their_games(), folder), indent=1)
    )

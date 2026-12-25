"""The part of the loops that is code and not judgement: it says whose turn it is, gives each round a checkout of its
own, decides by numbers whether a change is better, and lands it or throws it away.

    python -m loops.run next --lane 1            whose turn it is; opens a round and prints what the agent needs
    python -m loops.run judge <round>            holds the change against what it replaces; prints yes or no, and why
    python -m loops.run keep <round> --did ...   lands a change that `judge` said yes to on the branch `loops`
    python -m loops.run drop <round> --did ... --learned ...   throws it away and writes down what was learned
    python -m loops.run status                   the loops, their last rounds and what is open

Run it from the top of the checkout of the branch `loops`, with the Python of `engine/.venv`. README.md beside this file
says how the pieces fit together, and ROUND.md is what an agent does in one round.
"""

import argparse
import json
import os
import random
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

from loops import book, limits, places, verdict
from loops.book import Loop

BUSY_FOR = 5 * 3600  # seconds after which a round that nobody closed counts as left behind
RESTS_FOR = 24 * 3600  # seconds a loop rests after several rounds in a row that brought nothing
PARTS = {  # what is tested when a file under it has changed
    "engine": ("engine/", "docs/shared.json"),
    "app": ("app/", "docs/shared.json"),
    "loops": ("loops/",),
}


class Stop(Exception):
    """Nothing can be done now, in words for the one who asked."""


# ---------- rounds ----------


def _file(name: str) -> Path:
    return places.STATE / "rounds" / f"{name}.json"


def load(name: str) -> dict:
    if not _file(name).exists():
        raise Stop(f"There is no round {name}. `status` lists the open ones.")
    return json.loads(_file(name).read_text(encoding="utf-8"))


def save(a_round: dict) -> None:
    places.write(_file(a_round["name"]), json.dumps(a_round, indent=1))


def open_rounds() -> list[dict]:
    every = [json.loads(f.read_text(encoding="utf-8")) for f in sorted((places.STATE / "rounds").glob("*.json"))]
    return [r for r in every if r["state"] == "open"]


# ---------- whose turn it is ----------


def _rests(loop: Loop, rows: list[dict], now: float) -> str:
    """Why this loop has no turn now, or nothing."""
    if loop.paused:
        return f"paused: {loop.paused}"
    lost = 0
    for row in reversed(rows):
        if row["kept"]:
            break
        lost += 1
    if rows and lost >= loop.rest_after and now - rows[-1]["at"] < RESTS_FOR:
        return f"rests: its last {lost} rounds brought nothing"
    return ""


def turns(loops: list[Loop], rows: dict[str, list[dict]], busy: set[str], now: float) -> list[tuple[float, Loop]]:
    """The loops that may have the next round, the most urgent first: by their weight, how long they have waited, and
    how often their rounds were kept lately. A loop whose files overlap with those of an open round waits."""
    areas = [area for loop in loops if loop.name in busy for area in loop.may]
    out = []
    for loop in loops:
        mine = rows.get(loop.name, [])
        if loop.name in busy or _rests(loop, mine, now) or (loop.alone and busy):
            continue
        if any(book.overlap(a, b) for a in loop.may for b in areas) and not loop.beside:
            continue
        waited = (now - mine[-1]["at"]) / 3600 if mine else 48
        last = mine[-6:]
        luck = (1 + sum(r["kept"] for r in last)) / (2 + len(last))  # a new loop counts as kept half the time
        out.append((loop.weight * (1 + waited) * (0.5 + luck), loop))
    return sorted(out, key=lambda t: -t[0])


def _left_behind(rounds: list[dict], now: float) -> None:
    """A round whose agent died is thrown away, so that its loop and its lane go on. Its patch is kept."""
    for r in rounds:
        if now - r["at"] > BUSY_FOR:
            _drop(r, "nothing was handed in", "The agent of this round stopped before the end.", kind="left behind")


def next_round(lane: int, only: str | None) -> dict:
    if places.PAUSE.exists():
        raise Stop(f"The loops are paused: {places.PAUSE.read_text(encoding='utf-8').strip() or 'no reason given'}")
    if why := limits.too_much():
        raise Stop(why)
    with places.locked("turns"):
        now = time.time()
        _left_behind(open_rounds(), now)
        rounds = open_rounds()
        if mine := [r for r in rounds if r["lane"] == lane]:
            raise Stop(f"Lane {lane} is busy with {mine[0]['name']}, since {_when(mine[0]['at'])}. Do nothing.")
        loops = book.loops()
        rows = {loop.name: book.rows(loop.name) for loop in loops}
        due = turns(loops, rows, {r["loop"] for r in rounds}, now)
        if only:
            due = [t for t in due if t[1].name == only]
        if not due:
            raise Stop("No loop has a turn now. Do nothing.")
        loop = due[0][1]
        name = f"{loop.name}-{datetime.now():%m%d-%H%M%S}"
        a_round = {
            "name": name, "loop": loop.name, "lane": lane, "state": "open", "at": now, "port": 8100 + 10 * lane,
            "from": places.git("rev-parse", "HEAD"), "folder": str(places.ROUNDS / name),
        }  # fmt: skip
        places.checkout(places.ROUNDS / name, f"round/{name}", a_round["from"])
        save(a_round)
    return a_round


def _when(at: float) -> str:
    return f"{datetime.fromtimestamp(at):%d %b %H:%M}"


def _told(row: dict) -> str:
    learned = f" | learned: {row['learned']}" if row["learned"] else ""
    return f"- {_when(row['at'])} {_end(row)}: {row['did']} | {row['numbers'] or 'no numbers'}{learned}"


def _end(row: dict) -> str:
    return "kept" if row["kept"] else "dropped"


def _behind(folder: Path) -> bool:
    """Whether `loops` has gone on since this round last took it in."""
    return places.git("merge-base", "--is-ancestor", "loops", "HEAD", at=folder, fails=True) is None


def brief(a_round: dict) -> str:
    loop = book.loop(a_round["loop"])
    folder = Path(a_round["folder"])
    rows = [_told(r) for r in book.rows(loop.name)[-12:]]
    lines = [
        f"# Round {a_round['name']} of the loop `{loop.name}`",
        "",
        f"- Your checkout: `{folder.as_posix()}` (branch `round/{a_round['name']}`). Change nothing outside it.",
        f"- Your notes, pictures and test data: `{(places.HOME / 'work' / a_round['name']).as_posix()}`.",
        f"- Your ports: {a_round['port']} to {a_round['port'] + 9}.",
        f"- You may change: {', '.join(f'`{m}`' for m in loop.may)}, at most {loop.most_lines} lines.",
        f"- It is measured by: {loop.measure or 'a test that fails before the change and passes after it'}.",
        "",
        "Read now, in this order: `loops/ROUND.md`, "
        f"`loops/{loop.name}.md` (your loop), then `AGENTS.md`, all in your checkout.",
        "",
        "## The last rounds of this loop, the newest last",
        "",
        *(rows or ["None yet: you are the first."]),
    ]  # fmt: skip
    (places.HOME / "work" / a_round["name"]).mkdir(parents=True, exist_ok=True)
    return "\n".join(lines)


# ---------- is it better? ----------


def _run(command: list[str], where: Path, log: Path, env: dict | None = None) -> bool:
    """One command, its words in a file. True when it went well."""
    log.parent.mkdir(parents=True, exist_ok=True)
    with log.open("a", encoding="utf-8") as out:
        out.write(f"\n$ {' '.join(command)}\n")
        out.flush()
        return (
            subprocess.run(command, cwd=where, stdout=out, stderr=subprocess.STDOUT, env=env, check=False).returncode
            == 0
        )


def _changed(folder: Path, since: str) -> dict[str, tuple[int, int]]:
    """The files that the round changed, each with the lines that came and went."""
    out = {}
    for line in places.git("diff", "--numstat", "--no-renames", f"{since}...HEAD", at=folder).splitlines():
        came, went, name = line.split("\t")
        out[name] = (int(came) if came != "-" else 0, int(went) if went != "-" else 0)
    return out


def _new(folder: Path, since: str) -> set[str]:
    """The files that were not there before the round."""
    return set(
        places.git("diff", "--name-only", "--no-renames", "--diff-filter=A", f"{since}...HEAD", at=folder).splitlines()
    )


def _weaker_tests(folder: Path, since: str, names: list[str]) -> list[str]:
    """Tests that were there and are gone or skipped: only the loop that tidies may do that."""
    out = []
    for name in names:
        if not re.search(r"(^|/)(test_[^/]+\.py|[^/]+\.test\.tsx?)$", name):
            continue
        text = places.git("diff", "--no-renames", f"{since}...HEAD", "--", name, at=folder)
        gone = len(re.findall(r"^-\s*(?:async )?(?:def test_|test\(|it\()", text, re.M))
        came = len(re.findall(r"^\+\s*(?:async )?(?:def test_|test\(|it\()", text, re.M))
        skipped = re.findall(r"^\+.*(?:mark\.skip|mark\.xfail|\.skip\(|pytest\.skip)", text, re.M)
        if gone > came or skipped:
            out.append(f"{name}: {gone - came if gone > came else 0} tests fewer, {len(skipped)} skipped")
    return out


def _faults(a_round: dict, loop: Loop) -> list[str]:
    """What rules the change out before anything is measured."""
    folder, since = Path(a_round["folder"]), a_round["from"]
    if places.git("status", "--porcelain", at=folder):
        return ["Not everything is committed."]
    if _behind(folder):
        return ["`loops` has gone on since. Merge it (`git merge loops`), look at your change again, then judge."]
    changed = _changed(folder, "loops")
    if not changed:
        return ["Nothing was changed."]
    out = [f"{name} is not yours to change in this loop." for name in changed if not book.allowed(name, loop.may)]
    new = _new(folder, "loops")
    out += [f"{name} says how changes are judged. No round may touch it." for name in changed
            if book.forbidden(name, name in new, loop)]  # fmt: skip
    lines = sum(a + b for name, (a, b) in changed.items() if not book.fits(name, "**/*.md") or not loop.words_free)
    if lines > loop.most_lines:
        out.append(f"{lines} lines changed, and {loop.most_lines} are allowed. Make it smaller, or split it.")
    if not loop.fewer_tests:
        out += _weaker_tests(folder, "loops", list(changed))
    said = places.git("log", "--format=%an <%ae>%n%B", "loops..HEAD", at=folder)
    if re.search(r"co-authored-by|generated with|claude|\bagent\b", said, re.I):
        out.append("A commit message names an agent or a co-author.")
    if "—" in said or "—" in places.git("diff", "loops...HEAD", at=folder):
        out.append("There is an em dash in the change.")
    out += places.private(folder, "loops")
    if since != places.git("merge-base", since, "loops"):
        out.append("The round no longer starts from `loops`.")
    return out


def _checks(folder: Path, changed: dict, log: Path) -> list[str]:
    """The checks and the tests of every part that the change touches. Returns those that did not go well."""
    python, heavy = places.python(folder), places.heavy()
    todo: list[tuple[str, list[str], Path]] = []
    if any(n.startswith(PARTS["engine"]) for n in changed):
        engine = folder / "engine"
        todo += [("ruff", [python, "-m", "ruff", "check"], engine),
                 ("the format of the engine", [python, "-m", "ruff", "format", "--check"], engine),
                 ("the tests of the engine", [*heavy, python, "-m", "pytest", "-q", "-x", "-p", "no:cacheprovider"], engine)]  # fmt: skip  # noqa: E501
    if any(n.startswith(PARTS["app"]) for n in changed):
        app = folder / "app"
        todo += [("the types of the app", [*heavy, "npm", "run", "typecheck"], app),
                 ("the lint of the app", [*heavy, "npm", "run", "lint"], app),
                 ("the tests of the app", [*heavy, "npm", "test", "--", "--silent"], app)]  # fmt: skip
    if any(n.startswith(PARTS["loops"]) for n in changed):
        todo += [("the tests of the loops", [python, "-m", "pytest", "-q", "loops/tests"], folder)]
    env = places.environment(folder)
    return [what for what, command, where in todo if not _run(command, where, log, env)]


def judge(name: str) -> dict:
    """Yes or no, by the rules of the loop as they stand on `loops`, and never as the round left them."""
    a_round = load(name)
    loop, folder = book.loop(a_round["loop"]), Path(a_round["folder"])
    head = places.git("rev-parse", "HEAD", at=folder)
    log = places.HOME / "work" / name / "judge.log"
    said: dict = {"commit": head, "yes": False, "why": [], "numbers": {}, "at": time.time()}

    def done() -> dict:
        a_round.setdefault("judged", []).append(said)
        save(a_round)
        return said

    if len(a_round.get("judged", [])) >= loop.tries:
        raise Stop(f"This round was judged {loop.tries} times. Asking until luck says yes is not allowed: drop it.")
    if faults := _faults(a_round, loop):
        said["why"] = faults
        return {**said, "free": True}  # nothing was measured, so it does not count as a try
    changed = _changed(folder, "loops")
    if bad := _checks(folder, changed, log):
        said["why"] = [f"Did not go well: {what}. See {log.as_posix()}" for what in bad]
        return {**said, "free": True}
    if loop.proof:
        said["why"] += verdict.proof(folder, places.BASE, changed, log)
        if said["why"]:
            return done()
    if loop.measure:
        numbers = verdict.measure(loop, places.BASE, folder, places.HOME / "work" / name)
        said["numbers"] = numbers
        said["why"] += verdict.decide(loop, numbers)
        if said["why"]:
            return done()
    look = verdict.look(loop, folder, name, said["numbers"])
    said["look"] = look
    said["yes"] = look["yes"]
    said["why"] += [] if look["yes"] else look["why"]
    return done()


# ---------- the end of a round ----------


def _close(a_round: dict, *, kept: bool, did: str, learned: str, kind: str) -> None:
    folder = Path(a_round["folder"])
    last = (a_round.get("judged") or [{}])[-1]
    book.add(a_round["loop"], {
        "at": time.time(), "round": a_round["name"], "kept": kept, "did": did, "learned": learned, "kind": kind,
        "numbers": verdict.in_words(last.get("numbers") or {}), "minutes": round((time.time() - a_round["at"]) / 60),
    })  # fmt: skip
    places.commit(["loops/ledger"], f"loops: {'keep' if kept else 'drop'} {a_round['name']}")
    a_round |= {"state": "kept" if kept else "dropped", "closed": time.time()}
    save(a_round)
    places.remove(folder, f"round/{a_round['name']}")


def keep(name: str, did: str, learned: str) -> str:
    a_round = load(name)
    folder = Path(a_round["folder"])
    last = (a_round.get("judged") or [{}])[-1]
    if a_round["state"] != "open":
        raise Stop(f"{name} is closed already.")
    if not last.get("yes") or last["commit"] != places.git("rev-parse", "HEAD", at=folder):
        raise Stop("`judge` has not said yes to the last commit of this round.")
    with places.locked("landing"):
        if _behind(folder):
            theirs = set(_changed(places.BASE, f"round/{name}"))
            if theirs & set(_changed(folder, "loops")):
                raise Stop("Somebody landed a change of the same files since. Merge `loops` and judge again.")
        places.git("merge", "--no-ff", "-m", f"{did}", f"round/{name}")
        _close(a_round, kept=True, did=did, learned=learned, kind="better")
    return f"Landed on `loops`: {did}"


def _drop(a_round: dict, did: str, learned: str, kind: str = "no better") -> None:
    folder = Path(a_round["folder"])
    if folder.exists():
        patch = places.HOME / "dropped" / f"{a_round['name']}.patch"
        text = places.git("diff", f"{a_round['from']}", at=folder, fails=True) or ""
        places.write(patch, text + "\n")
    with places.locked("landing"):
        _close(a_round, kept=False, did=did, learned=learned, kind=kind)


def drop(name: str, did: str, learned: str) -> str:
    a_round = load(name)
    if a_round["state"] != "open":
        raise Stop(f"{name} is closed already.")
    _drop(a_round, did, learned)
    return f"Dropped. The patch is in {(places.HOME / 'dropped').as_posix()}."


# ---------- for a person ----------


def status() -> str:
    now = time.time()
    lines = [f"The week's limit: {limits.words()}", ""]
    if places.PAUSE.exists():
        lines += ["PAUSED: " + places.PAUSE.read_text(encoding="utf-8").strip(), ""]
    lines += ["| Loop | Rounds | Kept | The last one | Now |", "|---|---|---|---|---|"]
    busy = {r["loop"]: r for r in open_rounds()}
    for loop in book.loops():
        rows = book.rows(loop.name)
        last = f"{_when(rows[-1]['at'])}: {_end(rows[-1])}, {rows[-1]['did']}" if rows else "-"
        here = busy.get(loop.name)
        state = f"{here['name']}, since {_when(here['at'])}" if here else _rests(loop, rows, now)
        lines.append(f"| {loop.name} | {len(rows)} | {sum(r['kept'] for r in rows)} | {last} | {state or 'waits'} |")
    ahead = places.git("rev-list", "--count", "--no-merges", "main..loops")
    return "\n".join([*lines, "", f"`loops` is {ahead} commits ahead of `main`."])


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="what", required=True)
    n = sub.add_parser("next")
    n.add_argument("--lane", type=int, required=True)
    n.add_argument("--only", help="this loop and no other")
    for what in ("judge", "keep", "drop"):
        p = sub.add_parser(what)
        p.add_argument("round")
        if what != "judge":
            p.add_argument("--did", required=True, help="what was changed, in one sentence")
            p.add_argument("--learned", required=what == "drop", default="", help="what the next round should know")
    sub.add_parser("status")
    args = ap.parse_args()
    random.seed()
    os.chdir(places.BASE)
    try:
        if args.what == "next":
            print(brief(next_round(args.lane, args.only)))
        elif args.what == "judge":
            said = judge(args.round)
            print("YES" if said["yes"] else "NO")
            print("\n".join(f"- {w}" for w in said["why"]) or "- Better, and nothing else got worse.")
            if said["numbers"]:
                print(verdict.table(said["numbers"]))
        elif args.what == "status":
            print(status())
        else:
            print((keep if args.what == "keep" else drop)(args.round, args.did, args.learned))
    except Stop as stop:
        sys.exit(str(stop))


if __name__ == "__main__":
    main()

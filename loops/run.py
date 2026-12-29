"""The part of the loops that is code and not judgement: it says whose turn it is, gives each round a checkout of its
own, decides by numbers whether a change is better, and lands it or throws it away.

    python -m loops.run next --lane 1            whose turn it is; opens a round and prints what the agent needs
    python -m loops.run judge <round>            holds the change against what it replaces; prints yes or no, and why
    python -m loops.run keep <round> --did ...   lands a change that `judge` said yes to on the branch `loops`
    python -m loops.run drop <round> --did ... --learned ...   throws it away and writes down what was learned
    python -m loops.run idea <loop> --what ... --why ... --worth 1..5   something a later round could try
    python -m loops.run planned <round>          ends a round that only wrote ideas
    python -m loops.run shipped <round>          ends a round that brought `loops` into `main`
    python -m loops.run status                   the loops, their last rounds and what is open

Run it from the top of the checkout of the branch `loops`, with the Python of `engine/.venv`. README.md beside this file
says how the pieces fit together, and ROUND.md is what an agent does in one round.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import time
import traceback
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

from loops import book, limits, places, verdict
from loops.book import Loop
from loops.walking import listed

BUSY_FOR = 6 * 3600  # seconds after which a round that nobody closed is thrown away
HANDED_ON = 2  # how often a round whose agent stopped is given to another one
RESTS_FOR = 24 * 3600  # seconds a loop rests after several rounds in a row that brought nothing
FEW_IDEAS = 3  # with fewer open ones, the next round of a loop only looks for ideas
SHIP_AT, SHIP_AFTER = 5, 8 * 3600  # so many kept changes, and so many seconds since the last time
SHIP_ANY = 24 * 3600  # after so long, any kept change is enough
LONGEST = 3 * 3600  # seconds that judging may take
PATIENCE = 540  # seconds that `judge` waits before it says that it is still at work
SHIP = "ship"
UNMEASURED = 4  # rounds in a row that ended before anything was measured, and then something is wrong with the judge
A_TEST = r"(?:(?:async )?def test_|(?:test|it)(?:\.each)?[(`]|describe\.each[(`])"  # where one begins, or a table
UNJUDGED = "not judged"  # in the ledger: the judge was asked and measured nothing, which says nothing against the loop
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
    rows = [r for r in rows if r.get("kind") != UNJUDGED]
    if loop.paused:
        return f"paused: {loop.paused}"
    lost = 0
    for row in reversed(rows):
        if row["kept"]:
            break
        lost += 1
    if rows and lost >= loop.rest_after and now - rows[-1]["at"] < RESTS_FOR:
        return f"rests: its last {lost} rounds brought nothing"
    if loop.listed and not listed.those("open"):
        return "has no bug on its list"
    return ""


def turns(loops: list[Loop], rows: dict[str, list[dict]], busy: set[str], now: float) -> list[tuple[float, Loop]]:
    """The loops that may have the next round, the most urgent first: by their weight, how long they have waited, and
    how often their rounds were kept lately. A loop whose files overlap with those of an open round waits."""
    areas = [area for loop in loops if loop.name in busy for area in loop.may]
    out = []
    for loop in loops:
        every = rows.get(loop.name, [])
        mine = [r for r in every if r.get("kind") != UNJUDGED]
        if loop.name in busy or _rests(loop, mine, now) or (loop.alone and busy):
            continue
        if any(book.overlap(a, b) for a in loop.may for b in areas) and not loop.beside:
            continue
        waited = (now - every[-1]["at"]) / 3600 if every else 48  # a round that was not judged was a turn as well
        last = mine[-6:]
        luck = (1 + sum(r["kept"] for r in last)) / (2 + len(last))  # a new loop counts as kept half the time
        out.append((loop.weight * (1 + waited) * (0.5 + luck), loop))
    return sorted(out, key=lambda t: -t[0])


def _left_behind(rounds: list[dict], now: float) -> None:
    """A round that nobody closed is thrown away, so that its loop goes on. Its patch is kept."""
    for r in rounds:
        if now - r["at"] > BUSY_FOR:
            _drop(r, "nothing was handed in", "The agent of this round stopped before the end.", kind="left behind")


def _unmeasured(now: float) -> str:
    """Why the loops stop by themselves, or nothing: when no round comes as far as a number, the fault is not theirs,
    and each one more is an hour of work that nobody can keep. Whoever takes the pause away gives them as many again."""
    since = places.STATE / "measured.json"
    after = json.loads(since.read_text(encoding="utf-8"))["at"] if since.exists() else 0.0
    every = [json.loads(f.read_text(encoding="utf-8")) for f in (places.STATE / "rounds").glob("*.json")]
    ended = sorted((r for r in every if r.get("closed", 0) > after), key=lambda r: r["closed"])[-UNMEASURED:]
    if len(ended) < UNMEASURED or any(r.get("judged") or r["kind"] == "plan" or r["state"] == "shipped" for r in ended):
        return ""
    places.write(since, json.dumps({"at": now}))
    return f"The last {UNMEASURED} rounds ended without having been measured, {ended[-1]['name']} the last of them. Look at the judge."  # noqa: E501


def _ship_due(now: float) -> bool:
    """Whether what the loops kept should go to `main` now."""
    if any(r["loop"] == SHIP for r in open_rounds()):
        return False
    file = places.STATE / "shipped.json"
    if not file.exists():  # the clock begins with the first round
        places.write(file, json.dumps({"at": now, "commit": ""}))
    last = json.loads(file.read_text(encoding="utf-8"))["at"]
    rows = [r for loop in book.loops() for r in book.rows(loop.name)]
    kept = sum(r["kept"] and r["kind"] != "planned" and r["at"] > last for r in rows)
    return (kept >= SHIP_AT and now - last > SHIP_AFTER) or (kept > 0 and now - last > SHIP_ANY)


def next_round(lane: int, only: str | None) -> dict:
    if places.PAUSE.exists():
        raise Stop(f"The loops are paused: {places.PAUSE.read_text(encoding='utf-8').strip() or 'no reason given'}")
    if why := limits.too_much():
        raise Stop(why)
    with places.locked("turns"):
        now = time.time()
        _left_behind(open_rounds(), now)
        if why := _unmeasured(now):
            places.write(places.PAUSE, why)
            raise Stop(f"The loops are paused: {why}")
        rounds = open_rounds()
        # A lane runs one agent at a time, so an open round of this lane is one whose agent has stopped.
        for r in (r for r in rounds if r["lane"] == lane):
            r["handed_on"] = r.get("handed_on", 0) + 1
            if r["handed_on"] <= HANDED_ON:
                save(r)
                return r
            _drop(r, "nothing was handed in", "Several agents stopped before the end.", kind="left behind")
        began, commit = datetime.now(), places.git("rev-parse", "HEAD")
        while any((places.STATE / "rounds").glob(f"*-{began:%m%d-%H%M%S}.json")):  # one that ended in this same second
            began += timedelta(seconds=1)
        name = f"{began:%m%d-%H%M%S}"
        a_round = {"lane": lane, "state": "open", "at": now, "port": 8100 + 10 * lane, "from": commit}
        if only == SHIP or (not only and _ship_due(now)):
            a_round |= {"name": f"ship-{name}", "loop": SHIP, "kind": "ship", "branch": f"loops-{name}"}
        else:
            loops = book.loops()
            rows = {loop.name: book.rows(loop.name) for loop in loops}
            due = turns(loops, rows, {r["loop"] for r in open_rounds()}, now)
            due = [t for t in due if only in (None, t[1].name)]
            if not due:
                raise Stop("No loop has a turn now. Do nothing.")
            loop, by_list = due[0][1].name, due[0][1].listed
            few = not by_list and len(book.open_ideas(loop)) < FEW_IDEAS
            a_round |= {"name": f"{loop}-{name}", "loop": loop, "kind": "plan" if few else "change",
                        "branch": f"round/{loop}-{name}"}  # fmt: skip
            if by_list:
                a_round["bug"] = listed.next_one(Counter(r.get("bug") for r in rows[loop] if not r["kept"])).name
        a_round["folder"] = str(places.ROUNDS / a_round["name"])
        places.checkout(Path(a_round["folder"]), a_round["branch"], commit)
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
    """All that a fresh agent needs to know about its round, and where the rest is."""
    folder, work = Path(a_round["folder"]), places.HOME / "work" / a_round["name"]
    work.mkdir(parents=True, exist_ok=True)
    top = [f"# Round {a_round['name']}", ""]
    if a_round.get("handed_on"):
        top += ["**An agent before you began this round and stopped.** Look at `git log loops..HEAD`, `git status` and "
                "its notes, then finish it, or drop it when it leads nowhere.", ""]  # fmt: skip
    top += [
        f"- Your checkout: `{folder.as_posix()}` (branch `{a_round['branch']}`). Change nothing outside it.",
        f"- Your notes, pictures and test data: `{work.as_posix()}`.",
        f"- Your ports: {a_round['port']} to {a_round['port'] + 9}.",
    ]
    if a_round["kind"] == "ship":
        return "\n".join([*top, "", "This round brings what the loops kept into `main`. Do what `loops/SHIP.md` says."])
    loop = book.loop(a_round["loop"])
    read = f"Read now, in this order: `loops/ROUND.md`, `loops/{loop.name}.md` (your loop), then `AGENTS.md`."
    rows = [_told(r) for r in book.rows(loop.name)[-12:]] or ["None yet: you are the first."]
    past = ["## The last rounds of this loop, the newest last", "", *rows, ""]
    if a_round["kind"] == "plan":
        known = [f"- {i['what']}{' (done: ' + i['done'] + ')' if i['done'] else ''}" for i in book.ideas(loop.name)]
        return "\n".join([
            *top, "", read, "",
            "**This round only looks for ideas and changes no code.** Look at the app, its numbers and its code as "
            "`loops/ROUND.md` says under \"A round that plans\".", "",
            *past, "## Ideas there were before", "", *(known or ["None."]),
        ])  # fmt: skip
    if bug := next((p for p in listed.those("open") if p.name == a_round.get("bug")), None):
        top += [f"- The bug to mend: `loops/proofs/open/{bug.name}.py` ({bug.kind}, {bug.device}). {bug.says}"]
    ideas = book.open_ideas(loop.name)[:8]
    top += [
        f"- You may change: {', '.join(f'`{m}`' for m in loop.may)}, at most {loop.most_lines} lines"
        f"{f', and one that goes counts as {loop.gone}' if loop.gone != 1 else ''}.",
        f"- It is measured by: {loop.measure or 'a proof that fails before the change and passes after it'}.",
    ]
    told = [f"- {i['id']} (worth {i['worth']}): {i['what']} Why: {i['why']}" for i in ideas]
    return "\n".join([*top, "", read, "", *past, "## Ideas nobody took yet, the most valuable first", "", *told])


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
        gone, came = (len(re.findall(rf"^{sign}\s*{A_TEST}", text, re.M)) for sign in ("-", r"\+"))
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
    out += [f"{name} waits for the owner. Write it as an `idea` with `--owner`, and leave the file." for name in changed
            if any(book.fits(name, p) for p in book.OWNERS)]  # fmt: skip
    lines = [pair for name, pair in changed.items() if not book.fits(name, "**/*.md") or not loop.words_free]
    came, went = (sum(pair[n] for pair in lines) for n in (0, 1))
    if came + went * loop.gone > loop.most_lines:
        less = f", each that went as {loop.gone}" if loop.gone != 1 else ""
        out.append(f"{came} lines came and {went} went, and {loop.most_lines} are allowed{less}. Make it smaller, or "
                   "split it.")  # fmt: skip
    if not loop.fewer_tests:
        out += _weaker_tests(folder, "loops", list(changed))
    said = places.git("log", "--no-merges", "--format=%B", "loops..HEAD", at=folder)
    if re.search(r"co-authored-by|generated with|\N{ROBOT FACE}", said, re.I):
        out.append("A commit message names a co-author or what it was made with.")
    if re.search(r"^\+.*\N{EM DASH}", places.git("diff", "loops...HEAD", at=folder), re.M) or "\N{EM DASH}" in said:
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


def _begin(name: str) -> None:
    how = {"creationflags": 0x00000200 | places.QUIET} if os.name == "nt" else {"start_new_session": True}
    with (places.HOME / "work" / name / "judging.log").open("w", encoding="utf-8") as log:
        subprocess.Popen([sys.executable, "-m", "loops.run", "judging", name], cwd=places.BASE, stdout=log,
                         stderr=subprocess.STDOUT, **how)  # fmt: skip


def judge(name: str) -> dict | None:
    """Starts judging, or finds the one that runs, and waits for a while. None while it is still at work: a program that
    an agent starts may not run for as long as this takes. A commit that was measured keeps its answer, however often
    somebody asks: a second try could only hope for luck. An answer that came between two calls is given before
    anything is judged again, also when tests failed and nothing was measured."""
    a_round = load(name)
    answer, running = places.HOME / "work" / name / "answer.json", places.HOME / "work" / name / "judging"
    if not running.exists():
        last, head = (a_round.get("judged") or [{}])[-1], places.git("rev-parse", "HEAD", at=Path(a_round["folder"]))
        if last.get("commit") == head:
            return last
        said = json.loads(answer.read_text(encoding="utf-8")) if answer.exists() else {}
        if said.get("commit") == head and not said.get("told"):
            return _tell(answer)
        answer.unlink(missing_ok=True)
        places.write(running, name)
        _begin(name)
    until = time.time() + PATIENCE
    while time.time() < until:
        if answer.exists() and not running.exists():
            return _tell(answer)
        if time.time() - running.stat().st_mtime > LONGEST if running.exists() else not answer.exists():
            running.unlink(missing_ok=True)
            raise Stop(f"Judging stopped without an answer. See {(running.parent / 'judging.log').as_posix()}.")
        time.sleep(2)
    return None


def _tell(answer: Path) -> dict:
    """The answer, with a note that somebody has it now."""
    said = json.loads(answer.read_text(encoding="utf-8"))
    places.write(answer, json.dumps(said | {"told": True}, indent=1))
    return said


def judging(name: str) -> None:
    """What `judge` starts: writes the answer into the work folder of the round, also when it goes wrong."""
    work = places.HOME / "work" / name
    head = places.git("rev-parse", "HEAD", at=Path(load(name)["folder"]))
    try:
        said = _judge(name)
    except Stop as stop:
        said = {"yes": False, "why": [str(stop)], "numbers": {}}
    except Exception as wrong:
        traceback.print_exc()
        said = {"yes": False, "why": [f"The judge itself broke: {type(wrong).__name__}: {wrong}"], "numbers": {}}
    places.write(work / "answer.json", json.dumps({"commit": head} | said, indent=1))
    (work / "judging").unlink(missing_ok=True)


def _judge(name: str) -> dict:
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
        said["why"], said["mended"] = verdict.proof(folder, places.BASE, changed, log, a_round.get("bug", ""))
        if said["why"]:
            return done()
    if loop.measure:
        numbers = verdict.measure(loop, places.BASE, folder, places.HOME / "work" / name)
        said["numbers"] = numbers
        said["why"] += verdict.decide(loop, numbers)
        if said["why"]:
            return done()
        if loop.listed:
            ends = json.loads((places.HOME / "work" / name / "bugs.json").read_text(encoding="utf-8"))
            said["mended"] |= listed.gone(ends["a"], ends["b"])
    look = verdict.look(loop, folder, name, said["numbers"])
    said["look"] = look
    said["yes"] = look["yes"]
    said["why"] += [] if look["yes"] else look["why"]
    return done()


# ---------- the end of a round ----------


def _close(a_round: dict, *, kept: bool, did: str, learned: str, kind: str, idea: int = 0) -> None:
    folder = Path(a_round["folder"])
    if a_round["loop"] == SHIP:
        a_round |= {"state": kind, "closed": time.time()}
        save(a_round)
        places.remove(folder, a_round["branch"])
        return
    last = (a_round.get("judged") or [{}])[-1]
    if not kept and not last and (places.HOME / "work" / a_round["name"] / "answer.json").exists():
        kind = UNJUDGED
    book.add(a_round["loop"], {
        "at": time.time(), "round": a_round["name"], "kept": kept, "did": did, "learned": learned, "kind": kind,
        "numbers": verdict.in_words(last.get("numbers") or {}), "minutes": round((time.time() - a_round["at"]) / 60),
        **({"bug": a_round["bug"]} if "bug" in a_round else {}),
    })  # fmt: skip
    if idea:
        book.close_idea(a_round["loop"], idea, f"{'kept' if kept else 'dropped'} in {a_round['name']}")
    ended = kind if kind == "planned" else "kept" if kept else "dropped"
    if kept and last.get("mended"):
        listed.land(last["mended"])
        places.commit(["loops/proofs"], f"loops: keep the proof of {', '.join(last['mended'])}")
    places.commit(["loops/ledger", "loops/ideas"], f"loops: {ended} {a_round['name']}")
    a_round |= {"state": "kept" if kept else "dropped", "closed": time.time()}
    save(a_round)
    places.remove(folder, a_round["branch"])


def keep(name: str, did: str, learned: str, idea: int) -> str:
    a_round = load(name)
    folder = Path(a_round["folder"])
    last = (a_round.get("judged") or [{}])[-1]
    if a_round["state"] != "open":
        raise Stop(f"{name} is closed already.")
    if not last.get("yes") or last["commit"] != places.git("rev-parse", "HEAD", at=folder):
        raise Stop("`judge` has not said yes to the last commit of this round.")
    with places.locked("landing"):
        if _behind(folder):
            theirs = set(_changed(places.BASE, a_round["branch"]))
            if theirs & set(_changed(folder, "loops")):
                raise Stop("Somebody landed a change of the same files since. Merge `loops` and judge again.")
        places.git("merge", "--no-ff", "-m", did, a_round["branch"])
        _close(a_round, kept=True, did=did, learned=learned, kind="better", idea=idea)
    return f"Landed on `loops`: {did}"


def _drop(a_round: dict, did: str, learned: str, kind: str = "no better", idea: int = 0) -> None:
    folder = Path(a_round["folder"])
    if folder.exists():
        patch = places.HOME / "dropped" / f"{a_round['name']}.patch"
        places.git("add", "-A", "-N", at=folder, fails=True)  # new files that nobody added are in it too
        text = places.git("diff", f"{a_round['from']}", at=folder, fails=True) or ""
        places.write(patch, text + "\n")
    with places.locked("landing"):
        _close(a_round, kept=False, did=did, learned=learned, kind=kind, idea=idea)


def drop(name: str, did: str, learned: str, idea: int) -> str:
    a_round = load(name)
    if a_round["state"] != "open":
        raise Stop(f"{name} is closed already.")
    _drop(a_round, did, learned, idea=idea)
    return f"Dropped. The patch is in {(places.HOME / 'dropped').as_posix()}."


def planned(name: str) -> str:
    a_round = load(name)
    if a_round["state"] != "open" or a_round["kind"] != "plan":
        raise Stop(f"{name} is not an open round that plans.")
    new = [i for i in book.ideas(a_round["loop"]) if i["from"] == name]
    if len(new) < FEW_IDEAS:
        raise Stop(f"It wrote {len(new)} ideas. Write them with `idea {a_round['loop']} --by {name} ...` first.")
    with places.locked("landing"):
        _close(a_round, kept=True, did=f"Wrote {len(new)} ideas.", learned="", kind="planned")
    return f"{len(new)} ideas are on the list."


def shipped(name: str) -> str:
    """After the pull request was merged: `loops` takes in what `main` is now. The main checkout stays as it is: the
    worker that reads the games of the live site runs from there, and has to be the version that is live."""
    a_round = load(name)
    if a_round["state"] != "open" or a_round["loop"] != SHIP:
        raise Stop(f"{name} is not an open round that ships.")
    places.git("fetch", "origin")
    if places.git("merge-base", "--is-ancestor", a_round["from"], "origin/main", fails=True) is None:
        raise Stop("What this round took from `loops` is not in `origin/main`. Merge the pull request first.")
    with places.locked("landing"):
        places.git("merge", "-m", "Take in main", "origin/main")
        places.write(places.STATE / "shipped.json", json.dumps({"at": a_round["at"], "commit": a_round["from"]}))
        _close(a_round, kept=True, did="", learned="", kind="shipped")
    return f"`main` has everything up to {a_round['from'][:8]}."


# ---------- for a person ----------


def status() -> str:
    now = time.time()
    lines = [f"The week's limit: {limits.words()}", ""]
    if places.PAUSE.exists():
        lines += ["PAUSED: " + places.PAUSE.read_text(encoding="utf-8").strip(), ""]
    lines += ["| Loop | Rounds | Kept | Ideas left | The last one | Now |", "|---|---|---|---|---|---|"]
    busy = {r["loop"]: r for r in open_rounds()}
    for loop in book.loops():
        rows = book.rows(loop.name)
        last = f"{_when(rows[-1]['at'])}: {_end(rows[-1])}, {rows[-1]['did']}" if rows else "-"
        here = busy.get(loop.name)
        state = f"{here['name']}, since {_when(here['at'])}" if here else _rests(loop, rows, now)
        left = len(book.open_ideas(loop.name))
        kept = sum(r["kept"] and r["kind"] != "planned" for r in rows)
        lines.append(f"| {loop.name} | {len(rows)} | {kept} | {left} | {last} | {state or 'waits'} |")
    if SHIP in busy:
        lines.append(f"| {SHIP} | | | | | {busy[SHIP]['name']}, since {_when(busy[SHIP]['at'])} |")
    waits = [f"- {loop.name} {i['id']}: {i['what']}" for loop in book.loops() for i in book.ideas(loop.name)
             if i.get("owner") and not i["done"]]  # fmt: skip
    lines += ["", "Waits for the owner:", *waits] if waits else []
    main = "origin/main" if places.git("rev-parse", "--verify", "-q", "origin/main", fails=True) else "main"
    ahead = places.git("rev-list", "--count", "--no-merges", f"{main}..loops", "--")
    return "\n".join([*lines, "", f"`loops` is {ahead} commits ahead of `main`."])


def fit(*texts: str) -> None:
    """Whether words may stand in the ledger or in an idea, which go to GitHub with everything else."""
    if found := next(
        (m for t in texts if (m := re.search(r"(?:[A-Za-z]:[\\/]+|/[a-z]/|/)(?:Users|home)[\\/]+\w+", t))), None
    ):
        raise Stop(f"{found[0]} is a folder of this computer. Name the file from .scratch_loops on, and say it again.")


def _answer(name: str, said: dict | None) -> str:
    if said is None:
        return "Still judging. Run the same command again; it goes on where it is."
    lines = ["YES" if said["yes"] else "NO", *(f"- {w}" for w in said["why"])]
    lines += ["- Better, and nothing else got worse."] if said["yes"] else []
    lines += [f"- Remark for later: {r}" for r in said.get("look", {}).get("remarks", [])]
    if said["numbers"]:
        lines.append(verdict.table(said["numbers"]))
    return "\n".join([*lines, "", f"More in {(places.HOME / 'work' / name).as_posix()}."])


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
            p.add_argument("--idea", type=int, default=0, help="the number of the idea on the list, if it was one")
    for what in ("planned", "shipped", "judging"):
        sub.add_parser(what).add_argument("round")
    i = sub.add_parser("idea")
    i.add_argument("loop", choices=[loop.name for loop in book.loops()])
    i.add_argument("--what", dest="text", required=True, help="the one thing to do")
    i.add_argument("--why", required=True, help="what a player gains, and which number should move")
    i.add_argument("--worth", type=int, choices=range(1, 6), required=True, help="5: a player would tell a friend")
    i.add_argument("--by", default="somebody", help="the round that saw it")
    i.add_argument("--owner", action="store_true", help="no round may do it: the owner has to say yes first")
    sub.add_parser("status")
    args = ap.parse_args()
    os.chdir(places.BASE)
    try:
        match args.what:
            case "next":
                print(brief(next_round(args.lane, args.only)))
            case "judge":
                print(_answer(args.round, judge(args.round)))
            case "judging":
                judging(args.round)
            case "status":
                print(status())
            case "idea":
                fit(args.text, args.why)
                with places.locked("landing"):
                    idea = book.add_idea(args.loop, args.text, args.why, args.worth, args.by, owner=args.owner)
                    places.commit(["loops/ideas"], f"loops: an idea for {args.loop}")
                print(f"Idea {idea['id']} of `{args.loop}`.")
            case "planned" | "shipped":
                print((planned if args.what == "planned" else shipped)(args.round))
            case _:
                fit(args.did, args.learned)
                print((keep if args.what == "keep" else drop)(args.round, args.did, args.learned, args.idea))
    except Stop as stop:
        sys.exit(str(stop))


if __name__ == "__main__":
    main()

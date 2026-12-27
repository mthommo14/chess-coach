"""How much has to come and to be done before a player can go on: bytes, requests, calls, statements, rows, modules.

What decides is counted, so the same code gives the same numbers on a slow day. Times are taken in turns, A B A B, and
only stop a change that is slower by half. For looking at one checkout, without a judgement:

    python -m loops.measures.quick <checkout> [work folder]
"""

import argparse
import json
import os
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from loops import places, stand
from loops.measures.browser import with_playwright

HERE = Path(__file__).parent
PORT = int(os.environ.get("CHESSBRAIN_QUICK_PORT", "8184"))  # and the one after it
TURNS = 3  # how often each side is timed
KB = 1024
PAGE = "index.html"  # each address of the app is answered with it
ALIVE = "/api/health"


# ---------- what is sent ----------


def trips(requests: list[dict], until: float) -> int:
    """How many requests had to wait for each other, one after another, before `until` and before the pieces were there:
    the way to a server and back, so many times. What begins after another one has come is counted as waiting for it. A
    piece counts however late it comes, because a board that shows none cannot be played on."""
    done: list[tuple[float, int]] = []
    most = 0
    for r in sorted((r for r in requests if not r["kept"]), key=lambda r: r["begun"]):
        ways = 1 + max((n for ended, n in done if ended <= r["begun"]), default=0)
        done.append((r["ended"], ways))
        if r["ended"] <= until or r["path"].startswith("/pieces/"):
            most = max(most, ways)
    return most


def sent(request: dict, sizes: dict[str, list[int]]) -> int:
    """Bytes on the way for one answer: nothing for what the browser had, or had only to ask about."""
    if request["kept"] or request["status"] == 304:
        return 0
    if "bytes" in request:
        return request["bytes"]
    return sizes.get(_file(request), sizes[PAGE])[1]


def _file(request: dict) -> str:
    return request["path"].split("?")[0].lstrip("/")


def _is_code(request: dict, sizes: dict[str, list[int]]) -> bool:
    """The page, with the style that is in it, and script and style of its own. Stockfish is none of ours."""
    file = _file(request)
    return not file.startswith(("api/", "engine/")) and (file not in sizes or file.endswith((".html", ".js", ".css")))


def _once(requests: list[dict]) -> list[dict]:
    """Without the questions whether the server is still there, which come by the clock: a slow day has more of them."""
    first = next((r for r in requests if r["path"] == ALIVE), None)
    return [r for r in requests if r["path"] != ALIVE or r is first]


def visited(visit: dict, sizes: dict[str, list[int]]) -> dict[str, float]:
    asked, files = [], set()
    for r in _once(visit["requests"]):
        # A file that is asked for once more while it is still on its way comes once.
        if not r["kept"] and not r["path"].startswith("data:") and r["path"] not in files:
            asked.append(r)
            files |= set() if r["path"].startswith("/api/") else {r["path"]}
    if visit["usable"] is None:
        raise RuntimeError("The board of this visit never became one that can be used.")
    whole, code = (sum(sent(r, sizes) for r in asked if every or _is_code(r, sizes)) for every in (True, False))
    return {"requests": len(asked), "code": code / KB, "rest": (whole - code) / KB,
            "trips": trips(asked, visit["usable"])}  # fmt: skip


def _script(file: str) -> bool:
    return file.startswith("_expo/") and file.endswith(".js")


def calls(visit: dict) -> list[dict]:
    return [r for r in _once(visit["requests"]) if r["path"].startswith("/api/")]


# ---------- one side ----------


def summed(counts: dict, visits: dict, sizes: dict, starts: dict[str, dict], routes: set[str]) -> dict[str, float]:
    """All that decides, for one checkout. `routes` are the addresses that both have."""
    asked = [counts["routes"][r][when] for r in sorted(routes) for when in ("first", "again")]
    first, second = visited(visits["first"], sizes), visited(visits["second"], sizes)
    pages, coach = visits["pages"].values(), counts["chat"]["first"]
    return {
        "page, script and style of a first visit": first["code"],
        "the rest of a first visit": first["rest"],
        "requests of a first visit": first["requests"],
        "ways to the server until the board can be used": first["trips"] + second["trips"],
        "bytes of a second visit": second["code"] + second["rest"],
        "requests of a second visit": second["requests"],
        "calls to the API for all pages": sum(len(calls(p)) for p in pages),
        "answers of the API for all pages": sum(r["bytes"] for p in pages for r in calls(p)) / KB,
        "statements for all addresses": sum(one["statements"] for one in asked),
        "rows read for all addresses": sum(one["scanned"] + one["handed"] for one in asked),
        "steps of SQLite for all addresses": sum(one["steps"] for one in asked),
        "statements before the coach's first word": coach["statements"],
        "modules at the start": starts["start"]["modules"],
        "modules at the start of the hosted copy": starts["hosted"]["modules"],
        "modules once the first page is answered": counts["modules"],
        # What must not get worse for it.
        "the page and all script of the app": sum(s[1] for n, s in sizes.items() if n == PAGE or _script(n)) / KB,
        "words and buttons on the pages": sum(p["words"] + p["press"] for p in pages),
        "errors on the pages": sum(len(p["wrong"]) for p in [*pages, visits["first"], visits["second"]]),
    }


# Better, the smallest difference that matters, whether that is in the unit itself or a share, whether it is a goal,
# and the unit. Counts are the same each time, so the smallest difference is what is worth a change of the code.
NUMBERS: dict[str, tuple[str, float, bool, str, str]] = {
    "page, script and style of a first visit": ("less", 2, True, "goal", "KB"),
    "the rest of a first visit": ("less", 2, True, "goal", "KB"),
    "requests of a first visit": ("less", 1, True, "goal", ""),
    "ways to the server until the board can be used": ("less", 1, True, "goal", ""),
    "bytes of a second visit": ("less", 2, True, "goal", "KB"),
    "requests of a second visit": ("less", 1, True, "goal", ""),
    "calls to the API for all pages": ("less", 1, True, "goal", ""),
    "answers of the API for all pages": ("less", 0.02, False, "goal", "KB"),
    "statements for all addresses": ("less", 0.02, False, "goal", ""),
    "rows read for all addresses": ("less", 0.02, False, "goal", ""),
    "steps of SQLite for all addresses": ("less", 0.02, False, "goal", ""),
    "statements before the coach's first word": ("less", 2, True, "goal", ""),
    "modules at the start": ("less", 0.02, False, "goal", ""),
    "modules at the start of the hosted copy": ("less", 0.02, False, "goal", ""),
    "modules once the first page is answered": ("less", 0.02, False, "goal", ""),
    "the page and all script of the app": ("less", 0.02, False, "guard", "KB"),
    "words and buttons on the pages": ("more", 0.01, False, "guard", ""),
    "errors on the pages": ("less", 1, True, "guard", ""),
}


def dearer(a: dict, b: dict) -> dict[str, int]:
    """The addresses that ask more of the databases than before, and by how many statements."""
    asked = lambda side, r: side["routes"][r]["again"]["statements"]  # noqa: E731
    both = a["routes"].keys() & b["routes"].keys()
    return {r: more for r in sorted(both) if (more := asked(b, r) - asked(a, r)) > 0}


def judged(a: dict, b: dict) -> dict:
    """The numbers for `verdict.py`, from all that was found out about the two sides."""
    routes = a["counts"]["routes"].keys() & b["counts"]["routes"].keys()
    one, two = (summed(s["counts"], s["visits"], s["sizes"], s["starts"], routes) for s in (a, b))
    out = {
        name: {"a": [one[name]], "b": [two[name]], "better": better, "real": real, "role": role, "unit": unit}
        | ({"absolute": True} if absolute else {})
        for name, (better, real, absolute, role, unit) in NUMBERS.items()
    }

    guard = {"better": "less", "role": "guard"}
    most = max(dearer(a["counts"], b["counts"]).values(), default=0)
    for name, many, real in (
        ("addresses that went away", len(a["counts"]["routes"].keys() - routes), 1),
        ("most statements that one address asks more", most, 3),
    ):
        out[name] = guard | {"a": [0], "b": [many], "real": real, "absolute": True, "unit": ""}
    for name, took in {
        "time of the start": lambda t: t["start"],
        "time of the start of the hosted copy": lambda t: t["hosted"],
        "time of all addresses": lambda t: sum(t["routes"][r] for r in routes),
        "time until the coach's first word": lambda t: t["chat"],
    }.items():
        was, is_ = (list(map(took, side["times"])) for side in (a, b))
        out[name] = guard | {"a": was, "b": is_, "real": 0.5, "unit": "ms"}
    return out


# ---------- running it ----------


def _engine(folder: Path, what: str) -> dict:
    """One run of `quick_engine.py` over a fresh copy of the data, at full speed from its first moment."""
    from chess_coach import fullspeed

    own = Path(tempfile.mkdtemp(prefix="quick-", dir=places.HOME / "tmp"))
    try:
        stand.world(own)
        out = own / "said.json"
        env = places.environment(folder, CHESS_COACH_DATA_DIR=str(own), CHESS_COACH_USERNAME="example_player",
                                 CHESS_COACH_PLAYER_NAME="Alex", CHESS_COACH_MORE_PLAYERS="[]")  # fmt: skip
        command = [places.python(folder), str(HERE / "quick_engine.py"), str(out), what, str(folder)]
        with (own / "log").open("w+", encoding="utf-8") as log:
            process = subprocess.Popen(command, cwd=folder / "engine", env=env, stdout=log, stderr=log,
                                       creationflags=places.QUIET)  # fmt: skip
            fullspeed.ask(process.pid)
            if process.wait(600):
                log.seek(0)
                raise RuntimeError(f"{what} of {folder.name} did not get to its end:\n{log.read()[-2000:]}")
        return json.loads(out.read_text(encoding="utf-8"))
    finally:
        shutil.rmtree(own, ignore_errors=True)


def _in_turns(folders: list[Path], turns: int) -> list[list[dict]]:
    """How long each side takes, one after another and never both at once."""
    out: list[list[dict]] = [[] for _ in folders]
    for turn in range(turns):
        for n in range(len(folders)) if turn % 2 == 0 else reversed(range(len(folders))):
            said = _engine(folders[n], "times")
            out[n].append(said | {what: _engine(folders[n], what)["ms"] for what in ("start", "hosted")})
    return out


def _heavy(*command: str, alone: bool = False) -> None:
    done = subprocess.run([*places.heavy(), *(["--alone"] if alone else []), *command], cwd=places.BASE,
                          env=places.environment(places.BASE), check=False)  # fmt: skip
    if done.returncode:
        raise RuntimeError(f"{' '.join(command)[:300]} ended with {done.returncode}.")


def gather(folders: list[Path], work: Path, turns: int = TURNS) -> list[dict]:
    """All there is to know about each of these checkouts."""
    work.mkdir(parents=True, exist_ok=True)
    out = [{"sizes": _sizes(f, work / f"sizes-{n}.json")} for n, f in enumerate(folders)]
    with stand.serving(folders[0], PORT) as one:
        if len(folders) == 1:
            _visits({"0": one}, work)
        else:
            with stand.serving(folders[1], PORT + 1) as two:
                _visits({"0": one, "1": two}, work)
    for n, folder in enumerate(folders):
        out[n]["visits"] = json.loads((work / f"visits-{n}.json").read_text(encoding="utf-8"))
        out[n]["counts"] = _engine(folder, "counts")
        out[n]["starts"] = {what: _engine(folder, what) for what in ("start", "hosted")}
    timed = work / "times.json"
    again = [sys.executable, "-m", "loops.measures.quick", "--times", str(timed), str(turns), *map(str, folders)]
    _heavy(*again, alone=True)
    for side, times in zip(out, json.loads(timed.read_text(encoding="utf-8")), strict=True):
        side["times"] = times
    return out


def _sizes(folder: Path, out: Path) -> dict[str, list[int]]:
    subprocess.run(["node", str(HERE / "quick_bytes.js"), str(stand.built(folder)), str(out)], check=True,
                   creationflags=places.QUIET)  # fmt: skip
    return json.loads(out.read_text(encoding="utf-8"))


def _visits(sides: dict[str, str], work: Path) -> None:
    job = work / "visits.json"
    places.write(job, json.dumps({"sides": sides, "out": str(work)}))
    _heavy(*with_playwright(HERE / "quick_visits.py", str(job)))


def run(a: Path, b: Path, work: Path) -> dict:
    begun, work = time.time(), work / "quick"
    one, two = gather([a, b], work)
    took = f"\nThis took {(time.time() - begun) / 60:.1f} minutes, with the waits for its turn.\n"
    places.write(work / "seen.md", in_words(two, one) + took)
    return judged(one, two)


# ---------- for somebody who looks for what to do next ----------


def in_words(side: dict, was: dict | None = None) -> str:
    """What costs the most, for the agent of a round."""
    counts, sizes = side["counts"], side["sizes"]
    times = side["times"][-1]["routes"]
    lines = ["# What a page costs", "", "## Each address of the API", ""]
    lines += _head("Address", "Statements", "The same again", "Connections", "Rows read", "Steps", "Bytes", "ms")
    for name, r in sorted(counts["routes"].items(), key=lambda x: -x[1]["again"]["statements"]):
        one = r["again"]
        twice = one["statements"] - len(set(one["said"]))
        lines.append(f"| {name} | {one['statements']} | {twice} | {one['opened']} | {one['scanned'] + one['handed']} "
                     f"| {one['steps']} | {one['bytes']} | {times[name]:.0f} |")  # fmt: skip
    coach = counts["chat"]["first"]
    took = statistics.median(t["chat"] for t in side["times"])
    lines += ["", f"Before the coach's first word: {coach['statements']} statements on {coach['opened']} connections, "
              f"{took:.0f} ms with a model that answers at once."]  # fmt: skip
    lines += ["", "## Each page", "", *_head("Page", "Calls", "KB of answers", "Asked for more than once")]
    for name, visit in side["visits"]["pages"].items():
        asked = [r["path"] for r in calls(visit)]
        twice = ", ".join(sorted({p for p in asked if asked.count(p) > 1})) or "-"
        lines.append(f"| {name} | {len(asked)} | {sum(r['bytes'] for r in calls(visit)) / KB:.1f} | {twice} |")
    lines += ["", "## The largest files on their way", "", *_head("File", "KB")]
    lines += [f"| {n} | {s[1] / KB:.1f} |" for n, s in sorted(sizes.items(), key=lambda x: -x[1][1])[:12]]
    for which in ("first", "second"):
        visit = side["visits"][which]
        lines += ["", f"## A {which} visit, with 400 ms for each way", "", *_head("From ms", "To ms", "What", "KB")]
        for r in visit["requests"]:
            what = f"{r['method']} {r['path'][:90]}{' (had it)' if r['kept'] else ''}"
            lines.append(f"| {r['begun']:.0f} | {r['ended']:.0f} | {what} | {sent(r, sizes) / KB:.1f} |")
        lines += ["", f"The board can be used after {visit['usable']:.0f} ms."]
    if was and (more := dearer(was["counts"], counts)):
        lines += ["", "## Addresses that ask for more than before", ""]
        lines += [f"- {address}: {many} statements" for address, many in more.items()]
    return "\n".join(lines) + "\n"


def _head(*names: str) -> list[str]:
    return [f"| {' | '.join(names)} |", "|" + "---|" * len(names)]


def main() -> None:
    if sys.argv[1:2] == ["--times"]:
        out, turns, *folders = sys.argv[2:]
        places.write(Path(out), json.dumps(_in_turns([Path(f) for f in folders], int(turns))))
        return
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("checkout", type=Path)
    ap.add_argument("work", type=Path, nargs="?", default=places.HOME / "tmp" / "quick")
    args = ap.parse_args()
    (side,) = gather([args.checkout.resolve()], args.work.resolve(), turns=1)
    places.write(args.work / "seen.md", in_words(side))
    print(args.work / "seen.md")


if __name__ == "__main__":
    main()

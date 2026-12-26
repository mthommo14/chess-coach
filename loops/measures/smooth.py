"""Whether the workspace does what a hand expects, frame by frame: while the window or an edge is pulled, while a thing
opens or closes, and while the coach writes.

`smooth_drive.py` does the pulling and writes down where everything lay in each frame. What is wrong with that is said
here, by counting. For looking at one checkout, without a judgement:

    python -m loops.measures.smooth <checkout> [work folder]
"""

import argparse
import json
import math
import os
import subprocess
import time
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path

from loops import places, stand
from loops.measures.browser import with_playwright

HERE = Path(__file__).parent
PORT = int(os.environ.get("CHESSBRAIN_SMOOTH_PORT", "8180"))  # and the one after it

SQUARES = 8  # the board has whole squares, so its edge may go a row of them further than the hand
FAR = 200  # px: something that lies in another place altogether is not worse for lying further away
NEAR = 0.5  # px: less than that nobody sees
PICTURED = {"900 high", "640 high", "1280 wide", "1024 wide"}  # the paths on the table, which `strip` can go again
STANDS = {"board", "bar", "pill", "score", "talk", "list", "leaf", "box"}  # while a move is made or the coach writes
OF_A_PAGE = {"leaf", "title", "box"}  # what is looked at on a page of the library: the table under it has its own paths


@dataclass(frozen=True)
class Seen:
    """Something that moved as it should not."""

    path: str
    what: str  # "talk left"
    px: float
    at: int  # the number of the step
    kind: str = "leap"


# ---------- one thing in one stretch ----------


def travel(way: list[float], most: float) -> tuple[list[tuple[int, float]], float]:
    """The leaps in it, each with its step, and the way that was gone for nothing between them. A leap is a step that is
    longer than `most`. Going 5 to the right and 5 to the left again is 10 for nothing."""
    leaps, wobble, since = [], 0.0, 0
    for i in range(1, len(way) + 1):
        if i == len(way) or abs(way[i] - way[i - 1]) > most:
            part = way[since:i]
            wobble += sum(abs(b - a) for a, b in pairwise(part)) - abs(part[-1] - part[0])
            if i < len(way):
                leaps.append((i, abs(way[i] - way[i - 1])))
            since = i
    return leaps, wobble


def edges(r: list[float]) -> dict[str, float]:
    return {"left": r[0], "top": r[1], "right": r[0] + r[2], "bottom": r[1] + r[3]}


def stretches(path: dict) -> list[tuple[int, int]]:
    """The steps in which the window or the hand went one way, from which to which. A turn belongs to both."""
    trail = path["trail"]
    if path["kind"] in ("window", "page"):
        steps = [(b["w"] - a["w"], b["h"] - a["h"]) for a, b in pairwise(trail)]
    elif path["kind"] == "pull":
        held = [s["hand"] for s in trail if s["hand"]]
        steps = [(b[0] - a[0], b[1] - a[1]) for a, b in pairwise(held)]
    else:
        return [(0, len(trail) - 1)]
    signs = [((x > 0) - (x < 0), (y > 0) - (y < 0)) for x, y in steps]
    turns = [i for i in range(1, len(signs)) if signs[i] != signs[i - 1]]
    return list(pairwise([0, *turns, len(signs)]))


def _most(path: dict, way: list[float]) -> float:
    """How far this edge may go in one step."""
    if path["kind"] in ("window", "page", "pull"):
        return path["step"] + SQUARES
    if path["kind"] == "panel":  # what travels is fast at the beginning, but never half of the way in 20 ms
        return max(24, 0.5 * abs(way[-1] - way[0]))
    return math.inf  # the words of an answer go up as fast as they come, but never down


def _runs(path: dict, begin: int, end: int) -> Iterator[tuple[str, str, int, list[float]]]:
    """Each edge of each thing, as long as it is there: its name, from which step on, and where it was."""
    trail = path["trail"][begin : end + 1]
    for thing in sorted({name for step in trail for name in step["at"] if path["kind"] != "page" or name in OF_A_PAGE}):
        since, there = 0, []
        for i, step in enumerate([*trail, {"at": {}}]):
            if thing in step["at"]:
                if not there:
                    since = begin + i
                there.append(edges(step["at"][thing]))
            elif there:
                # The line that is read, and the words of an answer, may become longer or wrap. Where they begin counts.
                for side in there[0] if thing in STANDS else ("top",):
                    yield thing, side, since, [one[side] for one in there]
                there = []


def moved(path: dict) -> list[Seen]:
    """All that leapt, or went back and forth, or moved though nothing asked for it."""
    if path["kind"] == "turn":
        return []  # everything goes to another place, and what counts is where it lies then
    out = []
    for begin, end in stretches(path):
        for thing, side, since, way in _runs(path, begin, end):
            what = f"{thing} {side}"
            if path["kind"] in ("moves", "answer") and thing in STANDS:
                if (all_ := sum(steps := [abs(y - x) for x, y in pairwise(way)])) > NEAR:
                    out.append(Seen(path["name"], what, all_, since + 1 + steps.index(max(steps)), "stray"))
                continue
            leaps, wobble = travel(way, _most(path, way))
            out += [Seen(path["name"], what, min(px, FAR), since + i, "leap") for i, px in leaps]
            if wobble > NEAR:
                back = max(range(1, len(way)), key=lambda i: abs(way[i] - way[i - 1]) * (_against(way, i)), default=0)
                out.append(Seen(path["name"], what, wobble, since + back, "wobble"))
    if path["kind"] == "pull":  # nothing moves any more when the hand lets go
        held, let_go = path["trail"][-2:]
        for thing in held["at"].keys() & let_go["at"].keys():
            for side, px in edges(held["at"][thing]).items():
                if (far := abs(edges(let_go["at"][thing])[side] - px)) > NEAR:
                    what = f"{thing} {side} when it is let go"
                    out.append(Seen(path["name"], what, min(far, FAR), len(path["trail"]) - 1))
    return out


def _against(way: list[float], i: int) -> bool:
    return (way[i] - way[i - 1]) * (way[-1] - way[0]) < 0 or way[-1] == way[0]


def early(path: dict) -> list[Seen]:
    """Frames that showed neither what was there before a step nor what is there after it: a flicker. A pulled window
    has nothing in between, and elsewhere what is on its way from the one to the other is none. What only comes or
    goes is on its way as well."""
    out, was = [], None
    for i, step in enumerate(path["trail"]):
        for at in step["before"] if was else []:
            both = at.keys() & was.keys() & step["at"].keys()
            away = [t for t in sorted(both) if not _between(at[t], was[t], step["at"][t])]
            if path["kind"] in ("window", "page", "turn") and at not in (was, step["at"]):
                away = away or [t for t in sorted(both) if at[t] not in (was[t], step["at"][t])]
            if away:
                out.append(Seen(path["name"], ", ".join(away), 1, i, "flicker"))
        was = step["at"]
    return out


def _between(r: list[float], one: list[float], two: list[float]) -> bool:
    here, a, b = edges(r), edges(one), edges(two)
    return all(min(a[s], b[s]) - NEAR <= here[s] <= max(a[s], b[s]) + NEAR for s in here)


# ---------- one side ----------


def elsewhere(fresh: dict[str, list[dict]]) -> list[tuple[str, str, float]]:
    """What lies in another place, or is not there, when the window was pulled to this size and not opened in it."""
    out = []
    for size, (opened, pulled) in fresh.items():
        for thing in sorted(opened.keys() | pulled.keys()):
            one, two = opened.get(thing), pulled.get(thing)
            if one is None or two is None:
                out.append((size, f"{thing} is only there when the page is {'opened' if one else 'pulled'}", FAR))
            elif (far := max(abs(edges(one)[s] - edges(two)[s]) for s in edges(one))) > NEAR:
                out.append((size, thing, far))
    return out


def things(seen: dict) -> int:
    """How many things were there, over all steps: to take one away is not to keep it still."""
    return sum(len(step["at"].keys() - {"line"}) for p in seen["paths"] if p["kind"] != "answer" for step in p["trail"])


def found(seen: dict) -> Counter:
    """What was cut off, covered, soft or not square, and at how many sizes."""
    return Counter(one for look in seen["looks"].values() for one in look["found"])


def summed(seen: dict) -> dict[str, float]:
    all_ = [one for path in seen["paths"] for one in (*moved(path), *early(path))]
    px = Counter()
    for one in all_:
        px[one.kind] += one.px
    issues, counts = found(seen), seen["counts"]
    soft = sum(n for what, n in issues.items() if what.startswith("soft"))
    pulls, writes = [counts[c] for c in ("window", "edge")], [counts["answer"]]
    out = {
        "leaps": px["leap"],
        "back and forth": px["wobble"],
        "moved though nothing asked for it": px["stray"],
        "frames of something else": px["flicker"],
        "places that a fresh page has elsewhere": len(elsewhere(seen["fresh"])),
        "soft edges": soft,
        "cut off or covered": sum(issues.values()) - soft,
    }
    for name, some in {"a pull": pulls, "an answer": writes, "going along the moves": [counts["along"]]}.items():
        out |= {f"{COSTS[what][0]} in {name}": sum(c[what] for c in some) for what in COSTS}
    out["nodes thrown away in an answer"] = counts["answer"]["went"]
    looks = seen["looks"].values()
    out |= {
        "things on the table": things(seen),
        "words and buttons in sight": sum(one["words"] + one["press"] for one in looks),
        "errors on the page": len(seen["wrong"]),
    }
    return out


# What the browser had to do: its name here, and the smallest share that matters. The same code gives layouts within 4
# in 100 and functions within 15, for an answer of the server may come between two steps or in one of them. How often
# it styled hangs on how many frames there were, so that is only written down. What matters is about one more, or one
# less, for each step or each move.
COSTS = {"layouts": ("layouts", 0.2), "forced": ("forced layouts and stylings", 0.3),
         "styled": ("elements styled", 0.25), "calls": ("functions run", 0.3)}  # fmt: skip

# The unit, the smallest difference that matters as a share of what it was, and at the least so many in the unit itself.
GOALS: dict[str, tuple[str, float, float]] = {
    "leaps": ("px", 0.01, 200),
    "back and forth": ("px", 0.03, 20),
    "moved though nothing asked for it": ("px", 0.03, 10),
    "frames of something else": ("", 0.03, 2),
    "places that a fresh page has elsewhere": ("", 0, 1),
    "soft edges": ("", 0.03, 2),
    "cut off or covered": ("", 0.03, 2),
    **{f"{name} in {act}": ("", share, 20) for act in ("a pull", "an answer", "going along the moves")
       for name, share in COSTS.values()},
    "nodes thrown away in an answer": ("", 0.05, 10),
}  # fmt: skip


def judged(a: dict, b: dict) -> dict:
    """The numbers for `verdict.py`."""
    one, two = summed(a), summed(b)
    if gone := {p["name"] for p in a["paths"]} ^ {p["name"] for p in b["paths"]}:
        raise RuntimeError(f"Only one side has {', '.join(sorted(gone))}.")
    out = {
        name: {"a": [one[name]], "b": [two[name]], "better": "less", "role": "goal", "unit": unit, "absolute": True,
               "real": max(least, share * one[name])}
        for name, (unit, share, least) in GOALS.items()
    }  # fmt: skip
    for name, share in {"things on the table": 0.01, "words and buttons in sight": 0.01}.items():
        out[name] = {"a": [one[name]], "b": [two[name]], "better": "more", "role": "guard", "unit": "", "real": share}
    out["errors on the page"] = {"a": [one["errors on the page"]], "b": [two["errors on the page"]], "better": "less",
                                 "role": "guard", "unit": "", "absolute": True, "real": 1}  # fmt: skip
    if a.get("slow") and b.get("slow"):
        for act in a["slow"]:
            # Only what a hand would feel: half as much again, and at least a third of a second.
            was = a["slow"][act]
            out[f"time that nothing moved in {act}"] = {
                "a": was, "b": b["slow"][act], "better": "less", "role": "guard", "unit": "ms", "absolute": True,
                "real": max(300, 0.5 * sum(was) / len(was)),
            }  # fmt: skip
    return out


# ---------- running it ----------


def _drive(job: dict, work: Path, alone: bool = False) -> None:
    file = work / f"{job['do']}.json"
    places.write(file, json.dumps(job | {"out": str(work)}))
    command = [*places.heavy(), *(["--alone"] if alone else []), *with_playwright(HERE / "smooth_drive.py", str(file))]
    done = subprocess.run(command, cwd=places.BASE, env=places.environment(places.BASE), check=False)
    if done.returncode:
        raise RuntimeError(f"The drive `{job['do']}` ended with {done.returncode}. What it said is over this.")


def gather(sides: dict[str, str], work: Path, slow: bool = True) -> dict[str, dict]:
    """All that was seen on each of these addresses."""
    work.mkdir(parents=True, exist_ok=True)
    _drive({"do": "seen", "sides": sides}, work)
    out = {n: json.loads((work / f"seen-{n}.json").read_text(encoding="utf-8")) for n in sides}
    if slow:
        _drive({"do": "slow", "sides": sides, "states": {n: out[n]["state"] for n in sides}}, work, alone=True)
        times = json.loads((work / "times.json").read_text(encoding="utf-8"))
        for n in sides:
            out[n]["slow"] = times[n]
    return out


def run(a: Path, b: Path, work: Path) -> dict:
    begun, work = time.time(), work / "smooth"
    with stand.serving(a, PORT) as one, stand.serving(b, PORT + 1) as two:
        seen = gather({"a": one, "b": two}, work)
        moments = worst(seen["b"])
        if moments:
            _drive({"do": "strip", "sides": {"b": two}, "moments": moments, "states": {"b": seen["b"]["state"]}}, work)
    took = f"\nThis took {(time.time() - begun) / 60:.1f} minutes, with the waits for its turn.\n"
    places.write(work / "seen.md", in_words(seen["b"], seen["a"]) + took)
    return judged(seen["a"], seen["b"])


# ---------- for somebody who looks for what to do next ----------


def worst(seen: dict, many: int = 6) -> list[dict]:
    """The steps in which the most went wrong, each once, with what lay where before and after."""
    paths = {p["name"]: p for p in seen["paths"]}
    by: dict[tuple[str, int], list[Seen]] = {}
    for path in seen["paths"]:
        for one in (*moved(path), *early(path)):
            if one.at:
                by.setdefault((one.path, one.at), []).append(one)
    out, had = [], set()
    for (name, at), some in sorted(by.items(), key=lambda x: -sum(s.px for s in x[1])):
        what = tuple(sorted({s.what for s in some}))
        if (name, what) in had:  # the same on the way back
            continue
        had.add((name, what))
        before, after = paths[name]["trail"][at - 1 : at + 1]
        out.append({"title": f"{name}: {_where(before)} to {_where(after)}", "pictured": name in PICTURED,
                    "said": [f"{s.kind} {s.what} {s.px:.0f}" for s in sorted(some, key=lambda s: -s.px)],
                    "before": before, "after": after})  # fmt: skip
        if len(out) == many:
            break
    return out


def _where(step: dict) -> str:
    return f"{step['w']}x{step['h']}" if "w" in step else f"hand {step['hand']}" if step.get("hand") else "let go"


def in_words(seen: dict, was: dict | None = None) -> str:
    now, before = summed(seen), summed(was) if was else None
    lines = [
        "# What was seen",
        "",
        *(["| | Before | Now |", "|---|---|---|"] if before else ["| | Now |", "|---|---|"]),
    ]
    lines += [f"| {n} | " + (f"{before[n]:.0f} | " if before else "") + f"{x:.0f} |" for n, x in now.items()]
    lines += ["", "## The steps in which the most moved as it should not", "", "The pictures are in `strip.png`.", ""]
    lines += [f"{i}. {m['title']}: {'; '.join(m['said'][:12])}" for i, m in enumerate(worst(seen), 1)]
    lines += ["", "## Cut off, covered or soft, and at how many sizes", ""]
    lines += [f"- {n} times {what}" for what, n in found(seen).most_common(25)]
    lines += ["", "## Elsewhere than on a fresh page", ""]
    lines += [f"- {size}: {thing}, {far:.1f} px" for size, thing, far in elsewhere(seen["fresh"])]
    lines += ["", "## What it costs", ""]
    lines += ["| | Layouts | Stylings | Forced of them | Elements styled | Functions run | Most often |"]
    lines += ["|---|---|---|---|---|---|---|"]
    for name, c in seen["counts"].items():
        most = ", ".join(f"`{f}` {n}" for f, n in c["most"][:3])
        some = " | ".join(str(c[what]) for what in ("layouts", "stylings", "forced", "styled", "calls"))
        lines.append(f"| {name} | {some} | {most} |")
    if seen["wrong"]:
        lines += ["", "## Errors", "", *(f"- {one}" for one in seen["wrong"][:10])]
    return "\n".join(lines) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("checkout", type=Path)
    ap.add_argument("work", type=Path, nargs="?", default=places.HOME / "tmp" / "smooth")
    args = ap.parse_args()
    work = args.work.resolve()
    with stand.serving(args.checkout.resolve(), PORT) as url:
        seen = gather({"a": url}, work, slow=False)["a"]
        _drive({"do": "strip", "sides": {"a": url}, "moments": worst(seen), "states": {"a": seen["state"]}}, work)
    places.write(work / "seen.md", in_words(seen))
    print(work / "seen.md")


if __name__ == "__main__":
    main()

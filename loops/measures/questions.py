"""How many conversations a round has added that show a failure of a kind that was not there.

A new conversation counts when all of this holds, and code decides all of it but the marks:

- It is well made, it is there in other words too, and its facts are proven.
- It lies where a fixed rule puts it: one in three goes to those kept apart, by a checksum of its name.
- Nobody asked nearly the same before, in a conversation or in the bank.
- The coach as it is fails it for good: asked three times, it loses the same point at least twice.
- The failure is new: no conversation that was there loses nearly the same point on the same way to the answer.

One that does not count is worse than none, because the loop `coach` would ask it for ever. So a round with one of
those is refused, and `questions.md` in its work folder says why.
"""

import hashlib
import json
import re
import tomllib
from collections import Counter, defaultdict
from collections.abc import Iterable
from pathlib import Path

from loops import heavy, places
from loops.talks import marks, proven
from loops.talks.ask import Ask, Stand, ask

THREADS = Path("engine/evals/threads")
TUNING, APART = "tuning", "held_out"
TIMES = (1, 3, 5)  # the odd ones have the words as they are written
OFTEN = 2  # of those times a point has to be lost
NEAR = 0.6  # of the words in common, and then two texts ask the same or lose the same
SMALL = re.compile(
    r"\b(?:an?|the|and|or|but|if|is|its?|to|of|in|on|at|i|me|my|you|your|he|his|do|does|whats?|how|why|can|so|that|this|"
    r"for|with|not?|be|im|are|was)\b"
)  # words that say nothing about what is asked


def side(name: str) -> str:
    """Which folder a conversation belongs to. The one who writes it has no say in it."""
    return APART if int(hashlib.sha256(name.encode()).hexdigest(), 16) % 3 == 0 else TUNING


def words(text: str) -> set[str]:
    return set(re.findall(r"\w+", SMALL.sub(" ", text.lower().replace("'", ""))))


def near(a: set[str], b: set[str]) -> float:
    """How much two texts have in common, from 0 to 1, by the words that carry something."""
    return len(a & b) / len(a | b) if a and b else 0.0


# ---------- what was asked before ----------


def written(checkout: Path) -> dict[str, tuple[str, set[str]]]:
    """Every conversation of a checkout: its folder, and the words that the player types."""
    out = {}
    for folder in (TUNING, APART):
        for file in sorted((checkout / THREADS / folder).glob("*.toml")):
            try:
                says = " ".join(t["says"] for t in tomllib.loads(file.read_text(encoding="utf-8"))["turn"])
            except (tomllib.TOMLDecodeError, KeyError, TypeError):
                says = ""  # `proven.py` says what is wrong with it
            out[file.stem] = folder, words(says)
    return out


def bank(checkout: Path) -> dict[str, set[str]]:
    files = [checkout / "engine/evals/bank" / f"{part}.jsonl" for part in (TUNING, APART)]
    rows = [json.loads(line) for file in files for line in file.read_text(encoding="utf-8").splitlines()]
    return {row["id"]: words(" ".join(row["turns"])) for row in rows}


def asked_before(name: str, says: dict[str, set[str]]) -> str:
    """The question that is nearly the same as this one, or nothing."""
    best = max((other for other in says if other != name), key=lambda other: near(says[name], says[other]), default="")
    return best if best and near(says[name], says[best]) >= NEAR else ""


# ---------- what the coach loses ----------

Way = tuple[bool, tuple[str, ...]]  # whether a model worded the answer, and which tools ran for it


def way(talk: dict, turn: int) -> Way:
    steps = talk["traces"][turn]["steps"]
    worded = any(s["step"] == "model" and s["what"] == "the answer" for s in steps)
    return worded, tuple(sorted({s["name"] for s in steps if s["step"] == "tool"}))


def failures(stand: Stand, marked: dict[Ask, dict], often: int) -> dict[str, list[tuple[str, Way]]]:
    """By conversation: the points of its own that the coach lost so often, the dearest first, and on which way."""
    lost: dict[str, Counter] = defaultdict(Counter)
    last: dict[tuple[str, int, str], tuple[str, Way, float]] = {}
    for one, m in marked.items():
        for p in m["points"]:
            if p["own"] and not p["met"]:
                lost[one[0]][p["turn"], p["at"]] += 1
                last[one[0], p["turn"], p["at"]] = p["text"], way(stand.talk(one), p["turn"]), p["cost"]
    out = {}
    for name, points in lost.items():
        found = sorted((last[name, *at] for at, n in points.items() if n >= often), key=lambda f: -f[2])
        out[name] = [(text, how) for text, how, _ in found]
    return out


def known_failure(found: list[tuple[str, Way]], before: Iterable[tuple[str, str, Way]]) -> str:
    """The conversation that loses nearly the same point as the dearest new one, on the same way to the answer."""
    text, how = found[0]
    return next(
        (name for name, other, theirs in before if theirs == how and near(words(text), words(other)) >= NEAR), ""
    )


def _seen_before(checkout: Path) -> list[tuple[str, str, Way]]:
    """What the coach loses in the conversations that are there, from the last time that the loop `coach` asked it."""
    out, folders = [], sorted((places.HOME / "coach").glob("*"), key=lambda f: f.stat().st_mtime)
    for home in (f / part for f in folders[-1:] for part in ("shown", "apart")):
        stand = Stand(checkout, home)
        kept = {(f.stem.rpartition(".")[0], int(f.stem.rpartition(".")[2])): json.loads(f.read_text(encoding="utf-8"))
                for f in (home / "marks").glob("*.json")}  # fmt: skip
        out += [(name, text, how) for name, points in failures(stand, kept, 1).items() for text, how in points]
    return out


# ---------- the measure ----------


def as_written(checkout: Path, names: Iterable[str]) -> str:
    """A checksum of the new conversations: when a word or a point of one changes, all are asked and marked anew."""
    files = [f for name in sorted(names) for f in sorted((checkout / THREADS).glob(f"*/{name}.toml"))]
    return hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()[:12]


def judged(a: Path, b: Path, work: Path) -> dict[str, str]:
    """For every conversation that `b` has and `a` has not: why it does not count, or nothing."""
    was, now = written(a), written(b)
    new = [name for name in now if name not in was]
    if not new:
        return {}
    says = {name: text for name, (_, text) in now.items()} | {f"{i} in the bank": t for i, t in bank(a).items()}
    out = {name: "" for name in new}
    for name, wrong in proven.faults(b / THREADS, new, work / "proven").items():
        out[name] = "; ".join(wrong)
    for name in new:
        if now[name][0] != side(name):
            out[name] = out[name] or f"belongs to `{side(name)}`, by its name"
        elif other := asked_before(name, says):
            out[name] = out[name] or f"asks nearly the same as `{other}`"
    if good := [name for name in new if not out[name]]:
        stand = Stand(a, work / f"questions-{as_written(b, new)}", questions=b / THREADS)
        asks = [(name, n) for n in TIMES for name in good]
        with heavy.slots(1):
            ask(stand, asks)
        found, before = failures(stand, marks.mark(stand, asks), OFTEN), _seen_before(a)
        for name in good:
            if not found.get(name):
                out[name] = f"the coach does not lose the same point in {OFTEN} of {len(TIMES)} tries"
            elif other := known_failure(found[name], before):
                out[name] = f"`{other}` shows the same failure: {found[name][0][0]}"
            else:
                before.append((name, *found[name][0]))
    return out


def run(a: Path, b: Path, work: Path) -> dict:
    found = judged(a, b, work)
    lines = [f"- `{name}`: {why or 'counts'}" for name, why in found.items()]
    places.write(work / "questions.md", "\n".join(["# What this round has added", "", *lines, ""]))
    good = sum(not why for why in found.values())
    more = {"a": [0], "real": 1, "absolute": True, "unit": "conversations"}
    return {
        "new failures shown": more | {"b": [good], "better": "more", "role": "goal"},
        "added and does not count": more | {"b": [len(found) - good], "better": "less", "role": "guard"},
    }

"""Does the shelf of the coach get better: more entries that count, more questions answered, and none of them harmed?

    python -m loops.measures.shelf gaps [<checkout>]     what people ask and the shelf does not answer, and what does not count
    python -m loops.measures.shelf try <checkout>        the numbers of a change before it is judged, without the held-out part

`shelf_look.py` looks at each checkout with its own code, `shelf_marks.py` has Claude's marks, and here they become
numbers. What each number means, and what they leave out, is in `loops/shelf.md`.
"""  # noqa: E501

import argparse
import base64
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import zlib
from collections import Counter, defaultdict
from collections.abc import Iterable
from pathlib import Path

from loops import places
from loops.measures import shelf_marks as marks

HERE = Path(__file__).parent
QUESTIONS, HELD_OUT = HERE / "shelf_questions.jsonl", HERE / "shelf_held_out.txt"
KEPT = places.STATE / "shelf"  # the marks and the proofs, and the books as they were cut
TRAP_COSTS = 0.1  # of an answer: a passage that only looks right costs a small model 7 to 14 answers in 100
FIRST = 5  # passages of the search that count as found; the coach is given one or two of them
KNOWN = (5, 20, 40)  # places at which the questions of engine/evals/finding.jsonl are counted
ALIKE = 0.75  # of the words that say something: from here on two entries are the same one
CUT_BY = ("chosen.json", "diagrams.json", "sources.json", "cut.py", "fetch.py", "moves.py")
OPEN, HELD, FINDING = "open", "held out", "finding"


# ---------- the questions ----------


def questions(held_out: bool = True) -> list[dict]:
    """What people ask, each with its part. The held-out part is packed, so that nobody who searches the repository
    for a word comes upon it: a round must not know what is in there."""
    rows = [json.loads(x) | {"part": OPEN} for x in QUESTIONS.read_text(encoding="utf-8").splitlines()]
    if held_out:
        text = zlib.decompress(base64.b64decode(HELD_OUT.read_text(encoding="ascii"))).decode()
        rows += [json.loads(x) | {"part": HELD} for x in text.splitlines()]
    return rows


# ---------- looking at a checkout ----------


def _books(folder: Path) -> Path:
    """The passages of the books as this checkout cuts them. That takes minutes, so they are kept by what makes them."""
    shelf = folder / "engine" / "src" / "chess_coach" / "shelf"
    made_by = hashlib.sha256("".join((shelf / name).read_text(encoding="utf-8") for name in CUT_BY).encode())
    made = KEPT / "books" / made_by.hexdigest()[:16]
    with places.locked("shelf-books", 3600):
        if made.exists():
            return made / "shelf"
        half = made.with_suffix(".half")
        shutil.rmtree(half, ignore_errors=True)
        for before in sorted(KEPT.glob("books/*/shelf/originals"), key=lambda f: f.stat().st_mtime)[-1:]:
            shutil.copytree(before, half / "shelf" / "originals")  # so that only a new text is downloaded
        for step in ("fetch", "cut"):
            slot = places.heavy() if step == "cut" else []  # a download needs no slot
            command = [*slot, places.python(folder), "-m", "chess_coach.cli", "shelf", step]
            env = places.environment(folder, CHESS_COACH_DATA_DIR=str(half))
            done = subprocess.run(command, cwd=folder / "engine", env=env, capture_output=True, encoding="utf-8",
                                  errors="replace", check=False)  # fmt: skip
            places.write(made.with_suffix(f".{step}.log"), done.stdout + done.stderr)
            if done.returncode and step == "fetch":
                raise RuntimeError(f"A text of the shelf could not be fetched: {done.stderr[-400:]}")
        half.replace(made)  # a passage that could not be cut is left out, and is no entry then
    return made / "shelf"


def look(folder: Path, asked: list[dict], finding: bool = True) -> dict:
    """What `shelf_look.py` sees in a checkout."""
    folder = folder.resolve()  # the programs that are started have another working folder
    books, proofs = _books(folder), KEPT / "proofs.json"
    known = json.loads(proofs.read_text(encoding="utf-8")) if proofs.exists() else {}
    with tempfile.TemporaryDirectory(prefix="shelf-", dir=_temp()) as name:
        data = Path(name)
        shutil.copytree(books, data / "shelf", ignore=shutil.ignore_patterns("originals"))
        shutil.copytree(places.HOME / "world" / "openings", data / "openings")
        ask, seen = data / "asked.json", data / "seen.json"
        places.write(ask, json.dumps({"questions": asked, "finding": finding, "proofs": known}))
        script = str(HERE / "shelf_look.py")  # this one, and never the one of the checkout
        # One core for a minute, so it takes no heavy slot. Only the first look of all proves every board, for 25 min.
        done = subprocess.run([places.python(folder), script, str(ask), str(seen)], cwd=folder / "engine", check=False,
                              env=places.environment(folder, CHESS_COACH_DATA_DIR=name), capture_output=True,
                              encoding="utf-8", errors="replace")  # fmt: skip
        if done.returncode:
            raise RuntimeError(f"Nobody could look at the shelf of {folder}: {done.stderr[-1500:]}")
        found = json.loads(seen.read_text(encoding="utf-8"))
    with places.locked("shelf-proofs"):
        now = json.loads(proofs.read_text(encoding="utf-8")) if proofs.exists() else {}
        places.write(proofs, json.dumps(now | found["proofs"], indent=0))
    return found


def _temp() -> Path:
    folder = places.HOME / "tmp"
    folder.mkdir(parents=True, exist_ok=True)
    return folder


# ---------- what it is worth ----------


def alike(one: dict, other: dict) -> float:
    """How much of what two entries say in words that mean something is the same."""
    a, b = one["stems"], other["stems"]
    return len(a & b) / len(a | b) if a and b else 0.0


def doubles(entries: list[dict], old: Iterable[str]) -> dict[str, str]:
    """The entries that say again what another one says, and which one that is. The newer one is the double. A note and
    the questions under it say the same on purpose."""
    old, out = set(old), {}
    first: list[dict] = []
    titles: dict[str, dict] = {}
    for entry in sorted(entries, key=lambda e: (e["id"] not in old, e["id"])):
        plain = " ".join(entry["title"].lower().split())
        same = titles.get(plain) if entry["kind"] == "answer" else None
        near = [e for e in first if e["note"] != entry["note"] or not e["note"]]
        same = same or next((e for e in near if alike(e, entry) >= ALIKE), None)
        if same:
            out[entry["id"]] = same["id"]
            continue
        first.append(entry)
        if entry["kind"] == "answer":
            titles[plain] = entry
    return out


def why_not(entry: dict, twice: dict[str, str], mark: dict) -> list[str]:
    """Why an entry does not count, or nothing when it does."""
    out = list(entry["faults"])
    out += [f"says the same as {twice[entry['id']]}"] if entry["id"] in twice else []
    said = {"true": "not true", "backed": "nothing proves it", "asked": "nobody asks this"}
    out += [f"{words}: {mark.get('why', '')}".strip(": ") for name, words in said.items() if not mark[name]]
    return out + ([f"says the same as {mark['double']}"] if mark.get("double") else [])


def to_read(entry: dict, key: str) -> dict:
    """What Claude gets of an entry."""
    return {"key": key} | {k: entry.get(k) for k in ("title", "kind", "level", "text", "boards")}


def groups(entries: list[dict], missing: set[str]) -> list[dict]:
    """The entries that have no mark yet, those of one note or one book together, each group with what is near it."""
    of: dict[str, list[dict]] = defaultdict(list)
    for entry in entries:
        if entry["key"] in missing:
            of[entry["note"] or entry["source"]].append(entry)
    out = []
    for name, some in of.items():
        others = [e for e in entries if (e["note"] or e["source"]) != name]
        nearest = sorted(others, key=lambda e: -max(alike(e, mine) for mine in some))[:4]
        near = [f"{e['id']}, {e['title']}: {' '.join(e['text'].split()[:50])}" for e in nearest]
        facts = [f"{f['fact']} | {_proof(f['proof'])}" for f in some[0].get("facts", [])]
        for i in range(0, len(some), 10):
            read = [to_read(e, e["key"]) for e in some[i : i + 10]]
            out.append({"name": name, "entries": read, "facts": facts, "near": near})
    return out


def _proof(proof: dict) -> str:
    if proof["how"] == "source":
        return f"{proof['url']} says: {proof['says']}"
    return " ".join(str(v) for v in proof.values())


class Shelf:
    """One side: what is on it, what the search finds, and what Claude said of both."""

    def __init__(self, seen: dict, asked: list[dict]):
        self.entries = {e["id"]: e for e in seen["entries"]}
        for entry in seen["entries"]:
            entry |= {"key": marks.for_entry(entry), "stems": frozenset(entry["stems"])}
        self.asked: dict[str, dict] = {q["id"]: q | seen["questions"][q["id"]] for q in asked}
        self.asked |= {i: q | {"id": i, "part": FINDING} for i, q in seen["questions"].items() if i not in self.asked}
        self.words = {self._words(e) for e in seen["entries"]}
        self.marked: dict[str, object] = {}
        self.twice: dict[str, str] = {}

    @staticmethod
    def _words(entry: dict) -> tuple[str, str]:
        return entry["title"], entry["text"]

    def entry(self, passage: str) -> dict:
        return self.entries[passage.rpartition("#")[0] if passage.startswith("note:") else passage]

    def first(self, question: str) -> list[dict]:
        """The entries that the first passages for a question are from."""
        found = self.asked[question]["found"][:FIRST]
        return list({e["id"]: e for e in map(self.entry, found)}.values())

    def mark(self, question: str, entry: dict) -> str:
        """What an entry is worth for a question. Those that a person chose for a known question answer it."""
        asked = self.asked[question]
        if any(self.entry(i) is entry for i in asked.get("wants", [])):
            return marks.ANSWERS
        return self.marked[marks.for_question(asked, entry)]

    def answered(self, question: str) -> bool:
        return any(self.mark(question, e) == marks.ANSWERS for e in self.first(question))

    def traps(self, question: str) -> list[dict]:
        return [e for e in self.first(question) if self.mark(question, e) == marks.TRAP]

    def worth(self, question: str) -> float:
        """What the first five are worth to the coach: an answer among them, less a little for each that misleads."""
        return self.answered(question) - TRAP_COSTS * len(self.traps(question))

    def is_new(self, entry: dict, before: "Shelf") -> bool:
        return self._words(entry) not in before.words

    def faults(self) -> dict[str, list[str]]:
        return {i: why_not(e, self.twice, self.marked[e["key"]]) for i, e in self.entries.items()}

    def unmarked(self, known: dict) -> tuple[list[dict], set[str]]:
        """What Claude has to say something about: questions with passages, and entries."""
        out = []
        for i, asked in self.asked.items():
            wanted = [self.entry(p) for p in asked.get("wants", [])]
            some = [to_read(e, k) for e in self.first(i) if e not in wanted
                    and (k := marks.for_question(asked, e)) not in known]  # fmt: skip
            if some:
                out.append({"q": asked["q"], "before": asked.get("before", ""), "passages": some})
        return out, {e["key"] for e in self.entries.values() if e["key"] not in known}


def marked(folders: Iterable[Path], held_out: bool = True) -> list[Shelf]:
    """Each checkout with everything marked. Of two that say the same, the one the first checkout has is no double."""
    asked = questions(held_out)
    sides = [Shelf(look(folder, asked), asked) for folder in folders]
    file = KEPT / "marks.jsonl"
    with places.locked("shelf-marks", 3600):
        for side in sides:  # one after the other, so that what is on both is asked about once
            known = marks.read(file)
            ask, missing = side.unmarked(known)
            if ask or missing:
                _ask_claude({"questions": ask, "groups": groups(list(side.entries.values()), missing)}, file)
        known = marks.read(file)
    for side in sides:
        side.marked = known
        side.twice = doubles(list(side.entries.values()), sides[0].entries)
        if any(side.unmarked(known)):
            raise RuntimeError("Not everything has a mark, so there is no number. Ask again.")
    return sides


def _ask_claude(asked: dict, file: Path) -> None:
    with tempfile.TemporaryDirectory(prefix="marks-", dir=_temp()) as name:
        ask = Path(name) / "asked.json"
        places.write(ask, json.dumps(asked, ensure_ascii=False))
        env = places.environment(places.BASE, CHESS_COACH_DATA_DIR=name)
        command = [places.python(places.BASE), str(HERE / "shelf_marks.py"), str(ask), str(file)]
        for _ in range(2):  # what the first try brought is kept, and the second asks for the rest
            done = subprocess.run(command, env=env, cwd=places.BASE / "engine", capture_output=True, encoding="utf-8",
                                  errors="replace", check=False)  # fmt: skip
            if done.returncode == 0:
                return
            known = marks.read(file)
            for one in asked["questions"]:
                one["passages"] = [p for p in one["passages"] if p["key"] not in known]
            asked["questions"] = [one for one in asked["questions"] if one["passages"]]
            for one in asked["groups"]:
                one["entries"] = [e for e in one["entries"] if e["key"] not in known]
            asked["groups"] = [one for one in asked["groups"] if one["entries"]]
            places.write(ask, json.dumps(asked, ensure_ascii=False))
        raise RuntimeError(f"Claude did not mark everything: {(done.stderr or done.stdout)[-800:]}")


# ---------- the numbers ----------


def harmed(a: Shelf, b: Shelf) -> dict[str, str]:
    """The questions that had an answer among the first, that nothing new answers, and that are worse off now: their
    answer is pushed out, or something new stands beside it that only looks like one."""
    out, beside = {}, misled(a, b)
    for i in filter(a.answered, b.asked):
        if any(b.mark(i, e) == marks.ANSWERS for e in _new(a, b, i)):
            continue
        if not b.answered(i):
            out[i] = "the answer is no longer among the first"
        elif i in beside:
            out[i] = beside[i]
    return out


def misled(a: Shelf, b: Shelf) -> dict[str, str]:
    """The questions, answered or not, that find more than before that only looks like the answer, and what that is."""
    return {i: f"{', '.join(new)} looks like the answer and is not" for i in b.asked
            if len(b.traps(i)) > len(a.traps(i))
            and (new := [e["id"] for e in _new(a, b, i) if b.mark(i, e) == marks.TRAP])}  # fmt: skip


def _new(a: Shelf, b: Shelf, question: str) -> list[dict]:
    return [e for e in b.first(question) if b.is_new(e, a)]


def numbers(a: Shelf, b: Shelf) -> dict[str, dict]:
    def share(part: str) -> dict:
        ids = [i for i, q in a.asked.items() if q["part"] == part]
        return {"a": [float(a.answered(i)) for i in ids], "b": [float(b.answered(i)) for i in ids], "better": "more",
                "real": 0.01, "absolute": True, "role": "goal", "unit": "of the questions"}  # fmt: skip

    def count(was: int, now: int, real: int, better: str = "more", role: str = "guard", unit: str = "") -> dict:
        return {"a": [was], "b": [now], "better": better, "real": real, "absolute": True, "role": role, "unit": unit}

    def known(side: Shelf, most: int) -> int:
        return sum(bool(set(q["found"][:most]) & set(q["wants"])) for q in side.asked.values() if q["part"] == FINDING)

    parts = [part for part in (OPEN, HELD) if any(q["part"] == part for q in a.asked.values())]
    out = {f"questions answered, {part}": share(part) for part in parts}
    counts = [sum(not why for why in side.faults().values()) for side in (a, b)]
    out["entries that count"] = count(*counts, 5, role="goal", unit=f"of {len(b.entries)}")
    out["answers, less a tenth for each trap"] = {
        "a": [a.worth(i) for i in a.asked], "b": [b.worth(i) for i in a.asked], "better": "more",
        "real": 0.002, "absolute": True, "role": "goal", "unit": "for a question",
    }  # fmt: skip
    out["questions harmed"] = count(0, len(harmed(a, b)), 12, "less", unit=f"of {len(b.asked)}")
    for most in KNOWN:
        unit = f"of {sum(q['part'] == FINDING for q in b.asked.values())}"
        out[f"known passages among the first {most}"] = count(known(a, most), known(b, most), 4, unit=unit)
    return out


def run(a: Path, b: Path, work: Path) -> dict[str, dict]:
    was, now = marked((a, b))
    places.write(work / "shelf.md", told(was, now))
    return numbers(was, now)


# ---------- for the one who works on it ----------


def told(a: Shelf, b: Shelf) -> str:
    """What moved, by name. What belongs to the held-out part is left out: it is only ever a number."""
    seen = {i: q for i, q in b.asked.items() if q["part"] != HELD}
    lines = ["# What moved", "", folders(a, b), "", "## Questions that have an answer now", ""]
    lines += [f"- {q['q']}  ({', '.join(e['id'] for e in b.first(i) if b.mark(i, e) == marks.ANSWERS)})"
              for i, q in seen.items() if b.answered(i) and not a.answered(i)]  # fmt: skip
    lines += ["", "## Questions that are harmed", ""]
    lines += [f"- {seen[i]['q']}  ({why})" for i, why in harmed(a, b).items() if i in seen]
    lines += ["", "## Questions that find something new that only looks like the answer", ""]
    lines += [f"- {seen[i]['q']}  ({why})" for i, why in misled(a, b).items() if i in seen]
    faults = b.faults()
    lines += ["", "## New entries that do not count, and why", ""]
    lines += [f"- {i}, {e['title']}: {'; '.join(faults[i])}" for i, e in b.entries.items()
              if faults[i] and b.is_new(e, a)]  # fmt: skip
    lines += ["", "## New entries, and for how many questions each stands among the first", ""]
    use: dict[str, Counter] = defaultdict(Counter)
    for i in b.asked:
        for e in b.first(i):
            use[e["id"]][b.mark(i, e)] += 1
    lines += [f"- {i}, {e['title']}: {_uses(use[i])}" for i, e in b.entries.items() if b.is_new(e, a)]
    return "\n".join(lines) + "\n"


def _uses(use: Counter) -> str:
    return ", ".join(f"{name} {n}" for name, n in use.most_common()) or "none"


def folders(a: Shelf, b: Shelf) -> str:
    """How many entries there are in each folder and how many of them count."""
    rows = []
    for side in (a, b):
        faults = side.faults()
        rows.append((Counter(e["folder"] for e in side.entries.values()),
                     Counter(e["folder"] for i, e in side.entries.items() if not faults[i])))  # fmt: skip
    (all_a, good_a), (all_b, good_b) = rows
    lines = ["| Folder | Entries | Count | Before: entries | Before: count |", "|---|---|---|---|---|"]
    lines += [f"| {f} | {all_b[f]} | {good_b[f]} | {all_a[f]} | {good_a[f]} |" for f in sorted(all_a | all_b)]
    total = [sum(c.values()) for c in (all_b, good_b, all_a, good_a)]
    return "\n".join([*lines, "| all | " + " | ".join(map(str, total)) + " |"])


def gaps(folder: Path) -> str:
    """Where the shelf is short, by what people ask: for choosing what to do next."""
    [here] = marked([folder], held_out=False)
    lines = [folders(here, here), "", "## Questions without an answer among the first five", ""]
    by = defaultdict(list)
    for i, q in here.asked.items():
        if q["part"] == OPEN:
            by[q["topic"]].append((here.answered(i), q))
    lines += ["| About | Asked | Answered | Views without an answer |", "|---|---|---|---|"]
    open_views = {t: sum(q.get("views", 0) for yes, q in rows if not yes) for t, rows in by.items()}
    lines += [f"| {t} | {len(by[t])} | {sum(yes for yes, _ in by[t])} | {open_views[t]:,} |"
              for t in sorted(by, key=lambda t: -open_views[t])]  # fmt: skip
    for t in sorted(by, key=lambda t: -open_views[t]):
        if some := [q for yes, q in by[t] if not yes]:
            lines += ["", f"### {t}", ""]
            for q in some:
                near = ", ".join(f"{e['id']} {here.mark(q['id'], e)}" for e in here.first(q["id"])[:3])
                seen = f"{q['views']:,} views" if "views" in q else f"{q['puzzles']} puzzles"
                lines.append(f"- {q['q']} ({seen}; found: {near})")
    caught = Counter(e["id"] for i, q in here.asked.items() for e in here.traps(i))
    lines += ["", "## Entries that look like an answer and are none, for so many questions", ""]
    lines += [f"- {i}: {n}" for i, n in caught.most_common(40)]
    lines += ["", "## Entries that do not count, and why", ""]
    lines += [f"- {i}, {here.entries[i]['title']}: {'; '.join(why)}" for i, why in here.faults().items() if why]
    return "\n".join(lines) + "\n"


def main() -> None:
    from loops import verdict

    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=("gaps", "try"))
    ap.add_argument("checkout", type=Path, nargs="?", default=places.BASE)
    args = ap.parse_args()
    folder = args.checkout.resolve()
    if args.what == "try" and folder == places.BASE:
        ap.error("this is the checkout that a change is compared with: run it there, and name your own")
    out = places.HOME / "work" / folder.name / f"{args.what}.md"
    if args.what == "gaps":
        places.write(out, gaps(folder))
    else:
        was, now = marked((places.BASE, folder), held_out=False)
        found = numbers(was, now)
        goals = sum(n["role"] == "goal" and len(n["a"]) > 1 for n in found.values())
        print(verdict.table({name: verdict.compare(n, goals) for name, n in found.items()}))
        places.write(out, told(was, now))
    print(f"\nBy name: {out.as_posix()}")


if __name__ == "__main__":
    main()

"""The measure of `tidy`: whether the code or its tests became smaller, simpler or quicker, and still do the same.

What is counted comes from reading both checkouts (`tidy_code.py`). What guards it:

- Every line that a test ran before still runs in a test (`tidy_runs.py`).
- Small faults are planted, drawn by a seed from the code that the touched tests ran, more of them where few other tests
  are left. Every fault that the tests found before, they find now.
- The engine answers the same, and tells the coach the same (`tidy_answers.py`). The pages look the same
  (`tidy_pages.py`).

What did not change is not run again, so a round that touches a few files of tests takes some minutes.
"""

import json
import pickle
import random
import re
import shutil
import subprocess
import time
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import replace
from difflib import SequenceMatcher
from itertools import islice
from pathlib import Path

import numpy as np
from chess_coach import fullspeed

from loops import places, stand
from loops.measures import tidy_code, tidy_runs
from loops.measures.tidy_code import Code, Fault
from loops.measures.tidy_runs import KEPT

FAULTS = 60  # planted in code that did not change
NEW_FAULTS = 12  # planted on each side in code that did
CLOSE = 30.0  # seconds of tests, the closest first, that look for a fault
FURTHER = 150.0  # and that look for one which was found before, until it counts as missed
TURNS = 6  # how often the touched tests are timed on each side, each time in another order
MOST_TIMED = 40.0  # seconds of tests in one of these turns, when the change reaches more than it holds
LONG = 10.0  # seconds of a test that is too long to stand for others
PORTS = (8168, 8169)
OFF = re.compile(r"#\s*noqa|type:\s*ignore|eslint-disable|@ts-(ignore|expect-error|nocheck)|pragma: no cover")
READ = {
    "engine": re.compile(r"(engine/(src|tests|evals)|hosting)/.*\.py$"),
    "app": re.compile(r"app/(?!public/|dev/fixtures/).*\.(tsx?|js|mjs|css)$"),
}


def run(a: Path, b: Path, work: Path) -> dict:
    fullspeed.ask()  # reading everything takes a minute at full speed, and five without
    work = work / "tidy"
    work.mkdir(parents=True, exist_ok=True)
    told: list[str] = []  # for the one whose change it is
    numbers, sides = {}, {}
    for part in READ:
        files = tidy_runs.files(a, part), tidy_runs.files(b, part)
        sides[part] = [read(folder, part, has) for folder, has in zip((a, b), files, strict=True)]
        changed = {n for n in tidy_runs.differs(*files) if n.startswith(f"{part}/")}
        if not changed:
            continue
        with tidy_runs.one_turn():
            one = Part(part, a, b, *files, *sides[part], changed, work, told)
            numbers[part] = one.measure()
        if part == "app" and one.source:  # the web app is built in a turn of its own
            numbers[part]["pages"] = pages(a, b, work, told)
    out = counts(sides, told) | joined(numbers)
    places.write(work / "told.md", "\n".join(told) + "\n")
    return out


def number(a, b, role: str, real: float, better: str = "less", absolute: bool = True, unit: str = "") -> dict:
    a, b = ([x] if isinstance(x, int | float) else list(x) for x in (a, b))
    return {"a": a, "b": b, "better": better, "role": role, "real": real, "absolute": absolute, "unit": unit}


# ---------- what stands in the code ----------


def read(folder: Path, part: str, files: dict[str, str]) -> dict[str, Code]:
    """The files of this part, read. What a file holds is only read once."""
    names = [n for n in files if READ[part].match(n)]
    how = "-".join(tidy_runs.sum_of(tidy_runs.HERE / f) for f in ("tidy_code.py", "tidy_app.js"))
    kept = KEPT / f"read-{part}.pickle"
    with places.locked(f"tidy-read-{part}"):
        known = {}
        if kept.exists():
            before, known = pickle.loads(kept.read_bytes())
            known = known if before == how else {}
        new = [n for n in names if (n, files[n]) not in known]
        if part == "app" and new:
            known |= {(n, files[n]): code for n, code in tidy_code.app(folder, new).items()}
        for n in new:
            text = (folder / n).read_text(encoding="utf-8")
            if part == "engine":
                known[n, files[n]] = tidy_code.python(n, text)
            known[n, files[n]].off = len(OFF.findall(text))
        if new:
            half = kept.with_suffix(".half")
            half.parent.mkdir(parents=True, exist_ok=True)
            half.write_bytes(pickle.dumps((how, dict(list(known.items())[-6000:]))))
            half.replace(kept)
    return {n: known[n, files[n]] for n in names}


def counts(sides: dict[str, list[dict[str, Code]]], told: list[str]) -> dict:
    """The numbers that come from reading alone. All words are one number, so that a round may write a few more in one
    place to be rid of many in another, such as when it takes a big function apart."""
    found: dict[str, list[int]] = defaultdict(list)
    for n in (0, 1):
        engine, app = sides["engine"][n], sides["app"][n]
        every = {**engine, **app}
        tests = [c for name, c in every.items() if tidy_runs.beside_tests(name)]
        code = [c for name, c in every.items() if not tidy_runs.beside_tests(name) and "/evals/" not in name]
        python = [c for name, c in engine.items() if not tidy_runs.beside_tests(name)]
        sheets = [c for name, c in app.items() if name.endswith(".css")]
        scripts = [c for name, c in app.items() if not tidy_runs.beside_tests(name) and not name.endswith(".css")]
        own = [c for c in python if c.name.startswith("engine/src/")]
        found["words of the code"].append(sum(len(c.words) for c in code))
        found["words of the tests"].append(sum(len(c.words) for c in tests))
        found["words of big functions beyond the size that is fine"].append(tidy_code.big(code))
        found["words that are there twice"].append(tidy_code.twice(code) + tidy_code.twice(tests))
        found["unused"].append(len(tidy_code.unused(own, python)) + len(tidy_code.unused(scripts, scripts))
                               + len(tidy_code.undressed(sheets, scripts))
                               + len(tidy_code.kept_in(scripts, app.values())))  # fmt: skip
        found["crowded"].append(sum(c.crowds for c in tests))
        found["off"].append(sum(c.off for c in every.values()))
    words = {name: pair for name, pair in found.items() if name.startswith("words")}
    told += ["## Size", "", *(f"- {name}: {a} before, {b} after" for name, (a, b) in words.items()), ""]
    return {
        "words, twice where they are a copy or too many in one function": number(
            *(sum(pair[n] for pair in words.values()) for n in (0, 1)), "goal", 300
        ),
        "names that nobody uses": number(*found["unused"], "goal", 5),
        "checks crowded into one test": number(*found["crowded"], "guard", 5),
        "rules switched off": number(*found["off"], "guard", 1),
    }


# ---------- what the tests still hold ----------


def same_lines(a: str, b: str) -> dict[int, int]:
    """For every line of `a` that is still there, its number in `b`."""
    left, right = a.split("\n"), b.split("\n")
    out = {}
    for x, y, size in SequenceMatcher(None, left, right, autojunk=False).get_matching_blocks():
        out |= {x + n + 1: y + n + 1 for n in range(size)}
    return out


def bits_of(number: int) -> list[int]:
    return [n for n, digit in enumerate(reversed(f"{number:b}")) if digit == "1"]


def shares(
    tests: dict[str, tidy_runs.Test], some: Iterable[str], codes: dict[str, Code]
) -> dict[str, dict[int, float]]:
    """How much of the care that each line gets comes from these tests, for the lines that they run. A test has as much
    of it to give as any other and spreads it over all it runs, so one that is about a few lines means more to them
    than one that runs half of the engine."""

    def care(names: Iterable[str]) -> dict[str, np.ndarray]:
        out = {file: np.zeros(max(code.lines, default=0) + 8) for file, code in codes.items()}
        for name in names:
            size = sum(bits.bit_count() for bits in tests[name].lines.values())
            for file in tests[name].lines.keys() & out.keys():
                bits = tests[name].lines[file]
                ran = np.frombuffer(bits.to_bytes(bits.bit_length() // 8 + 1, "little"), np.uint8)
                ran = np.unpackbits(ran, bitorder="little")[: len(out[file])]
                out[file][: len(ran)] += ran / size
        return out

    mine, whole = care(some), care(tests)
    return {file: {int(line): float(mine[file][line] / whole[file][line]) for line in np.nonzero(mine[file])[0]}
            for file in codes}  # fmt: skip


def draw(luck: random.Random, codes: dict[str, Code], cares: dict[str, dict[int, float]]) -> list[Fault]:
    """All faults on lines with a share of the care, in an order that luck decides and a large share brings forward."""
    keys = []
    for file, code in codes.items():
        uses: dict[str, float] = defaultdict(float)  # a value at the top of a file counts where its name is used
        for word, line in zip(code.words, code.lines, strict=True):
            uses[word] = max(uses[word], cares[file].get(line, 0.0))
        for f in code.faults:
            share = uses[f.inside[1:]] if f.inside.startswith("=") else cares[file].get(f.line, 0.0)
            if share:
                keys.append((-(luck.random() ** (1 / share)), f.file, f.line, f.start, f))
    return [key[-1] for key in sorted(keys, key=lambda k: k[:4])]


def near_first(luck: random.Random, codes: dict[str, Code], cares: dict[str, dict[int, float]],
               near: dict[str, set[int]], how_many: int) -> list[Fault]:  # fmt: skip
    """So many faults in what the tests name, and then all others as they are drawn."""
    close = {file: dict.fromkeys(lines & cares[file].keys(), 1.0) for file, lines in near.items()}
    first = draw(luck, {file: codes[file] for file in close}, close)
    return list(dict.fromkeys([*first[:how_many], *draw(luck, codes, cares)]))


def _within(names: list[str], cost: dict[str, float], after: float, until: float) -> list[str]:
    """Those that begin between these two seconds, when they run one after the other."""
    out, seconds = [], 0.0
    for n in names:
        if after <= seconds < until:
            out.append(n)
        seconds += cost[n]
    return out


class Part:
    """The engine or the app, when something in it changed."""

    def __init__(self, part: str, a: Path, b: Path, files_a: dict, files_b: dict, codes_a: dict, codes_b: dict,
                 changed: set[str], work: Path, told: list[str]):  # fmt: skip
        self.part, self.a, self.b, self.work, self.told, self.changed = part, a, b, work, told, changed
        self.codes = codes_a, codes_b
        self.tests = {n for n in changed if tidy_runs.beside_tests(n)}
        self.source = changed - self.tests
        self.was = tidy_runs.record(a, part, work)
        self.now = tidy_runs.record(b, part, work)
        self.whole, self.single = tidy_runs.again(self.was, b, files_b)  # what has to do with the change
        self.lines: dict[str, dict[int, int] | None] = {}  # for each changed file of the source, what is still there
        for name in self.source:
            texts = [(f / name).read_text(encoding="utf-8") if (f / name).exists() else "" for f in (a, b)]
            self.lines[name] = same_lines(*texts)
        self.draw = random.Random(json.dumps(sorted((n, files_a.get(n), files_b.get(n)) for n in changed)))
        self.units = self.was.real(), self.now.real()
        self.steady: tuple[dict[str, bool], dict[str, bool]] = {}, {}  # whether a test passes when there is no fault

    def measure(self) -> dict:
        out: dict = {"tests": (len(self.units[0]), len(self.units[1]))}
        out["gone"] = self.unseen()
        out["unasked"] = self.unasked()
        out["lost"] = self.lost()
        out["bare"] = self.bare()
        out["found"] = self.faults()
        out["share"] = self.new_faults()
        out["seconds"], out["restless"] = self.turns()
        if self.source and self.part == "engine":
            out["others"] = answers(self.a, self.b, self.work, self.told)
        return out

    def at(self, file: str, line: int) -> int | None:
        """Where a line of the old side is now, or None when it went or changed."""
        return self.lines[file].get(line) if file in self.lines else line

    def tell(self, title: str, rows: list[str]) -> None:
        if rows:
            self.told += [f"## {self.part}: {title}", "", *(f"- {r}" for r in rows[:60]), ""]

    # ---------- lines ----------

    def unseen(self) -> int:
        """Tests that this computer cannot run, such as those that need Postgres, may not go: nobody would see what is
        lost. And one that ran may not be skipped."""
        a, b = self.units
        gone = [f"{n} was skipped here before and is gone" for n, t in a.items() if t.said == "skipped" and n not in b]
        gone += [f"{n} is skipped now" for n, t in b.items() if t.said == "skipped" and a.get(n, t).said != "skipped"]
        self.tell("tests that nobody can judge", gone)
        return len(gone)

    def lost(self) -> int:
        """Lines that a test ran before and none does now. Each is looked at once more on both sides, because what a
        thread does beside the tests is not the same every time."""
        was, now = self.was.reached(), self.now.reached()
        lost = [(f, line) for f, bits in was.items() if self.is_code(f)
                for line in (bits_of(bits & ~now.get(f, 0)) if f not in self.lines else bits_of(bits))
                if (there := self.at(f, line)) is not None and not now.get(f, 0) >> there & 1]  # fmt: skip
        if lost:
            ran = {at: {n for n, t in self.units[0].items() if t.ran(*at)} for at in lost}  # none: it is only loaded
            before = set().union(*ran.values())
            sides = (self.a, before, "again-a"), (self.b, before & self.units[1].keys(), "again-b")
            twice = [self.lines_of(*side) for side in sides]
            lost = [(f, line) for f, line in lost
                    if (not ran[f, line] or twice[0].get(f, 0) >> line & 1)
                    and not twice[1].get(f, 0) >> self.at(f, line) & 1]  # fmt: skip
        self.tell("lines that a test ran before and none does now", [f"{f}:{line}" for f, line in lost])
        return len(lost)

    def is_code(self, file: str) -> bool:
        return not tidy_runs.beside_tests(file)

    def lines_of(self, folder: Path, units: set[str], name: str) -> dict[str, int]:
        """What these tests run, looked at once more."""
        out: dict[str, int] = {}
        if units:
            for test in tidy_runs.only(folder, self.part, units, self.work, f"{self.part}-{name}").values():
                for f, bits in test.lines.items():
                    out[f] = out.get(f, 0) | bits
        return out

    def bare(self) -> tuple[int, int]:
        """Lines that no test runs, in what went or changed and in what came in its place."""
        out, rows = [0, 0], []
        for side, record in enumerate((self.was, self.now)):
            reached = record.reached()
            for file in self.source & self.codes[side].keys():
                still = set(self.lines[file].values() if side else self.lines[file])
                bare = [n for n in self.codes[side][file].runs - still if not reached.get(file, 0) >> n & 1]
                out[side] += len(bare)
                rows += [f"{file}:{n}" for n in sorted(bare)] if side else []
        self.tell("new lines that no test runs", rows)
        return out[0], out[1]

    # ---------- planted faults ----------

    def reaching(self, side: int, fault: Fault) -> list[str]:
        """The tests that run the line of a fault, the closest first: those that run the least besides."""
        units, code = self.units[side], self.codes[side][fault.file]
        if fault.inside.startswith("="):  # a value at the top of a file counts where its name is used
            name = fault.inside[1:]
            lines = {line for word, line in zip(code.words, code.lines, strict=True) if word == name}
            found = {n for n, t in units.items() if any(t.ran(fault.file, line) for line in lines)}
            loaded = {n.split("::")[0] for n, t in (self.was, self.now)[side].tests.items()
                      if t.said == tidy_runs.LOADED and n != "::" and t.ran(fault.file, fault.line)}  # fmt: skip
            found |= {n for n in units if self.part == "app" and n.split("::")[0] in loaded}
        else:
            found = {n for n, t in units.items() if t.ran(fault.file, fault.line)}
        size = {n: sum(bits.bit_count() for bits in units[n].lines.values()) for n in found}
        return sorted((n for n in found if units[n].said == "passed"), key=lambda n: (size[n], n))

    def moved(self, fault: Fault) -> Fault | None:
        """The same fault in the new side, when its line is still there."""
        there = self.at(fault.file, fault.line)
        return None if there is None or fault.file not in self.codes[1] else replace(fault, line=there)

    def changed_tests(self) -> set[str]:
        """The tests of the old side that are gone or no longer say the same."""
        files = {n for n in self.tests if tidy_runs.is_test(n)}
        needing = tidy_runs.by_conftest(self.was, self.b, self.tests)
        helpers = {n for n in self.tests - files if not n.endswith("conftest.py")}
        if needing is None or any(not n.endswith((".py", ".ts", ".tsx")) for n in helpers):
            return set(self.units[0])
        whole = tidy_runs.using(self.a, {tidy_runs.file_of(self.part, n) for n in self.units[0]}, helpers)
        out, bodies = set(), {}
        if self.part == "engine":
            for name in files:
                texts = [
                    (f / name).read_text(encoding="utf-8") if (f / name).exists() else "" for f in (self.a, self.b)
                ]
                bodies[name] = [tidy_code.bodies(text) for text in texts]
        for unit in self.units[0]:
            file, function = tidy_runs.file_of(self.part, unit), unit.split("::")[-1].split("[")[0]
            was, now = bodies.get(file, ({}, {}))
            other = self.part == "app" or any(was.get(one) != now.get(one) for one in ("", function))
            if unit not in self.units[1] or file in whole or unit in needing or (file in files and other):
                out.add(unit)
        return out

    def drawn(self) -> list[Fault]:
        """Faults in code that is still there: half of them in what the tests that changed or went name, and the others
        where these had cared the most."""
        changed = self.changed_tests()
        how_many = FAULTS if changed else FAULTS // 3  # where every test stays as it was, little can be lost
        code = {n: c for n, c in self.codes[0].items() if self.is_code(n)}
        cares = shares(self.units[0], changed, code)
        for file in self.source & code.keys():
            cares[file] = {line: max(cares[file].get(line, 0.0), 0.05) for line in code[file].runs}
        order = near_first(self.draw, code, cares, self.named(changed, code), how_many // 2)
        return list(islice((f for f in order if self.moved(f) and self.reaching(0, f)), how_many))

    def named(self, changed: set[str], code: dict[str, Code]) -> dict[str, set[int]]:
        """The lines of what the changed tests name, and of what that names."""
        tests = []
        names = {n.split("::")[-1].split("[")[0] for n in changed}
        for file in {self.file_of(n) for n in changed} & self.tests & self.codes[0].keys():
            test = self.codes[0][file]
            mine = (
                [test.words_of(f) for f in test.functions if f[0] in names] if self.part == "engine" else [test.words]
            )
            tests.append((test, [word for words in mine for word in words]))
        return tidy_code.near(tests, code)

    def unasked(self) -> int:
        """What stood in a table of cases again and again, such as that the answer is no, and in none of them now.
        Faults seldom show it: they take something away, and what has to be a no stays one."""
        rows = []
        for file in sorted(n for n in self.tests if tidy_runs.is_test(n) and n.endswith(".py")):
            if (self.a / file).exists() and (self.b / file).exists():
                was, now = (tidy_code.outcomes((f / file).read_text(encoding="utf-8")) for f in (self.a, self.b))
                for name in was.keys() & now.keys():
                    rows += [f"{file}::{name}: {kind}" for x, y in zip(was[name], now[name], strict=False)
                             for kind in sorted(x - y)]  # fmt: skip
        self.tell("what no case of a table asks for any more", rows)
        return len(rows)

    def faults(self) -> tuple[int, int]:
        """How many of the drawn faults the tests find, as they were and as they are."""
        chosen = self.drawn()
        was = self.found(0, chosen, [self.reaching(0, f) for f in chosen], "was")
        kept = [f for f, yes in zip(chosen, was, strict=True) if yes]
        there = [self.moved(f) for f in kept]
        now = self.found(1, there, [self.reaching(1, f) for f in there], "now", further=True)
        if missed := [n for n, yes in enumerate(now) if not yes]:  # once more, so that no lucky failure decides
            sure = self.found(0, [kept[n] for n in missed], [self.reaching(0, kept[n]) for n in missed], "sure")
            for n, yes in zip(missed, sure, strict=True):
                now[n] = not yes
        self.tell(f"planted faults that are missed now ({len(kept)} of {len(chosen)} were found before)", [
            f"{f.file}:{f.line} {f.kind}: `{self.line(f)}` with `{f.new.strip()}`"
            for f, yes in zip(kept, now, strict=True) if not yes])  # fmt: skip
        self.tell("tests that fail without a fault when they are asked for one, and so find none", sorted(
            {n for steady in self.steady for n, yes in steady.items() if not yes}))  # fmt: skip
        return len(kept), sum(now)

    def line(self, fault: Fault) -> str:
        return (self.a / fault.file).read_text(encoding="utf-8").split("\n")[fault.line - 1].strip()[:140]

    def new_faults(self) -> tuple[list[float], list[float]]:
        """Of the faults in what went, and in what came in its place, which are found: 100 for each that is."""
        drawn = []
        for side in (0, 1):
            pool = []
            for file in sorted(self.source & self.codes[side].keys()):
                still = set(self.lines[file].values() if side else self.lines[file])
                pool += [f for f in self.codes[side][file].faults if f.line not in still and self.reaching(side, f)]
            drawn.append(self.draw.sample(pool, min(NEW_FAULTS, len(pool))))
        pairs = min(len(d) for d in drawn)
        if pairs < 3:  # too few to say anything, or nothing that came or went can hold a fault
            return [], []
        out = []
        for side, name in enumerate(("before", "after")):
            faults = drawn[side][:pairs]
            found = self.found(side, faults, [self.reaching(side, f) for f in faults], f"new-{name}")
            out.append([100.0 * yes for yes in found])
            self.tell(f"faults in the changed code that no test finds, {name} the change",
                      [f"{f.file}:{f.line} {f.kind}: `{f.new.strip()}`"
                       for f, yes in zip(faults, found, strict=True) if not yes])  # fmt: skip
        return out[0], out[1]

    def found(self, side: int, faults: list[Fault], units: list[list[str]], name: str, further: bool = False
              ) -> list[bool]:  # fmt: skip
        """Whether the tests close to each fault find it, and with `further` those that are not so close."""
        folder = (self.a, self.b)[side]
        cost = {n: t.seconds + 0.02 for n, t in self.units[side].items()}
        if self.part == "app":  # there a whole file is the smallest thing that is run
            units = [list(dict.fromkeys(n.split("::")[0] for n in names)) for names in units]
            for n in list(cost):
                cost[n.split("::")[0]] = cost.get(n.split("::")[0], 0.0) + cost[n]

        def ask(which: list[int], seconds: float, after: float, name: str) -> list[bool]:
            lots = [_within(units[n], cost, after, seconds) for n in which]
            return tidy_runs.finds(
                folder,
                self.part,
                [faults[n] for n in which],
                lots,
                self.work,
                name,
                60 + 5 * seconds,
                self.steady[side],
            )

        out = ask(list(range(len(faults))), CLOSE, 0.0, f"{self.part}-{name}")
        if further and (missed := [n for n, yes in enumerate(out) if not yes]):
            for n, yes in zip(missed, ask(missed, FURTHER, CLOSE, f"{self.part}-{name}-further"), strict=True):
                out[n] = yes
        return out

    # ---------- time, and tests that fail now and then ----------

    def turns(self) -> tuple[tuple[list[float], list[float]], tuple[int, int]]:
        """What all tests use of the processor, and how many of them do not pass every time, in one order or another.
        In each turn both sides run the same tests beside each other: the files of tests that the round changed, and a
        few that stand for all the others it reaches, drawn anew. The seconds of the clock say nothing here: other
        programs run on this computer too, and the same tests took half as long again an hour later."""
        mine = [{f for f in self.tests if tidy_runs.is_test(f) and (side / f).exists()} for side in (self.a, self.b)]
        quick = self.quick()
        rest = sum(t.work + t.once for n, t in self.was.tests.items()
                   if self.unit(n) not in quick and self.file_of(n) not in mine[0])  # fmt: skip
        runs, weights = [], []
        for turn in range(TURNS):
            some, weight = self.stand_for(quick, sum(t.seconds for n, t in self.was.tests.items()
                                                     if self.file_of(n) in mine[0]))  # fmt: skip
            weights.append(weight)
            whole, single = (set(), some) if self.part == "engine" else (some, set())
            runs += [(side, files | whole, single, tidy_runs.ORDER + 1 + turn)
                     for side, files in zip((self.a, self.b), mine, strict=True)]  # fmt: skip
        times, clock, failed = ([], []), ([], []), [set() for _ in runs]
        for n, row in enumerate(tidy_runs.timed(self.part, runs, self.work, f"{self.part}-turn")):
            turn, side = divmod(n, 2)
            changed = [t for name, t in row.items() if self.file_of(name) in mine[side]]
            drawn = [t for name, t in row.items() if self.file_of(name) not in mine[side]]
            used = sum(t.once for t in row.values()) + sum(t.work for t in changed)
            times[side].append(rest + used + weights[turn] * sum(t.work for t in drawn))
            clock[side].append(sum(t.seconds for t in changed))
            failed[n] = {name for name, t in row.items() if t.said == "failed"}
        if any(clock[0] + clock[1]):
            self.tell("seconds of the files of tests that changed, by the clock", [
                f"{name}: {', '.join(f'{s:.1f}' for s in clock[side])}" for side, name in enumerate(("before", "after"))
            ])  # fmt: skip
        return times, self.restless(runs, failed)

    def file_of(self, test: str) -> str:
        return tidy_runs.file_of(self.part, test)

    def unit(self, test: str) -> str:
        """The smallest thing that can be run by itself."""
        return test if self.part == "engine" else self.file_of(test)

    def quick(self) -> dict[str, list[float]]:
        """What the round reaches and did not change, each with its seconds by the clock and of the processor, without
        those that take too long to stand for others."""
        both = {n for n in self.was.tests.keys() & self.now.tests.keys() if self.file_of(n) not in self.tests
                and (self.whole is None or n in self.single or self.file_of(n) in self.whole)}  # fmt: skip
        cost: dict[str, list[float]] = {}
        for n in both:
            had = cost.setdefault(self.unit(n), [0.0, 0.0])
            had[0] += self.was.tests[n].seconds
            had[1] += self.was.tests[n].work
        return {n: had for n, had in cost.items() if had[0] < LONG}

    def stand_for(self, quick: dict[str, list[float]], seconds: float) -> tuple[set[str], float]:
        """Some of these, as many as there is time for, and how much all of them use of the processor for each second of
        theirs."""
        some = set()
        for n in self.draw.sample(sorted(quick), len(quick)):
            if seconds + quick[n][0] <= MOST_TIMED:
                some.add(n)
                seconds += quick[n][0]
        seen = sum(quick[n][1] for n in some)
        return some, sum(work for _, work in quick.values()) / seen if seen else 0.0

    def restless(self, runs: list[tuple], failed: list[set[str]]) -> tuple[int, int]:
        """How many tests failed in one of the orders, on each side. What only one side had is run again in the same
        order, and was luck when it passes."""
        sides = [set().union(*failed[side::2]) for side in (0, 1)]
        strange = [n for n, names in enumerate(failed) if names - sides[1 - n % 2]]
        for n, row in zip(strange, tidy_runs.timed(self.part, [runs[n] for n in strange], self.work,
                                                   f"{self.part}-again"), strict=True):  # fmt: skip
            failed[n] = {name for name in failed[n] if name in sides[1 - n % 2] or row[name].said == "failed"}
        out = [sorted(set().union(*failed[side::2])) for side in (0, 1)]
        for side, name in enumerate(("before", "after")):
            self.tell(f"tests that failed in at least one of {TURNS} orders, {name} the change", out[side])
        return len(out[0]), len(out[1])


def joined(parts: dict[str, dict]) -> dict:
    """The numbers of the engine and of the app as one. A part that did not change has none."""
    if not parts:
        return {}

    def both(name: str) -> list[int]:
        return [sum(p[name][n] for p in parts.values()) for n in (0, 1)]

    tests = both("tests")
    # A few new tests may come for what others held by the way. They are no loss, and as few less would be no gain.
    out = {"tests": number(*tests, "goal", 5 if tests[1] < tests[0] else 10)}
    zero = {"lost": "lines that no test runs any more", "gone": "tests that nobody can judge",
            "unasked": "answers that no case of a table asks for",
            "others": "answers that are others", "pages": "pages that look different"}  # fmt: skip
    for key, name in zero.items():
        if any(key in p for p in parts.values()):
            out[name] = number(0, sum(p.get(key, 0) for p in parts.values()), "guard", 1)
    out["new lines that no test runs"] = number(*both("bare"), "guard", 3)
    out["planted faults that are found"] = number(*both("found"), "guard", 1, "more")
    shares = [[x for p in parts.values() for x in p["share"][n]] for n in (0, 1)]
    if shares[0]:
        out["faults found in the changed code"] = number(*shares, "guard", 20, "more", unit="%")
    out["tests that fail now and then"] = number(*both("restless"), "goal", 1)
    times = [[sum(turn) for turn in zip(*(p["seconds"][n] for p in parts.values()), strict=True)] for n in (0, 1)]
    out["seconds that all tests use of the processor"] = number(*times, "goal", 0.05, absolute=False, unit="s")
    return out


# ---------- what a player sees ----------


def answers(a: Path, b: Path, work: Path, told: list[str]) -> int:
    """How many answers of the engine are others, over the same data. What differs is asked for once more."""
    first = _asked(a, b, work, "1")
    names = sorted(n for n in first[0].keys() | first[1].keys() if first[0].get(n) != first[1].get(n))
    second = _asked(a, b, work, "2") if names else first
    said = {n: is_other(*(side.get(n, "nothing") for side in (*first, *second))) for n in names}
    rows = [f"{n}: {_apart(first[0].get(n, 'nothing'), first[1].get(n, 'nothing'))}" for n in names if said[n]]
    unsure = [n for n in names if said[n] is None]
    told += ["## answers that are others", "", *(f"- {r}" for r in rows[:40]), ""] if rows else []
    told += ["## answers that nobody can compare", "", *(f"- {n}" for n in unsure), ""] if unsure else []
    return len(rows)


def is_other(a: str, b: str, again_a: str, again_b: str) -> bool | None:
    """Whether the new side says something else than the old one, both times. Stockfish has a time and not a depth, so
    what the old side does not say twice is compared without its numbers. None: not even that is the same twice."""
    if a != again_a:
        a, b, again_a, again_b = (re.sub(r"\d+", "0", text) for text in (a, b, again_a, again_b))
    return None if a != again_a else a not in (b, again_b)


def _asked(a: Path, b: Path, work: Path, turn: str) -> list[dict[str, str]]:
    jobs = []
    for side, folder in zip("ab", (a, b), strict=True):
        data = work / f"world-{side}"
        shutil.rmtree(data, ignore_errors=True)
        stand.world(data)
        env = places.environment(folder, CHESS_COACH_DATA_DIR=str(data), CHESS_COACH_USERNAME="example_player",
                                 CHESS_COACH_PLAYER_NAME="Alex", CHESS_COACH_MORE_PLAYERS="[]")  # fmt: skip
        env = {k: v for k, v in env.items() if not k.startswith("ANTHROPIC_")}
        script = str(Path(__file__).with_name("tidy_answers.py"))
        out = work / f"answers-{side}{turn}.json"
        out.unlink(missing_ok=True)
        jobs.append(([places.python(folder), script, str(out)], folder / "engine", env, work / f"answers-{side}.log"))
    ended = tidy_runs.together(jobs, 900)
    if ended != [0, 0]:
        raise RuntimeError(f"The engine could not be asked ({ended}). See {work / 'answers-a.log'} and -b.log.")
    for side in "ab":
        shutil.rmtree(work / f"world-{side}", ignore_errors=True)
    return [json.loads((work / f"answers-{side}{turn}.json").read_text(encoding="utf-8")) for side in "ab"]


def _apart(a: str, b: str) -> str:
    at = next((n for n, (x, y) in enumerate(zip(a, b, strict=False)) if x != y), min(len(a), len(b)))
    return f"`{a[max(0, at - 40) : at + 60]}` is now `{b[max(0, at - 40) : at + 60]}`"


def pages(a: Path, b: Path, work: Path, told: list[str]) -> int:
    """How many pages look different, with the same data behind them."""
    out = work / "pages"
    shutil.rmtree(out, ignore_errors=True)
    with stand.serving(a, PORTS[0]) as left, stand.serving(b, PORTS[1]) as right:
        script = str(Path(__file__).with_name("tidy_pages.py"))
        command = ["uv", "run", "--no-project", "--with", "playwright==1.57.0", "python", script, left, right, str(out)]
        asked = time.time()
        with (work / "pages.log").open("w", encoding="utf-8") as log:
            subprocess.run([*places.heavy(), *command], stdout=log, stderr=subprocess.STDOUT, check=False)
    if not (out / "pages.json").exists():
        raise RuntimeError(f"The pages could not be looked at. See {work / 'pages.log'}.")
    tidy_runs.waited.append(max(0.0, out.stat().st_ctime - asked))  # it makes this folder when its turn has come
    seen = json.loads((out / "pages.json").read_text(encoding="utf-8"))
    other = [f"{name}: {how}" for name, how in seen.items() if not how["same"]]
    if other:
        told += ["## pages that look different", "", *(f"- {o}" for o in other), f"- The pictures are in {out}.", ""]
    return len(other)


def main() -> None:
    """python -m loops.measures.tidy <checkout as it was> <checkout as it is> <folder for what is found>"""
    import sys

    from loops import verdict

    start = time.time()
    a, b, work = (Path(x).resolve() for x in sys.argv[1:4])
    raw = run(a, b, work)
    goals = sum(n["role"] == "goal" and len(n["a"]) > 1 for n in raw.values())
    said = {name: verdict.compare(n, goals if n["role"] == "goal" else 1) for name, n in raw.items()}
    print(verdict.table(said))
    print("\n".join(verdict.decide(type("L", (), {"proof": False})(), said) or ["YES"]))
    waited = sum(tidy_runs.waited)
    print(f"{(time.time() - start - waited) / 60:.1f} minutes, and {waited / 60:.1f} more of waiting for a turn\n")
    print((work / "tidy" / "told.md").read_text(encoding="utf-8"))


if __name__ == "__main__":
    main()

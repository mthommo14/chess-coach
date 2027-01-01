"""Runs the tests of a checkout for `tidy` and keeps what each of them reached.

A record says for every test of the engine, and for every file of tests of the app, which lines it ran, how long it took
and how it ended. It is kept by what the files hold, so the side that did not change is not run again, and after a small
change only those tests run that have to do with it.
"""

import contextlib
import gzip
import hashlib
import json
import os
import re
import subprocess
import sys
import threading
import time
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path

from loops import heavy, places
from loops.measures.tidy_code import Fault, fixtures

HERE = Path(__file__).parent
KEPT = places.HOME / "tidy"
WIDTH = 4  # programs at once, within one of the two heavy slots
STALE = 12  # small changes after which everything is run again
ENOUGH = 0.6  # with more of the files of tests than that to run again, all of them are
ORDER = 7  # the draw for the other order in which a record is taken
UNDER = ("engine/src", "engine/evals", "hosting")  # the engine's code that is watched while its tests run
NODE = ["node", "--max-old-space-size=3000"]  # so that a planted fault does not take all memory
PARTS = {  # what each side's tests can depend on
    "engine": ("engine/", "docs/", "hosting/", "scripts/", "third_party/", "ai-games/"),
    "app": ("app/", "docs/shared.json"),
}


waited: list[float] = []  # seconds that this program waited for its turn, which are not the measure's own
_turns: list[bool] = []  # not empty while this program has its turn

# ---------- files ----------


def files(folder: Path, part: str) -> dict[str, str]:
    """What each file of a part holds, as a short number. What is not committed counts as it stands."""
    names = places.git("ls-files", "-co", "--exclude-standard", "--", *PARTS[part], at=folder).splitlines()
    told = {}
    for name in names:
        with contextlib.suppress(OSError):
            told[name] = sum_of(folder / name)
    return told


def sum_of(file: Path) -> str:
    return hashlib.sha1(file.read_bytes().replace(b"\r\n", b"\n")).hexdigest()[:16]


def is_test(name: str) -> bool:
    return bool(re.search(r"(^|/)test_[^/]+\.py$|\.test\.tsx?$", name))


def beside_tests(name: str) -> bool:
    """Tests, and what only they use."""
    return name.startswith("engine/tests/") or is_test(name) or bool(re.match(r"app/(dev/fake-|jest\.)", name))


def for_all(name: str) -> bool:
    """Jest's settings, and what they name. Every test of the app runs with them, and none says so."""
    return name.startswith("app/jest.")


def differs(a: dict[str, str], b: dict[str, str]) -> set[str]:
    return {name for name in a.keys() | b.keys() if a.get(name) != b.get(name)}


# ---------- programs ----------


def environment(folder: Path, **more: str) -> dict[str, str]:
    """As for every program of the loops. `tidy_pytest` keeps the tests from the network, so a planted fault may take
    away the very line that keeps one from asking Chess.com."""
    env = places.environment(folder, **more)
    return env | {"PYTHONPATH": os.pathsep.join([str(HERE), env["PYTHONPATH"]]), "CI": "1"}


@contextlib.contextmanager
def one_turn() -> Iterator[None]:
    """One heavy slot until the end of it, so that a measure waits once and not before each of its steps."""
    if _turns:
        yield
        return
    asked = time.time()
    with heavy.slots(1):
        waited.append(time.time() - asked)
        _turns.append(True)
        try:
            yield
        finally:
            _turns.clear()


def together(jobs: list[tuple[list[str], Path, dict, Path]], longest: float, width: int = WIDTH) -> list[int | None]:
    """Runs commands beside each other in one heavy slot, each with its folder, its environment and a file for what it
    says. Returns how each ended, None for one that took too long and was stopped with all it had started."""
    if not jobs:
        return []
    ended: list[int | None] = [None] * len(jobs)
    todo = iter(enumerate(jobs))
    lock = threading.Lock()

    def work() -> None:
        while True:
            with lock:
                n, job = next(todo, (0, None))
            if job is None:
                return
            ended[n] = _run_one(*job, longest)

    with one_turn():
        workers = [threading.Thread(target=work) for _ in range(min(width, len(jobs)))]
        for w in workers:
            w.start()
        for w in workers:
            w.join()
    return ended


def _run_one(command: list[str], where: Path, env: dict, log: Path, longest: float) -> int | None:
    over = threading.Event()
    with log.open("w", encoding="utf-8") as told:
        process = subprocess.Popen(command, cwd=where, env=env, stdout=told, stderr=subprocess.STDOUT,
                                   stdin=subprocess.DEVNULL, creationflags=places.QUIET)  # fmt: skip
        if os.name == "nt":
            threading.Thread(target=heavy.fast, args=(process, over), daemon=True).start()
        try:
            return process.wait(longest)
        except subprocess.TimeoutExpired:
            _stop(process)
            return None
        finally:
            over.set()


def _stop(process: subprocess.Popen) -> None:
    if os.name == "nt":
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(process.pid)], capture_output=True, check=False,
                       creationflags=places.QUIET)  # fmt: skip
    else:
        process.kill()
    with contextlib.suppress(subprocess.TimeoutExpired):
        process.wait(15)


# ---------- one run ----------


def pytest(folder: Path, names: list[str], told: dict, work: Path, name: str) -> tuple[list[str], Path, dict, Path]:
    """One run of the engine's tests with `tidy_pytest` in it, for `together`. What it finds is in `<name>.jsonl`."""
    _tell(told, work, name)
    command = [places.python(folder), "-m", "pytest", "-q", "-p", "no:cacheprovider", "-p", "tidy_pytest"]
    command += ["--tb=line", *(["-x"] if not told.get("every") else [])] if told.get("fault") else []
    env = environment(folder, TIDY=str(work / f"{name}.json"), PYTEST_XDIST_AUTO_NUM_WORKERS="0", AT_FULL_SPEED="1")
    return [*command, *names], folder / "engine", env, work / f"{name}.log"


def jest(folder: Path, names: list[str], told: dict, work: Path, name: str) -> tuple[list[str], Path, dict, Path]:
    """The same for the app, by `tidy_jest.js`."""
    _tell({"folder": str(folder), "files": names, "workers": 1} | told, work, name)
    command = [*NODE, str(HERE / "tidy_jest.js"), str(work / f"{name}.json")]
    return command, folder / "app", environment(folder), work / f"{name}.log"


def _tell(told: dict, work: Path, name: str) -> None:
    work.mkdir(parents=True, exist_ok=True)
    (work / f"{name}.jsonl").unlink(missing_ok=True)
    places.write(work / f"{name}.json", json.dumps(told | {"out": str(work / f"{name}.jsonl")}))


def said(work: Path, name: str) -> list[dict]:
    """What a run wrote, a line for each test. The last line may be cut off when the run was stopped."""
    file, out = work / f"{name}.jsonl", []
    for line in file.read_text(encoding="utf-8").splitlines() if file.exists() else []:
        with contextlib.suppress(ValueError):
            out.append(json.loads(line))
    return out


def shares(costs: dict[str, float], how_many: int) -> list[list[str]]:
    """The names in so many lots that take about as long as each other."""
    lots: list[tuple[float, list[str]]] = [(0.0, []) for _ in range(how_many)]
    for name in sorted(costs, key=lambda n: (-costs[n], n)):
        least = min(range(how_many), key=lambda n: lots[n][0])
        lots[least] = (lots[least][0] + costs[name] + 0.01, [*lots[least][1], name])
    return [names for _, names in lots if names]


# ---------- records ----------


LOADED = "loaded"  # what is told of a file that was only read, before any of its tests ran


@dataclass
class Test:
    said: str
    seconds: float
    lines: dict[str, int]  # for each file one number, whose bits are the lines that ran
    work: float = 0.0  # seconds of the processor, of all programs that it started too; of the app only for whole files
    once: float = 0.0  # and those for what is made once and that later tests use as well

    def ran(self, file: str, line: int) -> bool:
        return bool(self.lines.get(file, 0) >> line & 1)


@dataclass
class Record:
    """Every test by its name, `<file>::<test>`. What runs when a file is only loaded has a name without a test."""

    part: str
    files: dict[str, str]
    tests: dict[str, Test]
    after: int = 0  # how many small changes ago the whole was run
    shared: dict[str, str] = field(default_factory=dict)  # what each conftest.py says

    def reached(self) -> dict[str, int]:
        out: dict[str, int] = {}
        for test in self.tests.values():
            for file, bits in test.lines.items():
                out[file] = out.get(file, 0) | bits
        return out

    def real(self) -> dict[str, Test]:
        return {name: t for name, t in self.tests.items() if t.said != LOADED}


def file_of(part: str, test: str) -> str:
    name = test.split("::")[0]
    return f"engine/{name}" if part == "engine" and name else name


def _key(files: dict[str, str]) -> str:
    return hashlib.sha1(json.dumps(sorted(files.items())).encode()).hexdigest()[:16]


def _taken_by(part: str) -> str:
    """What takes the records of a part. After it changed, the old ones say something else."""
    names = ("tidy_pytest.py",) if part == "engine" else ("tidy_jest.js", "tidy_each.js")
    return hashlib.sha1("".join(sum_of(HERE / n) for n in names).encode()).hexdigest()[:8]


def _load(file: Path) -> Record:
    told = json.loads(gzip.decompress(file.read_bytes()))
    tests = {name: Test(said, seconds, {f: int(bits, 16) for f, bits in lines.items()}, *work)
             for name, (said, seconds, lines, *work) in told["tests"].items()}  # fmt: skip
    return Record(told["part"], told["files"], tests, told["after"], told["shared"])


def _save(file: Path, record: Record) -> None:
    tests = {name: (t.said, t.seconds, {f: f"{b:x}" for f, b in t.lines.items()}, t.work, t.once)
             for name, t in record.tests.items()}  # fmt: skip
    told = {"part": record.part, "files": record.files, "after": record.after, "shared": record.shared, "tests": tests}
    file.parent.mkdir(parents=True, exist_ok=True)
    half = file.with_suffix(f".{os.getpid()}")
    half.write_bytes(gzip.compress(json.dumps(told).encode(), 4))
    half.replace(file)


def nearest(part: str, now: dict[str, str]) -> Record | None:
    """The newest records are looked at, and the one with the fewest files that differ is taken."""
    kept = sorted((KEPT / "records").glob(f"{part}-{_taken_by(part)}-*.gz"), key=lambda f: -f.stat().st_mtime)[:6]
    found = [_load(f) for f in kept]
    return min((r for r in found if r.after < STALE), key=lambda r: len(differs(r.files, now)), default=None)


def record(folder: Path, part: str, work: Path) -> Record:
    """What every test of this part reaches in this checkout. Tests that cannot have changed since the nearest record
    are not run again."""
    now = files(folder, part)
    file = KEPT / "records" / f"{part}-{_taken_by(part)}-{_key(now)}.gz"
    with places.locked(f"tidy-{part}", 3600):
        if file.exists():
            file.touch()
            return _load(file)
        old = nearest(part, now)
        took = old.tests if old else {}
        whole, single = again(old, folder, now) if old else (None, set())
        names = sorted(n for n in now if is_test(n))
        if whole is None or len(whole) > ENOUGH * len(names):
            old, whole, single = None, set(names), set()
        fresh = _run(folder, part, whole, single, took, work)
        here = {f for f in now if is_test(f)} - whole
        kept = (
            {n: t for n, t in old.tests.items() if n not in single and file_of(part, n) in here | {""}} if old else {}
        )
        shared = {n: (folder / n).read_text(encoding="utf-8") for n in now if n.endswith("conftest.py")}
        out = Record(part, now, kept | fresh, old.after + 1 if old else 0, shared)
        if "::" in kept and "::" in fresh:  # a few tests load only a part of the engine
            changed, more = differs(old.files, now), fresh["::"].lines
            still = {f: bits | more.get(f, 0) for f, bits in kept["::"].lines.items() if f not in changed}
            out.tests["::"] = Test(LOADED, 0.0, more | still)
        _save(file, out)
        for one in sorted((KEPT / "records").glob(f"{part}-*.gz"), key=lambda f: -f.stat().st_mtime)[8:]:
            one.unlink()
    return out


def again(old: Record, folder: Path, now: dict[str, str]) -> tuple[set[str] | None, set[str]]:
    """What has to run again since the old record: whole files of tests, and single tests of others. None for all."""
    changed = differs(old.files, now)
    tests = {n for n in now if is_test(n)}
    needing = by_conftest(old, folder, changed)
    if needing is None or any(not re.search(r"\.(py|tsx?|js|mjs|css|md)$", n) or for_all(n) for n in changed):
        return None, set()
    helpers = {n for n in changed if beside_tests(n) and not is_test(n) and not n.endswith("conftest.py")}
    whole = {n for n in changed & tests} | using(folder, tests, helpers)
    source = {n for n in changed if not beside_tests(n)}
    single = {name for name, t in old.tests.items() if source & t.lines.keys() or name in needing}
    single = {name for name in single if file_of(old.part, name) not in whole}
    if old.part == "app":  # there a whole file is the smallest thing that is run
        return whole | {file_of(old.part, name) for name in single} & tests, set()
    return whole, {name for name in single if old.tests[name].said != LOADED}


def by_conftest(old: Record, folder: Path, changed: set[str]) -> set[str] | None:
    """The tests that use a fixture of a conftest.py which is another one now. None when that may be all of them."""
    others = set()
    for name in changed:
        if name.endswith("conftest.py"):
            now = (folder / name).read_text(encoding="utf-8") if (folder / name).exists() else ""
            was, now = fixtures(old.shared.get(name, "")), fixtures(now)
            others |= {n for n in was.keys() | now.keys() if was.get(n) != now.get(n)}
    if "" in others:
        return None
    if not others:
        return set()
    work = KEPT / "runs"
    job = pytest(folder, [], {"needs": True}, work, f"needs-{os.getpid()}")
    if _run_one(*job, 600) != 5:  # it says so when no test was left to run
        raise RuntimeError(f"The tests could not be looked for. See {job[3]}.")
    return {row["test"] for row in said(work, job[3].stem) if others & set(row.get("needs", ()))}


def using(folder: Path, tests: set[str], helpers: set[str]) -> set[str]:
    """The files of tests that name one of these helpers, or a helper that does."""
    if not helpers:
        return set()
    others = {n for n in files(folder, "engine" if "engine/" in next(iter(helpers)) else "app") if beside_tests(n)}
    texts = {n: (folder / n).read_text(encoding="utf-8") for n in others if n.endswith((".py", ".ts", ".tsx"))}
    found = set(helpers)
    while True:
        stems = {re.sub(r"\.\w+$", "", n.rsplit("/", 1)[-1]) for n in found}
        words = re.compile("|".join(rf"\b{re.escape(s)}\b" for s in stems))
        more = {n for n, text in texts.items() if n not in found and words.search(text)}
        if not more:
            return found & tests
        found |= more


def _run(folder: Path, part: str, whole: set[str], single: set[str], took: dict[str, Test], work: Path
         ) -> dict[str, Test]:  # fmt: skip
    """Runs whole files of tests, and single tests of others, and says what each of them ran. `took` is an older record,
    which knows how long they take."""
    if not whole and not single:
        return {}
    known: dict[str, float] = {}
    for name, test in took.items():
        if (file := file_of(part, name)) in whole or name in single:
            known[file] = known.get(file, 0.0) + test.seconds
    names = whole | {file_of(part, name) for name in single}
    cost = {name: known.get(name) or (folder / name).stat().st_size / 10_000 for name in names}
    lots = shares(cost, WIDTH if sum(cost.values()) > 30 else 1)
    return _take(folder, part, lots, whole, single, work, f"record-{part}-{folder.name}")


def only(folder: Path, part: str, tests: set[str], work: Path, name: str) -> dict[str, Test]:
    """What these tests run, taken anew. Of the app, all tests of their files."""
    files = {file_of(part, n) for n in tests}
    files = {f for f in files if (folder / f).exists()}
    whole, single = (files, set()) if part == "app" else (set(), {n for n in tests if file_of(part, n) in files})
    lots = shares(dict.fromkeys(files, 1.0), min(WIDTH, 1 + len(files) // 4))
    return _take(folder, part, lots, whole, single, work, name) if files else {}


def _take(folder: Path, part: str, lots: list[list[str]], whole: set[str], single: set[str], work: Path, name: str,
          **told) -> dict[str, Test]:  # fmt: skip
    told = {"record": True, "order": ORDER, "under": [str(folder / f) for f in UNDER]} | told
    jobs = []
    for n, lot in enumerate(lots):
        if part == "engine":
            told |= {"whole": [f.removeprefix("engine/") for f in lot if f in whole], "only": sorted(single)}
        run = pytest if part == "engine" else jest
        jobs.append(run(folder, [f.removeprefix(f"{part}/") for f in lot], told, work, f"{name}-{n}"))
    out: dict[str, Test] = {}
    for n, code in enumerate(together(jobs, 3600)):
        got = _told(folder, part, jobs[n], code)
        if "::" in out and "::" in got:  # each lot loads what its tests need
            for file, bits in out["::"].lines.items():
                got["::"].lines[file] = got["::"].lines.get(file, 0) | bits
        out |= got
    return out


def _told(folder: Path, part: str, job: tuple[list[str], Path, dict, Path], code: int | None) -> dict[str, Test]:
    """What the tests of one run did, when it came to its end."""
    if code not in (0, 1):
        raise RuntimeError(f"The tests did not run to their end ({code}). See {job[3]}.")
    out: dict[str, Test] = {}
    for row in said(job[3].parent, job[3].stem):
        if row["said"] == "broken":
            raise RuntimeError(f"{row['test']} could not be run: {row.get('why')}")
        out |= _from_pytest(row, folder) if part == "engine" else _from_jest(row)
    return out


def timed(part: str, runs: list[tuple[Path, set[str], set[str], int]], work: Path, name: str) -> list[dict[str, Test]]:
    """Runs, beside each other, of whole files of tests and of single tests of others, each on a side and in an order,
    without looking at the lines, for what they use of the processor and for what fails."""
    jobs = {}
    for n, (folder, whole, single, order) in enumerate(runs):
        names = [f.removeprefix(f"{part}/") for f in sorted(whole | {file_of(part, one) for one in single})]
        told: dict = {"order": order}
        if part == "engine":
            told |= {"whole": sorted(f.removeprefix("engine/") for f in whole), "only": sorted(single)}
        if names:  # without a name, everything would run
            jobs[n] = (pytest if part == "engine" else jest)(folder, names, told, work, f"{name}-{n}")
    ended = dict(zip(jobs, together(list(jobs.values()), 1800), strict=True))
    return [_told(runs[n][0], part, jobs[n], ended[n]) if n in jobs else {} for n in range(len(runs))]


# ---------- faults ----------


@dataclass
class Find:
    """What came of it when tests were asked for a planted fault."""

    yes: bool
    by: str = ""  # the test that failed, or none when the code no longer loads or comes to no end
    ran: tuple[str, ...] = ()  # what ran until then


def finds(folder: Path, part: str, faults: list[Fault], tests: list[list[str]], work: Path, name: str,
          longest: float, steady: dict[str, bool]) -> list[bool]:  # fmt: skip
    """Whether these tests find each of these faults: one fails, or the code no longer loads or comes to an end within
    `longest` seconds. Of the app, `tests` are files. A test that fails without a fault as well finds nothing, so each
    that found one is run without it, which `steady` remembers, and in its place the others are asked again."""
    out = [False] * len(faults)
    todo = list(range(len(faults)))
    while todo:
        lots = [[t for t in tests[n] if steady.get(t, True)] for n in todo]
        got = _ask(folder, part, [faults[n] for n in todo], lots, work / "faults", name, longest)
        fresh = dict.fromkeys(t for find in got if find.by and find.by not in steady for t in find.ran)
        if fresh:
            steady.update(_without(folder, part, faults[todo[0]].file, list(fresh), work / "faults", f"{name}-without"))
        for n, find in zip(todo, got, strict=True):
            out[n] = find.yes
        todo = [n for n, find in zip(todo, got, strict=True) if find.by and not steady[find.by]]
    return out


def _with(folder: Path, part: str, file: str, text: str, tests: list[str], work: Path, name: str, every: bool
          ) -> tuple[list[str], Path, dict, Path]:  # fmt: skip
    """A run of these tests with another text in the place of a file, to the first that fails or with every one."""
    told = {"fault": {"file": str(folder / file), "text": text}, "every": every}
    if part == "engine":
        return pytest(folder, list(dict.fromkeys(t.split("::")[0] for t in tests)), told | {"only": tests}, work, name)
    return jest(folder, [f.removeprefix("app/") for f in tests], told, work, name)


def _ask(folder: Path, part: str, faults: list[Fault], tests: list[list[str]], work: Path, name: str, longest: float
         ) -> list[Find]:  # fmt: skip
    out = [Find(False)] * len(faults)
    todo = [n for n, names in enumerate(tests) if names]
    for again in (False, True):
        jobs = []
        for n in todo:
            text = faults[n].text((folder / faults[n].file).read_text(encoding="utf-8"))
            jobs.append(_with(folder, part, faults[n].file, text, tests[n], work, f"{name}-{n}", False))
        strange = []
        for n, code in zip(todo, together(jobs, longest), strict=True):
            rows = [row for row in said(work, f"{name}-{n}") if row["test"] != "::"]
            by = next((row["test"] for row in rows if row["said"] == "failed"), "")
            out[n] = Find(code not in (0, 5), by, tuple(row["test"] for row in rows))  # 5: there was no test to run
            if code is None or not 0 <= code <= 5:  # it took too long, or this is how Windows ends a program
                strange.append((n, code))
        todo = [n for n, _ in strange]
        if again and any(code is not None for _, code in strange):
            raise RuntimeError(f"{len(todo)} runs with a planted fault broke off. See {work}.")
    return out


def _without(folder: Path, part: str, file: str, tests: list[str], work: Path, name: str) -> dict[str, bool]:
    """Whether each of these tests passes in the same kind of run without a fault."""
    text = (folder / file).read_text(encoding="utf-8")
    lots = [tests[n::WIDTH] for n in range(WIDTH)] if len(tests) > 3 * WIDTH else [tests]
    jobs = [_with(folder, part, file, text, lot, work, f"{name}-{n}", True) for n, lot in enumerate(lots)]
    out = dict.fromkeys(tests, False)
    for n, code in enumerate(together(jobs, 1800)):
        if code not in (0, 1):
            raise RuntimeError(f"The tests did not run to their end ({code}). See {jobs[n][3]}.")
        out |= {row["test"]: row["said"] != "failed" for row in said(work, f"{name}-{n}") if row["test"] in out}
    return out


def _from_pytest(told: dict, folder: Path) -> dict[str, Test]:
    lines = {Path(f).relative_to(folder).as_posix(): int(bits, 16) for f, bits in told.get("lines", {}).items()}
    return {told["test"]: Test(told["said"], told.get("seconds", 0.0), lines, told.get("work", 0.0),
                               told.get("once", 0.0))}  # fmt: skip


def _from_jest(told: dict) -> dict[str, Test]:
    def bits(lines: dict[str, list[int]]) -> dict[str, int]:
        return {file: sum(1 << line for line in has) for file, has in lines.items()}

    file, out = told["test"], {}
    whole = max(0.0, told["seconds"] - sum(c["seconds"] for c in told["cases"]))
    out[f"{file}::"] = Test(LOADED, whole, bits(told["lines"]), told["work"])
    for case in told["cases"]:
        name, n = f"{file}::{case['name']}", 1
        while name in out:  # two tests may have the same name
            name, n = f"{file}::{case['name']} #{n + 1}", n + 1
        out[name] = Test("skipped" if case["said"] in ("pending", "todo") else case["said"], case["seconds"],
                         bits(case["lines"]))  # fmt: skip
    return out


def same(record: Record) -> list[tuple[float, list[str]]]:
    """Groups of tests that run exactly the same lines, each with the seconds that all but its quickest take. Where to
    look first for tests that check the same thing, and no proof that they do."""
    groups: dict[str, list[str]] = {}
    for name, test in record.real().items():
        if test.said == "passed" and test.lines:
            groups.setdefault(json.dumps(sorted((f, f"{b:x}") for f, b in test.lines.items())), []).append(name)
    took = {name: test.seconds for name, test in record.tests.items()}
    found = [(sum(took[n] for n in g) - min(took[n] for n in g), sorted(g)) for g in groups.values() if len(g) > 1]
    return sorted(found, key=lambda g: (-len(g[1]), -g[0]))


def main() -> None:
    """What every test of a checkout runs, how long it takes, and which run the same lines. It takes some minutes the
    first time: python -m loops.measures.tidy_runs <checkout> [engine] [app]"""
    folder = Path(sys.argv[1]).resolve()
    for part in sys.argv[2:] or PARTS:
        start = time.time()
        with one_turn():
            got = record(folder, part, KEPT / "runs")
        tests, groups = got.real(), same(got)
        files: dict[str, list[Test]] = {}
        for name, t in got.tests.items():
            files.setdefault(file_of(part, name), []).append(t)
        rows = [(sum(t.work + t.once for t in all_), sum(t.seconds for t in all_), sum(t.said != LOADED for t in all_),
                 f) for f, all_ in files.items()]  # fmt: skip
        slow = sorted(tests, key=lambda n: -tests[n].seconds)[:60]
        print(f"{part}: {len(tests)} tests, {sum(r[0] for r in rows):.0f} seconds of the processor and "
              f"{sum(r[1] for r in rows):.0f} by the clock, {sum(len(g) - 1 for _, g in groups)} run only lines that "
              f"another one runs in the same way. This took {time.time() - start:.0f} s.")  # fmt: skip
        out = [f"# {part}", "", "## They failed in another order", ""]
        out += [f"- {n}" for n, t in tests.items() if t.said == "failed"]
        out += ["", "## Files by what they use of the processor", ""]
        out += [f"- {used:.1f} s, by the clock {took:.1f} s, {n} tests: {f}" for used, took, n, f in sorted(rows)[::-1]]
        out += ["", "## The slowest by the clock", "", *(f"- {tests[n].seconds:.1f} s: {n}" for n in slow)]
        for seconds, names in groups:
            out += ["", f"## {len(names)} tests run the same lines, {seconds:.1f} s", "", *(f"- {n}" for n in names)]
        places.write(KEPT / f"same-{part}.md", "\n".join(out) + "\n")
        print(f"See {(KEPT / f'same-{part}.md').as_posix()}", flush=True)


if __name__ == "__main__":
    main()

"""Whether a test of a round shows the fault that the round mended: it fails on the code as it was, because that code
does the wrong thing, and passes on the code as it is. Three times each, case by case.

A test also fails when the old code has not got the function it calls. That shows nothing, so the reason is read: what a
test asks for with `assert` or `expect` counts, and an error that comes out of the source of the app or the engine.
"""

import json
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from dataclasses import asdict, dataclass
from pathlib import Path

from loops import places
from loops.book import fits

TESTS = ("engine/tests/**/test_*.py", "app/**/*.test.ts", "app/**/*.test.tsx")
HELPERS = ("engine/tests/**", "app/dev/fake-*.ts", "app/dev/fixtures/**", "app/jest.setup.js", "app/jest.web.js")
TIMES = 3
# The words of an error that says the old code has not got something yet. No player has ever met one of them this way.
NOT_THERE = re.compile(
    r"\b(?:ImportError|ModuleNotFoundError|NameError|SyntaxError|IndentationError|ReferenceError|fixture '\w+' not found)\b"  # noqa: E501
    r"|has no attribute|unexpected keyword argument|positional arguments?\b|Cannot find module|is not a function"
    r"|is not a constructor|is not defined|Test suite failed to run|does not contain a default export"
)


@dataclass(frozen=True)
class Case:
    name: str  # the file and the test
    how: str  # "right", "wrong" (for a reason that counts), "lost" (for another one), "skipped"
    says: str = ""


# ---------- why a test failed ----------


def _why_python(message: str, trace: str) -> str:
    """`wrong` when an assert of the test failed, or the source threw something that is not about a missing name."""
    if NOT_THERE.search(message):
        return "lost"
    if re.match(r"(?:AssertionError|assert\b|Failed: DID NOT RAISE)", message):
        return "wrong"
    where = re.findall(r"^(\S+\.py):\d+: \w", trace, re.M)
    return "wrong" if where and "tests" not in re.split(r"[\\/]", where[-1]) else "lost"


def _why_node(message: str) -> str:
    plain = re.sub(r"\x1b\[[0-9;]*m", "", message)
    if re.search(r"\bexpect\(", plain.split("\n    at ")[0]):  # Jest's own words for what `expect` found
        return "wrong"
    if NOT_THERE.search(plain):
        return "lost"
    first = re.search(r"^\s+at .*?([\w./\\-]+\.[jt]sx?):\d+", plain, re.M)
    return "wrong" if first and "src" in re.split(r"[\\/]", first[1]) and ".test." not in first[1] else "lost"


def from_pytest(xml: str) -> list[Case]:
    out = []
    for case in ET.fromstring(xml).iter("testcase"):
        name = f"{case.get('classname', '')}::{case.get('name', '')}"
        failed, broke, skipped = (case.find(what) for what in ("failure", "error", "skipped"))
        if broke is not None:
            out.append(Case(name, "lost", (broke.get("message") or "")[:200]))
        elif failed is not None:
            says = failed.get("message") or ""
            out.append(Case(name, _why_python(says, failed.text or ""), says[:200]))
        else:
            out.append(Case(name, "right" if skipped is None else "skipped"))
    return out


def from_jest(text: str) -> list[Case]:
    out = []
    for file in json.loads(text)["testResults"]:
        here = re.sub(r"\\", "/", file["name"]).split("/app/")[-1]
        if not file["assertionResults"] and file["status"] != "passed":
            out.append(Case(here, "lost", (file.get("message") or "")[:200]))
        for case in file["assertionResults"]:
            says = "\n".join(case.get("failureMessages") or [])
            how = {"passed": "right", "failed": _why_node(says)}.get(case["status"], "skipped")
            out.append(Case(f"{here}::{case['fullName']}", how, re.sub(r"\x1b\[[0-9;]*m", "", says)[:200]))
    return out


# ---------- what three runs on each side say ----------


def shown(before: list[list[Case]], after: list[list[Case]]) -> tuple[list[str], str]:
    """The tests that show the fault, and when there is none, why not."""

    def every(runs: list[list[Case]], how: str) -> set[str]:
        return set.intersection(*({c.name for c in run if c.how == how} for run in runs)) if runs else set()

    wrong, right = every(before, "wrong"), every(after, "right")
    if good := sorted(wrong & right):
        return good, ""
    once = {c.name for run in before for c in run if c.how == "wrong"}
    lost = [c for c in before[0] if c.how == "lost"] if before else []
    if wrong:
        return [], f"These fail with the change too, or not every time: {', '.join(sorted(wrong)[:3])}."
    if once:
        return [], f"These fail only now and then without the change: {', '.join(sorted(once)[:3])}."
    if lost:
        return (
            [],
            f"{lost[0].name} fails without the change for a reason that no player meets: {lost[0].says.splitlines()[0] if lost[0].says else 'it did not run'}",  # noqa: E501
        )
    return [], "The tests of this round pass without its change too, so they do not show the fault."


# ---------- running them ----------


def _run(folder: Path, tests: list[str], log: Path) -> list[Case]:
    """The cases of these test files on this checkout, once."""
    out, env = [], places.environment(folder)
    here = log.parent / "cases"
    here.mkdir(parents=True, exist_ok=True)
    engine = [n.removeprefix("engine/") for n in tests if n.startswith("engine/")]
    app = [n.removeprefix("app/") for n in tests if n.startswith("app/")]
    with log.open("a", encoding="utf-8") as words:
        for part, names, told in (("engine", engine, here / "engine.xml"), ("app", app, here / "app.json")):
            if not names:
                continue
            told.unlink(missing_ok=True)
            command = (
                [places.python(folder), "-m", "pytest", "-q", "-p", "no:cacheprovider", f"--junitxml={told}", *names]
                if part == "engine"
                else ["node", "node_modules/jest/bin/jest.js", "--json", f"--outputFile={told}", "--runTestsByPath", *names]  # noqa: E501
            )  # fmt: skip
            subprocess.run(command, cwd=folder / part, env=env, stdout=words, stderr=words, check=False)
            if not told.exists():
                raise RuntimeError(f"The tests in {part} of {folder} gave no answer. See {log}.")
            text = told.read_text(encoding="utf-8")
            out += from_pytest(text) if part == "engine" else from_jest(text)
    return out


def tests_in(changed) -> list[str]:
    return [n for n in changed if any(fits(n, glob) for glob in TESTS)]


def prove(folder: Path, changed, log: Path, before: str = "loops") -> tuple[list[str], str]:
    """The changed tests of `folder` on the code of `loops`, and on its own."""
    tests = [n for n in tests_in(changed) if (folder / n).exists()]
    with_them = [n for n in changed if (folder / n).exists() and any(fits(n, glob) for glob in (*TESTS, *HELPERS))]
    old = places.HOME / "tmp" / f"before-{folder.name}"
    if old.exists():  # from a judge that was stopped
        places.remove(old, "")
    places.git("worktree", "add", "-q", "--detach", str(old), before)
    try:
        places.link(old)
        for name in with_them:
            (old / name).parent.mkdir(parents=True, exist_ok=True)
            (old / name).write_bytes((folder / name).read_bytes())
        # All runs of both sides are one heavy thing, so they wait for their turn once and not six times.
        out = log.parent / "cases" / "all.json"
        out.unlink(missing_ok=True)
        with log.open("a", encoding="utf-8") as words:
            asks = [places.python(places.BASE), "-m", "loops.walking.suites", str(log), str(out), str(old), str(folder)]
            subprocess.run([*places.heavy(), *asks, *tests], cwd=places.BASE, env=places.environment(places.BASE),
                           stdout=words, stderr=words, check=False)  # fmt: skip
        if not out.exists():
            raise RuntimeError(f"The tests gave no answer. See {log}.")
    finally:
        places.unlink(old)
        places.git("worktree", "remove", "--force", str(old), fails=True)
    sides = json.loads(out.read_text(encoding="utf-8"))
    return shown(*([[Case(**case) for case in run] for run in side] for side in sides))


def main() -> None:
    log, out, *folders = map(Path, sys.argv[1:5])
    sides = [[_run(folder, sys.argv[5:], log) for _ in range(TIMES)] for folder in folders]
    places.write(out, json.dumps([[[asdict(case) for case in run] for run in side] for side in sides]))


if __name__ == "__main__":  # python -m loops.walking.suites <log> <answers> <old side> <new side> <tests ...>
    main()

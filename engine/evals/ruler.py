"""What a run was made with and what its marks were measured with, so that nobody compares two that were measured
differently.

`made` says what answered: the commit, whether files were changed since, and the version of the harness. Two runs may
differ there, because that is what a comparison is about. `scores.json` holds it.

`of` says what marked: who, with which words, and a checksum of every question with what a good answer to it does. That
has to be the same. `<run>/ruler.json` holds one for each file of marks, and `hold` stops when two of them differ.
"""

import hashlib
import importlib.util
import json
import subprocess
import sys
from collections.abc import Mapping
from pathlib import Path

from evals import money

TOP = Path(__file__).resolve().parents[2]


def _sum(what: object) -> str:
    return hashlib.sha256(json.dumps(what, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:12]


def _git(*args: str) -> str:
    # Without the lock, or a commit that somebody makes at the same moment would fail.
    got = subprocess.run(["git", "--no-optional-locks", *args], cwd=TOP, capture_output=True, text=True, check=False)
    return got.stdout.strip()


def made() -> dict:
    """What answers now. A copy of one commit that was taken for a run has the commit in a file at its top."""
    taken = TOP / "commit"
    if taken.exists():
        commit, changed = taken.read_text(encoding="utf-8").strip(), False
    else:
        commit = _git("rev-parse", "--short", "HEAD") or None
        changed = bool(_git("status", "--porcelain", "--", "engine/src", "engine/evals"))
    harness = None
    if importlib.util.find_spec("chess_coach.harness"):  # an older coach, run for a before and after, has none
        from chess_coach import harness as steps

        harness = steps.version()
    return {"commit": commit, "changed_since": changed, "harness": harness}


def claude_code() -> str:
    """The version of Claude Code that marks: the one that comes with the SDK."""
    from claude_agent_sdk import _cli_version

    return f"Claude Code {_cli_version.__cli_version__}"


def of(model: str, program: str, words: Mapping[str, object], asked: Mapping[str, object]) -> dict:
    """The ruler of a file of marks. `words` is what the marker was sent beside the questions, by what it is, and
    `asked` every question or conversation by its name, with all that decides its marks."""
    sums = {
        "words": {name: _sum(text) for name, text in words.items()},
        "asked": {n: _sum(a) for n, a in asked.items()},
    }
    return {"model": model, "program": program} | sums


def file(run: str) -> Path:
    return money.OUT / run / "ruler.json"


def kept(run: str, marks: str) -> dict | None:
    """The ruler of a file of marks, by its name, or None where nobody kept one."""
    return (json.loads(file(run).read_text(encoding="utf-8")) if file(run).exists() else {}).get(marks)


def keep(run: str, marks: str, ruler: dict) -> None:
    every = json.loads(file(run).read_text(encoding="utf-8")) if file(run).exists() else {}
    file(run).write_text(json.dumps(every | {marks: ruler}, indent=1), encoding="utf-8")


def differences(a: dict, b: dict) -> list[str]:
    """What is not the same in two rulers, in words. A question that only one of them has is not compared, so it does
    not count."""
    out = [f"{what}: {a[key]} and {b[key]}" for key, what in (("model", "who marked"), ("program", "the program"))
           if a[key] != b[key]]  # fmt: skip
    out += [name for name in {**a["words"], **b["words"]} if a["words"].get(name) != b["words"].get(name)]
    if other := sorted(n for n in a["asked"] if n in b["asked"] and a["asked"][n] != b["asked"][n]):
        more = f" and {len(other) - 5} more" if len(other) > 5 else ""
        out.append(f"what a good answer does in {len(other)} of them: {', '.join(other[:5])}{more}")
    return out


def hold(before: str, after: str, marks: str) -> str:
    """Stops the program when the marks of two runs were not measured in the same way. Returns a warning when nobody
    can know, because a run is older than this."""
    rulers = {run: kept(run, marks) for run in (before, after)}
    if missing := [run for run, ruler in rulers.items() if ruler is None]:
        return f"Nobody kept what {' and '.join(missing)} was measured with, so the marks may not compare ({marks})."
    if wrong := differences(rulers[before], rulers[after]):
        told = "\n".join(f"- {what}" for what in wrong)
        sys.exit(f"The marks of {before} and {after} do not compare ({marks}). Not the same:\n{told}\n"
                 "Mark one of them again with today's ruler.")  # fmt: skip
    return ""

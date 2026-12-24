"""Marks finished runs again with the checks as they are now, without asking the coach anything.

    uv run python -m evals.rescore <run> [<run> ...]

Run it when a check or a question of the bank has changed, so that a run from before and one from after are measured
with the same ruler. The new marks go to `rescored.json` beside `scores.json`, which stays as it was, and
`evals.compare` reads them when they are there. A question whose own words changed is left out, because the answer is
to something else. Only for the parts of the bank: other checks also look at what the coach saved, and that is gone.
"""

import json
import shutil
import sys
import tempfile
from pathlib import Path

from evals import money, run, world
from evals.checks import EVERY, MCP_ONLY
from evals.client import Call, Talk, Turn


def _talk(kept: dict) -> Talk:
    fields = {k: v for k, v in kept.items() if k in ("model", "door", "usage", "providers", "sent_back")}
    return Talk([Turn(**t) for t in kept["turns"]], [Call(**c) for c in kept["calls"]], **fields)


def _same(now: list, then: list[Turn]) -> bool:
    """The player asked the same. A turn that is worked out from the talk so far cannot differ by itself."""
    return len(now) == len(then) and all(callable(a) or a == b.asked for a, b in zip(now, then, strict=True))


def rescore(name: str) -> str:
    folder = money.OUT / name
    scores = json.loads((folder / "scores.json").read_text(encoding="utf-8"))
    if scores["part"] not in run.BANK:
        return f"{name}: left as it is, because its checks need what the coach saved during the run."
    cases = {c.name: c for c in run.load(scores["part"])}
    rows, left_out = [], []
    for row in scores["rows"]:
        if "ran" in row["failed"]:
            rows.append(row)
            continue
        talk = _talk(json.loads((folder / f"{row['case']}.{row['n']}.json").read_text(encoding="utf-8")))
        ask = cases[row["case"]].make() if row["case"] in cases else None
        if ask is None or not _same(ask.turns, talk.turns):
            left_out.append(row["case"])
            continue
        checks = EVERY | (MCP_ONLY if talk.door == "mcp" else {}) | ask.checks
        failed = {check: why for check, holds in checks.items() if (why := holds(talk))}
        rows.append(row | {"checks": len(checks), "failed": failed})
    now = scores | {"summary": run.summary(rows), "rows": rows}
    (folder / "rescored.json").write_text(json.dumps(now, indent=1), encoding="utf-8")
    was = f"{scores['summary']['clean']} of {len(scores['rows'])}"
    told = f"{name}: {was} clean when it ran, {now['summary']['clean']} of {len(rows)} with today's checks."
    return told + (f" Left out: {', '.join(left_out)}." if left_out else "")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as data:
        shutil.copytree(money.OUT / "world", Path(data) / "world")
        world.use(Path(data) / "world")
        for run_name in sys.argv[1:]:
            print(rescore(run_name), flush=True)

"""Runs the questions and writes down what held.

    uv run python -m evals.run                      every case once, over MCP
    uv run python -m evals.run --door app --only training --repeat 3

The conversations go to `.scratch_evals/<name>/`, one file each; the scores go to `scores.json` beside them.
"""

import argparse
import asyncio
import dataclasses
import json
import shutil
import statistics
import sys
import time
import traceback
from pathlib import Path

from chess_coach import state
from chess_coach.config import ENGINE_ROOT
from evals import client, world
from evals.cases import CASES, Case
from evals.checks import EVERY, MCP_ONLY
from evals.held_out import HELD_OUT

OUT = ENGINE_ROOT.parent / ".scratch_evals"
PAID = OUT / "paid.txt"


def paid() -> float:
    """Dollars spent on paid models by every run so far."""
    return float(PAID.read_text()) if PAID.exists() else 0.0


def _pay(usd: float) -> None:
    if usd:
        PAID.write_text(f"{paid() + usd:.6f}\n")


def _transcript(case: Case, talk: client.Talk, failed: dict[str, str]) -> str:
    out = [f"# {case.name} ({case.job})", ""]
    for i, t in enumerate(talk.turns, 1):
        out += [f"## Player ({t.seconds:.0f} s)", "", t.asked, "", "## Tools", ""]
        out += [f"- {c.name} {json.dumps(c.args, ensure_ascii=False)}{' REFUSED ' + c.text[:300] if c.failed else ''} "
                f"[{len(c.text) // 4} tokens]" for c in talk.calls if c.turn == i]  # fmt: skip
        out += ["", "## Coach", "", t.said, ""]
    out += ["## Did not hold", "", *([f"- {k}: {v}" for k, v in failed.items()] or ["Nothing."]), ""]
    return "\n".join(out)


async def run_case(case: Case, template: Path, folder: Path, door: str, model: str, effort: str | None, n: int) -> dict:
    data = folder / "data"
    shutil.rmtree(data, ignore_errors=True)
    shutil.copytree(template, data)
    world.use(data)
    try:
        ask = case.make()
        try:
            talk = await client.talk(ask.turns, door, model, effort, ask.board)
        finally:
            _pay(state.spent_today())  # the data is new for each conversation, so this is what it cost
        checks = EVERY | (MCP_ONLY if door == "mcp" else {}) | ask.checks
        failed = {name: why for name, check in checks.items() if (why := check(talk))}
    finally:
        from chess_coach.coach import engine

        engine.close()  # it was opened for this case's data
        world.stop_jobs()
    (folder / f"{case.name}.{n}.md").write_text(_transcript(case, talk, failed), encoding="utf-8")
    (folder / f"{case.name}.{n}.json").write_text(json.dumps(dataclasses.asdict(talk), indent=1), encoding="utf-8")
    shutil.rmtree(data, ignore_errors=True)
    return {
        "case": case.name, "job": case.job, "n": n, "checks": len(checks), "failed": failed,
        "seconds": round(sum(t.seconds for t in talk.turns) / len(talk.turns), 1), "calls": len(talk.calls),
        "refused": sum(c.failed for c in talk.calls), "tool_tokens": sum(len(c.text) for c in talk.calls) // 4,
        "words": len(talk.turns[-1].said.split()), "usage": talk.usage,
    }  # fmt: skip


def summary(rows: list[dict]) -> dict:
    checks = sum(r["checks"] for r in rows)
    missed = sum(len(r["failed"]) for r in rows)
    return {
        "conversations": len(rows), "clean": sum(not r["failed"] for r in rows),
        "checks_held": round(100 * (checks - missed) / checks, 1) if checks else 0.0,
        "refused_calls": sum(r["refused"] for r in rows),
        "median_seconds": statistics.median(r["seconds"] for r in rows) if rows else 0,
        "median_calls": statistics.median(r["calls"] for r in rows) if rows else 0,
        "median_tool_tokens": statistics.median(r["tool_tokens"] for r in rows) if rows else 0,
    }  # fmt: skip


def table(rows: list[dict]) -> str:
    out = ["| Case | Clean | Seconds | Calls | Tool tokens | What did not hold |", "|---|---|---|---|---|---|"]
    for name in dict.fromkeys(r["case"] for r in rows):
        mine = [r for r in rows if r["case"] == name]
        why = "; ".join(dict.fromkeys(f"{k}: {v}" for r in mine for k, v in r["failed"].items())).replace("|", "/")
        out.append(f"| {name} | {sum(not r['failed'] for r in mine)}/{len(mine)} "
                   f"| {statistics.median(r['seconds'] for r in mine):.0f} "
                   f"| {statistics.median(r['calls'] for r in mine):.0f} "
                   f"| {statistics.median(r['tool_tokens'] for r in mine):.0f} | {why} |")  # fmt: skip
    return "\n".join(out)


async def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--door", choices=["mcp", "app"], default="mcp")
    ap.add_argument("--model", default="claude-opus-5-6")
    ap.add_argument("--effort", choices=["low", "medium", "high"])
    ap.add_argument("--only", nargs="*", default=[], help="case names or jobs")
    ap.add_argument("--held-out", action="store_true", help="the questions kept apart from tuning")
    ap.add_argument("--repeat", type=int, default=1)
    ap.add_argument("--name", default=time.strftime("%m%d-%H%M"))
    ap.add_argument(
        "--budget", type=float, default=0.5, help="stop once paid models have cost this many dollars, all runs"
    )
    args = ap.parse_args()

    template = OUT / "world"
    if not (template / "coach.duckdb").exists():
        world.build(template)
    chosen = [c for c in (HELD_OUT if args.held_out else CASES) if c.door in ("both", args.door)
              and (not args.only or c.name in args.only or c.job in args.only)]  # fmt: skip
    folder = OUT / args.name
    folder.mkdir(parents=True, exist_ok=True)
    rows: list[dict] = []
    for n in range(1, args.repeat + 1):
        for c in chosen:
            if "/" in args.model and paid() >= args.budget - 0.01:
                sys.exit(f"Stopped: paid models have cost ${paid():.4f} of the ${args.budget:.2f} allowed.")
            try:
                row = await run_case(c, template, folder, args.door, args.model, args.effort, n)
            except client.Billed as err:
                sys.exit(str(err))
            except Exception:
                traceback.print_exc()
                row = {"case": c.name, "job": c.job, "n": n, "checks": 1, "failed": {"ran": "stopped with an error"},
                       "seconds": 0, "calls": 0, "refused": 0, "tool_tokens": 0, "words": 0, "usage": {}}  # fmt: skip
            rows.append(row)
            print(f"{'ok ' if not row['failed'] else 'NO '} {c.name} {row['seconds']}s {row['calls']} calls "
                  + "; ".join(f"{k}: {v}" for k, v in row["failed"].items()), flush=True)  # fmt: skip
            meta = {"door": args.door, "model": args.model, "effort": args.effort, "summary": summary(rows)}
            (folder / "scores.json").write_text(json.dumps(meta | {"rows": rows}, indent=1), encoding="utf-8")
    text = f"{json.dumps(summary(rows))}\n\n{table(rows)}\n"
    (folder / "scores.md").write_text(text, encoding="utf-8")
    print(text)
    if "/" in args.model:
        print(f"Paid so far, all runs: ${paid():.4f}")


if __name__ == "__main__":
    asyncio.run(main())

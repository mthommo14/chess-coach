"""Asks the coach the questions and writes down what held.

    uv run python -m evals.run                                every case once, over MCP
    uv run python -m evals.run --door app --only training     one job, through the app's own chat
    uv run python -m evals.run --door app --part quick --model deepseek/deepseek-v4.1-flash-1214 --budget 1

The conversations go to `.scratch_evals/<name>/`, one file each; the scores go to `scores.json` beside them.
`python -m evals.judge <name>` then marks what code cannot, and `python -m evals.compare <before> <after>` puts two
runs of the same questions side by side.
"""

import argparse
import asyncio
import collections
import dataclasses
import json
import multiprocessing
import os
import shutil
import statistics
import sys
import tempfile
import time
import traceback
from concurrent.futures import FIRST_COMPLETED, Future, ProcessPoolExecutor, wait
from pathlib import Path

from evals import bank_cases, client, money, ruler, threads, world
from evals.cases import CASES, Case
from evals.checks import EVERY, MCP_ONLY
from evals.held_out import HELD_OUT
from evals.teaching import TEACHING

OUT = money.OUT
WRITTEN = {"cases": CASES, "held-out": HELD_OUT, "teaching": TEACHING}
BANK = ("quick", "tuning", "held_out")
THREADS = tuple(threads.PARTS)
MOST_A_TALK = 0.05  # dollars: the coach's own daily limit, and each conversation has a day of its own
GIVE_UP = 4  # questions in a row that end in an error: then it is the program, and not the questions
WAIT_SECONDS = 900  # for one conversation, engine and all


def load(part: str) -> list[Case]:
    if part in THREADS:
        return threads.cases(part)
    return bank_cases.cases(part) if part in BANK else WRITTEN[part]


def _transcript(case: Case, talk: client.Talk, failed: dict[str, str]) -> str:
    out = [f"# {case.name} ({case.job})", ""]
    for i, t in enumerate(talk.turns, 1):
        out += [f"## Player ({t.seconds:.0f} s)", "", t.asked, "", "## Tools", ""]
        out += [f"- {c.name} {json.dumps(c.args, ensure_ascii=False)}{' REFUSED ' + c.text[:300] if c.failed else ''} "
                f"[{len(c.text) // 4} tokens]" for c in talk.calls if c.turn == i]  # fmt: skip
        out += ["", "## Coach", "", t.said, ""]
    out += ["## Did not hold", "", *([f"- {k}: {v}" for k, v in failed.items()] or ["Nothing."]), ""]
    return "\n".join(out)


async def run_case(
    case: Case,
    template: Path,
    folder: Path,
    door: str,
    model: str,
    effort: str | None,
    price: money.Price | None,
    n: int,
    messages: int | None = None,
) -> dict:
    from chess_coach import state
    from chess_coach.coach import engine, trace

    # A place of its own each time: Windows may not have let go of the files of the conversation before.
    data = Path(tempfile.mkdtemp(prefix=f"data-{case.name}-", dir=folder))
    shutil.copytree(template, data, dirs_exist_ok=True)
    world.use(data)
    os.environ["CHESS_COACH_DAILY_USD"] = str(MOST_A_TALK)
    row = {"case": case.name, "job": case.job, "level": case.about.get("level"), "n": n, "checks": 1, "failed": {},
           "seconds": 0, "calls": 0, "refused": 0, "tool_tokens": 0, "words": 0, "usage": {},
           "providers": {}}  # fmt: skip
    try:
        ask = case.make()
        turns = ask.turns[:messages]
        talk = await asyncio.wait_for(client.talk(turns, door, model, effort, ask.board, price), WAIT_SECONDS)
        checks = EVERY | (MCP_ONLY if door == "mcp" else {}) | ask.checks
        failed = {name: why for name, check in checks.items() if (why := check(talk))}
        (folder / f"{case.name}.{n}.md").write_text(_transcript(case, talk, failed), encoding="utf-8")
        kept = dataclasses.asdict(talk) | {"case": case.name, "job": case.job, "about": case.about}
        kept["traces"] = trace.last(len(talk.turns))[::-1]  # how it came to each answer; the data is this talk's alone
        (folder / f"{case.name}.{n}.json").write_text(json.dumps(kept, indent=1), encoding="utf-8")
        row |= {
            "checks": len(checks), "failed": failed,
            "seconds": round(sum(t.seconds for t in talk.turns) / len(talk.turns), 1), "calls": len(talk.calls),
            "refused": sum(c.failed for c in talk.calls), "tool_tokens": sum(len(c.text) for c in talk.calls) // 4,
            "words": len(talk.turns[-1].said.split()), "usage": talk.usage, "providers": talk.providers,
        }  # fmt: skip
    except client.Billed:
        raise
    except Exception as err:
        traceback.print_exc()
        row["failed"] = {"ran": f"stopped with an error: {type(err).__name__}"}
    finally:
        engine.close()  # it was opened for this case's data
        world.stop_jobs()
        row["usd"] = state.spent_today()  # the data is new for each conversation, so this is what it cost
        shutil.rmtree(data, ignore_errors=True)
    return row


def _one(part: str, name: str, *rest) -> dict:
    """In a process of its own, because the coach reads whose data to use from the environment."""
    case = next(c for c in load(part) if c.name == name)
    return asyncio.run(run_case(case, *rest))


def summary(rows: list[dict]) -> dict:
    checks = sum(r["checks"] for r in rows)
    missed = sum(len(r["failed"]) for r in rows)
    used: collections.Counter = collections.Counter()
    providers: collections.Counter = collections.Counter()
    for r in rows:
        used.update(r["usage"])
        providers.update(r.get("providers") or {})  # runs from before 23 December 2026 did not keep them

    def middle(of: str) -> float:
        return statistics.median(r[of] for r in rows) if rows else 0

    return {
        "conversations": len(rows), "clean": sum(not r["failed"] for r in rows),
        "checks_held": round(100 * (checks - missed) / checks, 1) if checks else 0.0,
        "refused_calls": sum(r["refused"] for r in rows), "median_seconds": middle("seconds"),
        "median_calls": middle("calls"), "median_tool_tokens": middle("tool_tokens"), "median_words": middle("words"),
        "tokens": dict(used), "providers": dict(providers), "usd": round(sum(r["usd"] for r in rows), 5),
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
    out.append("")
    for by in ("job", "level"):
        for value in sorted({r[by] for r in rows if r[by]}):
            mine = [r for r in rows if r[by] == value]
            out.append(f"- {by} {value}: {sum(not r['failed'] for r in mine)} of {len(mine)} clean")
    return "\n".join(out)


def _arguments() -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--door", choices=["mcp", "app"], default="mcp")
    ap.add_argument("--model", default="claude-opus-5-6")
    ap.add_argument("--route", help="for a paid model: the providers to ask, in order, with commas between")
    ap.add_argument("--effort", choices=["none", "low", "medium", "high"])
    ap.add_argument("--part", choices=[*WRITTEN, *BANK, *THREADS], default="cases",
                    help="which questions; those with held out in the name are kept apart from tuning")  # fmt: skip
    ap.add_argument("--only", nargs="*", default=[], help="case names or jobs")
    ap.add_argument("--first", type=int, help="only this many of them")
    ap.add_argument("--messages", type=int, help="only the first so many messages of each conversation")
    ap.add_argument("--repeat", type=int, default=1)
    ap.add_argument("--workers", type=int, default=1, help="conversations at the same time")
    ap.add_argument("--name", default=time.strftime("%m%d-%H%M"))
    ap.add_argument("--world", type=Path, default=OUT / "world", help="the data every conversation starts from")
    ap.add_argument("--budget", type=float, help="needed for a paid model: the most all paid runs ever may have cost")
    return ap.parse_args()


def _price(args: argparse.Namespace, questions: int) -> money.Price | None:
    """Say what the run will cost before it starts. Ends the program when it may not start."""
    if not money.is_paid(args.model):
        print(f"{questions} questions to {args.model} on the Claude login, which costs no money.", flush=True)
        return None
    if args.budget is None:
        sys.exit("Give --budget for a paid model: the most that all paid runs together, ever, may have cost.")
    price = money.price(args.model)
    most = questions * price.question()
    print(f"{questions} questions to {args.model}: at most about ${most:.3f}. "
          f"Spent before this: ${money.spent():.4f} of the ${args.budget:.2f} allowed.", flush=True)  # fmt: skip
    if money.spent() + most > args.budget:
        sys.exit("That could go over the budget. Ask fewer questions with --first or --only.")
    return price


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # a log file on Windows cannot hold the pipeline's charts otherwise
    args = _arguments()
    if args.route:
        os.environ["CHESS_COACH_ROUTE"] = args.route  # every conversation runs in a process that inherits it
    template = args.world
    if not (template / "coach.duckdb").exists():
        world.build(template)
    chosen = [c for c in load(args.part) if c.door in ("both", args.door)
              and (not args.only or c.name in args.only or c.job in args.only)][: args.first]  # fmt: skip
    todo = collections.deque((c, n) for n in range(1, args.repeat + 1) for c in chosen)
    price = _price(args, sum(len(c.about.get("turns") or [1]) for c in chosen) * args.repeat)
    folder = OUT / args.name
    folder.mkdir(parents=True, exist_ok=True)
    rows: list[dict] = []
    made = ruler.made()  # before the first answer, because others may change files while this runs
    running: set[Future] = set()
    # A new process every few conversations, so that nothing a coach leaves open piles up.
    broken = 0
    with ProcessPoolExecutor(args.workers, multiprocessing.get_context("spawn"), max_tasks_per_child=10) as pool:
        while todo or running:
            while todo and len(running) < args.workers:
                if price and money.spent() + MOST_A_TALK * (len(running) + 1) > args.budget:
                    print("Stopped: the next question could go over the budget.", flush=True)
                    todo.clear()
                    break
                c, n = todo.popleft()
                rest = (template, folder, args.door, args.model, args.effort, price, n, args.messages)
                running.add(pool.submit(_one, args.part, c.name, *rest))
            finished, running = wait(running, return_when=FIRST_COMPLETED)
            for done in finished:
                try:
                    row = done.result()
                except client.Billed as err:
                    pool.shutdown(cancel_futures=True)
                    sys.exit(str(err))
                money.pay(row["usd"])
                rows.append(row)
                broken = broken + 1 if "ran" in row["failed"] else 0
                if broken == GIVE_UP and todo:
                    print(f"Stopped: {GIVE_UP} questions in a row ended in an error.", flush=True)
                    todo.clear()
                print(f"{'NO ' if row['failed'] else 'ok '} {row['job']} {row['case']} {row['seconds']}s "
                      f"{row['calls']} calls " + "; ".join(f"{k}: {v}" for k, v in row["failed"].items()),
                      flush=True)  # fmt: skip
                meta = {
                    "door": args.door,
                    "model": args.model,
                    "effort": args.effort,
                    "route": args.route,
                    "part": args.part,
                    "made": made,
                }
                kept = meta | {"summary": summary(rows), "rows": rows}
                (folder / "scores.json").write_text(json.dumps(kept, indent=1), encoding="utf-8")
    text = f"{json.dumps(summary(rows))}\n\n{table(rows)}\n"
    (folder / "scores.md").write_text(text, encoding="utf-8")
    print(text)
    if price:
        print(f"Paid so far, all runs: ${money.spent():.4f}")


if __name__ == "__main__":
    main()

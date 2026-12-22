"""The `chess-coach` command: one subcommand per pipeline step, plus `serve` for the API."""

import argparse
import os
import sys


def _analyse(args: argparse.Namespace) -> None:
    from chess_coach import analyse

    analyse.run(days=args.days, since=args.since, time_class=args.time_class, depth=args.depth, workers=args.workers)


def _collect(args: argparse.Namespace) -> None:
    from chess_coach import collect

    collect.run(refetch_all=args.all)


def _kpis(args: argparse.Namespace) -> None:
    from chess_coach import kpis

    kpis.run(since=args.since, time_class=args.time_class)


def _build_db(args: argparse.Namespace) -> None:
    from chess_coach import db

    counts = db.build()
    print("coach.duckdb rebuilt: " + ", ".join(f"{k} {v}" for k, v in counts.items()))


def _events(args: argparse.Namespace) -> None:
    from chess_coach import events

    events.run()


def _cluster(args: argparse.Namespace) -> None:
    from chess_coach import cluster

    cluster.run()


def _puzzles(args: argparse.Namespace) -> None:
    from chess_coach import puzzles

    puzzles.run(workers=args.workers)


def _library(args: argparse.Namespace) -> None:
    from chess_coach import library

    library.run(force=args.force)


def _openings(args: argparse.Namespace) -> None:
    from chess_coach import openings

    openings.run(force=args.force)


def _serve(args: argparse.Namespace) -> None:
    from chess_coach import server

    server.run()


def _label(args: argparse.Namespace) -> None:
    from chess_coach import label

    label.run()


def _refresh(args: argparse.Namespace) -> None:
    from chess_coach import analyse, cluster, collect, events, label, openings, puzzles

    steps = [
        ("collect", lambda: collect.run()),
        ("analyse", lambda: analyse.run(days=args.days, since=args.since, workers=args.workers)),
        ("openings", openings.refresh_games),
        ("events", events.run),
        ("cluster", cluster.run),
        ("puzzles", lambda: puzzles.run(workers=args.workers)),
        ("label", label.run),
    ]
    for name, step in steps:
        print(f"\n=== {name} ===", flush=True)
        step()


def _reset_state(args: argparse.Namespace) -> None:
    from pathlib import Path

    from chess_coach import state
    from chess_coach.config import state_db

    if not state_db().exists():
        print(f"There is no app state at {state_db()}, so there is nothing to reset.")
        return
    found = state.counts()
    print(f"App state in {state_db()}:")
    for table, n in found.items():
        print(f"  {table:18s} {n}")
    if not any(found.values()):
        print("It is already empty.")
        return
    if not args.yes:
        answer = input(
            "Delete all puzzle sets, attempts, chat sessions, board events, lessons and drills? Type yes to confirm: "
        )
        if answer.strip().lower() != "yes":
            print("Nothing deleted.")
            return
    copy = state.backup(Path(args.backup_dir) if args.backup_dir else None)
    print(f"Backed up to {copy}")
    state.reset()
    print(
        "Deleted. The puzzle sets, attempts, chat sessions, board events, lessons and drills are gone; "
        "the analysed games are kept."
    )


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="chess-coach", description=__doc__)
    sub = ap.add_subparsers(dest="command", required=True, metavar="COMMAND")

    p = sub.add_parser("collect", help="download Chess.com games into <data>/raw/")
    p.add_argument("--all", action="store_true", help="refetch every month, not just the newest two")
    p.set_defaults(func=_collect)

    p = sub.add_parser("analyse", help="rebuild games.parquet and engine-analyse new games into moves.parquet")
    when = p.add_mutually_exclusive_group()
    when.add_argument("--days", type=int, default=30, help="analyse games that ended in the last N days (default 30)")
    when.add_argument("--since", help="analyse games that ended on or after this Perth date, YYYY-MM-DD")
    p.add_argument("--time-class", default="rapid", help="rapid, blitz, bullet, daily, or all (default rapid)")
    p.add_argument("--depth", type=int, default=18, help="engine search depth (default 18, the benchmark depth)")
    p.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    p.set_defaults(func=_analyse)

    p = sub.add_parser("kpis", help="print the KPI report: the October benchmark against games since")
    p.add_argument(
        "--since", help="compare games that ended on or after this Perth date (default: after the benchmark)"
    )
    p.add_argument("--time-class", default="rapid")
    p.set_defaults(func=_kpis)

    p = sub.add_parser("events", help="find error events in the analysed games and compute their features")
    p.set_defaults(func=_events)

    p = sub.add_parser("cluster", help="group the error events into clusters, chosen by quality and stability")
    p.set_defaults(func=_cluster)

    p = sub.add_parser("puzzles", help="turn error events into engine-verified puzzles")
    p.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    p.set_defaults(func=_puzzles)

    p = sub.add_parser("library", help="download and import the Lichess puzzle library (skips what is already done)")
    p.add_argument("--force", action="store_true", help="re-import even if the database already holds the file")
    p.set_defaults(func=_library)

    p = sub.add_parser(
        "openings", help="download and import the Lichess opening book, and index the opening moves of every game"
    )
    p.add_argument("--force", action="store_true", help="download the book again even if the files are present")
    p.set_defaults(func=_openings)

    p = sub.add_parser("label", help="ask Claude for cluster titles, summaries and advice (fallback titles otherwise)")
    p.set_defaults(func=_label)

    p = sub.add_parser("refresh", help="run collect, analyse, openings, events, cluster, puzzles and label in order")
    when = p.add_mutually_exclusive_group()
    when.add_argument("--days", type=int, default=30, help="analyse games from the last N days (default 30)")
    when.add_argument("--since", help="analyse games that ended on or after this Perth date, YYYY-MM-DD")
    p.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    p.set_defaults(func=_refresh)

    p = sub.add_parser("serve", help="serve the API and the coach on 127.0.0.1:8000")
    p.set_defaults(func=_serve)

    p = sub.add_parser("build-db", help="rebuild coach.duckdb from the parquet files (each step also does this)")
    p.set_defaults(func=_build_db)

    p = sub.add_parser(
        "reset-state",
        help="delete every puzzle set, attempt, chat session, board event and lesson, after a backup (asks first)",
    )
    p.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    p.add_argument("--backup-dir", help="where the backup goes (default <data>/backups/)")
    p.set_defaults(func=_reset_state)
    return ap


def main(argv: list[str] | None = None) -> None:
    # Console output on Windows defaults to a legacy code page; opponent names and openings are UTF-8.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    args = build_parser().parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()

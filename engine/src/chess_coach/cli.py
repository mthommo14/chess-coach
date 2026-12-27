"""The `chess-coach` command: one subcommand per pipeline step, plus `serve` for the API and `mcp` for MCP clients."""

import argparse
import functools
import os
import sys

from chess_coach import accounts_cli, config, fullspeed, worker_cli


def _locked(step):
    """Run a pipeline step while holding the pipeline lock, so two refreshes cannot overwrite each other's work."""

    @functools.wraps(step)
    def run(args: argparse.Namespace) -> None:
        from chess_coach import lock

        try:
            with lock.pipeline():
                step(args)
        except lock.PipelineBusyError as err:
            raise SystemExit(f"{err} Wait for it to finish, then run this again.") from err

    return run


@_locked
def _analyse(args: argparse.Namespace) -> None:
    from chess_coach import analyse

    if args.endings:
        analyse.build_games()
        moved = analyse.endings(args.workers)
        print(f"The marks moved in {moved} games. Go on with: openings, events, classify, cluster, puzzles.")
        return
    analyse.run(days=args.days, since=args.since, time_class=args.time_class, depth=args.depth, workers=args.workers)


@_locked
def _collect(args: argparse.Namespace) -> None:
    from chess_coach import collect

    collect.run(refetch_all=args.all)


def _kpis(args: argparse.Namespace) -> None:
    from chess_coach import kpis

    kpis.run(since=args.since, time_class=args.time_class)


def _ai_game(args: argparse.Namespace) -> None:
    from chess_coach import aigame

    aigame.run(args.white, args.black, args.effort, args.day)


@_locked
def _build_db(args: argparse.Namespace) -> None:
    from chess_coach import db

    counts = db.build()
    print("coach.duckdb rebuilt: " + ", ".join(f"{k} {v}" for k, v in counts.items()))


@_locked
def _events(args: argparse.Namespace) -> None:
    from chess_coach import events

    events.run()


@_locked
def _classify(args: argparse.Namespace) -> None:
    from chess_coach import classify

    classify.run()


@_locked
def _cluster(args: argparse.Namespace) -> None:
    from chess_coach import cluster

    cluster.run()


@_locked
def _puzzles(args: argparse.Namespace) -> None:
    from chess_coach import puzzles

    puzzles.run(workers=args.workers)


def _library(args: argparse.Namespace) -> None:
    from chess_coach import library

    library.run(force=args.force)


@_locked
def _openings(args: argparse.Namespace) -> None:
    from chess_coach import openings

    openings.run(force=args.force)


def _warm(args: argparse.Namespace) -> None:
    from chess_coach import warm

    warm.run(args.minutes)


def _serve(args: argparse.Namespace) -> None:
    from chess_coach import server

    server.run()


@_locked
def _label(args: argparse.Namespace) -> None:
    from chess_coach import label

    label.run()


@_locked
def _refresh(args: argparse.Namespace) -> None:
    from chess_coach import analyse, classify, cluster, collect, events, label, openings, puzzles

    steps = [
        ("collect", lambda: collect.run()),
        (
            "analyse",
            lambda: analyse.run(args.days, args.since, time_class=args.time_class, workers=args.workers),
        ),
        ("openings", openings.refresh),
        ("events", events.run),
        ("classify", classify.run),
        ("cluster", cluster.run),
        ("puzzles", lambda: puzzles.run(workers=args.workers)),
        ("label", label.run),
    ]
    for name, step in steps:
        print(f"\n=== {name} ===", flush=True)
        step()


def _job(args: argparse.Namespace) -> None:
    from chess_coach import jobs

    jobs.run(args.id)


def _knowledge(args: argparse.Namespace) -> None:
    from chess_coach import knowledge

    knowledge.run(args.only, args.endings)


def _traces(args: argparse.Namespace) -> None:
    from chess_coach.coach import trace

    if args.turn is None:
        for turn in reversed(trace.last(args.last)):
            print(trace.in_a_line(turn))
    elif found := trace.read(args.turn):
        print(trace.in_words(found))
    else:
        raise SystemExit(f"There is no turn {args.turn}. `chess-coach traces` lists the last ones.")


def _shelf(args: argparse.Namespace) -> None:
    if args.what == "build":
        from chess_coach.shelf import build

        build.run()
    elif args.what == "push":
        from chess_coach.shelf import build

        build.push()
    elif args.what == "fetch":
        from chess_coach.shelf import fetch

        fetch.run(args.only)
    else:
        from chess_coach.shelf import cut

        cut.run(args.only)


def _heard(args: argparse.Namespace) -> None:
    from chess_coach import heard

    path = heard.write(args.days)
    print(f"Wrote {path}\nIt repeats what players wrote, so keep it on this computer.")


def _mcp(args: argparse.Namespace) -> None:
    from chess_coach import mcp_server

    mcp_server.run()


def _publish(args: argparse.Namespace) -> None:
    from chess_coach import published, supabase

    try:
        published.run(with_library=not args.no_library)
    except (supabase.StorageError, RuntimeError) as err:
        raise SystemExit(str(err)) from err


def _day(at: float) -> str:
    from datetime import UTC, datetime

    from chess_coach.config import time_zone

    return f"{datetime.fromtimestamp(at, UTC).astimezone(time_zone()):%Y-%m-%d %H:%M %Z}"


def _hosted_only() -> None:
    from chess_coach.config import shared_state

    if not shared_state():
        raise SystemExit("This is for the hosted copy, so it needs CHESS_COACH_STATE=postgres and its settings.")


def _signed_in(args: argparse.Namespace) -> None:
    from chess_coach import signin

    _hosted_only()
    if args.what == "list":
        for one in signin.sessions():
            print(f"{one.id}  signed in {_day(one.created_at)}, until {_day(one.expires_at)}")
        return
    if not args.name:
        raise SystemExit("Say which one to end, from `chess-coach signed-in list`, or `all`.")
    ended = signin.end_sessions(None if args.name == "all" else args.name)
    print(f"{ended} browser{'' if ended == 1 else 's'} signed out.")


def _invite(args: argparse.Namespace) -> None:
    from chess_coach import signin

    _hosted_only()
    if args.what == "make":
        if not (args.name or "").startswith("https://"):
            raise SystemExit("Say which site the link is for: chess-coach invite make https://chess.example.com")
        invite_id, secret = signin.invite()
        print(f"{args.name.rstrip('/')}/join#{secret}")
        print(f"This is shown once. It works for {signin.DAYS} days, for the one person who opens it first. "
              f"End it with: chess-coach invite end {invite_id}")  # fmt: skip
    elif args.what == "end":
        ended = signin.end_invite(args.name or "")
        if ended is None:
            raise SystemExit("There is no such invite. `chess-coach invite list` names them.")
        print(f"Ended, and {ended} browser{'' if ended == 1 else 's'} signed out.")
    else:
        for one, verdict, browsers in signin.invites():
            until = {"open": f"works until {_day(one.expires_at)}", "expired": f"ran out {_day(one.expires_at)}",
                     "revoked": f"ended {_day(one.revoked_at or 0)}"}[verdict]  # fmt: skip
            who = f"opened by {one.used_by}" if one.used_by else "not opened yet"
            print(f"{one.id}  made {_day(one.created_at)}, {until}, {who}, "
                  f"{browsers} browser{'' if browsers == 1 else 's'} signed in")  # fmt: skip


def _reset_state(args: argparse.Namespace) -> None:
    from pathlib import Path

    from chess_coach import state
    from chess_coach.config import shared_state, state_db

    if shared_state():
        raise SystemExit("The app state is in Supabase (CHESS_COACH_STATE=postgres). This only empties state.sqlite.")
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
        answer = input("Delete all of this, including the coach's memory? Type yes to confirm: ")
        if answer.strip().lower() != "yes":
            print("Nothing deleted.")
            return
    copy = state.backup(Path(args.backup_dir) if args.backup_dir else None)
    print(f"Backed up to {copy}")
    state.reset()
    print(
        "Deleted. The puzzle sets, attempts, chats, threads, lessons, practice games and the coach's memory are gone; "
        "the analysed games are kept."
    )


TIME_CLASS = "rapid, blitz, bullet, daily, or all (default rapid)"  # what to analyse


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="chess-coach", description=__doc__)
    sub = ap.add_subparsers(dest="command", required=True, metavar="COMMAND")

    p = sub.add_parser("collect", help="download Chess.com games into <data>/raw/")
    p.add_argument("--all", action="store_true", help="refetch every month, not just the newest two")
    p.set_defaults(func=_collect)

    p = sub.add_parser("analyse", help="rebuild games.parquet and engine-analyse new games into moves.parquet")
    when = p.add_mutually_exclusive_group()
    when.add_argument("--days", type=int, default=30, help="analyse games that ended in the last N days (default 30)")
    when.add_argument("--since", help="analyse games that ended on or after this day, YYYY-MM-DD")
    p.add_argument("--time-class", default="rapid", help=TIME_CLASS)
    p.add_argument("--depth", type=int, default=18, help="engine search depth (default 18, the benchmark depth)")
    p.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    p.add_argument("--endings", action="store_true", help="no new games: look deeper at the endings of analysed ones")
    p.set_defaults(func=_analyse)

    p = sub.add_parser("kpis", help="print the KPI report: the games before coaching began against those since")
    p.add_argument(
        "--since", help="compare games from this day on, YYYY-MM-DD (default: since coaching began, or the last 20)"
    )
    p.add_argument("--time-class", help="default: the kind the player's numbers are about")
    p.set_defaults(func=_kpis)

    p = sub.add_parser("events", help="find error events in the analysed games and compute their features")
    p.set_defaults(func=_events)

    p = sub.add_parser("classify", help="name the kind of each mistake and the story of each game, by fixed rules")
    p.set_defaults(func=_classify)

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

    p = sub.add_parser(
        "refresh", help="run collect, analyse, openings, events, classify, cluster, puzzles and label in order"
    )
    when = p.add_mutually_exclusive_group()
    when.add_argument("--days", type=int, default=30, help="analyse games from the last N days (default 30)")
    when.add_argument("--since", help="analyse games that ended on or after this day, YYYY-MM-DD")
    p.add_argument("--time-class", default="rapid", help=TIME_CLASS)
    p.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    p.set_defaults(func=_refresh)

    p = sub.add_parser("warm", help="ask Stockfish beforehand about the main openings and the coach's notes")
    p.add_argument("--minutes", type=float, default=30, help="stop after this long; a new run carries on (default 30)")
    p.set_defaults(func=_warm)

    p = sub.add_parser("serve", help="serve the API and the coach on 127.0.0.1:8000")
    p.set_defaults(func=_serve)

    p = sub.add_parser("mcp", help="serve the coach's tools to an MCP client such as Claude Code, over stdio")
    p.set_defaults(func=_mcp)

    p = sub.add_parser("knowledge", help="check the coach's chess notes, with Stockfish for every position in them")
    p.add_argument("only", nargs="?", default="", help="only the notes whose id starts with this: openings/vienna")
    p.add_argument("--endings", action="store_true",
                   help="first ask the tablebase which moves keep the result, for the lessons on endings")  # fmt: skip
    p.set_defaults(func=_knowledge)

    p = sub.add_parser("traces", help="how the coach came to its last answers, or to one of them step by step")
    p.add_argument("turn", nargs="?", type=int, help="the number of one turn, as the list gives it")
    p.add_argument("--last", type=int, default=20, help="how many turns to list (default 20)")
    p.set_defaults(func=_traces)

    p = sub.add_parser("shelf", help="one search over the notes and free chess books: fetch and cut them, build it")
    p.add_argument("what", choices=["fetch", "cut", "build", "push"], help="push: send it to the hosted copy")
    p.add_argument("only", nargs="?", default="", help="fetch or cut: only the sources whose id starts with this")
    p.set_defaults(func=_shelf)

    p = sub.add_parser("heard", help="write a private page of what players ask and where the coach fails them")
    p.add_argument("--days", type=int, metavar="N", help="only the questions of the last N days")
    p.set_defaults(func=_heard)

    p = sub.add_parser("job", help="run one background job (started by the app and the MCP server)")
    p.add_argument("id")
    p.set_defaults(func=_job)

    p = sub.add_parser("ai-game", help="let two Claude models play each other and keep the game in ai-games/")
    p.add_argument("--white", default="claude-opus-5-5")
    p.add_argument("--black", default="claude-opus-5-6")
    p.add_argument("--effort", default="medium", choices=["low", "medium", "high"])
    p.add_argument("--day", help="YYYY-MM-DD in the file's name; name an unfinished game's day to carry it on")
    p.set_defaults(func=_ai_game)

    p = sub.add_parser("build-db", help="rebuild coach.duckdb from the parquet files (each step also does this)")
    p.set_defaults(func=_build_db)

    p = sub.add_parser("publish", help="upload the analysed games and part of the puzzle library for the hosted copy")
    p.add_argument("--no-library", action="store_true", help="leave the library in the bucket as it is")
    p.set_defaults(func=_publish)

    p = sub.add_parser("signed-in", help="list where the owner of the hosted copy is signed in, or sign one out")
    p.add_argument("what", choices=["list", "end"])
    p.add_argument("name", nargs="?", help="the id of the one to end, or all")
    p.set_defaults(func=_signed_in)

    p = sub.add_parser("invite", help="make, list or end the links that let guests in to the hosted copy")
    p.add_argument("what", choices=["make", "list", "end"])
    p.add_argument("name", nargs="?", help="the site's address to make one for, or the id of the one to end")
    p.set_defaults(func=_invite)

    accounts_cli.add(sub)
    worker_cli.add(sub)

    p = sub.add_parser(
        "reset-state",
        help="delete every puzzle set, attempt, chat, lesson, practice game and memory, after a backup",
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
    fullspeed.ask()  # before the packages load
    from chess_coach import cache, stockfish

    cache.use()
    if os.environ.get(config.WANTED_VARIABLE):
        from chess_coach import players

        config.play_all_along(players.wanted())
    try:
        args.func(args)
    except stockfish.EngineFailedError as err:
        sys.exit(str(err))


if __name__ == "__main__":
    main()

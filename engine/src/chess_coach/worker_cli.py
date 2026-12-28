"""The command that has this computer fetch and analyse games for the hosted copy."""

import argparse


def add(sub: argparse._SubParsersAction) -> None:
    """Add it to `chess-coach`."""
    p = sub.add_parser("worker", help="fetch and analyse the games of the hosted copy's accounts, until it is stopped")
    p.add_argument("--stop", action="store_true", help="have the worker in this folder give back its job and end")
    p.add_argument("--job", help=argparse.SUPPRESS)  # how the worker starts the process of one job
    p.set_defaults(func=_worker)


def _worker(args: argparse.Namespace) -> None:
    from chess_coach import worker

    _log()
    if args.job:
        worker.do(args.job)
    elif args.stop:
        print("The worker has stopped." if worker.stop() else "No worker was running.")
    else:
        worker.run()


def _log() -> None:
    import logging

    logging.basicConfig(level=logging.WARNING, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("chess_coach.worker").setLevel(logging.INFO)
    logging.getLogger("psycopg.pool").setLevel(logging.ERROR)  # the worker says it once, and not at every try

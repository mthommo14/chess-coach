"""One pipeline at a time: a lock every step that writes the parquet files or coach.duckdb holds while it runs.

The lock is an exclusive transaction on a small SQLite file, because SQLite's file locks work the same on Windows,
Linux and macOS and the operating system drops them when a process dies, so a crash never leaves a stale lock.
"""

import contextlib
import sqlite3
from collections.abc import Iterator

from chess_coach.config import data_dir


class PipelineBusyError(RuntimeError):
    """Another process is refreshing the data."""


@contextlib.contextmanager
def pipeline(wait_seconds: float = 0.0) -> Iterator[None]:
    """Hold the pipeline lock, or raise PipelineBusyError when it is still taken after `wait_seconds`."""
    path = data_dir() / "pipeline.lock"
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path, timeout=wait_seconds, isolation_level=None)
    try:
        try:
            con.execute("BEGIN EXCLUSIVE")
        except sqlite3.OperationalError as err:
            raise PipelineBusyError("The data is already being refreshed by another process.") from err
        yield
    finally:
        con.close()

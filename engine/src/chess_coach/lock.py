"""Locks that hold between processes: one pipeline at a time for each player and one that labels their moves, one
request at a time to each site, and one worker in each folder.

A lock is an exclusive transaction on a small SQLite file, because SQLite's file locks work the same on Windows,
Linux and macOS and the operating system drops them when a process dies, so a crash never leaves a stale lock.
"""

import contextlib
import sqlite3
from collections.abc import Iterator
from pathlib import Path

from chess_coach.config import data_dir, shared_dir


class BusyError(RuntimeError):
    """Another process holds the lock."""


class PipelineBusyError(BusyError):
    """Another process is refreshing the data."""


@contextlib.contextmanager
def pipeline(wait_seconds: float = 0.0) -> Iterator[None]:
    """Held by every step that writes the player's parquet files or coach.duckdb while it runs. Raises
    PipelineBusyError when it is still taken after `wait_seconds`."""
    with _held(data_dir() / "pipeline.lock", wait_seconds, PipelineBusyError("The data is already being refreshed by "
                                                                             "another process.")):  # fmt: skip
        yield


@contextlib.contextmanager
def labels() -> Iterator[None]:
    """Held while the player's moves get their labels. That takes long, so it is not the pipeline's lock."""
    with _held(data_dir() / "labels.lock", 0.0, BusyError("The labels are being made already, in another window.")):
        yield


@contextlib.contextmanager
def request_to(site: str, wait_seconds: float) -> Iterator[None]:
    """Held while something is asked of this site, whoever the player is."""
    path = shared_dir() / "requests" / f"{site.lower()}.lock"
    with _held(path, wait_seconds, BusyError(f"Another request to {site} is under way.")):
        yield


@contextlib.contextmanager
def worker(wait_seconds: float) -> Iterator[None]:
    """Held by the worker of this data folder for as long as it runs."""
    path = shared_dir() / "worker.lock"
    with _held(path, wait_seconds, BusyError("A worker is running in this folder already.")):
        yield


@contextlib.contextmanager
def _held(path: Path, wait_seconds: float, busy: BusyError) -> Iterator[None]:
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path, timeout=wait_seconds, isolation_level=None)
    try:
        try:
            con.execute("BEGIN EXCLUSIVE")
        except sqlite3.OperationalError as err:
            raise busy from err
        yield
    finally:
        con.close()

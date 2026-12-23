"""Stockfish's work on many positions at once, with every answer kept in a parquet file, so that a run only searches
what is new."""

from __future__ import annotations

import contextlib
import json
import queue
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

from chess_coach import stockfish
from chess_coach.analyse import Progress, write_parquet
from chess_coach.config import parquet_dir
from chess_coach.lazy import pl

SAVE_EVERY = 25
Check = Callable[[stockfish.Engine], dict]


def run(
    name: str, version: int, checks: dict[str, Check], workers: int, on_progress: Progress | None = None
) -> dict[str, dict]:
    """The answer to each check by its key, from parquet/<name>.parquet when it was worked out before with `version`.
    A check that Stockfish gave no answer to is left out, and is still to do for the next run."""
    path = parquet_dir() / f"{name}.parquet"
    kept: dict[str, dict] = {}
    if path.exists():
        for r in pl.read_parquet(path).iter_rows(named=True):
            if r["version"] == version:
                kept[r["key"]] = json.loads(r["result"])
    todo = [key for key in checks if key not in kept]
    print(f"{name}: {len(checks) - len(todo)} kept from before, {len(todo)} to search")
    if todo:
        _search(checks, todo, kept, min(workers, len(todo)), on_progress, lambda: _save(path, version, kept))
    return {key: kept[key] for key in checks if key in kept}


def _save(path, version: int, kept: dict[str, dict]) -> None:
    rows = [{"key": k, "version": version, "result": json.dumps(v)} for k, v in kept.items()]
    write_parquet(pl.DataFrame(rows, schema={"key": pl.String, "version": pl.Int64, "result": pl.String}), path)


def _search(checks: dict[str, Check], todo: list[str], kept: dict[str, dict], workers: int,
            on_progress: Progress | None, save: Callable[[], None]) -> None:  # fmt: skip
    engines: queue.Queue[stockfish.Engine] = queue.Queue()
    started = [stockfish.Engine() for _ in range(workers)]
    for engine in started:
        engines.put(engine)

    def work(key: str) -> tuple[str, dict]:
        engine = engines.get()
        try:
            return key, checks[key](engine)
        finally:
            engines.put(engine)

    t0 = time.time()
    pool = ThreadPoolExecutor(workers)
    try:
        for n, (key, answer) in enumerate(stockfish.finished([pool.submit(work, key) for key in todo]), 1):
            kept[key] = answer
            if on_progress:
                on_progress(n, len(todo))
            if n % SAVE_EVERY == 0 or n == len(todo):
                left = (time.time() - t0) / n * (len(todo) - n) / 60
                print(f"[{n}/{len(todo)}] searched, ~{left:.0f} min left", flush=True)
                save()
    finally:
        save()
        pool.shutdown(wait=False, cancel_futures=True)
        for engine in started:
            with contextlib.suppress(Exception):
                engine.quit()

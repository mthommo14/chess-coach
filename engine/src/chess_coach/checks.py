"""Stockfish's work on many positions at once, with every answer kept in a parquet file, so that a run only searches
what is new."""

from __future__ import annotations

import json
import time
from collections.abc import Callable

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
    t0 = time.time()
    with stockfish.side_by_side(workers) as ask:

        def answer(key: str) -> Callable[[stockfish.Engine], tuple[str, dict]]:
            return lambda engine: (key, checks[key](engine))

        try:
            for n, (key, found) in enumerate(stockfish.finished([ask(answer(key)) for key in todo]), 1):
                kept[key] = found
                if on_progress:
                    on_progress(n, len(todo))
                if n % SAVE_EVERY == 0 or n == len(todo):
                    left = (time.time() - t0) / n * (len(todo) - n) / 60
                    print(f"[{n}/{len(todo)}] searched, ~{left:.0f} min left", flush=True)
                    save()
        finally:
            save()

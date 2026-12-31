"""Every depth of a search, kept for good. The labels of moves are made from it (`move_labels`).

Those rules look at how Stockfish's answer changes on the way to depth 18, and at the full-size Stockfish beside the
small one. `cache` cannot give them that: it has only the last depth, and makes room when it is full. So the searches
behind the labels are kept here, one row for each position and search, compressed to a few hundred bytes. They take
hours to make and never go out of date, so nothing here is deleted, and a damaged file is put aside.

It is one SQLite file in the shared data directory, for all players, because positions belong to nobody. It stays on the
computer that analyses games and is never published. A row is found only under the name of the Stockfish that made it,
with its settings (`stockfish.SEARCHED_BY`), so the answer of another one is never taken for it.
"""

import json
import logging
import zlib
from pathlib import Path

import chess

from chess_coach import cache
from chess_coach.config import shared_dir
from chess_coach.stockfish import Depths, Engine, Line

log = logging.getLogger("chess_coach.depths")

_TABLE = """CREATE TABLE IF NOT EXISTS depths (
    engine TEXT, position TEXT, depth INTEGER, lines INTEGER, found BLOB,
    PRIMARY KEY (engine, position, depth, lines)) WITHOUT ROWID"""


def file() -> Path:
    return shared_dir() / "depths.sqlite"


def search(engine: Engine, board: chess.Board, depth: int, lines: int = 1, again: bool = False) -> Depths:
    """`engine.every_depth`, from the file when it is there. `again` searches also then, and keeps what comes now."""
    key = (engine.searched_by, cache.position(board), depth, lines)
    found = None if again else _find(key)
    if found is None:
        found = engine.every_depth(board, depth, lines)
        _keep(key, found)
    return found


def _find(key: tuple[str, str, int, int]) -> Depths | None:
    with cache.opened(file(), _TABLE, put_aside=True) as con:
        if con is None:
            return None
        row = con.execute(
            "SELECT found FROM depths WHERE engine = ? AND position = ? AND depth = ? AND lines = ?", key
        ).fetchone()
        if row is None:
            return None
        try:
            return _read(row[0])
        except (zlib.error, ValueError, TypeError) as err:
            log.warning("A kept search cannot be read, so it is made again: %s: %s", type(err).__name__, err)
    return None


def _keep(key: tuple[str, str, int, int], found: Depths) -> None:
    with cache.opened(file(), _TABLE, put_aside=True) as con:
        if con is not None:
            con.execute("INSERT OR REPLACE INTO depths VALUES (?, ?, ?, ?, ?)", (*key, _write(found)))


def _write(found: Depths) -> bytes:
    rows = [[depth, [[line["cp"], line["mate"], " ".join(line["pv"])] for line in found[depth]]] for depth in found]
    return zlib.compress(json.dumps(rows, separators=(",", ":")).encode(), 9)


def _read(packed: bytes) -> Depths:
    return {
        depth: [Line(cp=cp, mate=mate, pv=pv.split()) for cp, mate, pv in lines]
        for depth, lines in json.loads(zlib.decompress(packed))
    }

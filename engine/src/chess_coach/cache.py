"""What Stockfish has already found, kept for everyone who asks again: the coach, lessons, puzzles and the pipeline.

A finished search is kept under everything it was asked with: the engine's build, the position, the depth, the number
of lines and the moves it was limited to. Only the very same question gets it back. A deeper search is not used for a
shallower question, because numbers that are compared, such as those before and after a move, must come from the same
depth. A search that ran out of time before its depth is not kept at all.

It is one SQLite file in the shared data directory: positions belong to nobody, so every player uses the same one, and
SQLite lets several processes read and write it. Nothing depends on it. When it cannot be read, Stockfish is asked.

Only the application turns it on (`use`). A test or an experiment that wants a search gets a search.
"""

import contextlib
import json
import logging
import sqlite3
import time
from collections.abc import Iterator
from dataclasses import astuple, dataclass
from pathlib import Path

import chess
import chess.engine

from chess_coach.config import shared_dir

log = logging.getLogger("chess_coach.cache")

KEEP_FROM = 12  # a shallower search takes no longer than looking it up
MAX_BYTES = 100_000_000
DROP = 0.2  # the part that goes when it is full, the longest unused first
DAY = 86_400
WAIT = 2  # seconds, while somebody else writes: then the search is not kept this time

_on = False


def use(on: bool = True) -> None:
    global _on
    _on = on


def file() -> Path:
    return shared_dir() / "stockfish.sqlite"


@dataclass(frozen=True)
class Question:
    engine: str
    position: str
    depth: int
    lines: int
    moves: str  # the moves the search was limited to, or "" for all of them


def question(engine: str, board: chess.Board, limit: chess.engine.Limit, multipv: int | None = None,
             root_moves: list[chess.Move] | None = None, **other) -> Question | None:  # fmt: skip
    """What is being asked, or None when the answer is not one to keep."""
    if not _on or other or limit.depth is None or limit.depth < KEEP_FROM or board.chess960:
        return None
    if limit != chess.engine.Limit(depth=limit.depth, time=limit.time) or _came_back(board):
        return None
    allowed = {m.uci() for m in board.legal_moves}
    only = allowed & {m.uci() for m in root_moves} if root_moves else allowed
    if not only:
        return None
    return Question(engine, position(board), limit.depth, min(multipv or 1, len(only)),
                    "" if only == allowed else " ".join(sorted(only)))  # fmt: skip


def position(board: chess.Board) -> str:
    """The name a position is kept under. The move number is left out, because it changes nothing. The count towards the
    50-move rule does."""
    return f"{board.epd(en_passant='legal')} {board.halfmove_clock}"


def _came_back(board: chess.Board) -> bool:
    """Whether a position stood on the board twice already since the last pawn move or capture. Stockfish then sees a
    draw by repetition that the position alone does not show."""
    b, seen = board.copy(), set()
    for _ in range(min(board.halfmove_clock, len(b.move_stack)) + 1):
        here = b.epd(en_passant="legal")
        if here in seen:
            return True
        seen.add(here)
        if b.move_stack:
            b.pop()
    return False


def find(asked: Question) -> list[chess.engine.InfoDict] | None:
    """The answer to the same question, one entry for each line, best first."""
    with _open() as con:
        if con is None:
            return None
        row = con.execute(f"SELECT found, used FROM searches WHERE {_KEY}", astuple(asked)).fetchone()
        if row is None:
            return None
        if row[1] < _today():
            con.execute(f"UPDATE searches SET used = ? WHERE {_KEY}", (_today(), *astuple(asked)))
        return _read(row[0], chess.WHITE if asked.position.split()[1] == "w" else chess.BLACK)
    return None  # it went wrong on the way


def keep(asked: Question, limit: chess.engine.Limit, infos: list[chess.engine.InfoDict]) -> None:
    """Keep a search, if it got to the end of what was asked."""
    if len(infos) != asked.lines or not all(_finished(info, asked.depth, limit.time) for info in infos):
        return
    with _open() as con:
        if con is not None:
            con.execute("INSERT OR REPLACE INTO searches VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (*astuple(asked), _write(infos), _today()))  # fmt: skip
            _make_room(con)


def _finished(info: chess.engine.InfoDict, depth: int, seconds: float | None) -> bool:
    if not info.get("pv") or "score" not in info or info.get("depth", 0) < depth:
        return False
    # Stockfish gives the depth it was at when its time ran out, whether or not it had finished with it.
    return seconds is None or info.get("time", seconds) < seconds


# ---------- the file ----------

_KEY = "engine = ? AND position = ? AND depth = ? AND lines = ? AND moves = ?"
_TABLE = """CREATE TABLE IF NOT EXISTS searches (
    engine TEXT, position TEXT, depth INTEGER, lines INTEGER, moves TEXT, found TEXT, used INTEGER,
    PRIMARY KEY (engine, position, depth, lines, moves)) WITHOUT ROWID"""


def _open() -> contextlib.AbstractContextManager[sqlite3.Connection | None]:
    return opened(file(), _TABLE)


@contextlib.contextmanager
def opened(path: Path, table: str, put_aside: bool = False) -> Iterator[sqlite3.Connection | None]:
    """A file of kept searches with its table, or None when it cannot be used now. What goes wrong inside ends the
    block and is only logged. A damaged file is deleted, or `put_aside` under another name, and the next use starts a
    new one."""
    con = None
    try:
        new = not path.exists()
        path.parent.mkdir(parents=True, exist_ok=True)
        con = sqlite3.connect(path, timeout=WAIT, isolation_level=None)
        if new:
            # Then readers do not wait for a writer. SQLite refuses at once, without waiting, when someone else is
            # making the file just now, and they set it.
            with contextlib.suppress(sqlite3.OperationalError):
                con.execute("PRAGMA journal_mode = WAL")
        con.execute("PRAGMA synchronous = NORMAL")  # losing the last few searches to a power cut costs nothing
        con.execute(table)
    except (sqlite3.Error, OSError) as err:
        _trouble(con, path, err, put_aside)
        yield None
        return
    try:
        yield con
    except sqlite3.Error as err:
        _trouble(con, path, err, put_aside)
    finally:
        con.close()


def _trouble(con: sqlite3.Connection | None, path: Path, err: Exception, put_aside: bool) -> None:
    if con is not None:
        con.close()
    log.warning("The kept searches could not be used: %s: %s", type(err).__name__, err)
    # A busy file or a full disk is an OperationalError. Its parent alone means the file is damaged: start a new one.
    if type(err) is sqlite3.DatabaseError:
        aside = f"damaged-{int(time.time())}-{path.name}"
        for part in ("", "-wal", "-shm"):
            with contextlib.suppress(OSError):  # another process has it open, and will come here too
                old = path.with_name(path.name + part)
                old.rename(path.with_name(aside + part)) if put_aside else old.unlink()


def _make_room(con: sqlite3.Connection) -> None:
    pages, free, size = (con.execute(f"PRAGMA {name}").fetchone()[0]
                         for name in ("page_count", "freelist_count", "page_size"))  # fmt: skip
    if (pages - free) * size <= MAX_BYTES:
        return
    rows = con.execute("SELECT count(*) FROM searches").fetchone()[0]
    con.execute(
        "DELETE FROM searches WHERE (engine, position, depth, lines, moves) IN "
        "(SELECT engine, position, depth, lines, moves FROM searches ORDER BY used, depth LIMIT ?)",
        (max(1, int(rows * DROP)),),
    )


def _today() -> int:
    return int(time.time() // DAY)


def _write(infos: list[chess.engine.InfoDict]) -> str:
    out = []
    for info in infos:
        score = info["score"].white()
        out.append([info["depth"], info.get("seldepth"), info.get("nodes"), score.mate(), score.score(),
                    " ".join(m.uci() for m in info["pv"])])  # fmt: skip
    return json.dumps(out, separators=(",", ":"))


def _read(text: str, turn: chess.Color) -> list[chess.engine.InfoDict]:
    out: list[chess.engine.InfoDict] = []
    for n, (depth, seldepth, nodes, mate, cp, pv) in enumerate(json.loads(text), 1):
        white = chess.engine.Cp(cp) if mate is None else chess.engine.Mate(mate)
        info: chess.engine.InfoDict = {
            "multipv": n,
            "depth": depth,
            "score": chess.engine.PovScore(white, chess.WHITE) if turn else chess.engine.PovScore(-white, chess.BLACK),
            "pv": [chess.Move.from_uci(u) for u in pv.split()],
        }
        if seldepth is not None:
            info["seldepth"] = seldepth
        if nodes is not None:
            info["nodes"] = nodes
        out.append(info)
    return out

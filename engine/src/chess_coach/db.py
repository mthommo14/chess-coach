"""The analytics database, coach.duckdb, rebuilt by the pipeline from the parquet files.

The pipeline writes a complete new database to a temporary file and then swaps it into place with one atomic
rename, so a reader sees either the old database or the new one, never a half-built one.

The API opens short-lived read-only connections (one per request or tool call). On Windows an open file cannot be
replaced, so the swap retries for a while, and who comes to read meanwhile lets it go first (`_let_a_swap_in`). If a
reader still holds the file, the rebuild stops with a clear message, leaves the old database untouched, and the command
can simply be run again.
"""

import contextlib
import json
import logging
import os
import re
import shutil
import sys
import tempfile
import threading
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path

import duckdb

from chess_coach import config, lock, state
from chess_coach.config import coach_db, hosted, library_db, parquet_dir
from chess_coach.files import replace
from chess_coach.lazy import pl

log = logging.getLogger("chess_coach.db")


class DatabaseBusyError(RuntimeError):
    """The analytics database is held open by another process, so it cannot be replaced right now."""


class DatabaseMissingError(RuntimeError):
    """The analytics database has not been built yet."""


@dataclass(frozen=True)
class Table:
    name: str
    parquet: str  # file name under <data>/parquet/
    schema: Callable[[], dict]  # polars schema, used to create an empty table when the parquet file is missing
    description: str


def _tables() -> list[Table]:
    # Imported here because it loads polars, which only a build needs.
    from chess_coach import schemas

    return [
        Table("games", "games.parquet", lambda: schemas.GAMES, "One row per Chess.com game."),
        Table("moves", "moves.parquet", lambda: schemas.MOVES, "One row per engine-analysed move."),
        Table("events", "events.parquet", lambda: schemas.EVENTS, "One row per error event, with features."),
        Table("mistakes", "mistakes.parquet", lambda: schemas.MISTAKES, "The kind of mistake each error event was."),
        Table("game_reports", "game_reports.parquet", lambda: schemas.GAME_REPORTS, "One row per analysed game."),
        Table("clusters", "clusters.parquet", lambda: schemas.CLUSTERS, "One row per error cluster."),
        Table(
            "cluster_features",
            "cluster_features.parquet",
            lambda: schemas.CLUSTER_FEATURES,
            "Over-represented features per cluster.",
        ),
        Table(
            "cluster_selection",
            "cluster_selection.parquet",
            lambda: schemas.CLUSTER_SELECTION,
            "Clustering candidates with their quality and stability numbers.",
        ),
        Table("puzzles", "puzzles.parquet", lambda: schemas.PUZZLES, "Verified puzzles from the player's games."),
        Table(
            "brilliants",
            "brilliants.parquet",
            lambda: schemas.BRILLIANTS,
            "Brilliant moves in the analysed games, played or missed by either side.",
        ),
        Table(
            "opening_moves",
            "opening_moves.parquet",
            lambda: schemas.OPENING_MOVES,
            "The first 30 plies of every standard game, with the position before and after each move.",
        ),
    ]


def files() -> dict[str, str]:
    """The parquet file that each table is made from."""
    return {table.name: table.parquet for table in _tables()}


def build(retry_seconds: float = 15.0) -> dict[str, int]:
    """Rebuild coach.duckdb from the parquet files and swap it into place. Returns the row count per table."""
    from chess_coach import classify  # which reads this module

    target = coach_db()
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_name(f"{target.name}.build-{os.getpid()}-{threading.get_ident()}")
    for leftover in (tmp, tmp.with_name(tmp.name + ".wal")):
        leftover.unlink(missing_ok=True)
    counts: dict[str, int] = {}
    try:
        con = duckdb.connect(str(tmp))
        try:
            for table in _tables():
                path = parquet_dir() / table.parquet
                if path.exists():
                    con.execute(f"CREATE TABLE {table.name} AS SELECT * FROM read_parquet(?)", [str(path)])
                else:
                    empty = pl.DataFrame(schema=table.schema()).to_arrow()  # noqa: F841 - referenced by name below
                    con.execute(f"CREATE TABLE {table.name} AS SELECT * FROM empty")
                con.execute(f"COMMENT ON TABLE {table.name} IS '{_sql_quote(table.description)}'")
                counts[table.name] = con.execute(f"SELECT count(*) FROM {table.name}").fetchone()[0]
            if classify.rescore(con):
                _write_back(con, "game_reports")
            con.execute("CREATE TABLE meta (key VARCHAR PRIMARY KEY, value VARCHAR)")
            con.execute("INSERT INTO meta VALUES ('built_at', ?)", [datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")])
            con.execute("CHECKPOINT")
        finally:
            con.close()
        _swap(tmp, target, retry_seconds)
    finally:
        tmp.unlink(missing_ok=True)
    return counts


def _write_back(con: duckdb.DuckDBPyConnection, name: str) -> None:
    """The table as it is in this database into the parquet file it was made from."""
    path = parquet_dir() / files()[name]
    tmp = path.with_suffix(".tmp")
    con.execute(f"COPY {name} TO '{_sql_path(tmp)}' (FORMAT parquet)")
    replace(tmp, path)


def _swap(tmp: Path, target: Path, retry_seconds: float) -> None:
    deadline = time.monotonic() + retry_seconds
    try:
        while True:
            try:
                os.replace(tmp, target)
                return
            except PermissionError as err:
                if time.monotonic() >= deadline:
                    raise DatabaseBusyError(
                        f"Could not replace {target}: another process has it open (most likely the API in the middle "
                        "of a query). Nothing was changed; run the command again."
                    ) from err
                with contextlib.suppress(OSError):
                    _sign(target).touch()
                time.sleep(SWAP_AGAIN)
    finally:
        with contextlib.suppress(OSError):
            _sign(target).unlink(missing_ok=True)


SWAP_AGAIN = 0.1  # seconds until a swap that found the file open tries again
STANDS_BACK = 2.0  # seconds that a reader lets a waiting swap go first. Hardly anything is read for longer
_reads = threading.local()  # how many connections this thread has open


def _sign(target: Path) -> Path:
    """The file that is there while a swap waits for its turn. The one who waits touches it again and again, so that one
    that was left behind by a process that was ended keeps nobody."""
    return target.with_name(f"{target.name}.swap")


def _let_a_swap_in(target: Path) -> None:
    """Three pages that read at once are enough to have the file open all the time, and a job would never come to put
    the new one in its place. So who has nothing open yet waits until it has, which takes as long as the others read."""
    if getattr(_reads, "open", 0):
        return  # the swap waits for this very thread
    until = time.monotonic() + STANDS_BACK
    while time.monotonic() < until:
        try:
            if time.time() - _sign(target).stat().st_mtime > STANDS_BACK:
                return
        except OSError:
            return
        time.sleep(SWAP_AGAIN / 4)


EMPTY = config.ENGINE_ROOT.parent / "empty.duckdb"  # what a hosted copy brings along, put there by scripts/deploy.sh


def empty_db() -> Path:
    """The file with every table and nothing in them, for a player whose games are not here. Building it needs the
    pipeline's packages, so a hosted copy brings it along, and on this computer it is built when it is first needed."""
    if EMPTY.exists():
        return EMPTY
    made = config.shared_dir() / "empty" / "coach.duckdb"
    if not made.exists() or made.stat().st_mtime < Path(__file__).with_name("schemas.py").stat().st_mtime:
        _build_empty(made.parent)
    return made


def _build_empty(folder: Path) -> Path:
    with config.playing_as(config.Player("empty", "", None, folder, site=None, added_here=True)):
        build()
        return coach_db()


# ---------- one rule for every accuracy ----------

BRING_UP_SECONDS = 20.0  # that a reader waits for another one, or for a job, that has the tables


def rescore(path: Path) -> None:
    """Have the accuracies in a database that was made elsewhere by today's rule."""
    from chess_coach import classify

    with contextlib.closing(duckdb.connect(str(path))) as con:
        classify.rescore(con)


def bring_up() -> None:
    """Make the player's tables again when an older version of the program made them, so that every accuracy in them
    goes by today's rule. For whoever holds the pipeline's lock, before a game is added to them. It takes a second or
    two and asks Stockfish nothing. A file that is damaged is made again as well, and stops nobody."""
    path = coach_db()
    if not (path.exists() and config.moves_parquet().exists()):
        return
    made = path.stat().st_mtime_ns
    try:
        if _by_one_rule(path, made):
            return
    except duckdb.Error as err:
        if not _is_damaged(err):
            raise
        log.warning("%s cannot be read and is made again: %s", path, err)
    build()
    # A file with another time is read anew, and one that is older than the moves was cut short (`newcomer.cut_short`).
    os.utime(path, ns=(made + 1_000_000, made + 1_000_000))


# DuckDB raises these for a file that is damaged or that a newer version made. A checksum that is wrong has no class of
# its own in Python and comes as the plain `Error`.
UNREADABLE = (duckdb.Error, duckdb.IOException, duckdb.InvalidInputException, duckdb.SerializationException)
# It also raises an `IOException` when it is not let at the file, as while another program has it open: the first on
# Windows, the second everywhere else (its `local_file_system.cpp`).
NOT_LET_IN = ("IO Error: Cannot open file", "IO Error: Could not set lock on file")


def _is_damaged(err: duckdb.Error) -> bool:
    """Whether DuckDB got to the file and could not make sense of it."""
    return type(err) in UNREADABLE and not str(err).startswith(NOT_LET_IN)


@lru_cache(maxsize=64)
def _by_one_rule(path: Path, _made: int) -> bool:
    from chess_coach import classify

    with contextlib.closing(duckdb.connect(str(path), read_only=True)) as con:
        return classify.by_one_rule(con)


@lru_cache(maxsize=64)
def _looked_at(path: Path, made: int) -> None:
    """Once for each version of the file, before anything is read from it. A page with the older numbers is better than
    none, so nothing that goes wrong here stops a reader. The hosted copy has nothing to make the tables from, and puts
    a file right when it fetches it (`published`)."""
    if hosted() or _by_one_rule(path, made):
        return
    try:
        with lock.pipeline(wait_seconds=BRING_UP_SECONDS):
            bring_up()
    except (lock.PipelineBusyError, DatabaseBusyError, OSError, duckdb.Error) as err:
        log.warning("%s keeps accuracies by an older rule for now: %s", path, err)


def ready() -> Path:
    """The file to read from, with every accuracy in it by today's rule."""
    path = coach_db()
    _let_a_swap_in(path)
    if not path.exists():
        raise DatabaseMissingError("The analytics database has not been built yet: run `chess-coach refresh`.")
    _looked_at(path, path.stat().st_mtime_ns)
    return path


@contextlib.contextmanager
def connect() -> Iterator[duckdb.DuckDBPyConnection]:
    """A short-lived read-only connection to coach.duckdb. Close it quickly so a rebuild can swap the file."""
    con = duckdb.connect(str(ready()), read_only=True)
    _reads.open = getattr(_reads, "open", 0) + 1
    try:
        yield con
    finally:
        _reads.open -= 1
        con.close()


def fetch_dicts(cur: duckdb.DuckDBPyConnection) -> list[dict]:
    cols = [d[0] for d in cur.description]
    return [dict(zip(cols, r, strict=True)) for r in cur.fetchall()]


def library_ready() -> bool:
    """Whether the Lichess puzzle library is on this machine. A hosted copy fetches it the first time it is needed."""
    if hosted():
        from chess_coach import published

        published.ensure_library()
    return library_db().exists()


_STATE_NAMED = re.compile(r"\bstate\b", re.IGNORECASE)
_LIBRARY_NAMED = re.compile(r"\blibrary\b", re.IGNORECASE)


def _attach_state(con: duckdb.DuckDBPyConnection) -> None:
    """The app state as the catalog `state`: a copy, without the tables the coach has no business in."""
    con.execute("ATTACH ':memory:' AS state")
    for name, (columns, rows) in state.shown().items():
        con.execute(f"CREATE TABLE state.{name} ({', '.join(f'{c} {kind}' for c, kind in columns)})")
        shape = json.dumps([dict(columns)])
        con.execute(f"INSERT INTO state.{name} SELECT unnest(from_json(?, ?), max_depth := 2)", [rows, shape])


@contextlib.contextmanager
def sandbox(timeout_s: float = 10.0, sql: str = "") -> Iterator[duckdb.DuckDBPyConnection]:
    """A connection that can read the databases and nothing else, for the coach's SQL tool.

    - A private in-memory DuckDB instance attaches coach.duckdb (as the default catalog) and the library, both
      read-only, and gets a copy of the state. Being its own instance, it never shares settings with the API's other
      connections.
    - After attaching, all file system access (reading or writing any other file, ATTACH, INSTALL, COPY) is
      disabled and the configuration is locked so a query cannot turn it back on.
    - The caller additionally allows only a single SELECT statement (see `run_readonly_query`).
    - A watchdog interrupts the query after `timeout_s` seconds.
    - `sql` is what will be asked, so that the state, and on a hosted copy the library, are fetched only when named.
    """
    path = ready()
    con = duckdb.connect(
        ":memory:",
        config={
            "autoinstall_known_extensions": False,
            "allow_community_extensions": False,
        },
    )
    timer = threading.Timer(timeout_s, con.interrupt)
    try:
        con.execute(f"ATTACH '{_sql_path(path)}' AS coach (READ_ONLY)")
        con.execute("USE coach")
        if (not hosted() or _LIBRARY_NAMED.search(sql)) and library_ready():
            con.execute(f"ATTACH '{_sql_path(library_db())}' AS library (READ_ONLY)")
        if _STATE_NAMED.search(sql):
            _attach_state(con)
        con.execute("SET enable_external_access = false")
        con.execute("SET lock_configuration = true")
        timer.start()
        yield con
    finally:
        timer.cancel()
        con.close()


def _sql_path(path: Path) -> str:
    return _sql_quote(str(path))


def _sql_quote(text: str) -> str:
    return text.replace("'", "''")


class QueryRejectedError(ValueError):
    """The SQL is not a single read-only SELECT statement."""


MAX_CELL = 2_000  # characters of one value: a query that takes in every game's moves would fill the conversation
MAX_ANSWER = 40_000  # and of all of them together


def run_readonly_query(sql: str, max_rows: int = 200, timeout_s: float = 10.0) -> dict:
    """Run one SELECT statement in the sandbox. Returns the columns, the rows, and whether there were more: at most
    `max_rows` and `MAX_ANSWER` characters come back, and a value that is too long says it was cut short."""
    try:
        statements = duckdb.extract_statements(sql)
    except duckdb.Error as err:
        raise QueryRejectedError(f"The SQL does not parse: {err}") from err
    if len(statements) != 1:
        raise QueryRejectedError("Send exactly one SQL statement.")
    if statements[0].type != duckdb.StatementType.SELECT:
        raise QueryRejectedError(f"Only SELECT queries are allowed, not {statements[0].type.name}.")
    with sandbox(timeout_s, sql) as con:
        try:
            cur = con.execute(statements[0].query)
            columns = [d[0] for d in cur.description]
            rows = cur.fetchmany(max_rows + 1)
        except duckdb.InterruptException as err:
            raise QueryRejectedError(f"The query took longer than {timeout_s:g} seconds and was stopped.") from err
    widest = min(MAX_CELL, MAX_ANSWER // len(columns))  # so one row always fits
    out, left = [], MAX_ANSWER
    for row in rows[:max_rows]:
        cells = [_short(_jsonable(v), widest) for v in row]
        left -= sum(len(json.dumps(c, ensure_ascii=False)) for c in cells)
        if out and left < 0:
            break
        out.append(cells)
    return {"columns": columns, "rows": out, "truncated": len(rows) > len(out)}


def _short(value, most: int):
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return value if len(text) <= most else f"{text[:most]}... (cut short, {len(text)} characters)"


def _jsonable(value):
    if isinstance(value, datetime):
        return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    if isinstance(value, float):
        return round(value, 4)
    if isinstance(value, list | tuple):
        return [_jsonable(v) for v in value]
    if isinstance(value, dict):
        return {k: _jsonable(v) for k, v in value.items()}
    if value is None or isinstance(value, int | str | bool):
        return value
    return str(value)


if __name__ == "__main__":  # for scripts/deploy.sh: put the empty file here
    with tempfile.TemporaryDirectory() as made_in:
        shutil.copyfile(_build_empty(Path(made_in)), sys.argv[1])

"""The analytics database, coach.duckdb, rebuilt by the pipeline from the parquet files.

The pipeline writes a complete new database to a temporary file and then swaps it into place with one atomic
rename, so a reader sees either the old database or the new one, never a half-built one.

The API opens short-lived read-only connections (one per request or tool call). On Windows an open file cannot be
replaced, so the swap retries for a while; if a reader still holds the file, the rebuild stops with a clear message,
leaves the old database untouched, and the command can simply be run again.
"""

import contextlib
import json
import os
import re
import threading
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import duckdb

from chess_coach.config import coach_db, hosted, library_db, parquet_dir, shared_dir, shared_state, state_db
from chess_coach.lazy import pl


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
            "opening_moves",
            "opening_moves.parquet",
            lambda: schemas.OPENING_MOVES,
            "The first 30 plies of every standard game, with the position before and after each move.",
        ),
    ]


def build(retry_seconds: float = 15.0) -> dict[str, int]:
    """Rebuild coach.duckdb from the parquet files and swap it into place. Returns the row count per table."""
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
            con.execute("CREATE TABLE meta (key VARCHAR PRIMARY KEY, value VARCHAR)")
            con.execute("INSERT INTO meta VALUES ('built_at', ?)", [datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")])
            con.execute("CHECKPOINT")
        finally:
            con.close()
        _swap(tmp, target, retry_seconds)
    finally:
        tmp.unlink(missing_ok=True)
    return counts


def _swap(tmp: Path, target: Path, retry_seconds: float) -> None:
    deadline = time.monotonic() + retry_seconds
    while True:
        try:
            os.replace(tmp, target)
            return
        except PermissionError as err:
            if time.monotonic() >= deadline:
                raise DatabaseBusyError(
                    f"Could not replace {target}: another process has it open (most likely the API in the middle of "
                    "a query). Nothing was changed; run the command again."
                ) from err
            time.sleep(0.2)


@contextlib.contextmanager
def connect() -> Iterator[duckdb.DuckDBPyConnection]:
    """A short-lived read-only connection to coach.duckdb. Close it quickly so a rebuild can swap the file."""
    path = coach_db()
    if not path.exists():
        raise DatabaseMissingError("The analytics database has not been built yet: run `chess-coach refresh`.")
    con = duckdb.connect(str(path), read_only=True)
    try:
        yield con
    finally:
        con.close()


def fetch_dicts(cur: duckdb.DuckDBPyConnection) -> list[dict]:
    cols = [d[0] for d in cur.description]
    return [dict(zip(cols, r, strict=True)) for r in cur.fetchall()]


def extension_dir() -> Path:
    """DuckDB extensions (only `sqlite`, to read the state store) are kept in the data directory."""
    return shared_dir() / "duckdb_extensions"


def install_extensions() -> bool:
    """Make sure the sqlite extension is installed; returns False when it cannot be (for example, offline)."""
    try:
        con = duckdb.connect(":memory:", config={"extension_directory": str(extension_dir())})
        try:
            con.execute("INSTALL sqlite")
            con.execute("LOAD sqlite")
        finally:
            con.close()
        return True
    except duckdb.Error:
        return False


def library_ready() -> bool:
    """Whether the Lichess puzzle library is on this machine. A hosted copy fetches it the first time it is needed."""
    if hosted():
        from chess_coach import published

        published.ensure_library()
    return library_db().exists()


_STATE_NAMED = re.compile(r"\bstate\b", re.IGNORECASE)
_LIBRARY_NAMED = re.compile(r"\blibrary\b", re.IGNORECASE)


def _attach_state(con: duckdb.DuckDBPyConnection, sql: str) -> None:
    """The app state as the catalog `state`: state.sqlite itself, or a copy of its tables when they are in Postgres."""
    if not shared_state():
        if state_db().exists():
            with contextlib.suppress(duckdb.Error):  # without the sqlite extension the state store is skipped
                con.execute("LOAD sqlite")
                con.execute(f"ATTACH '{_sql_path(state_db())}' AS state (TYPE sqlite, READ_ONLY)")
        return
    if not _STATE_NAMED.search(sql):
        return
    from chess_coach import postgres, state

    con.execute("ATTACH ':memory:' AS state")
    shown = [t for t in state.STATE_TABLES if t not in postgres.NOT_SHOWN]
    for name, (columns, rows) in postgres.tables_as_json(shown).items():
        con.execute(f"CREATE TABLE state.{name} ({', '.join(f'{c} {kind}' for c, kind in columns)})")
        shape = json.dumps([dict(columns)])
        con.execute(f"INSERT INTO state.{name} SELECT unnest(from_json(?, ?), max_depth := 2)", [rows, shape])


@contextlib.contextmanager
def sandbox(timeout_s: float = 10.0, sql: str = "") -> Iterator[duckdb.DuckDBPyConnection]:
    """A connection that can read the databases and nothing else, for the coach's SQL tool.

    - A private in-memory DuckDB instance attaches coach.duckdb (as the default catalog), the library and the state
      store, all read-only. Being its own instance, it never shares settings with the API's other connections.
    - After attaching, all file system access (reading or writing any other file, ATTACH, INSTALL, COPY) is
      disabled and the configuration is locked so a query cannot turn it back on.
    - The caller additionally allows only a single SELECT statement (see `run_readonly_query`).
    - A watchdog interrupts the query after `timeout_s` seconds.
    - `sql` is what will be asked, so that a hosted copy fetches the library and the state only when they are named.
    """
    path = coach_db()
    if not path.exists():
        raise DatabaseMissingError("The analytics database has not been built yet: run `chess-coach refresh`.")
    con = duckdb.connect(
        ":memory:",
        config={
            "extension_directory": str(extension_dir()),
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
        _attach_state(con, sql)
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


def run_readonly_query(sql: str, max_rows: int = 200, timeout_s: float = 10.0) -> dict:
    """Run one SELECT statement in the sandbox; returns columns, rows (at most `max_rows`) and a truncated flag."""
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
    return {
        "columns": columns,
        "rows": [[_jsonable(v) for v in row] for row in rows[:max_rows]],
        "truncated": len(rows) > max_rows,
    }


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

"""`chess-coach backup` and `chess-coach restore`: the whole state of the hosted copy in one encrypted file.

Accounts, talks, puzzles tried and notes are only in the database. The games and the puzzle library are not in a backup,
because `publish` and the worker make them anew, and neither is the shelf, which `shelf push` does.

- It needs no pg_dump, which has to be as new as the server it reads and is on few computers.
- The file is a ZIP that Fernet has encrypted with the key in CHESS_COACH_BACKUP_KEY. In it, `backup.json` says what
  there is, and each table is a file as Postgres's COPY writes it.
- The tables themselves are not described: a backup says which steps of `migrations.py` each schema has had, and those
  make them again. What has been added since comes by itself when the schema is next used.
- Each schema is read as it was at one moment. The usual player's is the last, because it says who has an account:
  somebody who comes in between has one and finds nothing in it yet.
- Who was signed in is not brought back, so everybody signs in once more. Otherwise a phone that somebody has signed
  out since the backup would be signed in again.
"""

import contextlib
import graphlib
import io
import json
import os
import re
import zipfile
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

import psycopg
from cryptography.fernet import Fernet, InvalidToken
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict

from chess_coach import migrations, postgres

FOLDER = "CHESS_COACH_BACKUP_DIR"
KEY = "CHESS_COACH_BACKUP_KEY"
KEEP_DAYS = 30
ABOUT = "backup.json"
UNFINISHED = "chessbrain.part"
SESSIONS = "account_sessions"
_STAMP = "%Y%m%d-%H%M%S"
_NAME = re.compile(r"chessbrain-(\d{8}-\d{6})\.backup")


class BackupError(RuntimeError):
    """No backup was made or brought back, in words for whoever runs the command."""


@dataclass(frozen=True)
class Found:
    """What is in a backup."""

    file: Path
    schemas: int
    rows: int
    deleted: int = 0  # older backups that made way
    stuck: tuple[str, ...] = ()  # and those that could not be deleted


def make() -> Found:
    """Write a backup to the folder, then delete those that are too old. None is deleted when this one fails."""
    missing = [name for name in (FOLDER, KEY) if not os.environ.get(name, "").strip()]
    if missing:
        raise BackupError(f"Set {' and '.join(missing)} first. docs/operations.md says how.")
    folder, key = Path(os.environ[FOLDER].strip()).expanduser(), _key()
    if not folder.is_dir():  # it is not made here, or a disk that is not connected would go unseen
        raise BackupError(f"The folder in {FOLDER} is not there. Make it, or connect the disk it is on.")
    now = datetime.now(UTC)
    unfinished, file = folder / UNFINISHED, folder / f"chessbrain-{now:{_STAMP}}.backup"
    try:
        unfinished.write_bytes(key.encrypt(_read(now)))
        about, _ = _open(unfinished)  # as it is on the disk, and with this key
        unfinished.replace(file)
    except OSError as err:
        raise BackupError(f"The backup could not be written: {err.strerror or type(err).__name__}.") from err
    finally:
        with contextlib.suppress(OSError):
            unfinished.unlink(missing_ok=True)
    return Found(file, len(about["schemas"]), _rows(about), *_delete_old(folder, now))


def restore(file: Path, to: str | None = None) -> Found:
    """Bring a backup back into a database that has nothing of ChessBrain: the one that the settings name, or `to`."""
    about, pack = _open(file)
    known = {step.number for step in migrations.MIGRATIONS}
    if any(set(one["steps"]) - known for one in about["schemas"]):
        raise BackupError("This backup is from a newer version of ChessBrain. Bring it back with that one.")
    made: list[str] = []
    with _connect(conninfo_to_dict(to) if to else postgres.settings()) as con:
        if there := _schemas(con):
            raise BackupError(f"That database is not empty: it has {', '.join(there)}. Nothing was changed.")
        try:
            for one in about["schemas"]:
                made.append(one["name"])
                _write(con, one, pack)
        except BaseException:
            _take_away(con, made)
            raise
    return Found(file, len(about["schemas"]), _rows(about, without=SESSIONS))


# ---------- the file ----------


def _key() -> Fernet:
    try:
        return Fernet(os.environ.get(KEY, "").strip())
    except ValueError as err:
        raise BackupError(f"{KEY} has to be a key as docs/operations.md makes one.") from err


def _open(file: Path) -> tuple[dict, zipfile.ZipFile]:
    try:
        pack = zipfile.ZipFile(io.BytesIO(_key().decrypt(file.read_bytes())))
    except InvalidToken as err:
        raise BackupError(f"The key in {KEY} does not open {file.name}, or the file is damaged.") from err
    except OSError as err:
        raise BackupError(f"{file} cannot be read: {err.strerror or type(err).__name__}.") from err
    return json.loads(pack.read(ABOUT)), pack


def _rows(about: dict, without: str | None = None) -> int:
    return sum(table["rows"] for one in about["schemas"] for table in one["tables"] if table["name"] != without)


def _delete_old(folder: Path, now: datetime) -> tuple[int, tuple[str, ...]]:
    """By the day in the name, which stays as it is when a file is copied. Nothing else in the folder is touched.
    Returns how many went, and the names of those that another program held on to."""
    count, stuck = 0, []
    for file in folder.iterdir():
        made = _NAME.fullmatch(file.name)
        if made and datetime.strptime(made[1], _STAMP).replace(tzinfo=UTC) < now - timedelta(days=KEEP_DAYS):
            try:
                file.unlink()
                count += 1
            except OSError:
                stuck.append(file.name)
    return count, tuple(stuck)


# ---------- the database ----------


def _connect(where: dict) -> psycopg.Connection:
    """A connection of its own, prepared for Supabase's pooler as `postgres.py` says."""
    return psycopg.connect(**{"connect_timeout": 30} | where, autocommit=True, prepare_threshold=None)


def _schemas(con: psycopg.Connection) -> list[str]:
    """Those of ChessBrain, the usual player's last."""
    usual = postgres.SCHEMA_NAME
    found = con.execute(
        "SELECT nspname FROM pg_namespace WHERE nspname = %s OR starts_with(nspname, %s) ORDER BY nspname = %s, 1",
        (usual, f"{usual}_", usual),
    )
    return [name for (name,) in found]


def _read(now: datetime) -> bytes:
    out = io.BytesIO()
    with _connect(postgres.settings()) as con, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as pack:
        names = _schemas(con)
        if postgres.SCHEMA_NAME not in names:
            raise BackupError("That database has nothing of ChessBrain, so there is nothing to back up.")
        found = [one for name in names if (one := _read_schema(con, name, pack))]
        pack.writestr(ABOUT, json.dumps({"made_at": now.isoformat(), "schemas": found}, indent=1))
    return out.getvalue()


def _read_schema(con: psycopg.Connection, schema: str, pack: zipfile.ZipFile) -> dict | None:
    """What it has, with its tables in the ZIP. None when its player was deleted meanwhile."""
    try:
        with con.transaction():
            con.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
            con.execute("SET LOCAL statement_timeout = 0")
            steps = [n for (n,) in con.execute(sql.SQL("SELECT number FROM {}").format(_of(schema, "migrations")))]
            columns = con.execute(
                "SELECT c.relname, array_agg(a.attname::text ORDER BY a.attnum), "
                "array_agg(a.attname::text) FILTER (WHERE a.attidentity <> '') "
                "FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped "
                "WHERE c.relnamespace = %s::regnamespace AND c.relkind = 'r' GROUP BY 1 ORDER BY 1", (schema,),
            ).fetchall()  # fmt: skip
            return {"name": schema, "steps": steps, "tables": [_read_table(con, schema, *c, pack) for c in columns]}
    except (psycopg.errors.UndefinedTable, psycopg.errors.InvalidSchemaName):
        if schema != postgres.SCHEMA_NAME and schema not in _schemas(con):
            return None
        raise


def _read_table(
    con: psycopg.Connection, schema: str, table: str, columns: list[str], numbered: list[str] | None,
    pack: zipfile.ZipFile,
) -> dict:  # fmt: skip
    rows = 0
    with (
        pack.open(f"{schema}/{table}", "w", force_zip64=True) as out,
        con.cursor().copy(_copy(schema, table, columns, "TO STDOUT")) as copy,
    ):
        for part in copy:
            rows += bytes(part).count(b"\n")  # one at the end of each row, and those in a text are written as \n
            out.write(part)
    last = {column: list(con.execute(
        sql.SQL("SELECT last_value, is_called FROM {}").format(sql.SQL(_numbers_of(con, schema, table, column)))
    ).fetchone()) for column in numbered or ()}  # fmt: skip
    return {"name": table, "columns": columns, "rows": rows, "numbers": last}


def _write(con: psycopg.Connection, one: dict, pack: zipfile.ZipFile) -> None:
    schema, tables = one["name"], {table["name"]: table for table in one["tables"]}
    postgres.migrate(con, schema, set(one["steps"]))
    with con.transaction():
        con.execute("SET LOCAL statement_timeout = 0")
        con.execute(sql.SQL("TRUNCATE {}").format(sql.SQL(", ").join(_of(schema, name) for name in tables)))
        for name in _parents_first(con, schema, tables):
            if name == SESSIONS:
                continue
            table = tables[name]
            into = con.cursor().copy(_copy(schema, name, table["columns"], "FROM STDIN"))
            with pack.open(f"{schema}/{name}") as stored, into as copy:
                while part := stored.read(1 << 20):
                    copy.write(part)
            [count] = con.execute(sql.SQL("SELECT count(*) FROM {}").format(_of(schema, name))).fetchone()
            if count != table["rows"]:
                raise BackupError(f"{schema}.{name} came back with {count} rows and had {table['rows']}.")
            for column, (value, used) in table["numbers"].items():
                con.execute("SELECT setval(%s, %s, %s)", (_numbers_of(con, schema, name, column), value, used))


def _parents_first(con: psycopg.Connection, schema: str, tables: dict[str, dict]) -> list[str]:
    """A row that names another can only go in after it."""
    order = graphlib.TopologicalSorter({name: () for name in tables})
    for child, parent in con.execute(
        "SELECT c.relname, p.relname FROM pg_constraint f JOIN pg_class c ON c.oid = f.conrelid "
        "JOIN pg_class p ON p.oid = f.confrelid WHERE f.contype = 'f' AND c.relnamespace = %s::regnamespace "
        "AND c.oid <> p.oid", (schema,),
    ):  # fmt: skip
        order.add(child, parent)
    return list(order.static_order())


def _take_away(con: psycopg.Connection, made: list[str]) -> None:
    """What was brought back before it went wrong, so that the database is empty again for another try."""
    try:
        for schema in made:
            con.execute(sql.SQL("DROP SCHEMA IF EXISTS {} CASCADE").format(sql.Identifier(schema)))
    except psycopg.Error as err:
        raise BackupError(
            f"It was cut short, and a part of it is in that database. Delete these schemas there: {', '.join(made)}."
        ) from err


def _of(schema: str, table: str) -> sql.Identifier:
    return sql.Identifier(schema, table)


def _copy(schema: str, table: str, columns: list[str], how: str) -> sql.Composed:
    names = sql.SQL(", ").join(map(sql.Identifier, columns))
    return sql.SQL("COPY {} ({}) {}").format(_of(schema, table), names, sql.SQL(how))


def _numbers_of(con: psycopg.Connection, schema: str, table: str, column: str) -> str:
    """The sequence that numbers the rows of a table, as Postgres writes its name."""
    which = _of(schema, table).as_string(con)
    return con.execute("SELECT pg_get_serial_sequence(%s, %s)", (which, column)).fetchone()[0]

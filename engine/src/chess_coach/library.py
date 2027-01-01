"""The Lichess puzzle library: https://database.lichess.org/lichess_db_puzzle.csv.zst (public domain).

The download goes to <data>/lichess/ and is imported into its own DuckDB file, <data>/lichess/library.duckdb, so
rebuilding the analytics database never repeats the import. The command skips the download when the file is
already present, and skips the import when the database already holds that file's rows (use --force to redo it).

After the import, the puzzles whose answer is a brilliant move are listed in a file of their own,
<data>/lichess/brilliant.duckdb. That takes some minutes, and is only done again for a new import or a new rule.
"""

import contextlib
import os
import time
import urllib.request
from collections.abc import Iterator
from concurrent.futures import ProcessPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

import chess
import duckdb

from chess_coach import brilliant, db
from chess_coach.config import hosted, library_db, lichess_dir, user_agent

URL = "https://database.lichess.org/lichess_db_puzzle.csv.zst"
FILE_NAME = "lichess_db_puzzle.csv.zst"
CHUNK = 1 << 20


def csv_path():
    return lichess_dir() / FILE_NAME


def download() -> bool:
    """Download the puzzle file unless it is already present. Returns True if it downloaded."""
    path = csv_path()
    if path.exists():
        print(f"{path} already present ({path.stat().st_size / 1e6:.0f} MB), skipping the download")
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(path.suffix + ".part")
    req = urllib.request.Request(URL, headers={"User-Agent": user_agent()})
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=60) as resp, open(part, "wb") as out:
        total = int(resp.headers.get("Content-Length") or 0)
        done = 0
        last = 0.0
        while chunk := resp.read(CHUNK):
            out.write(chunk)
            done += len(chunk)
            if time.time() - last > 10:
                last = time.time()
                pct = f" ({100 * done / total:.0f}%)" if total else ""
                print(f"  downloaded {done / 1e6:.0f} MB{pct}", flush=True)
    if total and done != total:
        part.unlink(missing_ok=True)
        raise SystemExit(f"Download incomplete: {done} of {total} bytes. Run the command again.")
    os.replace(part, path)
    print(f"Downloaded {done / 1e6:.0f} MB in {time.time() - t0:.0f} s")
    return True


def imported_meta() -> dict | None:
    if not library_db().exists():
        return None
    con = duckdb.connect(str(library_db()), read_only=True)
    try:
        return dict(con.execute("SELECT key, value FROM meta").fetchall())
    finally:
        con.close()


def import_csv(force: bool = False) -> dict:
    path = csv_path()
    size = str(path.stat().st_size)
    meta = imported_meta()
    if meta and meta.get("source_bytes") == size and not force:
        print(f"library.duckdb already holds this file: {meta['row_count']} puzzles imported {meta['imported_at']}")
        return meta
    target = library_db()
    tmp = target.with_name(target.name + f".import-{os.getpid()}")
    tmp.unlink(missing_ok=True)
    t0 = time.time()
    try:
        rows, meta = _import_into(tmp, path, size)
        os.replace(tmp, target)
    except PermissionError as err:
        raise SystemExit(f"Could not replace {target}: it is open in another process (the API?). Run again.") from err
    finally:
        tmp.unlink(missing_ok=True)
    print(f"Imported {rows} puzzles in {time.time() - t0:.0f} s")
    return meta


def import_memory_mb() -> int:
    """A quarter of the machine's memory, between 800 MB and 4 GB."""
    try:
        total = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") // 1_000_000
    except (AttributeError, ValueError, OSError):  # Windows has no sysconf
        return 2000
    return max(800, min(4000, total // 4))


def _import_into(tmp, path, size: str) -> tuple[int, dict]:
    con = duckdb.connect(str(tmp))
    try:
        # DuckDB takes most of the memory by default, which makes a small machine swap for hours. Sorting six
        # million rows spills to disk well before that.
        con.execute(f"SET memory_limit = '{import_memory_mb()}MB'")
        con.execute(
            """
            CREATE TABLE puzzles AS
            SELECT
                PuzzleId AS puzzle_id,
                FEN AS fen,
                string_split(Moves, ' ') AS moves,
                Rating::INTEGER AS rating,
                RatingDeviation::INTEGER AS rating_deviation,
                Popularity::INTEGER AS popularity,
                NbPlays::INTEGER AS nb_plays,
                list_filter(string_split(coalesce(Themes, ''), ' '), lambda t: t <> '') AS themes,
                GameUrl AS game_url,
                list_filter(string_split(coalesce(OpeningTags, ''), ' '), lambda t: t <> '') AS opening_tags,
                nullif(DailyDate, '') AS daily_date
            FROM read_csv(?, header = true, compression = 'zstd', all_varchar = true)
            ORDER BY rating, puzzle_id
            """,
            [str(path)],
        )
        con.execute("ALTER TABLE puzzles ADD PRIMARY KEY (puzzle_id)")
        imported = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        meta = _count_up(con, {"source_url": URL, "source_bytes": size, "imported_at": imported})
    finally:
        con.close()
    return int(meta["row_count"]), meta


def _count_up(con: duckdb.DuckDBPyConnection, about: dict[str, str]) -> dict[str, str]:
    """The tables that sum up `puzzles`: how many each opening tag and theme has, and where they came from."""
    con.execute(
        "CREATE TABLE openings AS SELECT tag, count(*) AS puzzles FROM "
        "(SELECT unnest(opening_tags) AS tag FROM puzzles) GROUP BY tag ORDER BY tag"
    )
    con.execute(
        "CREATE TABLE themes AS SELECT theme, count(*) AS puzzles FROM "
        "(SELECT unnest(themes) AS theme FROM puzzles) GROUP BY theme ORDER BY theme"
    )
    meta = about | {"row_count": str(con.execute("SELECT count(*) FROM puzzles").fetchone()[0])}
    con.execute("CREATE TABLE meta (key VARCHAR PRIMARY KEY, value VARCHAR)")
    con.executemany("INSERT INTO meta VALUES (?, ?)", list(meta.items()))
    con.execute("CHECKPOINT")
    return meta


# ---------- brilliant moves ----------

# Only puzzles that many people have solved and liked. This leaves about 2.1 million of the 6.2 million.
WELL_LIKED = "popularity >= 90 AND nb_plays >= 300 AND rating_deviation <= 90 AND len(moves) > 2"
BATCH = 5_000  # puzzles handed to a process at a time: a few seconds of work


def brilliant_db() -> Path:
    return library_db().with_name("brilliant.duckdb")


def _brilliant_ones(puzzles: list[tuple]) -> list[tuple]:
    """(id, rating, kind, score) of the puzzles whose answer is brilliant, from (id, rating, fen, lead-in, answer)."""
    out = []
    for puzzle_id, rating, fen, lead_in, answer in puzzles:
        board = chess.Board(fen)
        board.push_uci(lead_in)
        if found := brilliant.look(board, chess.Move.from_uci(answer)):
            out.append((puzzle_id, rating, *found))
    return out


def index_brilliant(force: bool = False, workers: int | None = None) -> dict[str, str]:
    """List the library's brilliant moves with their kind and score. Skipped when it is done for this import."""
    source = imported_meta()
    if source is None:
        raise SystemExit("There is no puzzle library to look through yet.")
    about = {"rule": str(brilliant.VERSION), "library_imported_at": source["imported_at"], "looked_at": WELL_LIKED}
    target = brilliant_db()
    if target.exists() and not force:
        with contextlib.closing(duckdb.connect(str(target), read_only=True)) as con:
            meta = dict(con.execute("SELECT key, value FROM meta").fetchall())
        if about.items() <= meta.items():
            return meta
    tmp = target.with_name(f"{target.name}.build-{os.getpid()}")
    tmp.unlink(missing_ok=True)
    t0 = time.time()
    try:
        meta = _index_into(tmp, about, workers or max(1, (os.cpu_count() or 2) - 1))
        os.replace(tmp, target)
    except PermissionError as err:
        raise SystemExit(f"Could not replace {target}: it is open in another process (the API?). Run again.") from err
    finally:
        tmp.unlink(missing_ok=True)
    print(f"Looked for brilliant moves in {time.time() - t0:.0f} s")
    return meta


def _index_into(target: Path, about: dict[str, str], workers: int) -> dict[str, str]:
    with (
        contextlib.closing(duckdb.connect(str(library_db()), read_only=True)) as lib,
        contextlib.closing(duckdb.connect(str(target))) as out,
    ):
        total = lib.execute(f"SELECT count(*) FROM puzzles WHERE {WELL_LIKED}").fetchone()[0]
        out.execute("CREATE TABLE brilliant (puzzle_id VARCHAR, rating INTEGER, kind VARCHAR, score INTEGER)")
        rows = lib.execute(f"SELECT puzzle_id, rating, fen, moves[1], moves[2] FROM puzzles WHERE {WELL_LIKED}")
        done, last = 0, time.time()
        # Starting processes takes a second or two, which a small library is not worth.
        with ProcessPoolExecutor(workers) if total > BATCH else contextlib.nullcontext() as pool:
            while batches := [batch for _ in range(4 * workers) if (batch := rows.fetchmany(BATCH))]:
                for found in (pool.map if pool else map)(_brilliant_ones, batches):
                    if found:
                        columns = [list(column) for column in zip(*found, strict=True)]
                        out.execute("INSERT INTO brilliant SELECT unnest(?), unnest(?), unnest(?), unnest(?)", columns)
                done += sum(map(len, batches))
                if time.time() - last > 10:
                    last = time.time()
                    print(f"  looked for brilliant moves in {done:,} of {total:,} puzzles", flush=True)
        out.execute("CREATE OR REPLACE TABLE brilliant AS SELECT * FROM brilliant ORDER BY rating, puzzle_id")
        count = out.execute("SELECT count(*) FROM brilliant").fetchone()[0]
        meta = about | {"puzzles": str(total), "row_count": str(count)}
        out.execute("CREATE TABLE meta (key VARCHAR PRIMARY KEY, value VARCHAR)")
        out.executemany("INSERT INTO meta VALUES (?, ?)", list(meta.items()))
    return meta


@contextlib.contextmanager
def brilliant_moves() -> Iterator[duckdb.DuckDBPyConnection | None]:
    """A connection with the table `brilliant`, or None when nobody has looked for them yet. A hosted copy has the table
    in its part of the library."""
    path = library_db() if hosted() else brilliant_db()
    if not db.library_ready() or not path.exists():
        yield None
        return
    with contextlib.closing(duckdb.connect(str(path), read_only=True)) as con:
        there = con.execute("SELECT count(*) FROM duckdb_tables() WHERE table_name = 'brilliant'").fetchone()[0]
        yield con if there else None


def some_brilliant(kind: str, low: int, high: int, count: int, without: list[str], salt: str) -> list[str]:
    """The ids of `count` brilliant puzzles in a random order fixed by `salt`: of one kind, or with "any" one of each
    kind before a second."""
    with brilliant_moves() as con:
        if con is None:
            return []
        rows = con.execute(
            "SELECT puzzle_id FROM (SELECT *, hash(puzzle_id || $salt) AS h FROM brilliant "
            "WHERE rating BETWEEN $low AND $high AND $kind IN ('any', kind) "
            "AND puzzle_id NOT IN (SELECT unnest($without::VARCHAR[]))) "
            "ORDER BY row_number() OVER (PARTITION BY kind ORDER BY h), h LIMIT $count",
            {"salt": salt, "low": low, "high": high, "kind": kind, "without": without, "count": count},
        ).fetchall()
    return [row[0] for row in rows]


def count_brilliant() -> list[tuple[str, int, int]]:
    """(kind, rating rounded down to 100, how many there are)."""
    with brilliant_moves() as con:
        if con is None:
            return []
        return con.execute("SELECT kind, rating // 100 * 100, count(*) FROM brilliant GROUP BY ALL").fetchall()


def brilliant_among(puzzles: list[str]) -> set[str]:
    """Which of these puzzle ids, written as the API does, are library puzzles with a brilliant answer."""
    ids = [i.removeprefix("lichess:") for i in puzzles if i.startswith("lichess:")]
    with brilliant_moves() as con:
        if con is None or not ids:
            return set()
        rows = con.execute("SELECT puzzle_id FROM brilliant WHERE list_contains(?, puzzle_id)", [ids]).fetchall()
    return {f"lichess:{row[0]}" for row in rows}


def brilliant_of_the_day(date: str, low: int, high: int) -> str | None:
    """One of the hardest to see among a few drawn for that date."""
    with brilliant_moves() as con:
        if con is None:
            return None
        row = con.execute(
            "SELECT puzzle_id FROM (SELECT *, hash(puzzle_id || ?) AS h FROM brilliant WHERE rating BETWEEN ? AND ? "
            "ORDER BY h LIMIT 20) ORDER BY score DESC, h LIMIT 1",
            [date, low, high],
        ).fetchone()
    return row[0] if row else None


# ---------- the part a hosted copy gets ----------

BELOW, ABOVE = 500, 800  # around the player's rating; training asks for 450 under it to 750 over it
PER_THEME = 300  # for each theme, in each 100 points of rating
PER_OPENING = 20  # for each opening tag and side to move, in each 200 points
PER_KIND = 60  # for each kind of brilliant move, in each 100 points of all ratings: the player picks the level
LIKED, LIKED_ENOUGH = 80, 50  # Lichess popularity: what training asks for first, and the least a lesson accepts
DEFAULT_RATING = 1100


def part_for(*ratings: int | None, everyone: bool = False) -> dict:
    """Which puzzles to publish for players of these ratings. A rating is rounded, so a few games do not mean a new
    upload. When `everyone` can have an account it is every level, with the same share for each, and as many puzzles in
    all as these players alone would get."""
    from chess_coach.training import LEVELS  # only now: it reads the library through here

    around = [round((rating or DEFAULT_RATING) / 100) * 100 for rating in ratings]
    source = (imported_meta() or {}).get("imported_at")
    part = {"low": min(around) - BELOW, "high": max(around) + ABOVE, "per_theme": PER_THEME, "per_opening": PER_OPENING,
            "per_kind": PER_KIND if brilliant_db().exists() else 0, "rule": listed_by(),
            "source": source}  # fmt: skip
    if everyone:
        levels = [list(band) for band in LEVELS.values()]
        part |= {"levels": levels, "as_many_as": [part["low"], part["high"]]}
        part |= {"low": levels[0][0], "high": levels[-1][1]}
    return part


def listed_by() -> int | None:
    """The version of the rule that the list of brilliant moves was made with, or None without a list. After a new
    rule it is the old one until `index_brilliant` has run, so a part never says more of its list than is true."""
    if not brilliant_db().exists():
        return None
    with contextlib.closing(duckdb.connect(str(brilliant_db()), read_only=True)) as con:
        return int(con.execute("SELECT value FROM meta WHERE key = 'rule'").fetchone()[0])


def write_part(target, part: dict) -> dict:
    """Write a smaller library to `target`: the ratings that `part_for` says, with a fair share of every theme, every
    opening and every kind of brilliant move. Returns how many puzzles it has and what was left out."""
    target.unlink(missing_ok=True)
    con = duckdb.connect(str(target))
    try:
        con.execute(f"SET memory_limit = '{import_memory_mb()}MB'")
        con.execute(f"ATTACH '{str(library_db()).replace(chr(39), chr(39) * 2)}' AS whole (READ_ONLY)")
        con.execute("CREATE TABLE brilliant (puzzle_id VARCHAR, rating INTEGER, kind VARCHAR, score INTEGER)")
        if part["per_kind"]:
            con.execute(f"ATTACH '{str(brilliant_db()).replace(chr(39), chr(39) * 2)}' AS found (READ_ONLY)")
            con.execute(
                "INSERT INTO brilliant SELECT puzzle_id, rating, kind, score FROM found.brilliant QUALIFY row_number() "
                "OVER (PARTITION BY kind, rating // 100 ORDER BY hash(puzzle_id)) <= ? ORDER BY rating, puzzle_id",
                [part["per_kind"]],
            )
            con.execute("DETACH found")
        con.execute(
            "CREATE TEMP TABLE pool AS SELECT puzzle_id, rating, popularity, themes, opening_tags, "
            "split_part(fen, ' ', 2) AS side, hash(puzzle_id) AS h FROM whole.puzzles "
            "WHERE rating BETWEEN ? AND ? AND popularity >= ?", [part["low"], part["high"], LIKED_ENOUGH],
        )  # fmt: skip
        # How far back a puzzle comes among those of its theme or its opening: up to 1 it can stay.
        con.execute(
            """
            CREATE TEMP TABLE places AS
            SELECT puzzle_id, any_value(rating) AS rating, min(place) AS place FROM (
                SELECT puzzle_id, rating,
                       row_number() OVER (PARTITION BY theme, rating // 100 ORDER BY h) / $per_theme AS place
                FROM (SELECT puzzle_id, rating, h, unnest(themes) AS theme FROM pool WHERE popularity >= $liked)
                UNION ALL
                SELECT puzzle_id, rating,
                       row_number() OVER (PARTITION BY tag, side, rating // 200 ORDER BY popularity < $liked, h)
                       / $per_opening AS place
                FROM (SELECT puzzle_id, rating, popularity, side, h, unnest(opening_tags) AS tag FROM pool)
            ) WHERE place <= 1 AND puzzle_id NOT IN (SELECT puzzle_id FROM brilliant) GROUP BY puzzle_id
            """,
            {"liked": LIKED, "per_theme": part["per_theme"], "per_opening": part["per_opening"]},
        )
        con.execute("CREATE TEMP TABLE keep AS SELECT puzzle_id FROM brilliant")
        levels = part.get("levels", [[part["low"], part["high"]]])
        within = "FROM places WHERE rating BETWEEN ? AND ?"
        in_all = con.execute(f"SELECT count(*) {within}", part.get("as_many_as", levels[0])).fetchone()[0]
        each = in_all // len(levels)
        for band in levels:
            con.execute(f"INSERT INTO keep SELECT puzzle_id {within} ORDER BY place, puzzle_id LIMIT ?", [*band, each])
        con.execute(
            "CREATE TABLE puzzles AS SELECT * FROM whole.puzzles WHERE puzzle_id IN (SELECT puzzle_id FROM keep) "
            "ORDER BY rating, puzzle_id"
        )
        total = con.execute("SELECT count(*) FROM whole.puzzles").fetchone()[0]
        about = dict(con.execute("SELECT key, value FROM whole.meta").fetchall())
        con.execute("DROP TABLE pool; DROP TABLE places; DROP TABLE keep; DETACH whole")
        shared_out = f" Each of the {len(levels)} levels has {each:,} of them at most." if "levels" in part else ""
        left_out = (
            f"Left out: ratings under {part['low']} and over {part['high']}, puzzles less popular than {LIKED_ENOUGH}, "
            f"and all but {part['per_theme']} for each theme in each 100 points of rating and {part['per_opening']} "
            f"for each opening and side in each 200 points.{shared_out} Brilliant moves are there for every rating, up "
            f"to {part['per_kind']} of each kind in each 100 points."
        )
        meta = _count_up(con, about | {"left_out": left_out})
    finally:
        con.close()
    return {"puzzles": int(meta["row_count"]), "of": total, "left_out": left_out}


def run(force: bool = False) -> None:
    download()
    meta = import_csv(force)
    print(f"Lichess library: {meta['row_count']} puzzles, imported {meta['imported_at']} from {meta['source_url']}")
    found = index_brilliant(force)
    print(f"Brilliant moves: {found['row_count']} in the {found['puzzles']} puzzles people liked best")

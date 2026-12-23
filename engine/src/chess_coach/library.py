"""The Lichess puzzle library: https://database.lichess.org/lichess_db_puzzle.csv.zst (public domain).

The download goes to <data>/lichess/ and is imported into its own DuckDB file, <data>/lichess/library.duckdb, so
rebuilding the analytics database never repeats the import. The command skips the download when the file is
already present, and skips the import when the database already holds that file's rows (use --force to redo it).
"""

import os
import time
import urllib.request
from datetime import UTC, datetime

import duckdb

from chess_coach.config import USER_AGENT, library_db, lichess_dir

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
    req = urllib.request.Request(URL, headers={"User-Agent": USER_AGENT})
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


# ---------- the part a hosted copy gets ----------

BELOW, ABOVE = 500, 800  # around the player's rating; training asks for 450 under it to 750 over it
PER_THEME = 300  # for each theme, in each 100 points of rating
PER_OPENING = 20  # for each opening tag and side to move, in each 200 points
LIKED, LIKED_ENOUGH = 80, 50  # Lichess popularity: what training asks for first, and the least a lesson accepts
DEFAULT_RATING = 1100


def part_for(*ratings: int | None) -> dict:
    """Which puzzles to publish for players of these ratings. A rating is rounded, so a few games do not mean a new
    upload."""
    around = [round((rating or DEFAULT_RATING) / 100) * 100 for rating in ratings]
    source = (imported_meta() or {}).get("imported_at")
    return {"low": min(around) - BELOW, "high": max(around) + ABOVE, "per_theme": PER_THEME, "per_opening": PER_OPENING,
            "source": source}  # fmt: skip


def write_part(target, part: dict) -> dict:
    """Write a smaller library to `target`: the ratings the player trains at, with a fair share of every theme and
    every opening. Returns how many puzzles it has and what was left out."""
    target.unlink(missing_ok=True)
    con = duckdb.connect(str(target))
    try:
        con.execute(f"SET memory_limit = '{import_memory_mb()}MB'")
        con.execute(f"ATTACH '{str(library_db()).replace(chr(39), chr(39) * 2)}' AS whole (READ_ONLY)")
        con.execute(
            "CREATE TEMP TABLE pool AS SELECT puzzle_id, rating, popularity, themes, opening_tags, "
            "split_part(fen, ' ', 2) AS side, hash(puzzle_id) AS h FROM whole.puzzles "
            "WHERE rating BETWEEN ? AND ? AND popularity >= ?", [part["low"], part["high"], LIKED_ENOUGH],
        )  # fmt: skip
        con.execute(
            """
            CREATE TEMP TABLE keep AS
            SELECT puzzle_id FROM (
                SELECT puzzle_id, row_number() OVER (PARTITION BY theme, rating // 100 ORDER BY h) AS n
                FROM (SELECT puzzle_id, rating, h, unnest(themes) AS theme FROM pool WHERE popularity >= $liked)
            ) WHERE n <= $per_theme
            UNION
            SELECT puzzle_id FROM (
                SELECT puzzle_id,
                       row_number() OVER (PARTITION BY tag, side, rating // 200 ORDER BY popularity < $liked, h) AS n
                FROM (SELECT puzzle_id, rating, popularity, side, h, unnest(opening_tags) AS tag FROM pool)
            ) WHERE n <= $per_opening
            """,
            {"liked": LIKED, "per_theme": part["per_theme"], "per_opening": part["per_opening"]},
        )
        con.execute(
            "CREATE TABLE puzzles AS SELECT * FROM whole.puzzles WHERE puzzle_id IN (SELECT puzzle_id FROM keep) "
            "ORDER BY rating, puzzle_id"
        )
        total = con.execute("SELECT count(*) FROM whole.puzzles").fetchone()[0]
        about = dict(con.execute("SELECT key, value FROM whole.meta").fetchall())
        con.execute("DROP TABLE pool; DROP TABLE keep; DETACH whole")
        left_out = (
            f"Left out: ratings under {part['low']} and over {part['high']}, puzzles less popular than {LIKED_ENOUGH}, "
            f"and all but {part['per_theme']} for each theme in each 100 points of rating and {part['per_opening']} "
            "for each opening and side in each 200 points."
        )
        meta = _count_up(con, about | {"left_out": left_out})
    finally:
        con.close()
    return {"puzzles": int(meta["row_count"]), "of": total, "left_out": left_out}


def run(force: bool = False) -> None:
    download()
    meta = import_csv(force)
    print(f"Lichess library: {meta['row_count']} puzzles, imported {meta['imported_at']} from {meta['source_url']}")

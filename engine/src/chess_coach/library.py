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
        rows = con.execute("SELECT count(*) FROM puzzles").fetchone()[0]
        con.execute("ALTER TABLE puzzles ADD PRIMARY KEY (puzzle_id)")
        # One row per (opening family tag, puzzle) to look openings up quickly.
        con.execute(
            "CREATE TABLE openings AS SELECT tag, count(*) AS puzzles FROM "
            "(SELECT unnest(opening_tags) AS tag FROM puzzles) GROUP BY tag ORDER BY tag"
        )
        con.execute(
            "CREATE TABLE themes AS SELECT theme, count(*) AS puzzles FROM "
            "(SELECT unnest(themes) AS theme FROM puzzles) GROUP BY theme ORDER BY theme"
        )
        meta = {
            "source_url": URL,
            "source_bytes": size,
            "imported_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "row_count": str(rows),
        }
        con.execute("CREATE TABLE meta (key VARCHAR PRIMARY KEY, value VARCHAR)")
        con.executemany("INSERT INTO meta VALUES (?, ?)", list(meta.items()))
        con.execute("CHECKPOINT")
    finally:
        con.close()
    return rows, meta


def run(force: bool = False) -> None:
    download()
    meta = import_csv(force)
    print(f"Lichess library: {meta['row_count']} puzzles, imported {meta['imported_at']} from {meta['source_url']}")

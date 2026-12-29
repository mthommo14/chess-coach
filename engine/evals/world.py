"""The data directory a run uses: the made-up player's games, their analysis and a small puzzle library.

It is built from `evals/player/` by the same pipeline a real player's data goes through, with every game moved forward
so that the newest ended a few hours ago. The newest game is left unanalysed, as after a real evening of chess.
"""

import contextlib
import json
import os
import shutil
import signal
import subprocess
import time
from pathlib import Path

PLAYER = Path(__file__).with_name("player")
GAMES = PLAYER / "games.json"
MOVES = PLAYER / "moves.parquet"
LIBRARY = PLAYER / "library.csv.zst"
CACHES = ("puzzle_checks.parquet", "puzzle_refine.parquet", "brilliant_checks.parquet")
NEWEST_AGO = 3 * 3600
LIBRARY_SIZE = 6000


def use(folder: Path) -> None:
    """Point this process, and the servers it starts, at a run's data directory and at the made-up player."""
    os.environ |= {
        "CHESS_COACH_DATA_DIR": str(folder), "CHESS_COACH_USERNAME": "example_player",
        "CHESS_COACH_PLAYER_NAME": "Alex", "CHESS_COACH_OFFLINE": "1",
    }  # fmt: skip


def stop_jobs() -> None:
    """End what a case left running in the background, so that it takes no time from the next one."""
    from chess_coach import jobs

    for job in jobs.active():
        if not job["pid"]:
            continue
        # a job starts its own process group, engine included
        if os.name == "nt":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(job["pid"])], capture_output=True, check=False)
        else:
            with contextlib.suppress(ProcessLookupError):
                os.killpg(job["pid"], signal.SIGTERM)


def games() -> list[dict]:
    return json.loads(GAMES.read_text(encoding="utf-8"))["games"]


def _raw(folder: Path, found: list[dict]) -> None:
    shift = int(time.time()) - NEWEST_AGO - max(g["end_time"] for g in found)
    moved = [g | {"end_time": g["end_time"] + shift} for g in found]
    raw = folder / "raw"
    (raw / "games").mkdir(parents=True, exist_ok=True)
    (raw / "games" / "2026-12.json").write_text(json.dumps({"games": moved}), encoding="utf-8")
    last = moved[-1]
    me = last["white"] if last["white"]["username"] == "example_player" else last["black"]
    stats = {"chess_rapid": {"last": {"rating": me["rating"], "date": last["end_time"], "rd": 40},
                             "best": {"rating": 1141, "date": last["end_time"] - 86400},
                             "record": {"win": 1, "loss": 1, "draw": 0}}}  # fmt: skip
    (raw / "stats.json").write_text(json.dumps(stats), encoding="utf-8")
    (raw / "profile.json").write_text(json.dumps({"username": "example_player"}), encoding="utf-8")


def _openings(folder: Path) -> None:
    from chess_coach.config import ENGINE_ROOT

    book = ENGINE_ROOT / "data" / "openings"
    if not (book / "openings.parquet").exists():
        raise SystemExit("The opening book is missing. Run `uv run chess-coach openings` once first.")
    (folder / "openings").mkdir(parents=True, exist_ok=True)
    for path in book.iterdir():
        if path.name != "evals.sqlite":  # what an earlier lesson worked out would make this run look faster
            shutil.copy(path, folder / "openings" / path.name)


def pipeline() -> None:
    """All that is worked out from the games and what Stockfish found in them, and the words for it."""
    from chess_coach import analyse, classify, cluster, db, events, openings, puzzles

    analyse.build_games()
    openings.refresh_games()
    db.build()
    events.run()
    classify.run()
    cluster.run()
    puzzles.run(workers=1)


def build(folder: Path) -> Path:
    """A finished data directory in `folder`, ready to be copied for each case."""
    shutil.rmtree(folder, ignore_errors=True)
    (folder / "parquet").mkdir(parents=True)
    use(folder)
    _raw(folder, games())
    _openings(folder)
    shutil.copy(MOVES, folder / "parquet" / "moves.parquet")
    for name in CACHES:
        if (PLAYER / name).exists():
            shutil.copy(PLAYER / name, folder / "parquet" / name)
    from chess_coach import library, state

    library.csv_path().parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(LIBRARY, library.csv_path())
    library.import_csv()
    library.index_brilliant(workers=1)
    pipeline()
    state.init()
    return folder


# ---------- making the committed files, once ----------


def analyse(workers: int = 1) -> None:
    """Depth-18 analysis of every game but the newest, then the puzzle checks. About half an hour."""
    import tempfile

    from chess_coach import analyse as step

    folder = Path(tempfile.gettempdir()) / "chess-coach-evals-make"
    (folder / "parquet").mkdir(parents=True, exist_ok=True)
    use(folder)
    _raw(folder, games())
    ids = [g["url"].rsplit("/", 1)[-1] for g in games()][:-1]
    step.run(game_ids=ids, workers=workers)
    shutil.copy(folder / "parquet" / "moves.parquet", MOVES)
    _openings(folder)
    pipeline()
    for name in CACHES:
        shutil.copy(folder / "parquet" / name, PLAYER / name)


def sample_library() -> None:
    """A spread of well-liked Lichess puzzles (public domain) by theme, opening and rating."""
    import duckdb
    import zstandard

    from chess_coach.config import library_db

    sql = f"""
        WITH liked AS (SELECT * FROM puzzles WHERE popularity >= 85 AND rating BETWEEN 800 AND 2200 AND nb_plays > 500),
        themed AS (SELECT puzzle_id, row_number() OVER (PARTITION BY theme, rating // 200 ORDER BY hash(puzzle_id)) AS n
                   FROM (SELECT puzzle_id, rating, unnest(themes) AS theme FROM liked)),
        opened AS (SELECT puzzle_id, row_number() OVER (PARTITION BY tag ORDER BY hash(puzzle_id)) AS n
                   FROM (SELECT puzzle_id, unnest(opening_tags) AS tag FROM liked))
        SELECT puzzle_id, fen, array_to_string(moves, ' '), rating, rating_deviation, popularity, nb_plays,
               array_to_string(themes, ' '), game_url, array_to_string(opening_tags, ' '), ''
        FROM liked WHERE puzzle_id IN (SELECT puzzle_id FROM themed WHERE n <= 14
                                       UNION SELECT puzzle_id FROM opened WHERE n <= 2)
        ORDER BY hash(puzzle_id) LIMIT {LIBRARY_SIZE}
    """
    with duckdb.connect(str(library_db()), read_only=True) as con:
        rows = con.execute(sql).fetchall()
    head = "PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags,DailyDate"
    text = "\n".join([head, *(",".join(str(v) for v in r) for r in rows)]) + "\n"
    LIBRARY.write_bytes(zstandard.ZstdCompressor(level=19).compress(text.encode()))
    print(f"{len(rows)} puzzles, {LIBRARY.stat().st_size // 1000} kB")

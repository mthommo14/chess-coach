"""One game that somebody waits for: its review within seconds, a part at a time, and then a place among the others.

Several Stockfish processes share the positions of the game. A scan at depth 10 says which moves are in doubt
(`triage`). Those are searched first, in the order of the game, so the moments of a review are there one after another.
Then the rest follows, and in the end every position was searched at the depth of all other analysed games.

`add` puts the game into the tables beside the others, and works nothing out again about those.
"""

from __future__ import annotations

import concurrent.futures
from collections.abc import Callable
from pathlib import Path

from chess_coach import analyse, classify, db, events, openings, quick, stockfish, triage
from chess_coach.config import STUDY, games_parquet, moves_parquet, parquet_dir
from chess_coach.lazy import pl, schemas

DEPTH = quick.DEEP_DEPTH

News = Callable[[list[dict], int], None]  # (a row for every move, how many of them from the first on can be trusted)


def look(game: dict, workers: int, on_news: News, on_progress: analyse.Progress) -> list[dict]:
    """The rows of a game for moves.parquet. `on_news` is told whenever more of its moves can be trusted, and
    `on_progress` how many moves are done."""
    nodes, positions = analyse.read_positions(game)
    if not nodes:
        return []
    with stockfish.side_by_side(min(workers, len(positions))) as ask:

        def search(i: int, depth: int) -> concurrent.futures.Future[tuple]:
            return ask(lambda engine: analyse.evaluate(engine, positions[i], depth, game["game_id"]))

        evals = [found.result() for found in [search(i, quick.SCAN_DEPTH) for i in range(len(positions))]]
        depths = [quick.SCAN_DEPTH] * len(positions)

        def rows() -> list[dict]:
            return analyse.move_rows(game, nodes, positions, evals, depths)

        doubtful = quick.positions_of(triage.flagged(rows()))
        order = [*doubtful, *(i for i in range(len(positions)) if i not in doubtful)]
        waiting, trusted = set(doubtful), 0
        searches = {search(i, DEPTH): i for i in order}
        for done, found in enumerate(concurrent.futures.as_completed(searches)):
            i = searches[found]
            evals[i], depths[i] = found.result(), DEPTH
            waiting.discard(i)
            on_progress(done, len(nodes))  # there is one position more than there are moves
            # A move needs the position before it and the one after.
            if (now := max(0, min(waiting, default=len(positions)) - 1)) > trusted:
                trusted = now
                on_news(rows(), trusted)
        return rows()


def stored(game: dict) -> list[dict]:
    """The rows of a game that is analysed already, from the side that is asked for now."""
    if not moves_parquet().exists():
        return []
    rows = pl.read_parquet(moves_parquet()).filter(pl.col("game_id") == game["game_id"]).sort("ply").to_dicts()
    return rows if all((r["color"] == game["my_color"]) == r["mine"] for r in rows) else []


def add(game: dict, rows: list[dict]) -> None:
    """Put the analysed game on the screens."""
    games = pl.DataFrame([game], schema=schemas.GAMES)
    moves = pl.DataFrame(rows, schema=schemas.MOVES)
    counts = games.filter(pl.col("rules") != STUDY)
    found = events.compute(moves, counts)
    mistakes, reports = classify.compute(games, moves, found)
    played = [r for g in counts.to_dicts() for r in openings.game_rows(g["game_id"], g["pgn"], g["my_color"])]
    out = parquet_dir()
    out.mkdir(parents=True, exist_ok=True)
    for path, new, order in (
        (games_parquet(), games, ["end_time"]),
        (moves_parquet(), moves, ["game_id", "ply"]),
        (out / "events.parquet", found, ["end_time", "ply"]),
        (out / "mistakes.parquet", mistakes, ["end_time", "ply"]),
        (out / "game_reports.parquet", reports, ["end_time"]),
        (openings.opening_moves_parquet(), pl.DataFrame(played, schema=schemas.OPENING_MOVES), None),
    ):
        _put(path, new, game["game_id"], order)
    db.build()


def _put(path: Path, new: pl.DataFrame, game_id: str, order: list[str] | None) -> None:
    """The rows of one game into a table, in place of those it had."""
    if path.exists():
        others = pl.read_parquet(path).filter(pl.col("game_id") != game_id)
        new = pl.concat([others, new], how="diagonal")  # a file can be from before a column
    analyse.write_parquet(new.sort(order) if order else new, path)

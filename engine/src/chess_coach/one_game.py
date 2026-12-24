"""One game that somebody waits for: its review within seconds, a part at a time, and then a place among the others.

Several Stockfish processes share the positions of the game. A scan at depth 10 says which moves are in doubt
(`triage`). Those are searched first, in the order of the game, so the moments of a review are there one after another.
Then the rest follows, and in the end every position was searched at the depth of all other analysed games. As in those,
the marked moves of an ending are searched deeper still, and are only told when that is done.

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
            board = positions[i].copy()  # `rows` plays moves on the others and takes them back, to write them down
            return ask(lambda engine: analyse.evaluate(engine, board, depth))

        evals = [found.result() for found in [search(i, quick.SCAN_DEPTH) for i in range(len(positions))]]
        depths = [quick.SCAN_DEPTH] * len(positions)

        def rows() -> list[dict]:
            return analyse.move_rows(game, nodes, positions, evals, depths)

        doubtful = quick.positions_of(triage.flagged(rows()))
        waiting, trusted = set(doubtful), 0
        plain: dict[int, tuple] = {}  # what was found at the depth of every game
        deep: dict[int, tuple] = {}  # and deeper, in an ending

        def settled() -> int:
            """How many moves nothing will be changed about. A move needs the position before it and the one after."""
            now = max(0, min(waiting, default=len(positions)) - 1)
            if now > trusted and (again := triage.endings(rows(), set(deep))):
                return min(now, max(0, again[0] - 1))
            return now

        def dig(some: list[int], depth: int) -> None:
            nonlocal trusted
            searches = {search(i, depth if depth == DEPTH else triage.depth_of(positions[i], depth)): i for i in some}
            for found in concurrent.futures.as_completed(searches):
                i = searches[found]
                (deep if depth > DEPTH else plain)[i] = found.result()
                evals[i], depths[i] = deep.get(i) or plain[i], DEPTH  # the depth that every game has at the least
                waiting.discard(i)
                # There is one position more than there are moves.
                on_progress(max(0, depths.count(DEPTH) - 1), len(nodes))
                if (now := settled()) > trusted:
                    trusted = now
                    on_news(rows(), trusted)

        def look_deeper(some: list[int]) -> list[tuple]:
            dig([i for i in some if i not in deep], triage.ENDING_DEPTH)
            return [deep[i] for i in some]

        dig(doubtful, DEPTH)
        while again := triage.endings(rows(), set(deep)):
            dig(again, triage.ENDING_DEPTH)
        dig([i for i in range(len(positions)) if i not in plain], DEPTH)
        # Until here the scan still had a say in which positions of an ending were searched deeper. In the end only the
        # rule of every other game has, or the same game would get other marks from the pipeline.
        whole = [plain[i] for i in range(len(positions))]
        return analyse.with_endings(game, nodes, positions, whole, DEPTH, look_deeper)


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

"""`chess-coach move-labels`: labels close to Chess.com's for the moves of the player's analysed games.

A game needs two searches of each of its positions, which takes one worker two or three minutes, and then `move_labels`
judges it as a whole. The newest game comes first, and each is kept in parquet/move_labels.parquet as soon as it is
done, so the command can be stopped at any time and goes on where it was. Nothing is done twice: the searches stay in
`depths`, and a game gets other labels only when the rules have changed, or the move that the app shows as the best.

Nobody waits for this, so it makes room. It holds the pipeline's lock only for the moment in which the table goes into
the database, and while a player's job is under way it searches nothing. It knows of the jobs on this computer, and not
of those that `worker` does for the site.

The app needs no command: every job that analyses games is followed by one that labels some (`behind`).

A review shows a game's labels in place of the bands as soon as every move has one (`in_game`). No other table changes.
"""

from __future__ import annotations

import concurrent.futures
import logging
import threading
import time
from collections.abc import Callable
from dataclasses import astuple

import chess
import duckdb

from chess_coach import config, db, depths, fullspeed, jobs, lock, players, stockfish
from chess_coach import move_labels as rules  # DuckDB would take the plain name for the table of that name
from chess_coach.config import coach_db, games_parquet, moves_parquet, parquet_dir
from chess_coach.files import replace
from chess_coach.lazy import pl, schemas
from chess_coach.move_labels import DEPTH, FINE, MARKS, RULES, Labelled, Position, RefusedError

log = logging.getLogger("chess_coach.labelled_games")

LOOK = 3.0  # seconds between two looks whether a job is under way
WAIT_FOR_LOCK = 20.0  # seconds that the table waits for a step that changes the others
GIVE_UP = 3  # games in a row on which Stockfish failed
BEHIND_WORKERS = 2  # beside whatever else the computer does. Each takes up to 850 MB of memory


def run(games: int | None = None, workers: int | None = None) -> None:
    """Label the newest `games` that have no labels, or all of them."""
    stockfish.command(full=True)  # which says at once when it is missing
    if not moves_parquet().exists():
        print("No game is analysed yet, so there is nothing to label.")
        return
    fullspeed.step_back()
    with lock.labels():
        try:
            _label(games, workers or jobs.workers())
        except KeyboardInterrupt:
            print("Stopped. The games that were done keep their labels.")
        finally:
            into_the_database()
        left = len(unlabelled())
    if left:
        print(f"{_games(left)} without labels. Run this again to go on.")
    else:
        print("Every analysed game has its labels.")


def behind(games: int | None, first: str | None, told: Callable[[], None], make_room: bool = True) -> None:
    """The same as a job behind the others (`jobs.LABELS`): at most so many games, `first` before the newest. `told`
    hears of each that has its labels. The worker of the site needs no room to be made: it does one job at a time, and
    ends this one when there is another."""
    with lock.labels():
        _label(games, min(BEHIND_WORKERS, jobs.workers()), first, told, make_room)


def count() -> int:
    """How many games have labels."""
    return kept()["game_id"].n_unique()


def _games(n: int) -> str:
    return "1 game is" if n == 1 else f"{n} games are"


# ---------- which games, and what is kept ----------


def file():
    return parquet_dir() / db.files()["move_labels"]


def kept() -> pl.DataFrame:
    return pl.read_parquet(file()) if file().exists() else pl.DataFrame(schema=schemas.MOVE_LABELS)


def unlabelled() -> list[dict]:
    """The analysed games of which a move has no label by today's rules, the newest first: `game_id`, `end_time` and
    the number of `moves`."""
    moves = pl.read_parquet(moves_parquet(), columns=["game_id", "ply", "san", "uci", "best_uci"])
    labels = kept().filter(pl.col("rules") == RULES).select("game_id", "ply", "label")
    # The rules gave Best to the move that was the best then. Another one can be, since the ending was looked at again.
    as_shown = (pl.col("label") == "Best") == (pl.col("uci") == pl.col("best_uci"))
    free = pl.col("best_uci").is_null() | pl.col("san").str.ends_with("#") | ~pl.col("label").is_in(FINE)
    right = pl.col("label").is_not_null() & (free | as_shown)
    left = (
        moves.join(labels, on=["game_id", "ply"], how="left")
        .group_by("game_id")
        .agg(right.all().alias("right"), pl.len().alias("moves"))
        .filter(~pl.col("right"))
    )
    ended = pl.read_parquet(games_parquet(), columns=["game_id", "end_time"])
    return (
        left.join(ended, on="game_id", how="left")
        .sort("end_time", "game_id", descending=True, nulls_last=True)
        .select("game_id", "end_time", "moves")
        .to_dicts()
    )


Found = list[tuple[Labelled, str | None]]  # each move's label, and the one that came next


def _keep(game_id: str, found: Found) -> None:
    """The labels of one game into the file, in place of those it had. Those of games that are gone go."""
    here = pl.read_parquet(moves_parquet(), columns=["game_id"]).unique()
    others = kept().filter(pl.col("game_id") != game_id).join(here, on="game_id", how="semi")
    rows = [(game_id, *astuple(one), other, RULES) for one, other in found]
    new = pl.DataFrame(rows, schema=schemas.MOVE_LABELS, orient="row").with_columns(pl.col("sure").round(3))
    part = file().with_suffix(".tmp")
    pl.concat([others, new]).sort("game_id", "ply").write_parquet(part)
    replace(part, file())


def into_the_database() -> bool:
    """Have the table in coach.duckdb as it is in the file, and every other table as it was. Returns whether that
    changed anything."""
    if not coach_db().exists() or _in_the_database():  # it takes the file with it when it is built
        return False
    try:
        with lock.pipeline(wait_seconds=WAIT_FOR_LOCK):
            if not _in_the_database():  # by now
                db.put("move_labels")
                return True
    except (lock.PipelineBusyError, db.DatabaseBusyError):
        print("The labels are kept. They are not in coach.duckdb yet, because something else has it open: the next "
              "refresh puts them there, and so does running this again.")  # fmt: skip
    return False


def _in_the_database() -> bool:
    try:
        with duckdb.connect(str(coach_db()), read_only=True) as con:
            there = con.execute(f"SELECT {', '.join(schemas.MOVE_LABELS)} FROM move_labels").fetchall()
    except duckdb.CatalogException:  # a database from before there was such a table
        return False
    return sorted(there) == sorted(kept().rows())


def in_game(game_id: str, moves: list[dict]) -> dict[int, dict]:
    """What a review needs in place of the bands, by ply: `cls`, and `reason`, `sure` and `other` of `move_labels`.
    Nothing unless every one of these `moves` has a label that still goes with the best move the app shows."""
    try:
        with db.connect() as con:
            found = db.fetch_dicts(con.execute(
                "SELECT ply, label AS cls, reason, sure, other FROM move_labels WHERE game_id = ?", [game_id]
            ))  # fmt: skip
    except (db.DatabaseMissingError, duckdb.CatalogException):  # or it is from before there was such a table
        return {}
    labels = {row.pop("ply"): row for row in found}
    if labels.keys() != {move["ply"] for move in moves}:
        return {}
    return labels if all(_goes_with(labels[move["ply"]]["cls"], move) for move in moves) else {}


def _goes_with(label: str, move: dict) -> bool:
    """What `unlabelled` asks of every game at once."""
    free = move["best_uci"] is None or move["san"].endswith("#") or label not in FINE
    return free or (label == "Best") == (move["uci"] == move["best_uci"])


# ---------- the work ----------


class _Pair:
    """The two Stockfish that a position needs. They take turns."""

    def __init__(self):
        self.small, self.full = stockfish.Engine(), stockfish.Engine(full=True)

    def quit(self) -> None:
        self.small.quit()
        self.full.quit()


Ask = Callable[[Callable[[_Pair], object]], concurrent.futures.Future]


def _label(
    games: int | None,
    workers: int,
    first: str | None = None,
    told: Callable[[], None] = lambda: None,
    make_room: bool = True,
) -> None:
    tried: set[str] = set()

    def waiting() -> list[dict]:
        """Asked again after each game, because a job can have brought a newer one."""
        left = [one for one in unlabelled() if one["game_id"] not in tried]
        left.sort(key=lambda one: one["game_id"] != first)
        return left if games is None else left[: games - len(tried)]

    todo = waiting()
    if not todo:
        return
    print(f"{_games(len(todo))} to label, the newest first. Ctrl+C stops it, and what is done stays.", flush=True)
    room, failed, began, moves = _Room(), 0, time.monotonic(), 0
    if not make_room:
        room.close()
    with stockfish.side_by_side(workers, _Pair) as ask:
        try:
            while todo:
                game = todo[0]
                tried.add(game["game_id"])
                try:
                    found = _judge(game["game_id"], ask, room)
                    failed = 0
                except stockfish.EngineFailedError as err:
                    failed += 1
                    if failed == GIVE_UP:
                        raise
                    log.warning("Game %s is left for the next run: %s", game["game_id"], err)
                    found = []
                if found:
                    _keep(game["game_id"], found)
                    told()
                moves += game["moves"]
                todo = waiting()
                spent = time.monotonic() - began - room.waited
                print(_so_far(game, bool(found), len(tried), todo, spent / moves), flush=True)
        finally:
            room.close()


def _so_far(game: dict, labelled: bool, done: int, todo: list[dict], each: float) -> str:
    day = f" of {game['end_time'].astimezone(config.time_zone()):%Y-%m-%d}" if game["end_time"] else ""
    what = f"{game['moves']} moves labelled" if labelled else "left without labels, see above"
    minutes = round(sum(one["moves"] for one in todo) * each / 60)
    time_left = f", about {minutes} minute{'s' * (minutes != 1)} left" if minutes else ""
    return f"[{done}/{done + len(todo)}] game {game['game_id']}{day}: {what}{time_left}"


def _judge(game_id: str, ask: Ask, room: _Room) -> Found:
    """The labels of a game, or none when the rules refuse it. What they lack is searched once more before that."""
    game = _positions(game_id)
    _search(game, range(len(game)), ask, room)
    if lacking := [i for i in range(len(game)) if _lacks(game, i)]:
        _search(game, lacking, ask, room, again=True)
    try:
        found = rules.judge(game)
    except RefusedError as err:
        log.warning("Game %s gets no labels: %s", game_id, err)
        return []
    return list(zip(found, _others(game, found), strict=True))


def _others(game: list[Position], found: list[Labelled]) -> list[str | None]:
    """For each move the label that was the likeliest after its own, or None where the rules had no choice: a checkmate
    and the only legal move."""
    out, last = [], None
    for facts, one in zip(rules.facts(rules.read(game)), found, strict=True):
        view = rules.view(facts, last)
        likely, _ = rules.chances(facts, view)
        own = "Fine" if one.label in FINE else one.label
        other = max((mark for mark in MARKS if mark != own), key=likely.get)
        if other == "Fine":  # as `judge` names it
            other = "Best" if facts.best else "Excellent" if view.loss <= rules.numbers()["good"] else "Good"
        out.append(None if facts.mates or facts.legal == 1 else other)
        last = view
    return out


def _positions(game_id: str) -> list[Position]:
    """Every position of the game, not searched yet."""
    rows = pl.read_parquet(moves_parquet()).filter(pl.col("game_id") == game_id).sort("ply").to_dicts()
    end = chess.Board(rows[-1]["fen_before"])
    end.push_uci(rows[-1]["uci"])
    return [*(Position(r["fen_before"], r["uci"], r["best_uci"]) for r in rows), Position(end.fen())]


def _lacks(game: list[Position], i: int) -> bool:
    here, last = game[i], i + 1 == len(game)
    return not rules.is_over(chess.Board(here.fen)) and any(
        rules.lacks(search, last) for search in (here.one, here.two)
    )


def _search(game: list[Position], which, ask: Ask, room: _Room, again: bool = False) -> None:
    """Put what Stockfish finds about these positions into the game."""

    def both(board: chess.Board) -> Callable[[_Pair], tuple]:
        def search(pair: _Pair) -> tuple:
            room.make()
            return (
                depths.search(pair.small, board, DEPTH, again=again),
                depths.search(pair.full, board, DEPTH, lines=2, again=again),
            )

        return search

    boards = {i: chess.Board(game[i].fen) for i in which}
    asked = {i: ask(both(board)) for i, board in boards.items() if not rules.is_over(board)}
    try:
        for i, search in asked.items():
            while not search.done():  # Windows hears Ctrl+C only between two waits
                concurrent.futures.wait([search], timeout=1)
            one, two = search.result()
            game[i] = Position(game[i].fen, game[i].move, game[i].best, one, two)
    finally:
        for search in asked.values():
            search.cancel()


class _Room:
    """Makes room for whoever waits: `make` comes back when no job is under way."""

    def __init__(self):
        self.waited = 0.0
        self._one = threading.Lock()  # who looks and speaks for all
        self._closed = threading.Event()
        self._looked = -LOOK

    def make(self) -> None:
        with self._one:
            began = time.monotonic()
            if began - self._looked < LOOK or self._closed.is_set():
                return
            if _a_job_is_under_way():
                print("The app is fetching or analysing games. This waits until that is done.", flush=True)
                while not self._closed.wait(LOOK) and _a_job_is_under_way():
                    pass
                if not self._closed.is_set():
                    print("Going on.", flush=True)
                self.waited += time.monotonic() - began
            self._looked = time.monotonic()

    def close(self) -> None:
        """Let everybody go, because the run is over."""
        self._closed.set()


def _a_job_is_under_way() -> bool:
    """Whether any player on this computer has one."""
    for player in players.everyone():
        with config.playing_as(player):
            if jobs.active():
                return True
    return False

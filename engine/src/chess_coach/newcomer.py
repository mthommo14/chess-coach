"""A new player's first games: something to look at within half a minute or so, and the rest in the background.

The newest game is analysed in full, at the same depth as every other, so nothing has to be done again and nothing
that is shown changes later. Its mistakes and puzzles follow at once, and then the same is done for the next ones, a
part at a time. On this computer one job does all parts, and on the hosted copy each waits for its turn (`worker.py`).
"""

import logging
import os
import time
from collections.abc import Callable
from functools import partial

from chess_coach import analyse, collect, config, jobs, players, stockfish
from chess_coach.lazy import pl

log = logging.getLogger("chess_coach.newcomer")

PARTS = (1, 3, 10, 10, 16)  # games
ONE_BY_ONE = 2  # so many parts have one game looked at after the other, because somebody waits for the next
LOOKED_AT = 100  # the newest games, to see what kind of game the player plays
PAUSE = 60  # seconds


def most_played(games: "pl.DataFrame") -> str:
    """The kind of game most of these are; of two that are played as much, the slower."""
    counts = dict(games.group_by("time_class").len().rows())
    kinds = [kind for kind in config.TIME_CLASSES if counts.get(kind)]
    return max(kinds, key=lambda kind: counts[kind], default=config.TIME_CLASSES[0])


def patiently(step: Callable[[], None]) -> None:
    """Do it, and once more after a pause when Stockfish gives no answer, which a computer that is busy with something
    else can cause. What was finished is kept, so only the rest is done again."""
    try:
        step()
    except stockfish.EngineFailedError as err:
        log.warning("Trying again in %d seconds: %s", PAUSE, err)
        time.sleep(PAUSE)
        step()


def games_to_look_at() -> "pl.DataFrame":
    """The player's games that can be analysed, the newest first. One that ended before a move has nothing in it."""
    games = pl.read_parquet(config.games_parquet())
    played = (pl.col("rules") == "chess") & pl.col("pgn").str.contains(r"(?m)^\d+\.")
    return games.filter(played).sort("end_time", descending=True)


def settle_kind(set_kind: Callable[[str], None]) -> None:
    """Have the kind that most of the player's newest games are be the one that counts, before any is analysed."""
    if not analysed():
        set_kind(most_played(games_to_look_at().head(LOOKED_AT)))


def _fetch(doing: jobs.Doing, quickly: bool) -> None:
    doing.tell(step=jobs.fetching(), done=0, total=0)
    collect.run(quickly=quickly)
    config.parquet_dir().mkdir(parents=True, exist_ok=True)
    analyse.build_games()
    jobs.show_games()


def _set_kind(kind: str) -> None:
    who = config.player()
    if who and who.added_here and "time_class" not in config.set_in_app():  # unless they have said already
        players.change(time_class=kind)


def run(doing: jobs.Doing) -> dict:
    """The body of the job `first` on this computer, from its first part to its last."""
    for n in range(len(PARTS)):
        found = part(n, doing)
        if not found["more"]:
            break
    return {key: value for key, value in found.items() if key not in ("more", "of")}


def part(n: int, doing: jobs.Doing, set_kind: Callable[[str], None] = _set_kind) -> dict:
    """One part, after which the newest `sum(PARTS[: n + 1])` games are analysed, with their mistakes and puzzles. One
    that stopped half way carries on where it was. Returns how many are `ready`, `of` how many, and whether there are
    `more`."""
    if n == 0 or not config.games_parquet().exists() or not (config.raw_dir() / "games").exists():
        _fetch(doing, quickly=n == 0)
        if games_to_look_at().is_empty():
            note = "There are no games on this account yet. They come here once you have played."
            if collect.starts() is not None:
                note = "There are no games in that time. New ones come here once you have played."
            return {"ready": 0, "more": False, "note": note}
        settle_kind(set_kind)
    elif collect.unfinished():
        _fetch(doing, quickly=False)
    kind = config.time_class()
    chosen = games_to_look_at().filter(pl.col("time_class") == kind).head(sum(PARTS))
    if chosen.is_empty():
        return {"ready": 0, "more": False, "note": f"There are no {kind} games on this account yet."}
    upto = sum(PARTS[: n + 1])
    wanted = chosen.head(upto)
    waited_for = n < ONE_BY_ONE
    cores = os.cpu_count() or 2
    workers = jobs.workers() if waited_for or doing.all_cores else max(1, cores // 2)
    if waited_for:
        if cut_short():
            jobs.name_mistakes(doing)
        for game in wanted.filter(~pl.col("game_id").is_in(analysed())).to_dicts():
            patiently(partial(_look, game, workers, doing))
    else:
        step = f"Analysing more of your {kind} games"
        todo = wanted.filter(~pl.col("game_id").is_in(analysed()))["game_id"].to_list()
        doing.tell(step=step, done=0, total=len(todo))
        patiently(partial(analyse.run, game_ids=todo, workers=workers, on_progress=doing.progress(step)))
        jobs.name_mistakes(doing)
    ready = wanted.filter(pl.col("game_id").is_in(analysed())).height
    doing.show(result={"ready": ready})
    if waited_for:  # the review does not wait for this
        doing.tell(step="Working out what went wrong", done=0, total=0)
        from chess_coach import cluster  # loading it takes a second or two

        cluster.run()
    patiently(partial(jobs.check_puzzles, doing, workers))
    return {"ready": ready, "more": chosen.height > upto, "of": chosen.height}


def cut_short() -> bool:
    """Whether the work stopped between a game's moves and what follows from them: its mistakes, and the database, which
    is made last."""
    moves, made = config.moves_parquet(), config.coach_db()
    return moves.exists() and (not made.exists() or made.stat().st_mtime < moves.stat().st_mtime)


def analysed() -> list[str]:
    path = config.moves_parquet()
    return pl.read_parquet(path, columns=["game_id"])["game_id"].unique().to_list() if path.exists() else []


def _look(game: dict, workers: int, doing: jobs.Doing) -> None:
    """One game with every Stockfish on it, which has it ready long before several side by side would be."""
    from chess_coach import one_game

    step = f"Stockfish is looking at your game against {game['opp_username']}"
    doing.tell(step=step, done=0, total=0)
    if rows := one_game.look(game, workers, lambda *_: None, doing.progress(step)):
        one_game.add(game, rows)

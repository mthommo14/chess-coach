"""A new player's first games: something to look at within a minute or two, and the rest in the background.

The newest few games are analysed in full, at the same depth as every other, so nothing has to be done again and
nothing that is shown changes later. Their mistakes and puzzles follow at once, and then the same is done for the next
ones, a part at a time.
"""

import logging
import os
import time
from collections.abc import Callable
from functools import partial

from chess_coach import analyse, collect, config, jobs, players, state, stockfish
from chess_coach.lazy import pl

log = logging.getLogger("chess_coach.newcomer")

FIRST = 4  # as many as are searched side by side on a small computer
PARTS = (FIRST, 10, 10, 16)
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


def run(job_id: str) -> dict:
    """The body of the job `first`. One that stopped half way carries on where it was."""
    collect.run()
    config.parquet_dir().mkdir(parents=True, exist_ok=True)
    games = analyse.build_games().filter((pl.col("rules") == "chess") & (pl.col("pgn") != ""))
    games = games.sort("end_time", descending=True)
    jobs.show_games()
    if not games.height:
        return {"ready": 0, "note": "There are no games on this account yet. They come here once you have played."}
    who, settings = config.player(), config.set_in_app()
    if who and who.added_here and "time_class" not in settings:  # unless they have said already
        players.change(time_class=most_played(games.head(LOOKED_AT)))
    kind = config.time_class()
    chosen = games.filter(pl.col("time_class") == kind)["game_id"].head(sum(PARTS)).to_list()
    cores = os.cpu_count() or 2
    start = 0
    for size in PARTS:
        part, start = chosen[start : start + size], start + size
        if not part:
            break
        first = start == size
        workers = max(1, cores - 1 if first else cores // 2)  # somebody is waiting for the first part
        step = f"Analysing your newest {kind} games" if first else f"Analysing more of your {kind} games"
        state.update_job(job_id, step=step, done=0, total=len(part))
        report = jobs.progress(job_id, step)
        patiently(partial(analyse.run, game_ids=part, workers=workers, on_progress=report))
        jobs.name_mistakes(job_id)
        state.update_job(job_id, result={"ready": min(start, len(chosen))})
        patiently(partial(jobs.check_puzzles, job_id, workers))
    return {"ready": len(chosen)}

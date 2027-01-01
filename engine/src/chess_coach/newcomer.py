"""A new player's first games: something to look at within half a minute or so, and the rest in the background.

The newest game is analysed in full, at the same depth as every other, so nothing has to be done again and nothing
that is shown changes later. Its mistakes and puzzles follow at once, and then the same is done for the next ones, a
part at a time. On this computer one job does all parts, and on the hosted copy each waits for its turn (`worker.py`).
"""

import itertools
import logging
import os
import time
from collections.abc import Callable
from functools import partial

from chess_coach import analyse, collect, config, jobs, players, stockfish
from chess_coach.lazy import pl

log = logging.getLogger("chess_coach.newcomer")

PARTS = (1, 3, 10, 10, 16)  # games. Further parts are as large as the last, for who asked for more than these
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
    played = (pl.col("rules") == "chess") & pl.col("pgn").str.contains(collect.HAS_A_MOVE)
    return games.filter(played).sort("end_time", descending=True)


def settle_kind(set_kind: Callable[[str], None]) -> None:
    """Have the kind that most of the player's newest games are be the one that counts, before any is analysed."""
    if not analysed():
        set_kind(most_played(games_to_look_at().head(LOOKED_AT)))


def _fetch(doing: jobs.Doing, quickly: bool) -> None:
    doing.tell(step=jobs.fetching(), done=0, total=0)
    analyse.fetch_games(quickly)
    jobs.show_games()


def _upto(n: int) -> int:
    """How many of the newest games are analysed after part `n`, where there are so many."""
    return sum(PARTS[: n + 1]) + PARTS[-1] * max(0, n + 1 - len(PARTS))


def _lacks(here: int) -> bool:
    """Whether older games have to be looked for, when so many of the player's kind are here. Until that was done once,
    their day is not known either."""
    who = config.player()
    if who is None or not who.games_asked:
        return False
    return who.since is None or (here < who.games_asked and who.since > config.FIRST_DAY.isoformat())


def asked() -> int:
    """How many games are analysed for the player in all, where there are so many."""
    who = config.player()
    return (who and who.games_asked) or sum(PARTS)


def _go_back(doing: jobs.Doing, set_since: Callable[[str], None], kind: str | None = None) -> None:
    """Fetch older games, until there are as many of this kind as the player asked for, and have them on the screens.
    Without a kind any of them counts: while there is none to look at, nobody knows which kind is theirs."""
    doing.tell(step=jobs.fetching(), done=0, total=0)
    since = analyse.fetch_older(asked(), kind)
    jobs.show_games()
    if since:  # last: once the day is known, another try may not come here again to show what was fetched
        set_since(since)


def _why_none() -> str:
    """Why there is nothing to look at, in words for the player."""
    who = config.player()
    if not pl.read_parquet(config.games_parquet()).filter(pl.col("rules") != config.STUDY).is_empty():
        why = "I only look at standard chess, and the games that came in are variants or ended before the first move."
        return f"{why} New ones come here once you have played."
    if who and who.since and not who.games_asked:
        return "There are no games in that time. New ones come here once you have played."
    return "There are no games on this account yet. They come here once you have played."


def _set_kind(kind: str) -> None:
    who = config.player()
    if who and who.added_here and "time_class" not in config.set_in_app():  # unless they have said already
        players.change(time_class=kind)


def run(doing: jobs.Doing) -> dict:
    """The body of the job `first` on this computer, from its first part to its last."""
    who = config.player()
    for n in itertools.count():
        with config.playing_as(players.find(who.id) if who else None):  # a part can change what is known of them
            found = part(n, doing)
        if not found["more"]:
            break
    return {key: value for key, value in found.items() if key not in ("more", "of")}


def part(n: int, doing: jobs.Doing, set_kind: Callable[[str], None] = _set_kind,
         set_since: Callable[[str], None] = players.reach_back) -> dict:  # fmt: skip
    """One part, after which the newest `_upto(n)` games are analysed, with their mistakes and puzzles, but no more than
    the player asked for. One that stopped half way carries on where it was, and one whose games are all analysed does
    the next. Returns how many are `ready`, `of` how many, and whether there are `more`.

    The first part makes do with the newest games. The second looks for older ones when those are too few, and the first
    does when none of them can be looked at."""
    whole = analyse.fetched_whole()
    if n == 0 or not whole:
        none_to_lose = whole or not config.games_parquet().exists()
        _fetch(doing, quickly=n == 0 and none_to_lose)
        if games_to_look_at().is_empty() and _lacks(0):
            _go_back(doing, set_since)
        if games_to_look_at().is_empty():
            return {"ready": 0, "more": False, "note": _why_none()}
        settle_kind(set_kind)
    elif collect.unfinished():
        _fetch(doing, quickly=False)
    kind = config.time_class()
    of_kind = games_to_look_at().filter(pl.col("time_class") == kind)
    lacks = _lacks(of_kind.height)
    if lacks and (n > 0 or of_kind.is_empty()):
        _go_back(doing, set_since, kind)
        of_kind, lacks = games_to_look_at().filter(pl.col("time_class") == kind), False
    chosen = of_kind.head(asked())
    if chosen.is_empty():
        return {"ready": 0, "more": False, "note": f"There are no {kind} games on this account yet."}
    done = set(analysed())
    while n and chosen.height > _upto(n) and done.issuperset(chosen.head(_upto(n))["game_id"]) and not cut_short():
        n += 1
    upto = _upto(n)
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
    return {"ready": ready, "more": lacks or chosen.height > upto, "of": chosen.height}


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

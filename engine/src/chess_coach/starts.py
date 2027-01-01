"""A position to begin with for every idea and every kind of brilliant move: what the page of puzzles shows small.

Each is a puzzle the player has not tried, the same one all day until they have. Only its position goes out, never its
answer. A set that is made from it begins with it (`first` in `training.Wish`).
"""

from datetime import datetime
from functools import lru_cache

from chess_coach import brilliant, config, library, queries, state, training

THEMES = ("fork", "pin", "skewer", "discoveredAttack", "hangingPiece", "trappedPiece", "deflection", "defensiveMove",
          "pawnEndgame", "rookEndgame", "mateIn1", "mateIn2", "mateIn3", "backRankMate", "smotheredMate", "operaMate",
          "anastasiaMate", "arabianMate", "bodenMate", "hookMate", "dovetailMate", "blindSwineMate")  # fmt: skip
SPARE = 40  # drawn for each, so that there are others once the first ones were tried


def starts(level: str | None = None) -> dict:
    """At `level`, one of `training.LEVELS`, or at the player's own."""
    if not queries.library_ready():
        return {"kinds": {}, "themes": {}}
    day = datetime.now(config.time_zone()).strftime("%Y-%m-%d")
    own = config.level().name
    where = config.library_db()
    built = tuple(file.stat().st_mtime for file in (where, library.brilliant_db()) if file.exists())
    band = training.Wish(level=level).band
    return _chosen(day, where, built, training.LEVELS[level or own], band, training.LEVELS[own],
                   frozenset(state.attempted_ids()))  # fmt: skip


# Opening the files and closing them again takes some tenths of a second, and going through a million puzzles as much
# again. So the answer is kept until one of them was tried, and what was drawn is kept for the day.


@lru_cache(maxsize=16)
@training.files_open()
def _chosen(day: str, where, built: tuple, level: tuple[int, int], band: tuple[int, int], own: tuple[int, int],
            tried: frozenset[str]) -> dict:  # fmt: skip
    today = library.brilliant_of_the_day(day, *own)
    # The move of the day is not shown under its kind, and none is shown under two names: both would give it away.
    gone = {*tried, f"lichess:{today}"}

    def fresh(drawn: dict[str, list[str]]) -> dict[str, str]:
        left = {}
        for name, ids in sorted(drawn.items()):
            if puzzle := next((i for i in ids if i not in gone), None):
                left[name] = puzzle
                gone.add(puzzle)
        return left

    kinds, themes = fresh(_kinds(day, where, built, *level)), fresh(_themes(day, where, built, *band))
    puzzles = queries.get_puzzles([*kinds.values(), *themes.values()])
    return {
        "kinds": {name: training.start_of(puzzles[kinds[name]]) for name in brilliant.KINDS if name in kinds},
        "themes": {name: training.start_of(puzzles[themes[name]]) for name in THEMES if name in themes},
    }


@lru_cache(maxsize=16)
def _themes(day: str, where, built: tuple, low: int, high: int) -> dict[str, list[str]]:
    with queries.library() as con:
        rows = con.execute(
            "SELECT theme, min_by(puzzle_id, h, ?) "
            "FROM (SELECT puzzle_id, hash(puzzle_id || ?) AS h, unnest(themes) AS theme FROM puzzles "
            "WHERE rating BETWEEN ? AND ? AND popularity >= ?) WHERE list_contains(?, theme) GROUP BY theme",
            [SPARE, day, low, high, training.MIN_POPULARITY, list(THEMES)],
        ).fetchall()
    return {theme: [f"lichess:{i}" for i in ids] for theme, ids in rows}


@lru_cache(maxsize=16)
def _kinds(day: str, where, built: tuple, low: int, high: int) -> dict[str, list[str]]:
    with library.brilliant_moves() as con:
        if con is None:
            return {}
        rows = con.execute(
            "SELECT kind, min_by(puzzle_id, hash(puzzle_id || ?), ?) FROM brilliant WHERE rating BETWEEN ? AND ? "
            "GROUP BY kind",
            [day, SPARE, low, high],
        ).fetchall()
    return {kind: [f"lichess:{i}" for i in ids] for kind, ids in rows}

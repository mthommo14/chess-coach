"""The Brilliant section: the kinds and levels to train, the move of the day, and the player's own brilliant moves."""

from datetime import datetime

from chess_coach import brilliant, brilliant_games, config, library, queries, state, training

RULE = [
    "It gives something up on purpose.",
    "It is clearly the best move, and it works against the best defence.",
    "The game was not won anyway.",
]
SHOWN = 12  # of the player's own, played and missed


class NoLibraryError(RuntimeError):
    """There is no puzzle library to take a brilliant move from."""


def section() -> dict:
    counted = library.count_brilliant()
    kinds = {kind: sum(n for k, _, n in counted if k == kind) for kind in brilliant.KINDS}
    levels = []
    for name, (low, high) in training.LEVELS.items():
        here = {kind: sum(n for k, rating, n in counted if k == kind and low <= rating <= high) for kind in kinds}
        levels.append({"level": name, "low": low, "high": high, "count": sum(here.values()), "kinds": here})
    tried, solved = _tried()
    return {
        "rule": RULE,
        "kinds": [{"kind": kind, "title": title, "meaning": meaning, "count": kinds[kind]}
                  for kind, (title, meaning) in brilliant.KINDS.items()],
        "levels": levels,
        "level": config.level().name,
        "today": _today(),
        "tried": tried,
        "solved_first_try": solved,
        "mine": {
            name: {"count": brilliant_games.count(found), "moves": brilliant_games.newest(found, SHOWN)}
            for name, found in (("found", True), ("missed", False))
        },
    }  # fmt: skip


def _tried() -> tuple[int, int]:
    """How many puzzles with a brilliant answer the player has tried, and solved the first time they saw them."""
    first: dict[str, dict] = {}
    for one in state.attempts():
        if one["result"] != "skipped":
            first.setdefault(one["puzzle_id"], one)
    wanted = library.brilliant_among(list(first)) | set(brilliant_games.puzzle_ids())
    tried = [one for puzzle, one in first.items() if puzzle in wanted]
    return len(tried), sum(_result(one) == "solved" for one in tried)


def _result(attempt: dict) -> str:
    if attempt["result"] == "solved":
        return "solved" if attempt["first_try"] else "failed"
    return attempt["result"]


# ---------- the move of the day ----------


def _day() -> tuple[str, str]:
    """The player's date, and what the set of that day is called. It is found again by its name."""
    day = datetime.now(config.time_zone())
    return day.strftime("%Y-%m-%d"), f"Brilliant move of {day.day} {day.strftime('%B %Y')}"


def _started(title: str) -> dict | None:
    return next((s for s in state.list_sets() if s["title"] == title), None)


def _puzzle_of(date: str) -> dict | None:
    """The same all day for everybody at one level."""
    found = library.brilliant_of_the_day(date, *training.LEVELS[config.level().name])
    return queries.get_puzzles([f"lichess:{found}"]).get(f"lichess:{found}") if found else None


def _today() -> dict | None:
    date, title = _day()
    kept = _started(title)
    puzzle = state.get_set_items(kept["id"])[0] if kept else _puzzle_of(date)
    if puzzle is None:
        return None
    tried = next((a for a in state.attempts() if kept and a["set_id"] == kept["id"]), None)
    return {
        "date": date, "fen": puzzle["fen"], "orientation": puzzle["orientation"], "rating": puzzle["rating"],
        "set_id": kept["id"] if kept else None, "result": _result(tried) if tried else None,
    }  # fmt: skip


def start_today() -> dict:
    """The set with today's puzzle, made the first time it is asked for."""
    date, title = _day()
    if kept := _started(title):
        return kept
    puzzle = _puzzle_of(date)
    if puzzle is None:
        raise NoLibraryError("The move of the day comes from the Lichess puzzle library, which is not installed.")
    return state.create_set(title, f"One brilliant move a day. This one is rated {puzzle['rating']}.", [puzzle])

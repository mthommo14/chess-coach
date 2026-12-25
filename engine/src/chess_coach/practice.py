"""Practice without an end: a set that gets its next puzzle when the player has finished the last one.

It is a set like any other, so it can be left and come back to, and the coach can see it. What makes it different is
that each puzzle is chosen after the one before it: a little harder after one that was solved at the first try, and
clearly easier after one that went wrong.
"""

from datetime import datetime

from chess_coach import comeback, config, state, training

UP, DOWN = 40, 100  # rating points; with these two somebody ends up where they solve about seven in ten at once
EITHER_SIDE = 60  # how far from the rating that is aimed at a puzzle may be
LOWEST, HIGHEST = 400, 3000
AGAIN = 5  # every fifth puzzle is one that is due to come back, when there is one
OWN = 3  # and every third is from the player's own games
RATIONALE = "One after another, for as long as you like."


def aim(start: int, results: list[dict]) -> int:
    """The rating the next puzzle should have, after `results`: rows of `state.attempts`, the oldest first. Only the
    first result of a puzzle counts. One that was skipped says nothing, and after a good move that is not the answer the
    next one is as hard."""
    first: dict[str, dict] = {}
    for one in results:
        if one["result"] != "skipped":
            first.setdefault(one["puzzle_id"], one)
    rating = start
    for one in first.values():
        if one["result"] == "good":
            continue
        rating += UP if one["result"] == "solved" and one["first_try"] else -DOWN
        rating = min(HIGHEST, max(LOWEST, rating))
    return rating


def _begins_at(level: str | None) -> int:
    """In the easier part of the level, because the way up is short."""
    low, high = training.LEVELS[level] if level else training.rating_band()
    return low + (high - low) // 4


def start(**wish) -> dict:
    """The practice of today that is like this, or a new one with its first puzzle. `wish` has fields of
    `training.Wish`."""
    asked = {key: value for key, value in wish.items() if value is not None}
    today = datetime.now(config.time_zone()).date()
    for old in state.list_sets():
        made = datetime.fromisoformat(old["created_at"]).astimezone(config.time_zone()).date()
        if old["endless"] and made == today and state.goes_on(old["id"]) == asked:
            return old
    puzzle = _next(asked, [], [])
    return state.create_set(training.free_title(_title(asked)), RATIONALE, [puzzle], goes_on=asked)


def _title(asked: dict) -> str:
    if asked.get("brilliant"):
        return "Brilliant practice"
    theme = asked.get("theme")
    return f"{training.theme_name(theme)} practice" if theme else "Practice"


def more(set_id: str, have: int) -> list[dict] | None:
    """The puzzles after the first `have`: one more when there are none yet. None when the set is not one of these."""
    asked = state.goes_on(set_id)
    if asked is None:
        return None
    there = state.get_set_items(set_id)
    if len(there) <= have:
        results = [one for one in state.attempts() if one["set_id"] == set_id]
        state.add_to_set(set_id, len(there), _next(asked, there, results))
        there = state.get_set_items(set_id)
    return there[have:]


def _next(asked: dict, there: list[dict], results: list[dict]) -> dict:
    rating = aim(_begins_at(asked.get("level")), results)
    theme, source = asked.get("theme"), asked.get("source", "mix")
    had = {p["id"] for p in there}
    wish = {"count": training.SPARE, "themes": [theme] if theme else None, "brilliant": asked.get("brilliant")}
    turn = len(there) + 1
    tries = []
    if turn % AGAIN == 0 and comeback.due(comeback.schedule(state.attempts())):
        tries.append({"again": True, "source": source})
    if source == "mine" or (source == "mix" and turn % OWN == 0):
        tries.append({"source": "mine"})
    if source != "mine":
        # An idea that is rare at this rating is looked for further away, and in the end anywhere.
        for away in (EITHER_SIDE, 5 * EITHER_SIDE, HIGHEST):
            tries.append({"source": "library", "ratings": (rating - away, rating + away)})
        if source == "mix":
            tries.append({"source": "mine"})
    for one in tries:
        near = training.Wish(**wish | one)
        try:
            found = [p for p in training.pick(near) if p["id"] not in had]
        except training.TrainingError:
            continue
        if found:
            return next((p for p in found if not (there and training.alike(there[-1], p, near))), found[0])
    own = "None of your own games has another puzzle like that."
    raise training.TrainingError(own if source == "mine" else "There is no other puzzle like that.")

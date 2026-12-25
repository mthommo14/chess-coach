"""What the player's own work adds up to: accuracy over time, puzzles by theme, lessons to repeat, and which days.

It says no more than the numbers can carry. Puzzles count by their first attempt, a rate needs `ENOUGH` of them, and
two groups of games only differ when chance would explain it less than once in twenty.
"""

import contextlib
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from math import sqrt
from statistics import fmean, variance

import chess

from chess_coach import config, db, openings, pictures, queries, state
from chess_coach.classify import MIN_GAMES
from chess_coach.events import EVAL_TAGS, is_set_up, phase
from chess_coach.review import OUTCOMES
from chess_coach.tagger import LENGTH_TAGS

MOST_BLOCKS = 6
MOST_GAMES = 400  # as many dots as can still be told apart
MOST_BEGINNINGS = 4  # with each colour
ENOUGH = 10  # puzzles before a rate says anything
MOST_THEMES = 12
# How long a puzzle is, how big the swing was or where the game came from: nothing one could work on.
NOT_A_THEME = LENGTH_TAGS | EVAL_TAGS | {"master", "masterVsMaster", "superGM"}
AGAIN_AFTER = (1, 3, 7, 16, 35, 75)  # days, one step for each day a line went well since it last did not
# Two-sided 95% points of Student's t for one group of MIN_GAMES and for the difference of two.
T_ONE, T_TWO = 2.093, 2.024


# ---------- games ----------


def over_time(pattern: str | None) -> dict:
    """The analysed games in groups, counted back from the newest. `pattern` is the mistake to follow through them."""
    with db.connect() as con:
        rows = queries.fetch_dicts(con.execute(
            "SELECT game_id, end_time, accuracy, mistakes + blunders AS wrong, "
            "coalesce(list_contains(patterns, ?), false) AS hit FROM game_reports "
            "WHERE time_class = ? AND accuracy IS NOT NULL ORDER BY end_time, game_id",
            [pattern, config.time_class()],
        ))  # fmt: skip
    ends = range(len(rows), MIN_GAMES - 1, -MIN_GAMES)
    groups = [rows[end - MIN_GAMES : end] for end in ends][:MOST_BLOCKS][::-1]
    change, says = _compared(groups, len(rows))
    return {
        "games_each": MIN_GAMES,
        "blocks": [_block(group) for group in groups],
        "change": change,
        "says": says,
    }


def _block(group: list[dict]) -> dict:
    accuracy = [r["accuracy"] for r in group]
    return {
        "from": queries.iso(group[0]["end_time"]), "to": queries.iso(group[-1]["end_time"]), "games": len(group),
        "accuracy": round(fmean(accuracy), 1), "margin": round(T_ONE * sqrt(variance(accuracy) / len(group)), 1),
        "mistakes_per_game": round(fmean(r["wrong"] for r in group), 1), "affected": sum(r["hit"] for r in group),
    }  # fmt: skip


def _compared(groups: list[list[dict]], games: int) -> tuple[str | None, str]:
    if len(groups) < 2:
        there = "There is 1 analysed game" if games == 1 else f"There are {games} analysed games"
        return None, f"{there}. It takes {2 * MIN_GAMES} to compare the last {MIN_GAMES} with the {MIN_GAMES} before."
    before, last = ([r["accuracy"] for r in group] for group in groups[-2:])
    apart = fmean(last) - fmean(before)
    chance = T_TWO * sqrt((variance(before) + variance(last)) / MIN_GAMES)
    size = round(abs(apart), 1)
    if size == 0:
        said = f"Your last {MIN_GAMES} games were as accurate as the {MIN_GAMES} before."
    else:
        said = f"Your last {MIN_GAMES} games were {size:g} point{'' if size == 1 else 's'} " \
               f"{'more' if apart > 0 else 'less'} accurate than the {MIN_GAMES} before."  # fmt: skip
    if abs(apart) <= chance:
        return "unclear", said if size == 0 else f"{said} That is within what chance does."
    return "better" if apart > 0 else "worse", f"{said} That is more than chance would explain."


def games() -> list[dict]:
    """The newest analysed games one by one, the oldest of them first."""
    with db.connect() as con:
        rows = con.execute(
            "SELECT game_id, r.end_time, r.accuracy, g.outcome FROM game_reports r JOIN games g USING (game_id) "
            "WHERE r.time_class = ? AND r.accuracy IS NOT NULL ORDER BY r.end_time DESC, game_id DESC LIMIT ?",
            [config.time_class(), MOST_GAMES],
        ).fetchall()
    return [
        {"id": game_id, "ended_at": queries.iso(ended), "accuracy": accuracy, "outcome": OUTCOMES[outcome]}
        for game_id, ended, accuracy, outcome in reversed(rows)
    ]


def beginnings() -> list[dict]:
    """The beginnings the player meets most, with White and with Black, and how their games went: all of them, analysed
    or not."""
    rows = queries.beginnings(config.time_class())
    often = [r for r in rows if r["moves"] and r["games"] >= queries.ENOUGH_GAMES]
    sides = [[r for r in often if r["my_color"] == color][:MOST_BEGINNINGS] for color in ("w", "b")]
    return [_beginning(r) for side in sides for r in side]


def _beginning(r: dict) -> dict:
    color = "white" if r["my_color"] == "w" else "black"
    name = None
    with contextlib.suppress(openings.BookMissingError):
        known = openings.book().deepest_name(r["ucis"])
        name = known.name if known else None
    return {
        "color": color, "moves": r["moves"], "name": name, "games": r["games"], "won": r["won"], "drew": r["drew"],
        "lost": r["lost"], "board": pictures.after(chess.STARTING_FEN, r["ucis"], color),
    }  # fmt: skip


def lost_in() -> dict:
    """In which part of the game the analysed games that the player lost were decided."""
    with db.connect() as con:
        rows = con.execute(
            "SELECT game_id, r.turning_ply, m.move_no, m.non_pawn, f.began "
            "FROM game_reports r JOIN games g USING (game_id) "
            "JOIN moves m ON m.game_id = r.game_id AND m.ply = r.turning_ply "
            "JOIN (SELECT game_id, arg_min(fen_before, ply) AS began FROM moves GROUP BY game_id) f "
            "USING (game_id) "
            "WHERE r.time_class = ? AND g.outcome = 'L' ORDER BY r.end_time DESC, game_id",
            [config.time_class()],
        ).fetchall()
    parts: dict[str, list[dict]] = {"opening": [], "middlegame": [], "endgame": []}
    for game_id, ply, move_no, non_pawn, began in rows:
        part = phase(move_no, non_pawn, is_set_up([{"fen_before": began}]))
        parts[part].append({"game_id": game_id, "ply": ply})
    return {
        "games": len(rows),
        "parts": [
            {"phase": part, "games": len(found), "newest": found[0] if found else None} for part, found in parts.items()
        ],
    }


# ---------- puzzles ----------


def puzzles() -> dict:
    """Each puzzle once, by the first attempt that was not skipped. One that ended with a good move which is not the
    answer was neither right nor wrong, and is counted by itself."""
    from chess_coach.training import theme_name

    first: dict[str, dict] = {}
    for attempt in state.attempts():
        if attempt["result"] != "skipped":
            first.setdefault(attempt["puzzle_id"], attempt)
    good = [puzzle_id for puzzle_id, attempt in first.items() if attempt["result"] == "good"]
    for puzzle_id in good:
        del first[puzzle_id]
    known = queries.puzzles_of(list(first.values()))
    tried: dict[str, list[bool]] = defaultdict(list)
    for puzzle_id, attempt in first.items():
        for theme in set(known.get(puzzle_id, {}).get("themes", [])) - NOT_A_THEME:
            tried[theme].append(bool(attempt["first_try"]))
    most = sorted(tried.items(), key=lambda t: (-len(t[1]), t[0]))[:MOST_THEMES]
    return _rate([bool(a["first_try"]) for a in first.values()]) | {
        "good": len(good),
        "enough": ENOUGH,
        "themes": [{"theme": theme, "title": theme_name(theme)} | _rate(hits) for theme, hits in most],
    }


def _rate(hits: list[bool]) -> dict:
    rate = round(sum(hits) / len(hits), 2) if len(hits) >= ENOUGH else None
    return {"tried": len(hits), "first_try": sum(hits), "rate": rate}


# ---------- lessons ----------


def lessons(now: datetime) -> dict:
    """The lines of the opening lessons that were drilled, and which of them it is time to repeat."""
    zone = config.time_zone()
    drills: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for drill in state.lesson_drills():
        if drill["completed"]:
            drills[drill["lesson_id"], drill["line_id"]].append(drill)
    lines = learned = 0
    waiting = []
    for lesson in state.list_lesson_lines():
        for line in lesson["lines"]:
            lines += 1
            done = drills.get((lesson["id"], line["id"]))
            if not done:
                continue
            last = done[-1]
            learned += last["mistakes"] == 0
            waiting.append((_due(done, zone), {
                "lesson_id": lesson["id"], "title": lesson["title"], "line_id": line["id"], "name": line["name"],
                "last_at": last["created_at"], "last_mistakes": last["mistakes"],
            }))  # fmt: skip
    waiting.sort(key=lambda w: (w[0], w[1]["lesson_id"], w[1]["line_id"]))
    later = [at for at, _ in waiting if at > now]
    return {
        "lines": lines, "learned": learned, "due": [line for at, line in waiting if at <= now],
        "next_due_at": queries.iso(later[0]) if later else None,
    }  # fmt: skip


def _due(drills: list[dict], zone) -> datetime:
    """When a line wants repeating, from its finished drills in order."""
    good: set[date] = set()  # the days it went well since it last did not
    for drill in drills:
        if drill["mistakes"]:
            good.clear()
        else:
            good.add(_when(drill["created_at"]).astimezone(zone).date())
    step = min(max(len(good), 1), len(AGAIN_AFTER)) - 1
    return _when(drills[-1]["created_at"]) + timedelta(days=AGAIN_AFTER[step])


def _when(text: str) -> datetime:
    return datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)


# ---------- days ----------


def days_in_a_row(now: datetime) -> int:
    """How many days up to today, or up to yesterday while today is not over, the player did something here."""
    zone = config.time_zone()
    came = {_when(at).astimezone(zone).date() for at in state.active_at()}
    today = now.astimezone(zone).date()
    at = today if today in came else today - timedelta(days=1)
    in_a_row = 0
    while at in came:
        in_a_row, at = in_a_row + 1, at - timedelta(days=1)
    return in_a_row


def report(pattern: str | None, now: datetime | None = None) -> dict:
    now = now or datetime.now(UTC)
    return {
        "time_class": config.time_class(), "over_time": over_time(pattern), "games": games(),
        "beginnings": beginnings(), "lost_in": lost_in(), "puzzles": puzzles(), "lessons": lessons(now),
        "days_in_a_row": days_in_a_row(now),
    }  # fmt: skip

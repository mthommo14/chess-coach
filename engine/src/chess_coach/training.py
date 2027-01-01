"""Training sets built by rule, and puzzles played in text.

`build` answers "give me 10 puzzles on that" in one step: puzzles that went wrong and are due to come back, the player's
own positions with that mistake, then library puzzles on the themes that train it, near the player's level. A set goes
from easier to harder, and does not ask for the same idea twice in a row when it can help it.
"""

import contextlib
import re
import secrets
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, replace

import chess

from chess_coach import brilliant, brilliant_games, comeback, config, db, library, queries, state, validate
from chess_coach.classify import DRILLS, PATTERNS
from chess_coach.words import MOTIFS, numbered

MAX_SET = 50
RATING_BELOW, RATING_ABOVE = 50, 350  # Lichess puzzle ratings run higher than Chess.com rapid ratings
MIN_POPULARITY = 80
# The puzzle ratings to choose from at each step of `level.STEPS`. They meet, so that every puzzle belongs to one.
LEVELS = {"new": (400, 799), "beginner": (800, 1199), "club": (1200, 1699), "strong": (1700, 2199),
          "master": (2200, 3400)}  # fmt: skip
AGAIN = 5  # up to one puzzle in so many is one that went wrong and is due to come back
SPARE = 3  # library puzzles looked at for each one taken, to have ideas to choose from
SAME_IDEA = 3  # at most one library puzzle in so many has the same idea, when there are enough others
NEAR = 3  # how far ahead to look for a puzzle that is not like the last one
# Themes that say where a position comes from or what it asks for. The rest name a trick, and a safe-move puzzle carries
# the trick to avoid: "mate in 2" must not turn into a position where the player is about to be mated.
SITUATIONS = {"opening", "middlegame", "endgame", "defensiveMove", "quietMove", "equality", "advantage", "crushing"}


class TrainingError(ValueError):
    """A request that cannot be met, in words the player or the coach can read."""


@contextlib.contextmanager
def files_open() -> Iterator[None]:
    """Closing the last connection to a file takes DuckDB up to a second, and choosing puzzles asks its files again and
    again. While these are open, the others open and close at once."""
    with contextlib.ExitStack() as files:
        with contextlib.suppress(db.DatabaseMissingError):
            files.enter_context(db.connect())
        files.enter_context(library.brilliant_moves())
        files.enter_context(queries.library())
        yield


def rating_band(harder: int = 0) -> tuple[int, int]:
    """The library ratings to train at: a little under the player's rating to well over it; `harder` moves it in
    200s."""
    base = config.level().rating + 200 * harder
    return max(400, base - RATING_BELOW), max(700, base + RATING_ABOVE)


@dataclass(frozen=True)
class Wish:
    """What a set should be made of."""

    count: int = 10
    pattern: str | None = None  # a kind of mistake, one of PATTERNS
    themes: list[str] | None = None  # of Lichess, all of them in each puzzle
    mixed: bool = False  # only half of the puzzles have the themes, and nothing says which
    beside: list[str] | None = None  # the other half of a mixed set: no new puzzle in it has all of these
    opening: str | None = None
    source: str = "mix"  # or "mine" or "library"
    harder: int = 0  # steps of 200 rating points
    level: str | None = None  # one of LEVELS, in place of the player's own
    brilliant: str | None = None  # "any" or one of brilliant.KINDS: only puzzles whose answer is a brilliant move
    again: bool = False  # only puzzles that are due to come back
    seen_move: tuple[str, int] | None = None  # the (game, ply) the player has just looked at
    first: str | None = None  # the puzzle to begin with, because the player has its position in front of them
    ratings: tuple[int, int] | None = None  # the library ratings themselves, in place of `level` and `harder`

    def __post_init__(self) -> None:
        if not 1 <= self.count <= MAX_SET:
            raise TrainingError(f"A set has 1 to {MAX_SET} puzzles.")
        if self.pattern and self.pattern not in PATTERNS:
            raise TrainingError(f"There is no mistake pattern {self.pattern}. Use one of: {', '.join(PATTERNS)}.")
        if self.level and self.level not in LEVELS:
            raise TrainingError(f"There is no level {self.level}. Use one of: {', '.join(LEVELS)}.")
        if self.brilliant and self.brilliant not in ("any", *brilliant.KINDS):
            raise TrainingError(f"There is no brilliant move of the kind {self.brilliant}. Use any, or one of: "
                                f"{', '.join(brilliant.KINDS)}.")  # fmt: skip
        if self.brilliant and (self.pattern or self.themes or self.opening):
            raise TrainingError("Brilliant moves cannot be combined with a mistake, a theme or an opening.")
        if self.mixed and not self.themes:
            raise TrainingError("A mixed set needs the theme that half of it is about.")

    @property
    def band(self) -> tuple[int, int]:
        if self.ratings:
            return self.ratings
        if self.level is None:
            return rating_band(self.harder)
        low, high = LEVELS[self.level]
        return low + 200 * self.harder, high + 200 * self.harder


def pick(wish: Wish) -> list[dict]:
    """The puzzles for a set, in the order to play them."""
    attempts = state.attempts()
    if wish.first is None:
        return _fitting(wish, attempts)
    begins = _puzzles([wish.first])
    if not begins:
        raise TrainingError("That puzzle is not there any more.")
    try:
        others = [p for p in _fitting(replace(wish, first=None), attempts) if p["id"] != wish.first]
    except TrainingError:
        others = []
    return begins + others[: wish.count - 1]


def _fitting(wish: Wish, attempts: list[dict]) -> list[dict]:
    found = _mixed(wish, attempts) if wish.mixed else _chosen(wish, attempts, wish.count // AGAIN)
    return _in_order(found, wish)


def _mixed(wish: Wish, attempts: list[dict]) -> list[dict]:
    """At least half of the set has what was asked for and the rest has not, so that finding out what to look for is
    part of every puzzle. What is due to come back fits in whatever it is about."""
    plain, others = replace(wish, mixed=False), []
    with contextlib.suppress(TrainingError):
        apart = replace(plain, themes=None, beside=wish.themes, count=wish.count // 2)
        others = _chosen(apart, attempts, wish.count // AGAIN)
    asked = _chosen(replace(plain, count=wish.count - len(others)), attempts, 0)
    return list({p["id"]: p for p in asked + others[: len(asked)]}.values())


def _chosen(wish: Wish, attempts: list[dict], most_due: int) -> list[dict]:
    """A mix takes up to half from the player's games and the rest from the library, more of one when the other is
    short."""
    back = comeback.schedule(attempts)
    due = [p for p in _puzzles(comeback.due(back)) if _fits(p, wish)]
    if wish.again:
        if not due:
            raise TrainingError("No puzzle like that is due to come back yet.")
        return due[: wish.count]
    due = due[:most_due]
    room = wish.count - len(due)
    want = room if wish.source == "mine" else max(0, wish.count // 2 - sum(p["source"] == "mine" for p in due))
    own, aside = _own(wish, set(back)) if wish.source != "library" else ([], [])
    found = _from_library(wish, room - min(want, len(own))) if wish.source != "mine" else []
    if not (due or own or found):
        own = aside
    own = own[: max(want, room - len(found))]  # what the library cannot give comes from the player's games
    if not (due or own or found):
        raise TrainingError(_nothing_fits(wish))
    return due + own + found


def _nothing_fits(wish: Wish) -> str:
    if wish.source == "mine":
        none = "None of your own games has a puzzle like that yet."
        return f"{none} Choose Both or Library." if queries.library_ready() else none
    if not queries.library_ready():
        return "The puzzle library is not on this computer, and none of your own games has a puzzle like that yet."
    if wish.brilliant:
        return "There is no brilliant move like that left at this level. Try another kind or level."
    return "No puzzles match that. Try a wider theme."


# ---------- where the puzzles come from ----------


def _puzzles(ids: list[str]) -> list[dict]:
    """These puzzles in this order, without the ones that are gone."""
    found = queries.get_puzzles(ids) if ids else {}
    return [found[i] for i in ids if i in found and validate.is_valid(found[i])]


def _fits(p: dict, wish: Wish) -> bool:
    """Whether a puzzle that comes back belongs in this set."""
    return (
        wish.source in ("mix", "mine" if p["source"] == "mine" else "library")
        and (wish.level is None or p["rating"] is None or wish.band[0] <= p["rating"] <= wish.band[1])
        and (not wish.brilliant or (bool(p["brilliant"]) and wish.brilliant in ("any", p["brilliant"]["kind"])))
        and (not wish.themes or (_has(p, wish.themes) and not _asks_the_opposite(p, wish)))
        and (not wish.pattern or any(theme in p["themes"] for theme in PATTERNS[wish.pattern][2]))
        and not _loud(p, wish)
        and (not wish.opening or queries._norm(wish.opening) in queries._norm(p["opening"] or ""))
    )


def _has(p: dict, themes: list[str] | None) -> bool:
    return bool(themes) and set(themes) <= set(p["themes"])


def _asks_the_opposite(p: dict, wish: Wish) -> bool:
    return p["kind"] == "safe_move" and any(not _situation(theme) for theme in wish.themes or ())


def _situation(theme: str) -> bool:
    return theme in SITUATIONS or theme.endswith("Endgame")


def _loud(p: dict, wish: Wish) -> bool:
    """A set called "Better quiet moves" has no place for a position that a capture or a check solves. The kind of
    mistake is told by what the player did, and says nothing about what the answer is."""
    first = (p["solution"] or p["acceptable"])[0]["san"]
    return wish.pattern == "quiet_mistake" and any(mark in first for mark in "x+#")


def _own(wish: Wish, waiting: set[str]) -> tuple[list[dict], list[dict]]:
    """Puzzles from the player's games, one from each of the newest games before a second. Then the ones to fall
    back on: from the move they have just looked at, and those that wait to come back."""
    if wish.brilliant:
        solved = state.solved_ids()
        found = _puzzles([i for i in brilliant_games.puzzle_ids(wish.brilliant) if i not in solved])
    else:
        rows = queries.search_my_puzzles(themes=wish.themes, opening=wish.opening, pattern=wish.pattern, limit=100)
        found = [row["puzzle"] for row in rows if validate.is_valid(row["puzzle"])]
    just_seen = "mine:{}:{}:".format(*wish.seen_move) if wish.seen_move else None
    own, aside = [], []
    had = {(p["game"]["id"], p["game"]["move_no"]) for p in found if _has(p, wish.beside)}  # for the other half
    for p in found:
        mistake = (p["game"]["id"], p["game"]["move_no"])
        if mistake in had or _asks_the_opposite(p, wish) or _loud(p, wish):
            continue
        had.add(mistake)
        later = p["id"] in waiting or (just_seen and p["id"].startswith(just_seen))
        (aside if later else own).append(p)
    return _spread(own), _spread(aside)


def _spread(puzzles: list[dict]) -> list[dict]:
    """The same puzzles with one from each game first, then a second from each, and so on."""
    turn: Counter[str] = Counter()
    placed = []
    for p in puzzles:
        placed.append((turn[p["game"]["id"]], p))
        turn[p["game"]["id"]] += 1
    return [p for _, p in sorted(placed, key=lambda x: x[0])]


def _from_library(wish: Wish, need: int) -> list[dict]:
    low, high = wish.band
    if wish.brilliant:
        tried = [i.removeprefix("lichess:") for i in state.attempted_ids() if i.startswith("lichess:")]
        ids = library.some_brilliant(wish.brilliant, low, high, need, tried, secrets.token_hex(8))
        return _puzzles([f"lichess:{i}" for i in ids])
    # A pattern trains with any of its themes, in turn; themes the player named must all be present.
    groups = [wish.themes] if wish.themes else [[t] for t in PATTERNS[wish.pattern][2]] if wish.pattern else [None]
    out: list[dict] = []
    for i, group in enumerate(groups):
        share = -(-(need - len(out)) // (len(groups) - i))
        found, _ = queries.search_library(
            themes=group,
            opening=wish.opening,
            rating_min=low,
            rating_max=high,
            min_popularity=MIN_POPULARITY,
            limit=min(100, SPARE * share + len(out)),
        )
        have = {p["id"] for p in out}
        fit = [p for p in found if p["id"] not in have and not _has(p, wish.beside) and not _loud(p, wish)]
        fit = [p for p in fit if validate.is_valid(p)]
        out += _varied(fit, share, wish)
    return out


def _varied(puzzles: list[dict], count: int, wish: Wish) -> list[dict]:
    """`count` of the puzzles, with no idea in more than its share of them unless there are too few others."""
    most, times = -(-count // SAME_IDEA), Counter()
    first, rest = [], []
    for p in puzzles:
        idea = _idea(p, wish)
        times[idea] += 1
        (first if idea is None or times[idea] <= most else rest).append(p)
    return (first + rest)[:count]


# ---------- the order to play them in ----------


def _idea(p: dict, wish: Wish) -> str | None:
    """What a puzzle turns on, apart from what every puzzle of the set was asked to have."""
    if wish.brilliant:
        return p["brilliant"]["kind"] if p["brilliant"] else None
    asked = wish.themes or ()
    if wish.mixed and _has(p, wish.themes):
        return wish.themes[0]
    if any(theme.startswith("mate") for theme in p["themes"]) and not any(theme.startswith("mate") for theme in asked):
        return "mate"
    return next((theme for theme in p["themes"] if theme in MOTIFS and theme not in asked), None)


def _hardness(p: dict) -> int:
    """How hard a puzzle from the player's own games looks: they have no rating. In rating points, from what the length
    and the first move of the answer add to a library puzzle (engine/README.md, "Training sets")."""
    first = (p["solution"] or p["acceptable"])[0]["san"]
    if first.endswith("#"):
        return -100
    return 240 * (len(p["solution"]) // 2) + (0 if first.endswith("+") else 230 if "x" in first else 350)


def _rating(p: dict, wish: Wish) -> int:
    """In a set of brilliant moves, how hard the first move is to see counts beside how hard the whole puzzle is."""
    return p["rating"] + (2 * p["brilliant"]["score"] if wish.brilliant and p["brilliant"] else 0)


def _in_order(puzzles: list[dict], wish: Wish) -> list[dict]:
    """From easier to harder, the player's own spread evenly among the others, and not two alike in a row when one of
    the next few is different."""
    own = sorted((p for p in puzzles if p["source"] == "mine"), key=_hardness)
    rated = sorted((p for p in puzzles if p["source"] != "mine"), key=lambda p: (_rating(p, wish), p["id"]))
    placed = [((i + 0.5) / len(group), p) for group in (own, rated) for i, p in enumerate(group)]
    left = [p for _, p in sorted(placed, key=lambda x: x[0])]
    out: list[dict] = []
    while left:
        other = (i for i, p in enumerate(left[:NEAR]) if not out or not alike(out[-1], p, wish))
        out.append(left.pop(next(other, 0)))
    return out


def alike(a: dict, b: dict, wish: Wish) -> bool:
    if a["game"] and b["game"] and a["game"]["id"] == b["game"]["id"]:
        return True
    idea = _idea(a, wish)
    return idea is not None and idea == _idea(b, wish)


# ---------- sets ----------


def free_title(title: str) -> str:
    """`title`, numbered when there is already a set of that name, so that two can be told apart."""
    taken = {s["title"] for s in state.list_sets()}
    n, name = 1, title[:80]
    while name in taken:
        n += 1
        name = f"{title[:74]} ({n})"
    return name


def theme_name(theme: str) -> str:
    """A Lichess theme as words: 'rookEndgame' is 'Rook endgame', 'mateIn2' is 'Mate in 2'. Longer mates than five have
    no theme of their own, and are in 'mateIn5'."""
    text = re.sub(r"(?<=[a-z])(?=[A-Z0-9])", " ", theme).lower() + (" or more" if theme == "mateIn5" else "")
    return text[:1].upper() + text[1:]


@files_open()
def build(
    count: int = 10, *, title: str | None = None, session_id: str | None = None, go_on: bool = False, **wish
) -> dict:
    """Pick and store a set, with the fields of `Wish`. Returns its summary with how many puzzles came from where.

    With `go_on` it is the one from the last time instead, when that has puzzles left."""
    asked = Wish(count, **wish)
    name = title or _subject(asked)
    if go_on and (left := _unfinished(name, asked)):
        return left
    puzzles = pick(asked)
    mine = sum(p["source"] == "mine" for p in puzzles)
    rated = [p["rating"] for p in puzzles if p["rating"]]
    rationale = _where_from(mine, len(puzzles) - mine, rated)
    if asked.mixed and not all(_has(p, asked.themes) for p in puzzles):
        rationale += " About half of them turn on the same idea. Which ones is for you to find out."
    back = comeback.schedule(state.attempts())
    if not asked.again and (again := sum(p["id"] in back for p in puzzles)):
        rationale += f" {again} of them went wrong before and {'comes' if again == 1 else 'come'} back."
    waiting = _untouched(name, puzzles) if asked.first else None
    summary = waiting or state.create_set(free_title(name), rationale, puzzles, session_id)
    return summary | {"from_your_games": mine, "asked_for": count}


def _unfinished(name: str, asked: Wish) -> dict | None:
    """The newest set of that name, when it is not longer than the one asked for and has puzzles left. A step can have
    two mixed ones of its name, each on an idea of its own, and then it is the newest on this idea."""
    for newest in state.list_sets():
        if newest["title"].split(" (")[0] != name or newest["endless"]:
            continue
        puzzles = state.get_set_items(newest["id"])
        if asked.mixed and 2 * sum(_has(p, asked.themes) for p in puzzles) < len(puzzles):
            continue
        mine = sum(p["source"] == "mine" for p in puzzles)
        fits = newest["count"] <= asked.count and (asked.source != "mine" or mine == newest["count"])
        if not fits or newest["attempted"] >= newest["count"]:
            return None
        return newest | {"from_your_games": mine, "asked_for": asked.count}
    return None


def _untouched(name: str, puzzles: list[dict]) -> dict | None:
    """The set from the last time the same thing was asked for, when none of its puzzles has been done."""
    return next(
        (s for s in state.list_sets() if s["attempted"] == 0 and s["title"].split(" (")[0] == name
         and (s["count"], s["first_fen"]) == (len(puzzles), puzzles[0]["fen"])),
        None,
    )  # fmt: skip


def _every(count: int) -> str:
    return "Both" if count == 2 else f"All {count}"


def _where_from(mine: int, others: int, rated: list[int]) -> str:
    """'3 are from your own games. The other 7 are from Lichess, rated 1119 to 1401.'"""
    between = f", rated {min(rated)} to {max(rated)}" if len(rated) > 1 else f", rated {rated[0]}" if rated else ""
    if not others:
        return "It is from your own games." if mine == 1 else f"{_every(mine)} are from your own games."
    if not mine and others == 1:
        return f"It is from a real game on Lichess{between}."
    if not mine:
        return f"{_every(others)} are from real games on Lichess{between}."
    own = f"{'One is' if mine == 1 else f'{mine} are'} from your own games."
    return f"{own} The other {'one is' if others == 1 else f'{others} are'} from Lichess{between}."


def _subject(wish: Wish) -> str:
    if wish.again:
        return "Puzzles that come back"
    if wish.brilliant:
        return "Brilliant moves" if wish.brilliant == "any" else brilliant.KINDS[wish.brilliant][0]
    named = "" if wish.mixed else ", ".join(theme_name(theme) for theme in wish.themes or ())
    subject = DRILLS[wish.pattern] if wish.pattern else wish.opening or named or "Mixed puzzles"
    return f"{subject[0].upper()}{subject[1:]}"


def start_of(puzzle: dict) -> dict:
    """A puzzle as it stands before it is solved, with the move that led to it and nothing of its answer."""
    lead = puzzle["lead_in"]
    return {
        "puzzle_id": puzzle["id"], "fen": puzzle["fen"], "orientation": puzzle["orientation"],
        "rating": puzzle["rating"], "last_move": lead["uci"] if lead else None,
    }  # fmt: skip


def coming_back() -> dict:
    """How many puzzles are due to come back, the one to begin with, and when the next one after those is."""
    back = comeback.schedule(state.attempts())
    due = _puzzles(comeback.due(back))
    return {"due": len(due), "first": start_of(due[0]) if due else None,
            "next_at": queries.iso(comeback.next_after(back)), "after_days": comeback.WAITS[0]}  # fmt: skip


def own_brilliant(attempts: list[dict]) -> dict:
    """The brilliant moves the player missed that are puzzles still to be solved: how many a set of them has now, and
    the one it begins with. `attempts` is `state.attempts()`."""
    try:
        puzzles = _fitting(Wish(brilliant="any", source="mine"), attempts)
    except TrainingError:
        return {"count": 0, "first": None}
    return {"count": len(puzzles), "first": start_of(puzzles[0])}


def find_set(title: str | None) -> dict | None:
    """The player's set of that name, else the newest whose name has all its words; the newest set without a title."""
    sets = state.list_sets()
    if not title:
        return sets[0] if sets else None
    asked = title.casefold().strip(' "')
    words = asked.split()
    return next((s for s in sets if s["title"].casefold() == asked), None) or next(
        (s for s in sets if words and all(w in s["title"].casefold() for w in words)), None
    )


def from_game(puzzle_ids: list[str], whole: bool) -> dict:
    """The set of the puzzles made from one move, or from a whole game: the same one each time it is asked for."""
    puzzles = list(queries.get_puzzles(puzzle_ids).values())
    if not puzzles:
        raise TrainingError("There is no puzzle for that game or move.")
    first = puzzles[0]["game"]
    subject = "Your game" if whole else f"Move {first['move_no']}"
    title = f"{subject} against {first['opponent']}"[:80]
    for old in state.list_sets():
        if old["title"] == title and {p["id"] for p in state.get_set_items(old["id"])} == set(puzzle_ids):
            return old
    reason = "Your own mistakes from this game." if whole else "From the move you were looking at in your own game."
    return state.create_set(title, reason, puzzles)


# ---------- playing a set in text ----------


def text_board(fen: str, orientation: str) -> str:
    """The position as eight ranks of letters with coordinates: capitals are White, dots are empty squares."""
    board = chess.Board(fen)
    ranks, files = (range(7, -1, -1), range(8)) if orientation == "white" else (range(8), range(7, -1, -1))
    lines = []
    for r in ranks:
        cells = [(p.symbol() if (p := board.piece_at(chess.square(f, r))) else ".") for f in files]
        lines.append(f"{r + 1}  {' '.join(cells)}")
    lines.append(f"   {' '.join(chess.FILE_NAMES[f] for f in files)}")
    return "\n".join(lines)


def _find(set_id: str, puzzle_id: str | None = None) -> tuple[dict, list[dict]]:
    found = queries.puzzle_set(set_id)
    if found is None:
        raise TrainingError(f"There is no puzzle set {set_id}.")
    if puzzle_id and puzzle_id not in {p["id"] for p in found["puzzles"]}:
        raise TrainingError(f"Puzzle {puzzle_id} is not in that set.")
    return found, found["puzzles"]


def _question(p: dict, number: int, count: int) -> dict:
    """A puzzle without its answer, so it cannot be given away by accident."""
    side = "White" if p["orientation"] == "white" else "Black"
    ask = "Find the best move." if p["kind"] == "tactic" else "Find a move that keeps the position."
    return {
        "puzzle_id": p["id"], "number": number, "of": count, "ask": f"{side} to move. {ask}", "fen": p["fen"],
        "board": text_board(p["fen"], p["orientation"]),
        "their_last_move": numbered(p["fen_before_lead_in"], [p["lead_in"]["uci"]]) if p["lead_in"] else None,
        "from": f"your game against {p['game']['opponent']}, move {p['game']['move_no']}" if p["game"]
                else f"Lichess, rated {p['rating']}",
    }  # fmt: skip


def next_puzzle(set_id: str) -> dict:
    """The first puzzle of the set not attempted yet, or the finished set's score."""
    found, puzzles = _find(set_id)
    done = {a["puzzle_id"] for a in state.attempts() if a["set_id"] == set_id}
    for n, p in enumerate(puzzles, 1):
        if p["id"] not in done:
            return {"title": found["title"], "puzzle": _question(p, n, len(puzzles))}
    return {"title": found["title"], "puzzle": None, "finished": True, "count": found["count"],
            "solved_first_try": found["solved_first_try"]}  # fmt: skip


def _finish(set_id: str, p: dict, result: str) -> dict:
    mistakes = state.puzzle_mistakes(set_id, p["id"])
    first_try = result == "solved" and mistakes == 0
    write_id = f"text:{set_id}:{p['id']}"  # a puzzle is finished once in text, even when two answers arrive together
    state.record_attempt(p["id"], result, first_try, mistakes, 0, 0, set_id, write_id)
    solution = numbered(p["fen"], [m["uci"] for m in p["solution"]]) if p["solution"] else None
    accepted = [m["san"] for m in p["acceptable"]] or None
    return {"finished": True, "result": result, "first_try": first_try, "solution": solution,
            "accepted_moves": accepted, "explanation": p["explanation"]}  # fmt: skip


def answer(set_id: str, puzzle_id: str, moves: list[str]) -> dict:
    """Grade the player's moves so far in one puzzle (only theirs, from the first), the way the app does.

    A right but unfinished answer returns the opponent's reply and the new position. A wrong move is counted and can
    be tried again. A finished puzzle is recorded as an attempt.
    """
    from chess_coach.coach.board import parse_move

    _, puzzles = _find(set_id, puzzle_id)
    p = next(x for x in puzzles if x["id"] == puzzle_id)
    if any(a["set_id"] == set_id and a["puzzle_id"] == puzzle_id for a in state.attempts()):
        raise TrainingError("That puzzle is already finished. Take the next one.")
    if not moves:
        raise TrainingError("Give the player's move.")
    board = chess.Board(p["fen"])
    replies = []
    for i, text in enumerate(moves):
        try:
            move = parse_move(board, text)
        except ValueError as err:
            raise TrainingError(f"{text} is not a legal move here.") from err
        san = board.san(move)
        after = board.copy(stack=False)
        after.push(move)
        if p["kind"] == "safe_move":
            right = move.uci() in {m["uci"] for m in p["acceptable"]}
        else:
            right = move.uci() == p["solution"][2 * i]["uci"] or after.is_checkmate()
        if not right:
            state.add_puzzle_mistake(set_id, puzzle_id)
            return {"correct": False, "move": san, "finished": False, "fen": board.fen(),
                    "note": "Not the move. The player can try again, or ask to see the solution."}  # fmt: skip
        board = after
        if p["kind"] == "safe_move" or after.is_checkmate() or 2 * i + 1 >= len(p["solution"]):
            return {"correct": True, "move": san} | _finish(set_id, p, "solved")
        reply = chess.Move.from_uci(p["solution"][2 * i + 1]["uci"])
        replies.append(board.san(reply))
        board.push(reply)
    return {"correct": True, "finished": False, "opponent_replies": replies[-1], "fen": board.fen(),
            "board": text_board(board.fen(), p["orientation"]),
            "note": "Right so far. The player moves again."}  # fmt: skip


def give_up(set_id: str, puzzle_id: str) -> dict:
    """Show the solution and record the puzzle as failed."""
    _, puzzles = _find(set_id, puzzle_id)
    if any(a["set_id"] == set_id and a["puzzle_id"] == puzzle_id for a in state.attempts()):
        raise TrainingError("That puzzle is already finished. Take the next one.")
    return _finish(set_id, next(x for x in puzzles if x["id"] == puzzle_id), "failed")

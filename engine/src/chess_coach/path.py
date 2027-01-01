"""What to learn next: the steps for each level, where the player stands in each, and the one to do now.

The steps are in `path.json`. A step teaches something (`teach`, `notes`) and asks for it, and only what the player did
without help counts: `boards` that ask again another day, `puzzles` on a theme, games against Stockfish (`play`),
openings played through, or puzzles from their own games (`own`, `thrown`). Nothing about it is stored but a skipped
step: everything else is worked out at each request from the attempts, lessons and games there are.

From `beginner` up the steps that cost the player most in their own games come first (`shows`: the patterns of
`classify.py` and the themes of the mistakes that belong to a step). In that order each mistake belongs to one step, so
that none counts twice. What a step says of the games counts every mistake that has what its words name.
"""

import contextlib
import json
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from functools import cached_property, lru_cache
from math import sqrt
from pathlib import Path

import chess

from chess_coach import config, db, knowledge, openings, pictures, queries, review, state, strength, training
from chess_coach.classify import MIN_GAMES

TABLE = Path(__file__).with_name("path.json")
SKIP = "path_skip:"  # with the id of the step, a key of the player's settings
OF = 10  # the first tries a rule looks back over
DAYS = 2  # and the days they have to be spread over
A_DAY = 8  # as many of one kind are enough for a day
TRIES_A_DAY = 3  # at one game that has to be won
OPENING_PLIES = 20  # ten moves each
RECENT = 60  # analysed games that decide what costs the player most
A_FEW = 3  # games with a mistake before it moves a step forward, and puzzles before a step has begun
AWAY = 14  # days without practice after which something they knew comes first
MOST_THROWN = 1000
CHANCE = 1.96  # standard errors: more than chance would do nineteen times in twenty


PIECES = ("pawn", "rook", "bishop-queen", "knight", "king-check")  # the steps on how a piece moves


class UnknownStepError(LookupError):
    """No step has that id."""

    def __init__(self, step_id: str):
        super().__init__(f"There is no step {step_id}.")


@lru_cache(maxsize=1)
def table() -> dict[str, dict]:
    """The path of each level, from the first to the last."""
    return json.loads(TABLE.read_text(encoding="utf-8"))


def step(step_id: str) -> dict:
    found = next((s for path in table().values() for s in path["steps"] if s["id"] == step_id), None)
    if found is None:
        raise UnknownStepError(step_id)
    return found


def skip(step_id: str, skipped: bool) -> None:
    state.set_setting(SKIP + step(step_id)["id"], "1" if skipped else None)


# ---------- what the player has done ----------


@dataclass(frozen=True)
class Try:
    """The first attempt at a puzzle, when it was right or wrong: a good move that is not the answer is neither."""

    on: date
    right: bool
    themes: frozenset[str]
    rating: int | None
    mine: bool


class Record:
    """Everything stored that says where the player stands, read once for each request."""

    def __init__(self, now: datetime):
        self.zone, self.today = config.time_zone(), now.astimezone(config.time_zone()).date()

    def day(self, text: str) -> date:
        return datetime.fromisoformat(text).astimezone(self.zone).date()

    @cached_property
    def tries(self) -> list[Try]:
        first: dict[str, dict] = {}
        for attempt in state.attempts():
            if attempt["result"] != "skipped":
                first.setdefault(attempt["puzzle_id"], attempt)
        known = queries.puzzles_of(list(first.values()))
        return [
            Try(self.day(a["created_at"]), bool(a["first_try"]), frozenset(p["themes"]), p["rating"],
                p["source"] == "mine")
            for a in first.values() if a["result"] != "good" and (p := known.get(a["puzzle_id"]))
        ]  # fmt: skip

    @cached_property
    def lessons(self) -> list[dict]:
        """The lessons on the board that were gone through to the end."""
        return [
            {"note": (made := w["plan"])["note"], "step": made.get("step"),
             "opening": (made["opening"] or {}).get("name"), "asked": len(made["parts"]),
             "on": self.day(done["at"]), "how": done["how"], "slips": done["slips"]}
            for w in reversed(state.list_walks()) if (done := w["place"].get("finished"))
        ]  # fmt: skip

    @cached_property
    def games(self) -> list[dict]:
        """The games against Stockfish, the oldest first."""
        return [g | {"on": self.day(g["updated_at"]), "from": _place(g["start_fen"])} for g in state.list_simulations()]

    @cached_property
    def skipped(self) -> set[str]:
        return {key.removeprefix(SKIP) for key in state.settings(SKIP)}

    @cached_property
    def last_practice(self) -> date | None:
        """Not what they asked the coach: "what should I do next?" is no practice."""
        days = [t.on for t in self.tries] + [x["on"] for x in (*self.lessons, *self.games)]
        return max(days, default=None)

    @cached_property
    def own_puzzles(self) -> int:
        with contextlib.suppress(db.DatabaseMissingError), db.connect() as con:
            return con.execute("SELECT count(*) FROM puzzles").fetchone()[0]
        return 0

    @cached_property
    def thrown(self) -> list[dict]:
        """The games they were winning and did not win, the biggest drop first."""
        with contextlib.suppress(db.DatabaseMissingError):
            return review.thrown_away(MOST_THROWN)
        return []

    @cached_property
    def winning_not_won(self) -> int:
        """All of them, also those that no single move gave away (`thrown` holds the others)."""
        with contextlib.suppress(db.DatabaseMissingError):
            return review.winning_not_won()
        return 0

    @cached_property
    def level_to_play(self) -> int:
        return strength.player()["level"]

    @cached_property
    def analysed(self) -> list[tuple[str, date]]:
        """The analysed games of the kind they play, the newest first."""
        with contextlib.suppress(db.DatabaseMissingError), db.connect() as con:
            rows = con.execute(
                "SELECT game_id, end_time FROM game_reports WHERE time_class = ? ORDER BY end_time DESC, game_id DESC",
                [config.time_class()],
            ).fetchall()
            return [(game_id, end.astimezone(self.zone).date()) for game_id, end in rows]
        return []

    @cached_property
    def mistakes(self) -> list[dict]:
        """The mistakes of those games, the newest game first."""
        if not self.analysed:
            return []
        with db.connect() as con:
            return db.fetch_dicts(con.execute(
                "SELECT m.game_id, m.pattern, e.loss, e.missed_themes, e.allowed_themes, e.fen_before, e.uci, "
                "e.my_color FROM mistakes m JOIN events e USING (event_id) "
                "JOIN game_reports r ON r.game_id = m.game_id "
                "WHERE r.time_class = ? ORDER BY r.end_time DESC, m.game_id DESC, e.loss DESC, e.ply",
                [config.time_class()],
            ))  # fmt: skip


def _place(fen: str) -> str:
    """A position without its counts of moves."""
    return " ".join(fen.split()[:4])


# ---------- one thing a step asks for ----------


@dataclass(frozen=True)
class Task:
    """Something to start from a step, and how far the player has come with it."""

    kind: str  # walk | puzzles | play | ask
    label: str
    start: dict
    begun: bool = False
    known: bool = False  # or done, for a lesson that only shows
    shaky: bool = False
    rests: bool = False  # enough of it for today
    says: str | None = None
    last: date | None = None  # when it was done last
    counts: bool = True  # False for a lesson that only shows

    def as_dict(self) -> dict:
        return {"kind": self.kind, "label": self.label, "done": self.known, "start": self.start}


def _lesson(note_id: str, record: Record) -> Task:
    done = [x["on"] for x in record.lessons if x["note"] == note_id and x["step"] is None]
    title = knowledge.notes()[note_id].title
    return Task("walk", f"The lesson: {title}", {"note": note_id, "how": "together"}, begun=bool(done),
                known=bool(done), last=max(done, default=None), counts=False)  # fmt: skip


def _boards(one: dict, record: Record) -> Task:
    """A few positions without help. Right after the lesson they would only show that it was heard."""
    taught = [x["on"] for x in record.lessons if x["note"] in one["teach"] and x["step"] is None]
    after = min(taught, default=None)
    runs = [x for x in record.lessons if x["step"] == one["id"]]
    asked, need = len(one["boards"]), one["right"]
    fair = [x["asked"] - x["slips"] >= need for x in runs if after is None or x["on"] > after]
    known = any(fair)
    if runs and not known:
        says = f"{runs[-1]['asked'] - runs[-1]['slips']} of {asked} boards right at the first try. It takes {need}."
    else:
        finished = set(one["teach"]) <= {x["note"] for x in record.lessons}
        says = (
            "The lesson is done. Do its boards without help on another day."
            if taught and finished and not known
            else None
        )
    return Task("walk", f"{_count(asked, 'board')} without help", {"step": one["id"], "how": "you_play"},
                begun=bool(runs), known=known, shaky=known and not fair[-1],
                rests=record.today in {*taught, *(x["on"] for x in runs)}, says=says,
                last=max((x["on"] for x in runs), default=None))  # fmt: skip


def _known(tries: list[Try], need: int) -> tuple[bool, bool]:
    """Whether the player has shown it, and whether it has slipped since: two wrong in a row, until two are right."""
    known = shaky = False
    for i in range(len(tries)):
        last = tries[max(0, i + 1 - OF) : i + 1]
        if not known:
            known = len(last) == OF and sum(t.right for t in last) >= need and len({t.on for t in last}) >= DAYS
        elif tries[i].right == tries[i - 1].right:
            shaky = not tries[i].right
    return known, shaky


def _from_tries(tries: list[Try], need: int, count: int, record: Record, kind_of: dict, which: str = "") -> Task:
    known, shaky = _known(tries, need)
    last, says = tries[-OF:], None
    right = sum(t.right for t in last)
    if shaky:
        says = f"The last ones{which} went wrong. Two right in a row and it is yours again."
    elif known:
        pass
    elif len(last) == OF and right >= need:
        says = f"{right} of your last {OF}{which} right at the first try. Do it again on another day and you know it."
    elif len(last) == OF:
        says = f"{right} of your last {OF}{which} right at the first try. It takes {need}, on two different days."
    elif last:
        says = f"{right} of {len(last)}{which} right at the first try. It takes {need} of {OF}, on two different days."
    today = sum(t.on == record.today for t in tries)
    return Task("puzzles", begun=len(tries) >= A_FEW, known=known, shaky=shaky, rests=today >= min(count, A_DAY),
                says=says, last=tries[-1].on if tries else None, **kind_of)  # fmt: skip


def _there(data: dict, level: str) -> list[dict]:
    """The puzzles of a step that the library goes down to: that of a hosted copy begins a little under its players.
    Those of the player's own level can come from their games too. A step of only easier ones has them at that level."""
    puzzles, lowest = data.get("puzzles", []), queries.library_from()
    there = [one for one in puzzles if one["level"] == level or training.LEVELS[one["level"]][1] >= lowest]
    return there or [one | {"level": level} for one in puzzles]


def _puzzles(one: dict, level: str, record: Record, step: str, more: bool = False) -> Task:
    """Puzzles on a theme. The player's own mistakes count and are mixed in where the puzzles are of their level.

    Only half of a set is on the theme, and neither the button nor the set names it, because finding out what to look
    for is the work. The set then goes by the name of the `step`. `more` says that it is not the first one there. A set
    is all on its theme for who is new to chess or for easier puzzles, where the idea itself is what they learn, and in
    an ending, which is there to be seen."""
    theme, low, high = one["theme"], *training.LEVELS[one["level"]]
    own = one["level"] == level and theme is not None
    mixed = own and level != "new" and not theme.endswith("Endgame")
    tries = [
        t for t in record.tries
        if (theme is None or theme in t.themes)
        and (own if t.mine or t.rating is None else low <= t.rating and (t.rating <= high or t.right))
    ]  # fmt: skip
    easier = "" if one["level"] == level else "easier "
    start = {"count": one["count"], "theme": theme, "level": one["level"], "source": "mix" if own else "library",
             "go_on": True}  # fmt: skip
    named = f": {training.theme_name(theme)}" if theme else " without a theme"
    kind_of = {"label": f"{one['count']} {easier}puzzles{named}", "start": start}
    if mixed:
        kind_of = {"label": f"{one['count']} {'more ' if more else ''}mixed puzzles",
                   "start": start | {"title": step, "mixed": True}}  # fmt: skip
    count, which = (one["count"] // 2, " on this idea") if mixed else (one["count"], "")  # so many of a set count
    return _from_tries(tries, one.get("right", OF), count, record, kind_of, which)


def _own(one: dict, record: Record) -> Task:
    tries = [t for t in record.tries if t.mine]
    count = one["count"]
    kind_of = {
        "label": f"{count} puzzles from your own games",
        "start": {"count": count, "source": "mine", "go_on": True},
    }
    return _from_tries(tries, one.get("right", OF), count, record, kind_of)


def _won(game: dict) -> bool:
    return game["result"] == ("1-0" if game["color"] == "white" else "0-1")


def _counts(game: dict, goal: str | None, until: str | None) -> bool:
    """Whether a game was what the step asked for."""
    if goal == "win":
        return _won(game)
    if goal == "draw":
        return _won(game) or game["result"] == "1/2-1/2"
    if until == "queen" and any(len(uci) == 5 for uci in game["moves"]):
        return True
    return game["result"] is not None or (until == "move_10" and len(game["moves"]) >= OPENING_PLIES)


def _game(title: str, fen: str, color: str, level: int, goal: str | None) -> dict:
    return {"title": title, "fen": fen, "color": color, "level": level, "goal": goal}


def _play(one: dict, record: Record) -> Task:
    """A game against Stockfish from one position. From the start of a game either colour will do."""
    start, times, goal = _place(one["fen"]), one["times"], one["goal"]
    any_color = one["fen"] == chess.STARTING_FEN
    games = [
        g for g in record.games
        if g["from"] == start and g["level"] >= (one["level"] or 1) and (any_color or g["color"] == one["color"])
    ]  # fmt: skip
    done = [g for g in games if _counts(g, goal, one.get("until"))]
    known, verb = len(done) >= times, {"win": "won", "draw": "held"}.get(goal or "", "played to the end")
    says = _so_far(verb, len(done), times) if games and not known else None
    today = sum(g["on"] == record.today for g in games)
    against = one["level"] or record.level_to_play
    aim = "queen" if one.get("until") == "queen" else goal  # the app ends that game there
    return Task("play", one["title"], _game(one["title"], one["fen"], one["color"], against, aim), begun=bool(games),
                known=known, says=says, last=max((g["on"] for g in games), default=None),
                rests=any(g["on"] == record.today for g in done) or today >= TRIES_A_DAY)  # fmt: skip


def _thrown(times: int, record: Record) -> list[Task]:
    """The next of the games they let go that they have not won yet, from the move before it went wrong."""
    won = {g["from"] for g in record.games if _won(g)}
    places = {_place(t["fen_before"]) for t in record.thrown}
    done, left = len(won & places), [t for t in record.thrown if _place(t["fen_before"]) not in won]
    tried = [g["on"] for g in record.games if g["from"] in places]
    if len(record.thrown) < times or not (left or done):
        return []
    next_one = (left or record.thrown)[0]
    title = f"Win it this time: against {next_one['opp_username']}"
    color = "white" if chess.Board(next_one["fen_before"]).turn else "black"
    known = done >= times
    return [Task(
        "play", title, _game(title, next_one["fen_before"], color, record.level_to_play, "win"), begun=bool(tried),
        known=known, says=_so_far("won", done, times) if tried and not known else None,
        rests=tried.count(record.today) >= TRIES_A_DAY, last=max(tried, default=None),
    )]  # fmt: skip


def _openings(one: dict, record: Record) -> list[Task]:
    """Openings played through from memory. Where any will do, one the player chose themselves counts as well."""
    clean: dict[str, set[date]] = defaultdict(set)
    seen: dict[str, date] = {}
    for x in record.lessons:
        if x["opening"]:
            seen[x["opening"]] = x["on"]
            if x["how"] == "you_play" and not x["slips"]:
                clean[x["opening"]].add(x["on"])
    any_will_do = one["which"] == "any"
    best = max(clean, key=lambda name: len(clean[name]), default=None) if any_will_do else None
    names = ([best] if best and best not in one["names"] else []) + one["names"]
    out = []
    for name in sorted(names, key=lambda n: -len(clean[n])) if any_will_do else names:
        days, known = len(clean[name]), len(clean[name]) >= one["days"]
        says = f"{name}: without a mistake on {_count(days, 'day')}. It takes {one['days']}." if name in seen else None
        how = "you_play" if name in seen else "together"
        out.append(Task("walk", f"{'Play' if name in seen else 'The lesson'}: {name}", {"opening": name, "how": how},
                        begun=name in seen, known=known, says=None if known else says, last=seen.get(name),
                        rests=seen.get(name) == record.today))  # fmt: skip
    return out


def _so_far(verb: str, done: int, times: int) -> str:
    often = {0: f"Not {verb} yet", 1: f"{verb} once", 2: f"{verb} twice"}.get(done, f"{verb} {done} times")
    return f"{often[0].upper()}{often[1:]}." + (f" It takes {times}." if times > 1 else "")


def _count(n: int, what: str) -> str:
    return f"{n} {what}{'' if n == 1 else 's'}"


# ---------- a step ----------


@dataclass
class Step:
    """A step with where the player stands in it."""

    data: dict
    tasks: list[Task]
    any_will_do: bool
    hits: list[dict] = field(default_factory=list)  # the player's mistakes that belong to it, the newest first
    named: list[dict] = field(default_factory=list)  # all that have what its words name, also those of another step
    back: str | None = None  # what says that the mistake is back in their games

    @property
    def id(self) -> str:
        return self.data["id"]

    @property
    def asked(self) -> list[Task]:
        return [t for t in self.tasks if t.counts]

    @property
    def shaky(self) -> list[Task]:
        return [t for t in self.asked if t.shaky]

    @property
    def last(self) -> date | None:
        return max((t.last for t in self.asked if t.last), default=None)

    @property
    def state(self) -> str:
        """The boards of a board game or an opening do not go shaky: only what can be seen to go wrong does."""
        done = [t.known for t in self.asked]
        if done and (any(done) if self.any_will_do else all(done)):
            return "shaky" if self.shaky or self.back else "known"
        return "going" if any(t.begun for t in self.tasks) else "open"

    @property
    def next(self) -> int | None:
        """The place in `tasks` of the one to offer. None when what is left is for another day."""
        if self.state == "shaky":
            slipped = self.shaky or [t for t in self.asked if t.kind == "puzzles"] or self.asked
            return next((self.tasks.index(t) for t in slipped if not t.rests), None)
        if self.state == "known":
            return None
        shown = any(t.begun for t in self.asked)  # who has begun with what it asks for needs no lesson before it
        left = (i for i, t in enumerate(self.tasks) if not t.known and (t.counts or not shown) and not t.rests)
        return next(left, None)


def _tasks(data: dict, level: str, record: Record) -> list[Task]:
    """What a step opens, in order: to be shown it, to find it without help, and to use it."""
    out = [_lesson(note, record) for note in data["teach"]]
    if "boards" in data:
        out.append(_boards(data, record))
    if "openings" in data:
        out += _openings(data["openings"], record)
    out += [_puzzles(one, level, record, data["title"], i > 0) for i, one in enumerate(_there(data, level))]
    if "own" in data and record.own_puzzles >= data["own"]["count"]:
        out.append(_own(data["own"], record))
    out += [_play(one, record) for one in data.get("play", ())]
    if "thrown" in data:
        out += _thrown(data["thrown"], record)
    if "ask" in data:
        out.append(Task("ask", data["title"], {"message": data["ask"]}))
    return out


def _steps(level: str, record: Record) -> list[Step]:
    """The path of a level for this player. A step that needs games they do not have is not in it."""
    found = []
    for data in table()[level]["steps"]:
        any_will_do = data.get("openings", {}).get("which") == "any"
        one = Step(data, _tasks(data, level, record), any_will_do)
        if one.asked:
            found.append(one)
    if level == "new":  # their games say nothing yet that the first steps do not teach
        return found
    _hand_out(found, record.mistakes)
    for one in found:
        one.back = _is_back(one, record)
    if len(record.analysed) >= MIN_GAMES:
        found.sort(key=lambda one: -_cost(one, record))
    return found


# ---------- the player's own games ----------


def _hand_out(steps: list[Step], mistakes: list[dict]) -> None:
    """Each mistake to one step: the one about its theme, or else the one about its pattern. Every step that names it
    takes note of it too, for what is said of the games."""
    shows = [(one, one.data["shows"]) for one in steps if "shows" in one.data]
    for m in mistakes:
        themes = {*(m["missed_themes"] or ()), *(m["allowed_themes"] or ())}
        by_theme = [one for one, s in shows if themes.intersection(s["themes"])]
        by_pattern = [one for one, s in shows if m["pattern"] in s["patterns"]]
        if fits := by_theme or by_pattern:
            fits[0].hits.append(m)
        for one in {id(one): one for one in by_theme + by_pattern}.values():
            one.named.append(m)


def _games_with(mistakes: list[dict], games: list[tuple[str, date]]) -> int:
    return len({m["game_id"] for m in mistakes} & {game_id for game_id, _ in games})


def _cost(one: Step, record: Record) -> float:
    """The win chance these mistakes gave away in the newest games. A mistake in one or two games moves nothing."""
    newest = record.analysed[:RECENT]
    if _games_with(one.hits, newest) < A_FEW:
        return 0.0
    ids = {game_id for game_id, _ in newest}
    return sum(m["loss"] for m in one.hits if m["game_id"] in ids)


def _is_back(one: Step, record: Record) -> str | None:
    """The mistake is in more of the games since the step was practised last, by more than chance would do."""
    if one.last is None or "shows" not in one.data:
        return None
    since = [g for g in record.analysed if g[1] > one.last][:MIN_GAMES]
    before = [g for g in record.analysed if g[1] <= one.last][:MIN_GAMES]
    if len(since) < MIN_GAMES or len(before) < MIN_GAMES:
        return None
    now, then = _games_with(one.named, since), _games_with(one.named, before)
    share = (now + then) / (2 * MIN_GAMES)
    if now - then <= CHANCE * sqrt(share * (1 - share) * 2 * MIN_GAMES):
        return None
    return f"It is back in your games: {now} of the last {MIN_GAMES} had {one.data['shows']['said']}, and {then} of " \
           f"the {MIN_GAMES} before you practised it."  # fmt: skip


# ---------- in words ----------


def _why(one: Step, steps: list[Step], record: Record) -> str:
    """One true sentence on why this step is there, from the player's own numbers when there are any."""
    if one.state == "shaky":
        return one.back or "You knew this, and the last two went wrong."
    newest = record.analysed[:RECENT]
    if hits := _games_with(one.named, newest):
        said = one.data["shows"]["said"]
        had = f"{hits} of your last {len(newest)} analysed games had {said}."
        if len(newest) == 1:
            had = f"Your one analysed game so far had {said}."
        return had if len(newest) >= MIN_GAMES else f"{had} That is a first hint and not a pattern yet."
    if "own" in one.data:
        return f"There are {record.own_puzzles} puzzles made from your own games."
    if "thrown" in one.data and (games := record.winning_not_won):
        are = "is one game" if games == 1 else f"are {games} games"
        return f"There {are} that you were winning and did not win."
    if "why" in one.data:
        return one.data["why"]
    at = steps.index(one)
    if at and steps[at - 1].id == PIECES[-1] and _moves_the_pieces(steps):
        return "You play whole games already, so how the pieces move can be left out."
    return f'It comes after "{steps[at - 1].data["title"]}".' if at else "It is the first step."


def _board(one: Step) -> dict | None:
    """A position that stands for the step: before the player's own newest mistake, for them to do better, or one that
    the step shows."""
    data = one.data
    if one.hits:
        m = one.hits[0]
        return pictures.picture(m["fen_before"], m["my_color"])
    for shown in (*data.get("boards", ()), *data.get("play", ())):
        if shown["fen"] != chess.STARTING_FEN:
            return pictures.picture(shown["fen"], shown.get("color", "white"))
    if "openings" in data:
        with contextlib.suppress(openings.BookMissingError):
            opening = openings.book().by_name(data["openings"]["names"][0])
            return pictures.after(chess.STARTING_FEN, opening.uci, opening.mover) if opening else None
    for note in (knowledge.notes()[i] for i in (*data["teach"], *data["notes"])):
        if note.boards:
            return pictures.picture(note.boards[0].positions[-1].fen(), note.orientation)
    return None


def _shown(one: Step, steps: list[Step], record: Record, *, offered: int | None, why: str | None = None) -> dict:
    data, notes = one.data, knowledge.notes()
    left = [t for t in one.asked if t.says]
    says = one.tasks[offered].says if offered is not None else None
    if one.state == "known":
        says = "You did what it takes, without help."
    elif one.state == "open":
        says = None
    return {
        "id": one.id, "title": data["title"], "can": data["can"], "minutes": data["minutes"], "state": one.state,
        "skipped": one.id in record.skipped, "why": why or _why(one, steps, record),
        "progress": says or (left[0].says if left and one.state != "known" else None),
        "next": offered, "do": [t.as_dict() for t in one.tasks],
        "notes": [{"id": i, "title": notes[i].title} for i in (*data["teach"], *data["notes"])], "board": _board(one),
    }  # fmt: skip


# ---------- the path ----------


def _moves_the_pieces(steps: list[Step]) -> bool:
    """Whether they came knowing how the pieces move: a whole game played, and no lesson on a piece done."""
    lessons = [t for one in steps if one.id in PIECES for t in one.tasks if t.kind == "walk"]
    played = any(one.id == "whole-game" and one.state == "known" for one in steps)
    return played and not any(t.known or t.begun for t in lessons)


def _through(one: Step, record: Record) -> bool:
    return one.id in record.skipped or one.state in ("known", "shaky")


def current(now: datetime | None = None) -> dict:
    """The player's path as the API gives it."""
    with contextlib.ExitStack() as held:
        with contextlib.suppress(db.DatabaseMissingError):
            held.enter_context(db.connect())  # DuckDB closes the file with its last connection, and that takes long
        return _current(Record(now or datetime.now(UTC)))


def _current(record: Record) -> dict:
    levels = list(table())
    own = levels.index(config.level().name)
    slipped: list[Step] = []  # of the levels they are through, which come back
    for level in levels[own:]:
        steps = _steps(level, record)
        if level == levels[-1] or not all(_through(one, record) for one in steps):
            break
        slipped += [one for one in steps if one.state == "shaky" and one.id not in record.skipped]
    steps = slipped + steps
    if level == levels[-1]:
        return _desk(level, steps, record)
    offered, why, away = _choose(steps, record)
    return {
        "level": level, "kind": "path", "title": table()[level]["title"],
        "says": _says(steps, record, offered, why is not None, away, through=levels.index(level) > own),
        "now": offered.id if offered else None, "taught": _taught(record),
        "steps": [_shown(one, steps, record, offered=_warm_up(one) if why and one is offered else one.next,
                         why=why if one is offered else None) for one in steps],
    }  # fmt: skip


def _taught(record: Record) -> list[str]:
    """The notes whose lesson was gone through to the end, however long ago."""
    return sorted({x["note"] for x in record.lessons if x["note"]})


def _warm_up(one: Step) -> int:
    """What to try again of a step they knew: the last thing they did in it."""
    return max((i for i, t in enumerate(one.tasks) if t.counts and t.last), key=lambda i: one.tasks[i].last)


def _choose(steps: list[Step], record: Record) -> tuple[Step | None, str | None, int]:
    """The step to do now, why when that is not the step's own reason, and the days since they last practised."""
    away = (record.today - record.last_practice).days if record.last_practice else 0
    left_out = PIECES if _moves_the_pieces(steps) else ()
    wanted = [one for one in steps if one.id not in record.skipped and one.id not in left_out]
    knew = [one for one in wanted if one.state == "known" and one.last]
    if away >= AWAY and knew:
        newest = max(knew, key=lambda one: one.last)
        days = (record.today - newest.last).days
        return newest, f"You knew this {days} days ago. See whether it is still there.", away
    ready = [one for one in wanted if one.next is not None]
    ready.sort(key=lambda one: one.state != "shaky")
    return (ready[0] if ready else None), None, away


def _says(steps: list[Step], record: Record, offered: Step | None, warm: bool, away: int, *, through: bool) -> str:
    known = sum(one.state in ("known", "shaky") for one in steps)
    if away >= AWAY:
        first = "Start with something you knew, and then" if warm else "You can"
        return f"It has been {away} days. {first} go on where you were."
    if offered is None:
        return "That was enough for today. What is left is better on another day."
    if through and not known:
        return f"You are through the steps before these. Here are {len(steps)} more."
    if not known:
        return f"There are {len(steps)} steps. The next one takes about {offered.data['minutes']} minutes."
    return f"You know {known} of these {len(steps)} steps."


def _desk(level: str, steps: list[Step], record: Record) -> dict:
    """Ways to work, for somebody who needs no course."""
    return {
        "level": level, "kind": "desk", "title": table()[level]["title"],
        "says": "There is no course here for a player as strong as you. These are ways to work, in no order.",
        "now": None, "taught": _taught(record),
        "steps": [_shown(one, steps, record, offered=0) | {"state": "open", "progress": None} for one in steps],
    }  # fmt: skip

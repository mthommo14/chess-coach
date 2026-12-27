"""What the days of one made-up learner come to, in numbers. All of it is read from the log that `visits.py` writes."""

import re
from collections import Counter, defaultdict, deque
from statistics import fmean

import chess
from chess_coach.words import IDEAS

from loops.learning.claims import Checked, Claims, turn_is_right
from loops.learning.head import LATER, Trace, line_of

PRESSES = {"press", "shown", "scroll", "dead end"}
NEVER = 20  # presses that a visit counts for in which the board never asked for a move
LONG = 720  # and seconds
BEFORE = 12  # things that happened, back to which a sentence on the page can belong
WITHIN = (1, 3, 7)  # days in which a slip should be back
FITS = (0.4, 0.9)  # a puzzle that they solve about this often teaches the most: neither hopeless nor given away
# What somebody could write on a slip of paper as they leave: a thing with a name or a number to it, or a day.
_MANY, _DAYS = r"(\d+|one|two|three|four|five)", r"(mon|tues|wednes|thurs|fri|satur|sun)day"
NEXT = re.compile(
    rf"\bcomes? back (on|in|tomorrow|later)\b|\btomorrow\b|\bon {_DAYS}\b|\bnext( step| up)?\s*:|\bnext up\b"
    rf"|\b{_MANY}( \w+){{1,3}} (left|to go|due|waits?|waiting)\b",
    re.I,
)


def visits(log: list[dict]) -> list[list[dict]]:
    days = defaultdict(list)
    for event in log:
        days[event["day"]].append(event)
    return [days[day] for day in sorted(days)]


def idea(puzzle: dict) -> str:
    """The one idea that somebody would name it by."""
    return next((t for t in IDEAS if t in puzzle["themes"]), "mate" if "mate" in puzzle["themes"] else puzzle["phase"])


def _first(visit: list[dict]) -> tuple[int, float]:
    """The presses and the seconds until they first move a piece."""
    for i, event in enumerate(visit):
        if event["does"] == "move":
            return sum(e["does"] in PRESSES for e in visit[:i]), event["at"]
    return NEVER, LONG


def put_right(met: list[dict], last: int) -> float | None:
    """Of the puzzles that went wrong the first time, the share that came back on another day and was solved then:
    within 1, 3 and 7 days, and the average of the three. Only slips that have had so long.

    It counts only when the puzzle was met once on that day. Whoever does yesterday's whole set over and over meets it
    several times, among all that went right, and that is not a mistake that came back."""
    first, again, often = {}, defaultdict(list), Counter((one["puzzle"], one["day"]) for one in met)
    for one in met:
        if one["puzzle"] not in first:
            first[one["puzzle"]] = one
        elif one["first"] and often[one["puzzle"], one["day"]] == 1:
            again[one["puzzle"]].append(one["day"])
    slips = {i: one["day"] for i, one in first.items() if not one["first"]}
    shares = []
    for days in WITHIN:
        had = [i for i, day in slips.items() if day + days <= last]
        if had:
            shares.append(fmean(any(slips[i] < d <= slips[i] + days for d in again[i]) for i in had))
    return fmean(shares) if shares else None


def learned(log: dict, last: int) -> float:
    """So many puzzles they could not do before and will still know two weeks after the last visit."""
    return sum((1 - log["chances"][i]) * Trace(*trace).left(last + LATER) for i, trace in log["traces"].items())


def numbers(log: dict) -> dict[str, float | None]:
    """Everything but the claims. None where there was nothing to count."""
    days = visits(log["log"])
    met = [e for e in log["log"] if e["does"] in ("solved", "met")]
    firsts = [_first(visit) for visit in days]
    moves = sum(e["does"] == "move" for e in log["log"])
    presses = sum(e["does"] in PRESSES for e in log["log"])
    seen, today, new, repeats, pairs = set(), set(), [], 0, []
    for visit in days:
        today.clear()
        before = None
        for one in (e for e in visit if e["does"] in ("solved", "met")):
            puzzle = one["puzzle"]
            repeats += puzzle in today
            if puzzle not in seen:
                new.append(puzzle)
            what = idea(log["puzzles"][puzzle])
            if before:
                pairs.append(what != before)
            before = what
            today.add(puzzle)
            seen.add(puzzle)
    last = days[-1][0]["day"]
    return {
        "presses until a piece moves": fmean(f[0] for f in firsts),
        "seconds until a piece moves": fmean(f[1] for f in firsts),
        "own slips put right": put_right(met, last),
        "own game mistakes practised": float(len({i for i in seen if log["puzzles"][i]["source"] == "mine"})),
        "learned and kept": learned(log, last),
        "neighbours with another idea": fmean(pairs) if pairs else None,
        "puzzles that fit": fmean(FITS[0] <= log["chances"][i] <= FITS[1] for i in new) if new else None,
        "visits with a next step": fmean(any(NEXT.search(x) for x in _said(visit[-1])) for visit in days),
        "moves for each press": moves / max(1, presses),
        "dead ends": sum(e["does"] == "dead end" for e in log["log"]) / len(days),
        "same puzzle again that day": repeats / len(met) if met else 0.0,
        "words on the page": fmean(sum(len(x.split()) for x in e["lines"]) for e in log["log"]),
        "errors": float(len(log["trouble"])),
    }


def _said(event: dict) -> list[str]:
    return [*event["lines"], event["main"] or "", *event["offers"]]


# ---------- what is said about positions ----------


def _boards(event: dict, log: dict, games: dict[str, list[str]]) -> tuple[list[chess.Board], bool]:
    """The positions that belong to one thing that happened: those of the puzzle, those of the game, and the one on the
    board. And whether a piece that is named has to stand in one of them: a lesson also speaks of what is to come."""
    out = [chess.Board(event["fen"])]
    if event.get("uci"):
        after = out[0].copy()
        after.push_uci(event["uci"])
        out.append(after)
    puzzle, game = log["puzzles"].get(event.get("puzzle")), games.get(place(event["fen"]))
    if puzzle:
        if puzzle["fen_before_lead_in"]:
            out.append(chess.Board(puzzle["fen_before_lead_in"]))
        board = chess.Board(puzzle["fen"])
        out.append(board.copy(stack=False))
        for uci in line_of(puzzle):
            board.push_uci(uci)
            out.append(board.copy(stack=False))
    if game:
        out += [chess.Board(fen) for fen in game]
    return out, bool(puzzle or game) and "Lesson" not in event["lines"]


def place(fen: str) -> str:
    """A position without its counts of moves."""
    return " ".join(fen.split()[:4])


def game_places(games: list[list[str]]) -> dict[str, list[str]]:
    """For each position of the player's games, all positions of its game. The start, which they share, is left out."""
    out = {}
    for ucis in games:
        board = chess.Board()
        fens = [board.fen()]
        for uci in ucis:
            board.push_uci(uci)
            fens.append(board.fen())
        for fen in fens[8:]:
            out.setdefault(place(fen), fens)
    return out


def claims(log: dict, games: dict[str, list[str]], checker: Claims) -> Checked:
    """Every sentence once, when it is first seen, beside what was on the board then and shortly before: the words about
    a puzzle stay in sight while the next one comes. `games` are from `game_places`."""
    out, seen, before = Checked(), set(), deque([[chess.Board()]], maxlen=BEFORE)
    for event in log["log"]:
        if not event["fen"]:
            continue
        right = turn_is_right(event["told"], event["fen"]) if event["does"] == "move" else None
        if right is not None:
            out.say(right, f"{event['told']}: {event['fen']}")
        fell = (chess.Board(event["fen"]), event["uci"]) if event["does"] == "wrong" else None
        boards, stands = _boards(event, log, games)
        around = [*boards, *(board for some in before for board in some)]
        for line in (event["told"], *event["lines"]):
            if line not in seen:
                seen.add(line)
                checker.check(line, around, out, stands, fell)
        before.append(boards)
    return out

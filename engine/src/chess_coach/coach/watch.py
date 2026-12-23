"""When the coach speaks up by itself while the player solves (`POST /api/watch` in docs/api.md).

A good coach is mostly silent. There is something to say after a second wrong try, when somebody is stuck, when a puzzle
was hard or missed, and at the end of a set. Everything else passes. The words come from Stockfish and the puzzle, and
none of them gives the answer away before it is asked for. No model is called.
"""

import contextlib
from collections import Counter
from statistics import median

from chess_coach import level, state, training, verdict
from chess_coach.coach import board as practice
from chess_coach.stockfish import EngineFailedError
from chess_coach.words import IDEAS, numbered

# How long somebody looks before the coach asks whether they want help, in seconds. A guess at first, and once there
# are enough solved puzzles to go by, twice what this player usually takes.
PATIENCE = {"new": 60, "beginner": 60, "club": 80, "strong": 110, "master": 130}
ENOUGH, NEWEST = 8, 50  # solved puzzles to go by, and how many of the last ones count
SLOW = 2
LEAST, MOST = 40, 240
TRIES = 2  # wrong moves, or clues, that make a puzzle a hard one
MORE = 3  # puzzles in "three more like it"

CLUE, ANOTHER, ANSWER, LOOKING = "Give me a clue", "Give me another clue", "Show me the answer", "Let me keep looking"
WHY, LIKE_IT, LIKE_THEM = "Why does it work?", "Three more like it", "More like the ones I missed"


def remark(parsed: practice.BoardState, seconds: float, said: list[dict]) -> dict:
    """`{"say", "again_s"}`: what the coach says now, if anything, and when to ask again. `said` is what it has said in
    this set, each with the `puzzle_id` and the `reason`."""
    puzzle = parsed.puzzle or {}
    if parsed.mode != "puzzle" or not puzzle.get("set_id"):
        return _silence()
    if puzzle["puzzle_id"] is None:
        return _silence() if any(s["reason"] == "set_done" for s in said) else _say(*_set_done(puzzle["set_id"]))
    here = {s["reason"] for s in said if s["puzzle_id"] == puzzle["puzzle_id"]}
    if puzzle["status"] == "solving":
        return _silence() if here & {"second_miss", "stuck"} else _while_solving(parsed, seconds)
    if puzzle["status"] == "skipped" or here & {"hard", "missed"} or _spoke_twice(puzzle, said):
        return _silence()
    return _afterwards(parsed, puzzle)


def _silence(again_s: int | None = None) -> dict:
    return {"say": None, "again_s": again_s}


def _say(reason: str, text: str, *options: str) -> dict:
    choices = {"prompt": None, "options": [{"label": o, "message": message(o), "do": None} for o in options]}
    return {"say": {"reason": reason, "text": text, "choices": choices if options else None}, "again_s": None}


def message(label: str) -> str:
    """What pressing a button says in the conversation."""
    return label if label.endswith("?") else f"{label}."


def _while_solving(parsed: practice.BoardState, seconds: float) -> dict:
    if len(parsed.wrong) >= TRIES:
        at, move = parsed.wrong[-1]
        says = f"{numbered(at.fen(), [move.uci()])} is not it."
        with contextlib.suppress(EngineFailedError):  # the clue is worth having without it
            says += f" {verdict.runs_into(at.fen(), move.uci())['comment']}"
        return _say("second_miss", f"{says} {practice.clue(parsed) or ''}".strip(), ANOTHER, ANSWER)
    left = patience() - seconds
    if left > 0:
        return _silence(max(1, round(left)))
    return _say("stuck", "You have been on this one for a while. Shall I give you a clue?", CLUE, ANSWER, LOOKING)


def patience() -> int:
    """Seconds before somebody counts as stuck: by what they usually take, or a guess by their level."""
    took = [a["ms"] / 1000 for a in state.attempts() if a["result"] == "solved" and a["ms"]][-NEWEST:]
    if len(took) < ENOUGH:
        return PATIENCE[level.current().name]
    return round(min(max(SLOW * median(took), LEAST), MOST))


def _spoke_twice(puzzle: dict, said: list[dict]) -> bool:
    """Whether there was a remark after each of the last two puzzles: the next one passes in silence."""
    after = {s["puzzle_id"] for s in said if s["reason"] in ("hard", "missed")}
    index = int(puzzle.get("index") or 0)
    before = [p["id"] for p in state.get_set_items(puzzle["set_id"])][max(0, index - 2) : index]
    return len(before) == 2 and set(before) <= after


def _afterwards(parsed: practice.BoardState, at: dict) -> dict:
    puzzle = practice.stored_puzzle(at)
    if puzzle is None:
        return _silence()
    more = [LIKE_IT] if ideas_of(puzzle) else []
    if at["status"] == "failed":
        return _say("missed", f"{puzzle['explanation']} Look at it once more before you go on.", WHY, *more)
    if len(parsed.wrong) >= TRIES or int(at.get("hints") or 0) >= TRIES:
        return _say("hard", f"You found it in the end. {puzzle['explanation']}", WHY, *more)
    return _silence()


def _set_done(set_id: str) -> tuple[str, ...]:
    """How the set went, and what the missed ones had in common when more than half of them share it."""
    items = state.get_set_items(set_id)
    last = {a["puzzle_id"]: a for a in state.attempts() if a["set_id"] == set_id}
    first = sum(bool(a["first_try"]) for a in last.values())
    text = f"{first} of {len(items)} on the first try."
    missed = missed_ideas(set_id)
    if missed:
        text += f" The ones that got away were mostly about {_called(missed[0])}."
        return "set_done", text, LIKE_THEM
    return "set_done", text


def ideas_of(puzzle: dict) -> list[str]:
    """The themes of a puzzle that say what to look for, the most telling first."""
    plain = [t for t in puzzle["themes"] if t.startswith("mateIn") or t.endswith("Endgame")]
    return [t for t in IDEAS if t in puzzle["themes"]] or plain


def _called(theme: str) -> str:
    return IDEAS.get(theme) or training.theme_name(theme).lower()


def missed_ideas(set_id: str) -> list[str]:
    """The theme that more than half of the puzzles not solved at the first try have, when at least two do."""
    last = {a["puzzle_id"]: a for a in state.attempts() if a["set_id"] == set_id}
    missed = [p for p in state.get_set_items(set_id) if p["id"] in last and not last[p["id"]]["first_try"]]
    shared = Counter(t for p in missed for t in ideas_of(p)).most_common(1)
    return [t for t, n in shared if n >= 2 and n > len(missed) / 2]


# ---------- what the buttons do ----------


def answer(parsed: practice.BoardState, session_id: str) -> dict:
    """The answer to the puzzle on the board, played there."""
    puzzle = practice.stored_puzzle(parsed.puzzle or {})
    if puzzle is None:
        raise practice.Refused("There is no puzzle on the board.")
    moves = [m["uci"] for m in puzzle["solution"] or puzzle["acceptable"][:1]]
    shown = practice.told_line(puzzle["fen"], moves, puzzle["orientation"], "The answer", session_id)
    return {"board": shown, "says": puzzle["explanation"], "summary": "Showed the answer"}


def more_like_it(parsed: practice.BoardState, session_id: str) -> dict:
    """A few more puzzles on what this one was about, or on what was missed in the set that is finished."""
    at = parsed.puzzle or {}
    puzzle = practice.stored_puzzle(at) if at.get("puzzle_id") else None
    wanted = ideas_of(puzzle)[:1] if puzzle else missed_ideas(at.get("set_id") or "")
    if not wanted:
        raise practice.Refused("There is nothing to go by.")
    made = training.build(count=MORE, themes=wanted, session_id=session_id)
    many = f"Here are {made['count']} more" if made["count"] > 1 else "Here is one more"
    return {"set": made, "says": f"{many} like it: {_called(wanted[0])}.", "summary": "Built your puzzles"}

"""A lesson on the board, one step at a time (`Walk` in docs/api.md).

`plan.py` says which moves there are and `ideas.py` what each is for. This keeps the player's place, puts a step into
words that suit them, says how a move they try does, and offers what can come next. Everything is worked out from the
board, so a step is right and there at once whichever model the coach runs on, and with none at all.
"""

import contextvars
import logging
import threading
from dataclasses import dataclass, replace

import chess

from chess_coach import exchange, knowledge, level, openings, path, pictures, state, words
from chess_coach.coach import board as practice
from chess_coach.coach import engine, facts, first_steps, ideas, plan
from chess_coach.coach.plan import Step
from chess_coach.stockfish import EngineFailedError

log = logging.getLogger("chess_coach.walks")

HOW = ("together", "you_play", "watch")
TO = ("next", "back", "again", "start", "pause")
MOST_LISTED = 30
QUICK = ("strong", "master")  # who gets the moves with few words, from the one that matters
IDEAS = ("pieces", "tactics", "mates", "strategy")  # the topics whose lessons are on something to know when to use
WITH_PUZZLES = ("tactics", "mates")  # and those with a puzzle theme that is the idea itself
AS_GOOD = 5.0  # points of win chance below Stockfish's best: the band Chess.com calls Good
SOUND, RISKY = 45.0, 30.0  # the player's win chance after an opening's moves


class WalkError(ValueError):
    """Something that cannot be done at this step, in words the player can read."""


class UnknownWalkError(WalkError):
    """No lesson has that id."""

    def __init__(self, walk_id: str):
        super().__init__(f"There is no lesson {walk_id}.")


# ---------- starting, and what is worked out later ----------

_working: dict[str, threading.Thread] = {}
_lock = threading.Lock()


def start(made: dict, how: str, session_id: str | None) -> dict:
    """A new lesson at its first step."""
    if how not in HOW:
        raise WalkError(f"how is one of {', '.join(HOW)}.")
    first, quick = made["parts"][0], level.current().name in QUICK
    place = {"part": first["id"], "at": plan.steps(first, how, quick)[0].end, "how": how, "paused": False,
             "found": None, "before": None, "tries": 0, "clues": 0, "done": [], "slips": []}  # fmt: skip
    walk_id = state.add_walk(session_id, made, place)
    if not plan.finished(made):
        _finish_in_the_background(walk_id)
    return view(walk_id)


def _finish_in_the_background(walk_id: str) -> threading.Thread:
    """The later parts, while the player is in the first. One thread for each lesson, with the player's own data."""
    with _lock:
        thread = _working.get(walk_id)
        if thread is None or not thread.is_alive():
            context = contextvars.copy_context()
            thread = threading.Thread(target=context.run, args=(_finish, walk_id), daemon=True)
            _working[walk_id] = thread
            thread.start()
    return thread


def _finish(walk_id: str) -> None:
    try:
        kept = state.get_walk(walk_id)["plan"]
        if not plan.finished(kept):  # whoever asked may have read the plan just before it was
            state.save_walk_plan(walk_id, plan.finish(kept))
    except Exception:
        log.exception("the rest of the lesson %s could not be worked out", walk_id)
    finally:
        _working.pop(walk_id, None)


def _load(walk_id: str, *, whole: bool = False) -> dict:
    """The lesson as it is kept, with the player's level, which decides how it is cut and worded. `whole` waits for
    the parts that are still being worked out."""
    walk = state.get_walk(walk_id)
    if walk is None:
        raise UnknownWalkError(walk_id)
    walk["level"] = level.current().name
    return _whole(walk) if whole else walk


def _whole(walk: dict) -> dict:
    if not plan.finished(walk["plan"]):
        _finish_in_the_background(walk["id"]).join()
        walk["plan"] = state.get_walk(walk["id"])["plan"]
        if not plan.finished(walk["plan"]):  # it broke: the lesson goes on with what there is
            walk["plan"]["parts"] = [p for p in walk["plan"]["parts"] if p["moves"] is not None]
    return walk


# ---------- where the player is ----------


def _steps(walk: dict, part: dict) -> list[Step]:
    return plan.steps(part, walk["place"]["how"], walk["level"] in QUICK)


def _part_of(walk: dict, part_id: str) -> dict:
    part = next((p for p in walk["plan"]["parts"] if p["id"] == part_id), None)
    if part is None:
        raise WalkError(f"This lesson has no part {part_id}.")
    return part


class _Here:
    """The step the player is at."""

    def __init__(self, walk: dict):
        self.walk, self.plan, self.place = walk, walk["plan"], walk["place"]
        self.part = _part_of(walk, self.place["part"])
        self.steps = _steps(walk, self.part)
        self.quick = walk["level"] in QUICK
        at = self.place["at"]
        self.index = next((i for i, s in enumerate(self.steps) if s.end >= at), len(self.steps) - 1)
        self.step = self.steps[self.index]
        self.me = chess.WHITE if self.part["side"] == "white" else chess.BLACK
        # The move they were asked for before this step is not told again once they have found it, and not played
        # again when it is on their board.
        before = self.place["before"]
        self.begins = self.step.start + (before == "board")
        self.tells = self.step.start + bool(before)

    @property
    def last(self) -> bool:
        return self.index == len(self.steps) - 1

    @property
    def ended(self) -> bool:
        """This is the end of the part, with nothing in it left to find."""
        return self.last and (not self.step.asks or bool(self.place["found"]))

    @property
    def status(self) -> str:
        if self.place["paused"]:
            return "paused"
        if not self.ended:
            return "going"
        done = {*self.place["done"], self.part["id"]}
        return "done" if all(p["id"] in done for p in self.plan["parts"]) else "part_done"

    def board(self, ply: int) -> chess.Board:
        b = chess.Board(self.part["fen"])
        for uci in self.part["moves"][:ply]:
            b.push_uci(uci)
        b.clear_stack()
        return b

    @property
    def answer(self) -> chess.Move:
        """The move this step asks for."""
        if not self.step.asks:
            raise WalkError("This step asks for no move.")
        return chess.Move.from_uci(self.part["moves"][self.step.end])


def _wait_if_last(walk: dict) -> _Here:
    """The step, with the parts after it known when it is the last of its part: what comes next is offered there."""
    here = _Here(walk)
    return _Here(_whole(walk)) if here.last else here


def view(walk_id: str) -> dict:
    """The lesson at the step where the player is, as the API gives it."""
    return _view(_wait_if_last(_load(walk_id)))


def _view(here: _Here) -> dict:
    choices = _choices(here) if here.last else None
    return _summary(here) | {"says": _words(here), "board": _event(here), "choices": choices}


def _summary(here: _Here) -> dict:
    done = {*here.place["done"]} | ({here.part["id"]} if here.status == "part_done" else set())
    if here.status == "done":
        done = {p["id"] for p in here.plan["parts"]}
    return {
        "id": here.walk["id"], "title": here.plan["title"], "opening": here.plan["opening"], "note": here.plan["note"],
        "side": here.part["side"], "how": here.place["how"],
        "parts": [
            {"id": p["id"], "name": p["name"], "steps": None if p["moves"] is None else len(_steps(here.walk, p)),
             "done": p["id"] in done} for p in here.plan["parts"]
        ],
        "part": here.part["id"], "step": here.index + 1, "steps": len(here.steps), "status": here.status,
        "updated_at": here.walk["updated_at"],
    }  # fmt: skip


def summaries() -> list[dict]:
    now = {"level": level.current().name}
    found = [_Here(walk | now) for walk in state.list_walks(MOST_LISTED)]
    return [_summary(here) | {"board": _picture(here)} for here in found]


def left_half_way(made: dict) -> str | None:
    """The lesson with this plan that the player began and did not end, by its id."""
    same = ("title", "opening", "note", "step")
    for walk in state.list_walks(MOST_LISTED):
        if all(walk["plan"].get(k) == made.get(k) for k in same):
            here = _Here(walk | {"level": level.current().name})
            if here.status == "done":
                return None
            if here.index > 0 or here.place["done"] or here.place["found"]:
                return walk["id"]
    return None


def _picture(here: _Here) -> dict:
    """Where the lesson stands."""
    return pictures.after(here.part["fen"], here.part["moves"][: here.step.end], here.part["side"])


# ---------- moving about ----------


def go(walk_id: str, to: str | None = None, part: str | None = None, how: str | None = None) -> dict:
    """Another step, another part, or another way of taking it. Returns the lesson there."""
    if to is not None and to not in TO:
        raise WalkError(f"to is one of {', '.join(TO)}.")
    if how is not None and how not in HOW:
        raise WalkError(f"how is one of {', '.join(HOW)}.")
    walk = _load(walk_id, whole=part is not None)
    place = walk["place"]
    if how:
        place["how"] = how
    if part:
        if (here := _Here(walk)).ended:
            _done(here)
        _enter(walk, part)
    elif to == "pause":
        place["paused"] = True
    elif to == "start":
        _enter(walk, place["part"])
    elif to == "next" and not place["paused"]:
        _next(walk)
    elif to == "back":
        _back(walk)
    elif to or how:
        _arrive(place, _Here(walk).step.end, before=place["before"] and "chat")
    here = _wait_if_last(walk)
    if here.status == "done" and "finished" not in place:
        place["finished"] = {"at": state.now_iso(), "how": place["how"], "slips": len(place.get("slips", []))}
    walk["updated_at"] = state.save_walk_place(walk_id, place)
    return _view(here)


def _slip(here: _Here) -> None:
    """The player needed help with this move, or left it out. How many there were is kept when the lesson is done."""
    slips, move = here.place.setdefault("slips", []), f"{here.part['id']}:{here.step.end}"
    if move not in slips:
        slips.append(move)


def _arrive(place: dict, at: int, *, before: str | None = None) -> None:
    """At a step. `before` is how the move asked for in the last one was found: on the `board`, in the `chat` or not."""
    place.update(at=at, found=None, before=before, tries=0, clues=0, paused=False)


def _enter(walk: dict, part_id: str) -> None:
    part = _part_of(walk, part_id)
    walk["place"]["part"] = part_id
    _arrive(walk["place"], _steps(walk, part)[0].end)


def _next(walk: dict) -> None:
    here, place = _wait_if_last(walk), walk["place"]
    if here.step.asks and not place["found"]:
        _slip(here)
    if not here.last:
        _arrive(place, here.steps[here.index + 1].end, before=place["found"])
        return
    _done(here)
    parts = [p["id"] for p in here.plan["parts"]]
    at = parts.index(here.part["id"]) + 1
    # What comes after it first, and then what was left out before it.
    if left := [p for p in parts[at:] + parts[:at] if p not in place["done"]]:
        _enter(walk, left[0])


def _done(here: _Here) -> None:
    if here.part["id"] not in here.place["done"]:
        here.place["done"].append(here.part["id"])


def _back(walk: dict) -> None:
    here, place = _Here(walk), walk["place"]
    if here.index > 0:
        _arrive(place, here.steps[here.index - 1].end)
        return
    parts = [p["id"] for p in here.plan["parts"]]
    before = parts[: parts.index(here.part["id"])]
    if before:
        place["part"] = before[-1]
        _arrive(place, _steps(walk, _part_of(walk, before[-1]))[-1].end)
    else:
        _arrive(place, here.step.end)


# ---------- the player's move ----------


def attempt(walk_id: str, text: str) -> dict:
    """How the move the player tried does. Nothing gives the answer away before they have found it."""
    walk = _load(walk_id)
    here, place = _Here(walk), walk["place"]
    b, answer = here.board(here.step.end), here.answer
    try:
        move = practice.parse_move(b, text)
    except ValueError as err:
        raise WalkError(f"{text} is not a legal move there.") from err
    if move == answer:
        place["found"], place["paused"] = "board", False
        state.save_walk_place(walk_id, place)
        idea = _idea(here, b, move)
        yes = "Yes" if place["tries"] == 0 else "That is it"
        if first_steps.is_one(here.plan):
            return _tried(
                "right", f"{yes}. {first_steps.found(here.part)}", place, arrows=_arrows(move, idea.aims, True)
            )
        return _tried("right", f"{yes}: {_san(b, move)}. {idea.says}", place, arrows=_arrows(move, idea.aims, True))
    place["tries"] += 1
    state.save_walk_place(walk_id, place)
    piece = [chess.square_name(answer.from_square)] if place["tries"] > 1 else []
    if first_steps.is_one(here.plan):
        if here.plan.get("step"):
            _missed(here)
        says, line = first_steps.not_it(here.part, b, move)
        return _tried("wrong" if line else "good", says, place, line=line, highlights=piece)
    goal = here.part["goal"]
    keeps = knowledge.as_good(b) if goal else None
    if keeps and move.uci() in keeps:
        does = "wins too" if goal == "win" else "holds the draw too"
        return _tried("good", f"{_san(b, move)} {does}. This lesson goes another way. {_with_clue(here)}", place,
                      highlights=piece)  # fmt: skip
    try:
        found = _runs_into(b, move)
    except EngineFailedError as err:
        found = None
        if isinstance(err, engine.RestingError) and not keeps:  # nobody can say then that the move is a bad one
            return _tried("good", f"{_san(b, move)} is not the move of this lesson. {err}", place, highlights=piece)
    if found is None and not keeps:
        _missed(here)
        return _tried("wrong", f"{_san(b, move)} is not the move here. {_with_clue(here)}", place, highlights=piece)
    seen = found is not None and found["win_before"] - found["win_after"] > AS_GOOD
    if not seen and not keeps:
        return _tried("good", _also_good(here, _san(b, move)), place, highlights=piece)
    _missed(here)
    says = f"{_san(b, move)} is not it."
    if keeps:  # the tablebase knows it, also where Stockfish would have to look very far
        says += " After it the win is gone." if goal == "win" else " After it the game is lost."
    if seen and (found["why"] or not keeps):
        says += f" {facts.sentence(found['comment'])}"
    if place["tries"] > 1:
        says += f" {_with_clue(here, more=True)}"
    return _tried("wrong", says, place, line=found["line"] if seen else None, highlights=piece)


def _missed(here: _Here) -> None:
    _slip(here)
    state.save_walk_place(here.walk["id"], here.place)


def in_words(walk_id: str, move: str | None = None) -> dict:
    """The answer to a step said in the chat, or asked for there without a `move`. The coach plays it and goes on, so
    this returns the lesson at the next step with both in `says`, or the same step when it was not the move."""
    found = attempt(walk_id, move) if move else help(walk_id, show=True)
    walk = _load(walk_id)
    if found["result"] not in ("right", "shown"):
        return view(walk_id) | {"says": found["says"], "result": found["result"]}
    walk["place"]["found"] = "chat"
    state.save_walk_place(walk_id, walk["place"])
    after = go(walk_id, "next")
    return after | {"says": f"{found['says']} {after['says']}", "result": found["result"]}


def _idea(here: _Here, b: chess.Board, move: chess.Move) -> ideas.Idea:
    """What the move this step asks for is good for."""
    idea = ideas.line(b.fen(), [move.uci()], here.me)[0]
    return replace(idea, says=_own(here.part).get(here.step.end, idea.says))


def _own(part: dict) -> dict[int, str]:
    """What the note itself says with the moves of the part, by their place."""
    return {at: text for at, text in part.get("says", ())}


def _runs_into(b: chess.Board, move: chess.Move) -> dict:
    from chess_coach import verdict

    return verdict.runs_into(b.fen(), move.uci())


def _also_good(here: _Here, san: str) -> str:
    """For a sound move that is not the lesson's: a gambit's own move is often the worse one."""
    about = here.part["id"] == "moves" and here.step.end == len(here.part["moves"]) - 1
    if about and here.plan["win"] is not None and here.plan["win"] < SOUND:
        return f"{san} is the safer move. This opening asks for a bolder one. {_with_clue(here)}"
    return f"{san} is a good move too. This lesson goes another way. {_with_clue(here)}"


def _with_clue(here: _Here, *, more: bool = False) -> str:
    """The clue that comes with what is said about a move. A hint that is asked for after it goes a step further."""
    here.place["clues"] = max(here.place["clues"], 2 if more else 1)
    state.save_walk_place(here.walk["id"], here.place)
    return _clue(here, more=more)


def _clue(here: _Here, *, more: bool = False) -> str:
    b, answer = here.board(here.step.end), here.answer
    if more:
        return facts.clue(b, answer, more=True)
    if here.part["goal"] and not b.is_check():  # many moves can win an ending, so no clue may say that one is better
        if b.gives_check(answer):
            return "Look for a check."
        return "Look for a capture." if b.is_capture(answer) else "Look for a quiet move, not a check or a capture."
    return ideas.hint(b, answer) or facts.clue(b, answer)


def help(walk_id: str, show: bool = False) -> dict:
    """A clue for the move that is asked for, a little more each time, or the move itself."""
    walk = _load(walk_id)
    here, place = _Here(walk), walk["place"]
    b, answer = here.board(here.step.end), here.answer
    plainly = first_steps.is_one(here.plan)
    _slip(here)
    if show:
        place["found"] = "board"
        state.save_walk_place(walk_id, place)
        idea = _idea(here, b, answer)
        said = first_steps.found(here.part) if plainly else idea.says
        line = [{"uci": answer.uci(), "san": b.san(answer), "says": said, "attacks": idea.aims}]
        return _tried(
            "shown", f"Here it is. {said}" if plainly else f"It is {_san(b, answer)}. {said}", place, line=line
        )
    place["clues"] += 1
    state.save_walk_place(walk_id, place)
    more = place["clues"] > 1
    piece = [chess.square_name(answer.from_square)] if more else []
    if plainly:
        piece, to = [chess.square_name(answer.from_square)], chess.square_name(answer.to_square)
        said = "Move the marked piece to the other marked square." if more else "The marked piece is the one to move."
        return _tried("clue", said, place, highlights=[*piece, to] if more else piece)
    if place["clues"] > 2:
        said = f"It goes to {chess.square_name(answer.to_square)}."
        return _tried("clue", said, place, highlights=[*piece, chess.square_name(answer.to_square)])
    return _tried("clue", _clue(here, more=more), place, highlights=piece)


def _tried(result: str, says: str, place: dict, *, line: list | None = None, arrows: list | None = None,
           highlights: list | None = None) -> dict:  # fmt: skip
    return {"result": result, "says": says, "line": line or [], "arrows": arrows or [], "highlights": highlights or [],
            "tries": place["tries"], "choices": None}  # fmt: skip


# ---------- what a step says and shows ----------


def _san(b: chess.Board, move: chess.Move) -> str:
    return words.numbered(b.fen(), [move.uci()])


def _the(title: str) -> str:
    """The title in the middle of a sentence."""
    return f"the {title[4:]}" if title.startswith("The ") else title


def _told(here: _Here) -> list[ideas.Idea]:
    """What each move of the part is for. All of it at once: a move can take back what the one before it took."""
    told = ideas.line(here.part["fen"], here.part["moves"], here.me)
    if first_steps.is_one(here.plan):
        return [replace(i, says=first_steps.found(here.part)) for i in told]
    own = _own(here.part)
    return [replace(i, says=own.get(n, i.says)) for n, i in enumerate(told)]


def _words(here: _Here) -> str:
    """What the coach says at this step: the last move of each side, what was special about them, and the question."""
    if here.place["paused"]:
        return "We stop here. Say carry on when you are ready."
    part, step, told = here.part, here.step, _told(here)
    if first_steps.is_one(here.plan):
        before, watching = here.place["before"], here.place["how"] == "watch"
        return first_steps.words(part, asks=step.asks, told=bool(before), watching=watching)
    out, own = [_opens(here)] if here.index == 0 else [], _own(part)
    fen, ucis = here.board(here.tells).fen(), part["moves"][here.tells : step.end]
    missed = here.index > 0 and here.steps[here.index - 1].asks and not here.place["before"]
    if ucis and here.quick:
        out.append(f"{words.numbered(fen, ucis)}.")
    elif missed:
        out.append(f"It was {words.numbered(fen, ucis[:1])}.")
    elif len(ucis) > 2:
        out.append(f"First comes {words.numbered(fen, ucis[:-2])}.")
    for ply in range(here.tells, step.end):
        mine = told[ply]
        if ply == part["slip"]:
            move = _san(here.board(ply), chess.Move.from_uci(part["moves"][ply]))
            out.append(f"{move} looks natural, and it is a mistake.")
        elif here.quick:
            out += [mine.says] if ply in own or (ply == step.end - 1 and (mine.aims or mine.gives)) else []
        elif ply >= step.end - 2 or (missed and ply == step.start):
            out.append(mine.says)
        out += [text for at, text in part["remarks"] if at == ply]
        out.append(_named(here, ply + 1))
    if step.asks:
        out.append(_question(here))
        if here.walk["level"] == "new":
            out.append(_clue(here))
    elif here.last:
        out += _closes(here)
    return " ".join(o for o in out if o) or "That is all of it."


def _idea_of(plan: dict) -> knowledge.Note | None:
    """The note of a lesson on an idea: what it is stands at the start, and when it works and fails at the end."""
    note = knowledge.notes().get(plan["note"] or "")
    return note if note and note.topic in IDEAS else None


def _opens(here: _Here) -> str:
    side, own = "White" if here.me else "Black", _own(here.part).get(-1, "")
    idea = _idea_of(here.plan) if here.part is here.plan["parts"][0] else None
    about = idea.about if idea else ""
    if here.part["id"] == "moves" and here.place["how"] == "you_play":
        return f"You have {side}. Play your moves, and I answer them."
    if goal := here.part["goal"]:
        stands = "it is won" if goal == "win" else "it can be held"
        return " ".join(filter(None, [about, f"You have {side}, and {stands}.", own]))
    if here.part["id"].startswith("b") and not here.part["opens"]:
        yours = f"You have {side} here." if any(s.asks for s in here.steps) else ""
        return " ".join(filter(None, [about, yours, own]))
    usual = "Now what usually comes after it." if here.part.get("usual") else "Now one way it can go on."
    openers = {"next": usual, "other": "Now another answer that you will meet.",
               "trap": "Here is a trap worth knowing."}  # fmt: skip
    return here.part["opens"] or openers.get(here.part["id"], "")


def _named(here: _Here, length: int) -> str:
    """`That makes it the Caro-Kann Defense.` after the move that does."""
    if here.plan["opening"] is None or here.part["id"] != "moves" or length == len(here.part["moves"]):
        return ""
    family = here.plan["opening"]["name"].split(":")[0]
    own = openings.book().by_name(family)
    return f"That makes it the {family}." if own and own.uci == tuple(here.part["moves"][:length]) else ""


def _question(here: _Here) -> str:
    part, at = here.part, here.step.end
    if part["slip"] is not None and at == part["slip"] + 1:
        return "What does it allow?"
    if _makes_it(here):
        return f"The next move makes it {_the(here.plan['title'])}. What is it?"
    return "What do you play?"


def _makes_it(here: _Here) -> bool:
    """Whether the move asked for is the one that gives the opening its name."""
    part = here.part
    return here.plan["opening"] is not None and part["id"] == "moves" and here.step.end == len(part["moves"]) - 1


def _prompt(here: _Here) -> str:
    part = here.part
    if first_steps.is_one(here.plan):
        return first_steps.task(part)
    if part["slip"] is not None and here.step.end == part["slip"] + 1:
        return "Find what their mistake allows."
    if _makes_it(here):
        return f"Find the move that makes it {_the(here.plan['title'])}."
    return "What do you play?"


def _closes(here: _Here) -> list[str]:
    part, voice = here.part, facts.Voice(here.me, by_number=level.reads_numbers())
    if part["id"] == "moves" and here.plan["opening"]:
        stands = _verdict(here.plan["win"], voice) or here.plan.get("missing", "")
        return [f"That is {_the(here.plan['title'])}.", stands]
    if part["id"] == "next":
        return ["That is the main line." if part.get("usual") else "", "From here it is a normal game."]
    if part["closes"]:
        idea = _idea_of(here.plan) if part is here.plan["parts"][-1] else None
        return [part["closes"], idea.remember if idea else ""]
    slip = part["slip"] or 0
    start, end = here.board(slip), here.board(len(part["moves"]))
    if part["slip"] is not None and exchange.balance(end, here.me) > exchange.balance(start, here.me):
        return [f"In all, it wins you {exchange.won(start, part['moves'][slip:], here.me)}."]
    return []


def _verdict(win: float | None, voice: facts.Voice) -> str:
    """Stockfish's word on an opening, honest and kind. A gambit that is not sound is still a good evening."""
    if win is None:
        return ""
    stands = facts.standing(win, voice, voice.player)
    if win >= SOUND:
        return f"Stockfish has nothing against it: {stands}."
    if win >= RISKY:
        return f"One honest word: Stockfish says {stands}, so it is at its best against somebody who has not seen it."
    return f"One honest word: it is not sound, and with calm moves {stands}. In a fast game it is still good fun."


def _arrows(move: chess.Move, aims: list[str], mine: bool) -> list[dict]:
    tone = "good" if mine else "bad"
    return [{"from": chess.square_name(move.to_square), "to": square, "tone": tone} for square in aims]


def _event(here: _Here) -> dict:
    """The step as a `BoardEvent`. It is not stored: the lesson can always make it again."""
    part, step, told = here.part, here.step, _told(here)
    start, end = here.board(here.begins), here.board(step.end)
    moves, arrows, b = [], [], start.copy(stack=False)
    for ply in range(here.begins, step.end):
        move = chess.Move.from_uci(part["moves"][ply])
        moves.append({"uci": move.uci(), "san": b.san(move), "note": told[ply].says})
        arrows = _arrows(move, told[ply].aims, b.turn == here.me)
        b.push(move)
    kind = "find_move" if step.asks else "line" if moves else "position"
    event = practice._event(
        kind, end if kind == "find_move" else start, part["side"], f"{here.plan['title']}: {part['name'].lower()}",
        arrows, [], id=f"{here.walk['id']}:{part['id']}:{step.end}", moves=[] if step.asks else moves,
        prompt=_prompt(here) if step.asks else None,
        lead={"fen": start.fen(), "moves": moves} if step.asks and moves else None,
        walk={"id": here.walk["id"], "title": here.plan["title"], "how": here.place["how"], "part": part["id"],
              "part_name": part["name"], "step": here.index + 1, "steps": len(here.steps), "status": here.status},
    )  # fmt: skip
    practice.remember(here.walk["session_id"], [here.board(ply) for ply in range(here.begins, step.end + 1)])
    return event


# ---------- what can come next ----------


def _choices(here: _Here) -> dict | None:
    """At the end of a part: the next one, the same again in the player's own hands, puzzles, and a game."""
    if here.step.asks:
        return None
    walk_id, part, options = here.walk["id"], here.part, []

    def offer(label: str, tool: str, **args) -> None:
        options.append({"label": label, "message": f"{label}.", "do": {"tool": tool, "args": args}})

    ids = [p["id"] for p in here.plan["parts"]]
    if here.status == "done" and not _is_first(here.plan) and (on := _onward(here.plan)):
        offer(on[0], "whats_next", start=on[1])
    if here.plan.get("step") and part["id"] == ids[-1]:
        if not options:
            offer("What comes next?", "whats_next")
        return {"prompt": None, "options": options}
    if first_steps.is_one(here.plan):
        if part["id"] != ids[-1]:
            follows = here.plan["parts"][ids.index(part["id"]) + 1]
            offer(f"Next: {follows['name'].lower()}", "lesson_step", walk_id=walk_id, part=follows["id"])
        elif note := first_steps.after(here.plan):
            offer(f"Next: {note.title.lower()}", "teach", note=note.id, how="together")
        else:
            offer(
                "Play on from here", "start_practice_game", fen=here.board(len(part["moves"])).fen(), color=part["side"]
            )
        return {"prompt": None, "options": options}
    for after in ids[ids.index(part["id"]) + 1 :][:1]:
        name = _part_of(here.walk, after)["name"]
        labels = {"next": "Show me what comes next", "other": "Show me another answer", "trap": "Show me a trap"}
        label = labels.get(after, f"Next: {name[:1].lower()}{name[1:]}")
        offer(label, "lesson_step", walk_id=walk_id, part=after)
    if here.status == "done" and here.plan["opening"]:
        options.append(_from_memory(here.plan, part["side"]))
    if part["id"] == ids[-1] and not options and (idea := _idea_of(here.plan)) and idea.topic in WITH_PUZZLES:
        offer("Give me puzzles on it", "theme_puzzles", note=idea.id)
    shows = part["id"].startswith("b") and not part["asks"]  # what does not work is nothing to play
    if part["moves"] and here.place["how"] != "you_play" and not shows:
        mine = {"trap": "Let me play the trap", "other": "Let me play that answer"}.get(part["id"])
        offer(mine or "Let me play the moves", "lesson_step", walk_id=walk_id, how="you_play", to="start")
    if here.plan["opening"]:
        offer("Give me puzzles on it", "opening_puzzles", opening=here.plan["opening"]["name"], side=part["side"])
    if shows:
        return {"prompt": "What next?", "options": options} if options else None
    end = here.board(len(part["moves"]))
    if part["goal"]:
        offer("Let me play it out", "start_practice_game", fen=part["fen"], color=part["side"], goal=part["goal"])
    elif not end.is_game_over():
        offer("Play it against Stockfish", "start_practice_game", fen=end.fen(), color=part["side"])
    return {"prompt": "What next?", "options": options} if options else None


def _is_first(made: dict) -> bool:
    """One of the eight first lessons, which have an order of their own."""
    return first_steps.is_one(made) and not made.get("step")


def _onward(made: dict) -> tuple[str, str] | None:
    """What a lesson of the player's path leads on to, in words, and the step it is in: the next thing of its own step,
    or else the next step. The path is read after the lesson is noted as done."""
    now = path.current()
    steps = {s["id"]: s for s in now["steps"]}

    def begins(step: dict) -> bool:
        starts = [t["start"] for t in step["do"] if t["kind"] == "walk"]
        name = (made["opening"] or {}).get("name")
        return any(
            (made["note"] and s.get("note") == made["note"]) or (name and s.get("opening") == name) for s in starts
        )

    own = steps.get(made.get("step") or "") or next(filter(begins, steps.values()), None)
    if own is None:
        return None
    if own["next"] is not None:
        what = own["do"][own["next"]]["label"].removeprefix("The lesson: ").removeprefix("Play: ").replace(": ", ", ")
        return f"Next: {_the(what)}", own["id"]
    if (after := steps.get(now["now"] or "")) and after is not own:
        return f"Next step: {after['title'].rstrip('.?')}", after["id"]
    return None


def _from_memory(made: dict, side: str) -> dict:
    """The lines of an opening come back after days, and that is what keeps it. The coach makes them where there are
    none."""
    name, label = made["opening"]["name"], "Practise its lines from memory"
    if any(x["opening"]["name"] == name and x["side"] == side for x in state.list_lessons()):
        return {
            "label": label,
            "message": f"{label}.",
            "do": {"tool": "opening_lines", "args": {"opening": name, "side": side}},
        }
    return {
        "label": label,
        "message": f"Make me lines of {_the(made['title'])} as {side.title()} to play from memory.",
        "do": None,
    }


@dataclass(frozen=True)
class Now:
    """What a message about the lesson may mean at this step."""

    asks: chess.Board | None  # where a move is asked for, until it is found
    paused: bool
    choices: dict


def now(walk_id: str) -> Now:
    here = _wait_if_last(_load(walk_id))
    asks = here.board(here.step.end) if here.step.asks and not here.place["found"] else None
    return Now(asks, here.place["paused"], (here.last and _choices(here)) or {"options": []})


# ---------- for the coach ----------


def described(walk_id: str) -> list[str]:
    """The lesson as the coach reads it with the player's message, so that it can answer about the step and go on."""
    try:
        here = _Here(_load(walk_id))
    except UnknownWalkError:
        return []
    part, b = here.part, chess.Board(here.part["fen"])
    practice.remember(here.walk["session_id"], [here.board(ply) for ply in range(len(part["moves"]) + 1)])
    out = [
        f'A lesson on the board is open: "{here.plan["title"]}" ({walk_id}), part "{part["name"]}", step '
        f'{here.index + 1} of {len(here.steps)}, taken as {here.place["how"]}, {here.status}. The app said at this '
        f'step: "{_words(here)}" It waits there while you talk about something else. `lesson_step` goes on with it.',
    ]  # fmt: skip
    if here.step.asks and not here.place["found"]:
        # What the coach does not know it cannot give away: told not to say the answer, it said it.
        so_far = words.numbered(b.fen(), part["moves"][: here.step.end]) or "none yet"
        return [
            *out,
            f"The moves of this part so far: {so_far}. They are asked for the next one, and you are not told which it "
            "is: do not name one, and leave the moves that Stockfish likes out of your answer. `lesson_step` checks "
            "the move they give, and has the clue and the answer when they ask for it.",
        ]
    return [*out, f"The whole line of this part: {words.numbered(b.fen(), part['moves']) or 'a position only'}."]


def asked_for(walk_id: str) -> str | None:
    """The move that the lesson's question is about, until it is found."""
    here = _Here(_load(walk_id))
    if not here.step.asks or here.place["found"]:
        return None
    return _san(here.board(here.step.end), here.answer)

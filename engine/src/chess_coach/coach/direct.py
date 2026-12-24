"""Messages the app answers by itself, with no model: a pressed button, "next" in a lesson, a clue, "teach me the X",
"show me this on the board".

These need no judgement, only the right tool, whose words are right as they stand (`says`). So they are answered at
once, cost nothing and work the same with every coach. A rule here has to be sure of itself: whatever it does not know
word for word goes to the coach, who has the same tools.
"""

import contextlib
import re
import uuid
from dataclasses import dataclass

import chess

from chess_coach import knowledge, level, openings, state, training_plan
from chess_coach.coach import again, doing, explain, first, plan, tools, walks, watch
from chess_coach.coach import board as practice

ID = "app_"  # how the id of a tool call begins that the app made by itself


@dataclass(frozen=True)
class Do:
    tool: str
    args: dict


# ---------- what a message asks for ----------

_POLITE = re.compile(
    r"^(?:(?:ok(?:ay)?|yes|yeah|right|now|so|and|well|please|coach|can (?:yo)?u|could (?:yo)?u|let'?s)[,\s]+)+"
    r"|[\s,]+(?:please|now|then|thanks|coach)$"
)


def _plain(message: str) -> str:
    """Lower case, one line, without the full stop and the small words around a request."""
    text = " ".join(message.replace("\u2019", "'").lower().split()).strip(" .!?\"'")
    while (shorter := _POLITE.sub("", text).strip(" ,.!?")) != text:
        text = shorter
    return text


def _any(*phrases: str) -> re.Pattern:
    return re.compile("|".join(phrases))


_NEXT = _any(r"next(?: one| step| move| part)?", r"go ahead", r"move on", r"what(?:'s| is| comes)? next")
_ON = _any(r"continue", r"carry on", r"go on", r"keep going", r"resume", r"back to the lesson",
           r"(?:continue|carry on|go on)(?: with)? (?:the|our|my) lesson")  # fmt: skip
_BACK = _any(r"back", r"go back", r"previous(?: one| step| move)?", r"(?:one )?step back", r"one back")
_AGAIN = _any(r"again", r"repeat(?: that| it)?", r"once more", r"replay(?: that| it)?",
              r"(?:show|play)(?: me)?(?: that| it)? again")  # fmt: skip
_START = _any(r"start (?:over|again)", r"from the (?:start|beginning|top)", r"restart")
_PAUSE = _any(r"pause", r"stop", r"wait", r"hold on", r"hang on", r"stop (?:here|there|for a (?:moment|minute|second))",
              r"(?:one|a) (?:moment|minute|second)", r"take a break")  # fmt: skip
_CLUE = _any(r"(?:give me |i need |can i (?:have|get) )?(?:a |another |one more )?(?:bigger |small )?(?:clue|hint)",
             r"i'm stuck", r"help(?: me)?")  # fmt: skip
_ANSWER = _any(r"(?:just )?(?:show|tell|give) me(?: the)?(?: answer| solution| move| right move)?", r"i give up",
               r"i (?:don't|do not) know", r"no idea",
               r"what(?:'s| is| was) (?:it|the (?:answer|solution|move|right move))")  # fmt: skip
_HOW = {
    "together": _any(r"walk (?:me )?through it(?: together)?", r"(?:do|play) it together"),
    "you_play": _any(r"let me play(?: the moves| it)?", r"i(?:'ll| will| want to| 'd like to)? play(?: the moves| it)"),
    "watch": _any(r"(?:you )?play it(?: for me)?", r"(?:just )?show me the moves", r"let me (?:just )?watch"),
}
_ANSWERS_WITH = re.compile(r"^(?:i(?:'d| would|'ll)? play|play|maybe|is it|what about|how about|i think|try)\s+", re.I)

_WHATS_NEXT = _any(
    r"what (?:should|do|can) i (?:do|learn|study|practi[sc]e|train)(?: next| today| first)",
    r"(?:what(?:'s| is)|show me) (?:my )?(?:path|next step)", r"where (?:am|do) i (?:stand|up to|on (?:the|my) path)",
    r"what (?:should|do) i (?:learn|study)",
)  # fmt: skip
# "The plan" alone may be the plan of the game on the board, which is for the coach.
_PLAN = {
    "today": _any(r"what(?:'s| is)(?: on)?(?: in)? (?:the|my) (?:training )?plan (?:for )?today",
                  r"what(?:'s| is) on (?:for )?today", r"today's (?:plan|training)"),
    "tomorrow": _any(r"what(?:'s| is)(?: on)?(?: in)? (?:the|my) (?:training )?plan (?:for )?tomorrow",
                     r"what(?:'s| is) on (?:for )?tomorrow", r"tomorrow's (?:plan|training)",
                     r"what (?:should|do|am) i (?:do|doing|train|study|practi[sc]e|learn) tomorrow"),
    "all": _any(r"(?:what(?:'s| is)|show me|tell me|give me) (?:again )?(?:my|our) (?:training )?plan(?: again)?",
                r"(?:what(?:'s| is)|show me) the training plan"),
}  # fmt: skip
_TEACH = re.compile(
    r"(?:teach me|show me|walk me through|take me through|i(?:'d like| want| would like)? to learn|learn me|learn)"
    r"(?: about| how to play| to play)?\s+(?P<name>.+)"
)
_AGAINST = re.compile(r"^(?:how to (?:play|meet) )?against ")
_SIDE = re.compile(r"\s+(?:as|for|with) (white|black)$")
_ARTICLE = re.compile(r"^(?:the|a|an) ")


def find(message: str, parsed: practice.BoardState | None, session_id: str) -> Do | None:
    """What the app does about this message by itself, or None when it is for the coach."""
    text = _plain(message)
    if not text or first.in_trouble(message) or (parsed and parsed.answer):
        return None
    if pressed := _pressed(message, parsed, session_id):
        return pressed
    solving = parsed is not None and parsed.mode == "puzzle"  # "next" is then the next puzzle
    if parsed and parsed.walk and (not solving or "lesson" in text) and (do := _in_a_lesson(message, text, parsed)):
        return do
    if line := again.find(text, parsed, session_id):  # before the puzzle, where "show me" alone asks for the answer
        return Do(again.TOOL, line)
    if parsed and (puzzle := practice.puzzle_beneath(parsed, session_id)) and (do := _in_a_puzzle(text, puzzle)):
        return do
    if _WHATS_NEXT.fullmatch(text) and (parsed is None or not parsed.moves):  # over a game it asks for a move
        return Do("whats_next", {})
    if rated := level.named(message, alone=True):
        return Do("set_level", {"rating": rated[0]} | ({"site": rated[1]} if rated[1] else {}))
    for day, asked in _PLAN.items():
        if asked.fullmatch(text) and (parsed is None or not parsed.moves) and training_plan.current():
            return Do("training_plan", {"tell": day})
    return _to_teach(text)


def _pressed(message: str, parsed: practice.BoardState | None, session_id: str) -> Do | None:
    """The button with these words, among those the coach gave last and those of the lesson on the board."""
    offered = []
    turns = [t for t in state.chat_turns(session_id) if t["status"] != "running"]
    if turns:
        offered += [e["data"] for e in turns[-1]["events"] if e["event"] == "choices"]
    if parsed and parsed.walk:
        with contextlib.suppress(walks.WalkError):
            offered.append(walks.now(parsed.walk).choices)
    for option in (o for one in offered for o in one["options"]):
        if option["do"] and _plain(option["message"]) == _plain(message):
            return Do(option["do"]["tool"], option["do"]["args"])
    return None


def _in_a_lesson(message: str, text: str, parsed: practice.BoardState) -> Do | None:
    """A word that moves the lesson on, or a move for the question it asks."""
    walk = {"walk_id": parsed.walk}
    try:
        now = walks.now(parsed.walk or "")
    except walks.WalkError:
        return None
    there = practice.on_a_step(parsed)

    def go(to: str) -> Do:
        return Do("lesson_step", walk | {"to": to})

    if _ON.fullmatch(text) or _NEXT.fullmatch(text):
        return go("next" if there and not now.paused else "again")
    if _BACK.fullmatch(text):
        return go("back" if there else "again")
    if not there:  # the rest is about what is on the board, and that is something else
        return None
    for said, to in ((_AGAIN, "again"), (_START, "start"), (_PAUSE, "pause")):
        if said.fullmatch(text):
            return go(to)
    for how, said in _HOW.items():
        if said.fullmatch(text):
            return Do("lesson_step", walk | {"how": how})
    if now.asks is None:
        return None
    if _CLUE.fullmatch(text):
        return go("clue")
    if _ANSWER.fullmatch(text):
        return go("answer")
    move = _move(now.asks, message)
    return Do("lesson_step", walk | {"move": move}) if move else None


def _move(board: chess.Board, message: str) -> str | None:
    """The move a message is, when it is nothing else: "Nxf7", "nxf7", "I play Nxf7!"."""
    text = _ANSWERS_WITH.sub("", message.strip()).strip(" .!?")
    for way in (text, text[:1].upper() + text[1:], text.lower()):
        try:
            return practice.parse_move(board, way).uci()
        except ValueError:
            continue
    return None


def _in_a_puzzle(text: str, parsed: practice.BoardState) -> Do | None:
    solving = (parsed.puzzle or {}).get("status") == "solving"
    if solving and _CLUE.fullmatch(text):
        return Do("puzzle_clue", {"more": bool(re.search("another|more|bigger", text))})
    last = _plain(re.split(r"[.!?\n]+\s*(?=\S)", text)[-1])  # "I have tried for ages. Just tell me the answer."
    gives_up = _ANSWER.fullmatch(last) and re.search("answer|solution|give up", last)
    if solving and (gives_up or _ANSWER.fullmatch(text)):
        return Do("puzzle_answer", {})
    if solving and text == _plain(watch.LOOKING):
        return Do("keep_looking", {})
    if not solving and text in (_plain(watch.LIKE_IT), _plain(watch.LIKE_THEM)):
        return Do("more_like_it", {})
    return None


def _to_teach(text: str) -> Do | None:
    """ "teach me the Alien Gambit", when there is exactly one thing of that name."""
    found = _TEACH.fullmatch(text)
    if not found:
        return None
    name, side = found["name"], None
    if m := _SIDE.search(name):
        name, side = name[: m.start()], m[1]
    against = bool(_AGAINST.match(name))
    name = _ARTICLE.sub("", _AGAINST.sub("", name))
    try:
        known = plan.named(name)
    except openings.BookMissingError:
        return None
    if known is None:
        return None
    if against:
        if not isinstance(known, openings.Opening):
            return None
        side = "black" if known.mover == "white" else "white"
    args = {"opening": known.name} if isinstance(known, openings.Opening) else {"note": known.id}
    how = {"how": "together"} if " me through " in text else {}
    return Do("teach", args | ({"side": side} if side else {}) | how)


# ---------- doing it ----------


def _clue(args: dict, parsed: practice.BoardState, _: str) -> dict:
    clue = practice.clue(parsed, more=args["more"])
    if clue is None:
        raise practice.Refused("There is no clue for this position.")
    return {"says": clue, "summary": "Gave a clue"}


def _mistake_puzzles(args: dict, session_id: str) -> dict:
    """The work on a mistake they repeat, for the button under what they get wrong."""
    made = tools.build_training_set({"count": 8, "pattern": args["pattern"]}, session_id)
    return made | {"says": f"Here are {made['set']['count']} puzzles on it."}  # the app says the rationale of a set


def _theme_puzzles(args: dict, session_id: str) -> dict:
    """Puzzles on the idea of a lesson, for the button at its end."""
    made = tools.build_training_set({"count": 8, "themes": [knowledge.notes()[args["note"]].themes[0]]}, session_id)
    return made | {"says": f"Here are {made['set']['count']} puzzles on it."}


def _show_better(args: dict, parsed: practice.BoardState | None, session_id: str) -> dict:
    """What was better than the move they asked about, played on their board, for the button under the answer."""
    practice.remember(session_id, [chess.Board(args["fen"])])  # it was, unless the server has restarted since
    if parsed:
        practice.seat(parsed, session_id)
    found = explain.explain_move(args, session_id, show=True)
    return {"board": found["board"], "says": found["answer"], "summary": found["summary"]}


def _opening_lines(args: dict, _: str) -> dict:
    """The lines of an opening that are kept to be played from memory, the newest of them."""
    found = next(x for x in state.list_lessons()
                 if x["opening"]["name"] == args["opening"] and x["side"] == args["side"])  # fmt: skip
    says = "Here are its lines. Play each of them from memory, and it comes back to you after some days."
    return {"lesson": found, "says": says, "summary": f'Opened "{found["title"]}"'}


# What only the app does. Everything else is one of the coach's own tools.
_OWN = {
    "puzzle_clue": _clue,
    "puzzle_answer": lambda args, parsed, session: watch.answer(parsed, session),
    "more_like_it": lambda args, parsed, session: watch.more_like_it(parsed, session),
    "keep_looking": lambda args, parsed, session: {"says": "Take your time.", "summary": "Waiting"},
    again.TOOL: lambda args, parsed, session: again.show(args, parsed, session),
    "show_better": lambda args, parsed, session: _show_better(args, parsed, session),
    "opening_puzzles": lambda args, parsed, session: doing.opening_puzzles(args, session),
    "mistake_puzzles": lambda args, parsed, session: _mistake_puzzles(args, session),
    "theme_puzzles": lambda args, parsed, session: _theme_puzzles(args, session),
    "opening_lines": lambda args, parsed, session: _opening_lines(args, session),
}


def new_id() -> str:
    return f"{ID}{uuid.uuid4().hex[:12]}"


def run(do: Do, parsed: practice.BoardState | None, session_id: str) -> tuple[dict, bool]:
    """(what the tool returns, whether it worked). When it did not, the message is for the coach after all."""
    if parsed and do.tool in ("puzzle_clue", "puzzle_answer"):
        parsed = practice.puzzle_beneath(parsed, session_id)
    if own := _OWN.get(do.tool):
        takes = {"type": "object", "properties": dict.fromkeys(do.args, True)}  # written here, so all are right
        spec = tools.Spec(do.tool, "", takes, {}, lambda args, session: own(args, parsed, session))
    else:
        spec = next(s for s in tools.specs("app") if s.name == do.tool)
    if fen := do.args.get("fen"):  # the position of a button is the app's own, also after the server has restarted
        with contextlib.suppress(ValueError):  # what is no position is left to the tool, which says so
            if (at := chess.Board(str(fen))).is_valid():
                practice.remember(session_id, [at])
    payload, ok = tools.run(spec, do.args, session_id, board=True)
    return payload, ok and bool(payload.get("says"))


def by_itself(turn: dict) -> bool:
    """Whether the app answered this turn of a stored conversation."""
    return any(e["event"] == "tool_end" and e["data"]["id"].startswith(ID) and e["data"]["ok"] for e in turn["events"])

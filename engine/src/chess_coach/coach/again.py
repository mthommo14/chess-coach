""" "Show me this on the board": the line that the last answer was about, put there by the app with no model.

The coach was asked for it twice, because what came was the position once more, or the better move in place of the line
that punishes theirs. What the last answer was about is written down, so nobody has to guess it: the line it put on the
board, or else the longest line in its words. When the board shows that line already, the app says so.
"""

import contextlib
import re

import chess

from chess_coach import harness, state
from chess_coach.coach import board as practice
from chess_coach.coach import lines
from chess_coach.words import numbered

ANSWER = harness.step("answer")
HERE = ANSWER.words("here it is", "line")
THERE = ANSWER.words("it is there already", "line")
TOOL = "show_again"

_IT = r"(?:it|this|that|them|these|those|(?:this|that|the) line|(?:these|those|the) moves|(?:this|that) (?:one|move))"
_BOARD = (
    r"on (?:the|my|a|this) (?:\w+ )?board"
    r"(?:(?: that is| that's| thats| which is)? (?:up|open|here|there|on (?:show|screen|the screen))(?: right)?)?"
)
_HOW = rf"(?:{_BOARD}|on (?:here|there|it)|here|there|to me|for me|move by move|step by step|as well|too|again)"
_ASKS = re.compile(
    rf"(?:just )?show(?: me)?(?: {_IT})?(?: {_HOW})*"
    rf"|(?:let me|(?:i want|i'd like|i would like) to|can i|could i|may i) see(?: {_IT})?(?: {_HOW})*"
    rf"|(?:put|play|draw|set|do) {_IT}(?: (?:up|out|through|down))?(?: {_HOW})* {_BOARD}(?: {_HOW})*"
    rf"|play {_IT} (?:out|through)(?: {_HOW})*|{_BOARD}"
    rf"|(?:what|how) (?:does|would|did) {_IT} look(?: like)? {_BOARD}|what (?:does|would|did) {_IT} look like"
)


def find(text: str, parsed: practice.BoardState | None, session_id: str) -> dict | None:
    """The line a message like that asks for, as `show` takes it, or None when it asks for something else or there is
    none. `text` is the message in lower case without its small words (`direct.py`)."""
    if not _ASKS.fullmatch(text):
        return None
    puzzle = practice.puzzle_beneath(parsed, session_id) if parsed else None
    unsolved = practice.still_unsolved(puzzle)
    turns = [t for t in state.chat_turns(session_id) if t["status"] != "running"]
    for i, turn in reversed(list(enumerate(turns))):
        if unsolved and puzzle and _puzzle_of(turns[: i + 1]) != puzzle.puzzle["puzzle_id"]:
            return None  # that was about something else, and here "show me" asks for the answer
        shown = [e["data"] for e in turn["events"] if e["event"] == "board"]
        if found := next((b for b in reversed(shown) if b["kind"] == "line" and not b.get("walk")), None):
            if unsolved and unsolved.told_by(found):
                return None
            return {"event_id": found["id"], "again": "again" in text.split()}
        if not shown and any(e["event"] == "tool_start" and e["data"]["name"] == TOOL for e in turn["events"]):
            continue  # it said that the line is there, so the answer meant is the one before
        told = _in_words(turn, parsed)
        return None if told and unsolved and unsolved.told_by(told) else told
    return None


def show(args: dict, parsed: practice.BoardState | None, session_id: str) -> dict:
    """The line on the board, or that it is there."""
    if parsed is not None:
        practice.seat(parsed, session_id)
    if event_id := args.get("event_id"):
        event = state.get_board_event(event_id)
        if event is None:
            raise practice.Refused("That line is not kept any more.")
        if parsed is not None and parsed.event_id == event_id and not args["again"]:
            return {"says": _say(THERE, event), "summary": "It is on the board"}
        event |= {"id": state.new_id("board"), "place": "over"}
        state.save_board_event(event, session_id)
    else:
        side = "white" if practice.player_side(session_id) in (None, chess.WHITE) else "black"
        caption = f"{numbered(args['fen'], args['moves'][:1])} and what follows."
        event = practice.told_line(args["fen"], args["moves"], side, caption, session_id)
    return {"board": event, "says": _say(HERE, event), "summary": "Put the line on the board"}


def last_line(session_id: str) -> list[chess.Board]:
    """The positions of the line that the last answer put on the board."""
    ended = [t for t in state.chat_turns(session_id) if t["status"] != "running"]
    shown = [e["data"] for e in ended[-1]["events"] if e["event"] == "board" and e["data"]["moves"]] if ended else []
    if not shown:
        return []
    out = [chess.Board(shown[-1]["fen"])]
    for move in shown[-1]["moves"]:
        out.append(out[-1].copy(stack=False))
        out[-1].push_uci(move["uci"])
    return out


def _say(words: str, event: dict) -> str:
    """With the moves as far as the board plays them by itself."""
    ucis = [m["uci"] for m in event["moves"][: event.get("point") or None]]
    return harness.fill(words, line=numbered(event["fen"], ucis))


def _puzzle_of(turns: list[dict]) -> str | None:
    """The puzzle that the last of these turns was about. While a line lies over it the app sends only the line."""
    for turn in reversed(turns):
        sent = turn["board"] or {}
        if sent.get("puzzle") or sent.get("mode") != "line":
            return (sent.get("puzzle") or {}).get("puzzle_id")
    return None


def _in_words(turn: dict, parsed: practice.BoardState | None) -> dict | None:
    """The longest line of moves in an answer, from the board it was told about. The board of now may be another one,
    on which the same moves are legal too."""
    reader = lines.Reader()
    then = parsed
    if turn["board"]:
        with contextlib.suppress(practice.BoardError):
            then = practice.parse_state(turn["board"])
    if then:
        reader.stood([*then.path(), then.screen])
    said = "".join(e["data"]["text"] for e in turn["events"] if e["event"] == "text_delta")
    reader.learn([turn["message"], said, *(e["data"] for e in turn["events"])])
    start, moves = max(reader.lines_in(said), key=lambda line: len(line[1]), default=(None, []))
    return {"fen": start.fen(), "moves": [m.uci() for m in moves]} if start and len(moves) > 1 else None

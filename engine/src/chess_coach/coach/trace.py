"""How the coach came to an answer, kept beside it, so that a bad answer can be put down to the step that caused it.

`chat.py` begins one for every turn, on Claude and on a paid model alike. Whatever happens in the turn is noted where it
happens, without anything being passed around: `note` finds the turn by itself, also in a thread, and does nothing where
there is none, such as in a tool that another program calls. `turn_traces` holds one row for each turn, with the number
the turn has in `chat_history`, where the question and the answer are. It is deleted with the conversation.

The steps, in the order they happened. Each has `step`, `at` (seconds since the question came) and, where it took any,
`seconds` and `usd`:

- `rules`     `version`: the mark of the words and numbers it was made by (`harness.version`). `build`: the version of
              ChessBrain that answered (`build.py`), which older turns do not have. Always the first.
- `coach`     `model`: who answers. `level`: how well the player played then (`level.py`). `prompt`: the question as the
              coach got it, with the board described before it.
- `search`    `stream`, `query`, `found`: how many candidates came of it.
- `items`     `stream`, and `items`: every candidate with `id`, `title`, `ranks`, `jev` (how sure it was that the answer
              needs it, or null when it was not asked), `taken`, `why` it was not, and `words`.
- `context`   `text`: what the coach was given of all that. `words`: how many.
- `tools`     `offered`: the names of the tools it could use. `left_out`: those it was not told about.
- `tool`      `name`, `args`, `ok` and `result` as the coach read it, without the board that it only showed.
- `jev`       `what` was decided, `questions`: how many, and `failed`: why there was no answer.
- `model`     `what` it was asked for, `provider`, and the tokens: `fresh`, `cached`, `written`.
- `sent_back` `said`: an answer the player did not get, and `problem`: what was wrong with it.

Only `chess-coach traces` shows them, on the machine that has the data. No address of the API gives them out.
"""

import json
import time
from collections.abc import Iterator
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any

from chess_coach import build, harness, state
from chess_coach.coach import messages
from chess_coach.coach.messages import kind

LONGEST = harness.step("trace").count("longest result")
FOR_THE_APP = ("board", "choices", "play", "watch", "level", "under")  # what a tool returns to be shown, not read


@dataclass
class Trace:
    began: float = field(default_factory=time.monotonic)
    steps: list[dict] = field(default_factory=list)
    open_tools: dict[str, tuple[str, dict]] = field(default_factory=dict)
    since: float = 0.0  # when the tool that runs now began


_turn: ContextVar[Trace | None] = ContextVar("turn_trace", default=None)


def begin() -> Trace:
    found = Trace()
    _turn.set(found)
    return found


def note(step: str, **what: Any) -> None:
    """Something that has just happened."""
    if (turn := _turn.get()) is None:
        return
    if "seconds" in what:
        what["seconds"] = round(what["seconds"], 2)
    turn.steps.append({"step": step, "at": round(time.monotonic() - turn.began, 2), **what})


def hear(msg: Any, usd: float = 0.0) -> None:
    """What a message of the coach says about its tools, and Claude's about what it used. `usd` is what Claude's
    answer cost when a key paid for it."""
    if (turn := _turn.get()) is None:
        return
    if kind(msg) == "AssistantMessage":
        for block in msg.content:
            if kind(block) == "ToolUseBlock":
                turn.open_tools[block.id] = block.name.rpartition("__")[2], dict(block.input)
                turn.since = time.monotonic()
    elif kind(msg) == "UserMessage" and isinstance(msg.content, list):
        for block in msg.content:
            if kind(block) == "ToolResultBlock" and block.tool_use_id in turn.open_tools:
                name, args = turn.open_tools.pop(block.tool_use_id)
                took, turn.since = time.monotonic() - turn.since, time.monotonic()
                note("tool", name=name, args=args, ok=not block.is_error, result=_read(block.content), seconds=took)
    elif kind(msg) == "ResultMessage" and not isinstance(msg, messages.ResultMessage):
        used = msg.usage or {}
        fresh = (used.get("input_tokens") or 0) + (used.get("cache_creation_input_tokens") or 0)
        note("model", what="the answer", provider="Claude", fresh=fresh, written=used.get("output_tokens") or 0,
             cached=used.get("cache_read_input_tokens") or 0, usd=usd,
             seconds=(getattr(msg, "duration_api_ms", None) or 0) / 1000)  # fmt: skip


def _read(content: Any) -> str:
    """A tool's result as the coach reads it."""
    if isinstance(content, list):
        content = "".join(c.get("text", "") for c in content if isinstance(c, dict))
    text = str(content or "")
    try:
        told = json.loads(text)
    except ValueError:
        told = None
    if isinstance(told, dict):
        text = json.dumps({k: v for k, v in told.items() if k not in FOR_THE_APP}, ensure_ascii=False)
    return text if len(text) <= LONGEST else f"{text[:LONGEST]} ... ({len(text) - LONGEST} characters more)"


def keep(turn: Trace, turn_id: int, session_id: str) -> None:
    """Store it, once the turn has ended."""
    took = round(time.monotonic() - turn.began, 2)
    steps = [{"step": "rules", "at": 0.0, "version": harness.version(), "build": build.current()}, *turn.steps]
    with state.connect() as con:
        con.execute(
            "INSERT INTO turn_traces (id, session_id, seconds, usd, steps_json) VALUES (?, ?, ?, ?, ?)",
            (turn_id, session_id, took, usd(steps), json.dumps(steps, ensure_ascii=False)),
        )


def usd(steps: list[dict]) -> float:
    return sum(s.get("usd") or 0 for s in steps)


# ---------- reading them ----------


def _rows(where: str, params: tuple) -> list[dict]:
    sql = (
        "SELECT t.*, h.message, h.board_json, h.status, h.events_json, h.created_at FROM turn_traces t "
        f"JOIN chat_history h ON h.id = t.id {where}"
    )
    with state.connect() as con:
        return [
            {
                "id": r["id"], "session_id": r["session_id"], "created_at": r["created_at"], "status": r["status"],
                "question": r["message"], "board": json.loads(r["board_json"]) if r["board_json"] else None,
                "answer": _answer(json.loads(r["events_json"])), "seconds": r["seconds"], "usd": r["usd"],
                "steps": json.loads(r["steps_json"]),
            }
            for r in con.execute(sql, params)
        ]  # fmt: skip


def _answer(events: list[dict]) -> str:
    return "".join(e["data"]["text"] for e in events if e["event"] == "text_delta")


def last(limit: int) -> list[dict]:
    """The turns answered last, the newest first."""
    return _rows("ORDER BY t.id DESC LIMIT ?", (limit,))


def of(session_id: str) -> list[dict]:
    """Every turn of a conversation, in order."""
    return _rows("WHERE t.session_id = ? ORDER BY t.id", (session_id,))


def read(turn_id: int) -> dict | None:
    return next(iter(_rows("WHERE t.id = ?", (turn_id,))), None)


# ---------- in words ----------


def in_a_line(turn: dict) -> str:
    """For the list: when, what it took, and the question."""
    taken = sum(i["taken"] for s in turn["steps"] if s["step"] == "items" for i in s["items"])
    tools = [s["name"] for s in turn["steps"] if s["step"] == "tool"]
    asked = " ".join(turn["question"].split()) or "(a move on the board)"
    return (
        f"{turn['id']:>5}  {turn['created_at'][:16].replace('T', ' ')}  {turn['seconds']:5.1f} s  "
        f"{100 * turn['usd']:.3f} cents  {taken} passages  {', '.join(tools) or 'no tools'}\n"
        f"       {asked[:100]}{'...' if len(asked) > 100 else ''}"
    )


def in_words(turn: dict) -> str:
    """One turn from the question to the answer."""
    out = [
        f"Turn {turn['id']}, {turn['created_at'][:16].replace('T', ' ')} UTC, {turn['status']}, "
        f"{turn['seconds']:.1f} seconds, {100 * turn['usd']:.3f} cents",
        f"\nThe player wrote:\n{_in(turn['question'] or '(a move on the board)')}",
    ]
    for step in turn["steps"]:
        out += _step(step)
    return "\n".join([*out, f"\nThe player read:\n{_in(turn['answer'] or '(nothing)')}"])


def _step(s: dict) -> Iterator[str]:
    took = f", {s['seconds']:.2f} s" if s.get("seconds") else ""
    paid = f", {100 * s['usd']:.4f} cents" if s.get("usd") else ""
    head = f"\n[{s['at']:.2f} s] "
    match s["step"]:
        case "rules":
            made = f", by the version {s['build']} of ChessBrain" if s.get("build") else ""
            yield f"{head}Made by the rules with the mark {s['version']}{made}"
        case "coach":
            yield f"{head}{s['model']} answers. It was sent:\n{_in(s['prompt'])}"
        case "search":
            yield f'{head}Searched {s["stream"]} for "{s["query"]}": {s["found"]} candidates{took}'
        case "items":
            taken = [i for i in s["items"] if i["taken"]]
            yield f"{head}Of {len(s['items'])} candidates from {s['stream']}, {len(taken)} were taken:"
            for i in sorted(s["items"], key=lambda i: (not i["taken"], -(i["jev"] or 0))):
                sure = "  - " if i["jev"] is None else f"{i['jev']:.2f}"
                ranks = ", ".join(f"{way} {n}" for way, n in (i.get("ranks") or {}).items() if n is not None)
                why = "" if i["taken"] else f", left out: {i['why']}"
                yield f"    {'+' if i['taken'] else ' '} {sure}  {i['id']}  ({ranks or 'no ranks'}{why})"
        case "context":
            yield f"{head}Given to the coach, {s['words']} words:\n{_in(s['text'])}"
        case "tools":
            yield f"{head}{len(s['offered'])} tools to use" + (
                f", without {', '.join(s['left_out'])}" if s["left_out"] else ""
            )
        case "tool":
            args = json.dumps(s["args"], ensure_ascii=False)
            yield f"{head}{s['name']} {args}{'' if s['ok'] else ' FAILED'}{took}\n{_in(s['result'])}"
        case "jev":
            yield f"{head}Jev on {s['what']}, {s['questions']} questions{took}{paid}" + (
                f": no answer, {s['failed']}" if s["failed"] else ""
            )
        case "model":
            yield (
                f"{head}{s['provider']} for {s['what']}{took}{paid}: "
                f"{s['fresh']} tokens read, {s['cached']} from its cache, {s['written']} written"
            )
        case "sent_back":
            yield f"{head}Not shown to the player:\n{_in(s['said'])}\n    because:\n{_in(s['problem'])}"
        case other:
            yield f"{head}{other}: {json.dumps({k: v for k, v in s.items() if k not in ('step', 'at')})}"


def _in(text: str) -> str:
    return "\n".join(f"    {line}" for line in str(text).splitlines())

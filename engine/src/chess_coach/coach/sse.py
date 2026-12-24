"""Translation from the coach's messages (`messages.py`, or the Claude Agent SDK's) to the chat stream's
server-sent events (docs/api.md)."""

import json
import re
from typing import Any

from chess_coach.coach import lines, messages, unsolved
from chess_coach.coach.messages import ResultMessage, kind
from chess_coach.coach.tools import LABELS, SERVER, SHOWN

PING = ": ping\n\n"
TOOL_PREFIX = f"mcp__{SERVER}__"


def sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False, separators=(',', ':'))}\n\n"


def short_name(name: str) -> str:
    return name.removeprefix(TOOL_PREFIX)


def _tool_payload(content: Any) -> dict:
    """The JSON our tools return, from a ToolResultBlock's content (a string or a list of content blocks)."""
    if isinstance(content, list):
        content = "".join(c.get("text", "") for c in content if isinstance(c, dict))
    if not isinstance(content, str):
        return {}
    try:
        payload = json.loads(content)
    except ValueError:
        return {"summary": content[:120]}
    return payload if isinstance(payload, dict) else {}


NAMES = {"set": "puzzle_set"}  # the events that are not called what the field of the tool's result is
WRAPPED = ("set", "lesson", "level")  # these come as {"set": ...}, the others as they are
TO_ITSELF = 80  # characters: words so short, and then a tool, are the coach talking to itself ("Now to move 12.")
# Unless there is a second sentence and they speak to the player. After a colon it is still the first.
MORE = re.compile(r"[.!?][\"')*]*\s+\S|\n")
TO_THE_PLAYER = re.compile(r"\byou", re.I)
# "Terms need search_knowledge first." may also stand before the answer with no tool between them.
# Only the real names: "You beat chess_lover on Tuesday." is for the player.
NAMES_A_TOOL = re.compile(
    rf"^[^.!?\n]*\b(?:\w+__)?(?:{'|'.join(name for name in LABELS if '_' in name)})\b[^.!?\n]*(?:[.!?]+\s+|\n+)"
)


class Translator:
    """Feed messages in order; get (event, data) pairs out. One instance per turn."""

    def __init__(self) -> None:
        self.open_tools: dict[str, str] = {}
        self.block_streamed = False  # text deltas already sent for the current text block
        self.sent_text = False
        self.tool_since_text = False
        self.said = ""  # its words since it last looked something up
        self.after: str | None = None  # what it writes when it has answered and given its buttons, which may be the
        # answer once more (`_held`)
        self.lines: lines.Reader | None = None  # plays the lines in a model's words through before they are passed on
        self.guard: unsolved.Guard | None = None  # keeps the move of an unsolved puzzle out of them
        self.waiting: str | None = None  # the first words of a text, until it is plain that they are for the player
        self.to_itself = ""  # words before a tool, for when no others come
        self.interrupted = False
        self.finished = False
        self.under = ""  # what goes under the words as a tool wrote it, such as a PGN
        self.choices: dict | None = None  # kept to the end, because they belong to the words that come before them
        self.told: list[tuple[str, dict]] = []  # what the tools returned, for `offers.py`
        self.result: ResultMessage | None = None
        self.problem: str | None = None  # why Claude did not answer, when it says so
        self.used_up_until: int | None = None  # when its plan can be used again, if it said that it cannot be now

    def _text(self, text: str) -> list[tuple[str, dict]]:
        if text and self.after is not None:
            self.after += text
            return []
        if not text:
            return []
        self.said += text
        if self.sent_text and self.tool_since_text:
            text = "\n\n" + text.lstrip("\n")  # new paragraph after tool calls
        self.sent_text, self.tool_since_text = True, False
        return [("text_delta", {"text": text})]

    def _streamed(self, text: str) -> list[tuple[str, dict]]:
        """Words as the model writes them. The first few wait until more follow, a third of a second at the most."""
        if self.waiting is not None:
            self.waiting += text
            spoken = MORE.search(self.waiting) and TO_THE_PLAYER.search(self.waiting)
            if len(self.waiting) <= TO_ITSELF and not spoken:
                return []
            text, self.waiting = NAMES_A_TOOL.sub("", self.waiting), None
        text = self.lines.feed(text) if self.lines else text
        return self._text(self.guard.feed(text) if self.guard else text)

    def whole(self, text: str = "") -> list[tuple[str, dict]]:
        """The last words of a text, with those that were still held back."""
        text, self.waiting = NAMES_A_TOOL.sub("", self.waiting or "") + text, None
        text = self.lines.feed(text) + self.lines.end() if self.lines else text
        return self._text(self.guard.feed(text) + self.guard.end() if self.guard else text)

    def _before(self, tool: str) -> list[tuple[str, dict]]:
        """A tool follows. A short sentence before it was not for the player, unless its buttons belong to it."""
        if self.waiting and tool != "offer_choices":
            self.to_itself, self.waiting = self.waiting, None
        return self.whole()

    def _held(self) -> list[tuple[str, dict]]:
        """The words that came after its buttons, unless they say the same again."""
        text, self.after = self.after, None
        return self._text(text) if text and not _says_again(text, self.said) else []

    def feed(self, msg: Any) -> list[tuple[str, dict]]:
        out: list[tuple[str, dict]] = []
        what = kind(msg)
        self.used_up_until = messages.used_up_until(msg) or self.used_up_until
        if what == "StreamEvent":
            ev = msg.event
            step = ev.get("type")
            block = ev.get("content_block") or {}
            if step == "content_block_start" and block.get("type") == "text":
                self.block_streamed, self.waiting = False, ""
            elif step == "content_block_start" and block.get("type") == "tool_use":
                out += self._before(short_name(block.get("name", "")))
            elif step == "message_delta" or (step == "content_block_stop" and self.waiting is None):
                out += self.whole()
            elif step == "content_block_delta" and ev.get("delta", {}).get("type") == "text_delta":
                text = ev["delta"].get("text", "")
                if text:
                    out += self._streamed(text)
                    self.block_streamed = True
        elif what == "AssistantMessage" and msg.error:
            self.problem = msg.error  # its text is Claude Code's own ("Please run /login"), not the coach's
        elif what == "AssistantMessage":
            for block in msg.content:
                if kind(block) == "TextBlock":
                    if not self.block_streamed:  # no partial events for this block: send it whole
                        out += self.whole(block.text)
                    self.block_streamed = False
                elif kind(block) == "ToolUseBlock":
                    name = short_name(block.name)
                    out += self._before(name)
                    out += self._held()
                    if name != "offer_choices":
                        self.said = ""
                    elif len(self.said) > TO_ITSELF:
                        self.after = ""
                    self.open_tools[block.id] = name
                    self.tool_since_text = True
                    out.append(("tool_start", {"id": block.id, "name": name, "label": LABELS.get(name, "Working")}))
        elif what == "UserMessage" and isinstance(msg.content, list):
            for block in msg.content:
                if kind(block) != "ToolResultBlock":
                    continue
                name = self.open_tools.pop(block.tool_use_id, None)
                if self.interrupted and block.is_error:
                    # Claude Code answers a tool call cut off by an interrupt with its own rejection text,
                    # which is not for the player; the contract's word for it is "Stopped".
                    out.append(("tool_end", {"id": block.tool_use_id, "ok": False, "summary": "Stopped"}))
                    continue
                payload = _tool_payload(block.content)
                if self.lines:
                    self.lines.learn({k: v for k, v in payload.items() if k != "how_to"})
                ok = not block.is_error
                # What a failed call says is written for the coach, which reads it and tries again.
                summary = str(payload.get("summary") or "Done")[:160] if ok else "That did not work"
                out.append(("tool_end", {"id": block.tool_use_id, "ok": ok, "summary": summary}))
                if ok:
                    self.told.append((name or "", payload))
                    out += self._shown(SHOWN.get(name or "", ()), payload)
        elif what == "ResultMessage":
            self.result = msg
            if msg.is_error and not self.interrupted:
                out += self.finish(error_for_result(msg, self.problem, self.used_up_until))
        return out

    def _shown(self, fields: tuple[str, ...], payload: dict) -> list[tuple[str, dict]]:
        """What the app shows of a result."""
        out = []
        for field in fields:
            if not isinstance(found := payload.get(field), dict):
                continue
            if field == "choices":
                self.choices = found
            elif field == "under":
                self.under = found["text"]
            else:
                out.append((NAMES.get(field, field), {field: found} if field in WRAPPED else found))
        return out

    def finish(self, failed: dict | None = None) -> list[tuple[str, dict]]:
        """Close tool calls that never got a result (for example after an interrupt), and give the last words and the
        buttons for what was said. When the turn `failed`, why it did comes last. It is done once: nothing follows."""
        if self.finished:
            return []
        self.finished = True
        out = self.whole() + ([] if self.interrupted else self._held())
        if not self.sent_text and not self.interrupted and not failed:
            out += self.whole(self.to_itself)
        out += [("tool_end", {"id": i, "ok": False, "summary": "Stopped"}) for i in self.open_tools]
        self.open_tools.clear()
        if self.under and not self.interrupted:
            self.tool_since_text = True  # a paragraph of its own
            out += self._text(self.under)
        if failed:
            out.append(("error", failed))
        elif self.choices and self.sent_text and not self.interrupted:
            out.append(("choices", self.choices))
        return out


def _says_again(text: str, said: str) -> bool:
    """Whether most of its words were said before."""
    words, before = (set(re.findall(r"\w+", t.lower())) for t in (text, said))
    return len(words & before) >= len(words) / 2


def error_for_result(msg: ResultMessage, problem: str | None = None, used_up_until: int | None = None) -> dict:
    status, claude = msg.api_error_status, not isinstance(msg, messages.ResultMessage)
    if not claude and status in (401, 402, 403):  # there is no login to renew
        return {"code": "unavailable", "message": "The coach's model did not accept the request: its key was refused "
                "or its credit is used up."}  # fmt: skip
    if status in (401, 403) or problem == "authentication_failed":
        return {"code": "signed_out", "message": "The coach is not signed in to Claude."}
    if claude and (problem == "rate_limit" or status == 429):
        return {"code": "unavailable", "message": messages.plan_limit(used_up_until, "Please ask again")}
    if status in (429, 500, 502, 503, 529):
        who = "Claude" if claude else "The coach"
        return {"code": "unavailable", "message": f"{who} is busy right now. Please try again in a minute."}
    if msg.subtype == "error_max_turns":
        return {"code": "internal", "message": "The coach took too many steps and stopped. Please ask again."}
    if msg.subtype == "error_max_budget_usd":
        return {"code": "unavailable", "message": "This answer reached the most that one answer may cost and was "
                "stopped. Please ask for less at a time."}  # fmt: skip
    return {"code": "unavailable", "message": "The coach could not finish this reply. Please try again."}

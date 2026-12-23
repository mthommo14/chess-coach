"""Translation from the coach's messages (`messages.py`, or the Claude Agent SDK's) to the chat stream's
server-sent events (docs/api.md)."""

import json
from typing import Any

from chess_coach.coach import messages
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


class Translator:
    """Feed messages in order; get (event, data) pairs out. One instance per turn."""

    def __init__(self) -> None:
        self.open_tools: dict[str, str] = {}
        self.block_streamed = False  # text deltas already sent for the current text block
        self.sent_text = False
        self.tool_since_text = False
        self.interrupted = False
        self.choices: dict | None = None  # kept to the end, because they belong to the words that come before them
        self.result: ResultMessage | None = None
        self.problem: str | None = None  # why Claude did not answer, when it says so
        self.used_up_until: int | None = None  # when its plan can be used again, if it said that it cannot be now

    def _text(self, text: str) -> list[tuple[str, dict]]:
        if not text:
            return []
        if self.sent_text and self.tool_since_text:
            text = "\n\n" + text.lstrip("\n")  # new paragraph after tool calls
        self.sent_text, self.tool_since_text = True, False
        return [("text_delta", {"text": text})]

    def feed(self, msg: Any) -> list[tuple[str, dict]]:
        out: list[tuple[str, dict]] = []
        what = kind(msg)
        self.used_up_until = messages.used_up_until(msg) or self.used_up_until
        if what == "StreamEvent":
            ev = msg.event
            step = ev.get("type")
            if step == "content_block_start" and ev.get("content_block", {}).get("type") == "text":
                self.block_streamed = False
            elif step == "content_block_delta" and ev.get("delta", {}).get("type") == "text_delta":
                text = ev["delta"].get("text", "")
                if text:
                    out += self._text(text)
                    self.block_streamed = True
        elif what == "AssistantMessage" and msg.error:
            self.problem = msg.error  # its text is Claude Code's own ("Please run /login"), not the coach's
        elif what == "AssistantMessage":
            for block in msg.content:
                if kind(block) == "TextBlock":
                    if not self.block_streamed:  # no partial events for this block: send it whole
                        out += self._text(block.text)
                    self.block_streamed = False
                elif kind(block) == "ToolUseBlock":
                    name = short_name(block.name)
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
                ok = not block.is_error
                # What a failed call says is written for the coach, which reads it and tries again.
                summary = str(payload.get("summary") or "Done")[:160] if ok else "That did not work"
                out.append(("tool_end", {"id": block.tool_use_id, "ok": ok, "summary": summary}))
                if ok:
                    out += self._shown(SHOWN.get(name or "", ()), payload)
        elif what == "ResultMessage":
            self.result = msg
            if msg.is_error and not self.interrupted:
                out.append(("error", error_for_result(msg, self.problem, self.used_up_until)))
        return out

    def _shown(self, fields: tuple[str, ...], payload: dict) -> list[tuple[str, dict]]:
        """What the app shows of a result."""
        out = []
        for field in fields:
            if not isinstance(found := payload.get(field), dict):
                continue
            if field == "choices":
                self.choices = found
            else:
                out.append((NAMES.get(field, field), {field: found} if field in WRAPPED else found))
        return out

    def finish(self) -> list[tuple[str, dict]]:
        """Close tool calls that never got a result (for example after an interrupt), and give the buttons for what was
        said."""
        out = [("tool_end", {"id": i, "ok": False, "summary": "Stopped"}) for i in self.open_tools]
        self.open_tools.clear()
        if self.choices and self.sent_text and not self.interrupted:
            out.append(("choices", self.choices))
        self.choices = None
        return out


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
    return {"code": "unavailable", "message": "The coach could not finish this reply. Please try again."}

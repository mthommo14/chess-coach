"""Translation from Claude Agent SDK messages to the chat stream's server-sent events (docs/api.md)."""

import json
from typing import Any

from claude_agent_sdk import AssistantMessage, ResultMessage, TextBlock, ToolResultBlock, ToolUseBlock, UserMessage
from claude_agent_sdk.types import StreamEvent

from chess_coach.coach.tools import BOARD_TOOLS, LABELS, SERVER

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


SET_TOOLS = ("create_puzzle_set", "build_training_set", "open_puzzle_set")  # the app shows a card for their set


class Translator:
    """Feed SDK messages in order; get (event, data) pairs out. One instance per turn."""

    def __init__(self) -> None:
        self.open_tools: dict[str, str] = {}
        self.block_streamed = False  # text deltas already sent for the current text block
        self.sent_text = False
        self.tool_since_text = False
        self.interrupted = False
        self.result: ResultMessage | None = None
        self.problem: str | None = None  # why Claude did not answer, when it says so

    def _text(self, text: str) -> list[tuple[str, dict]]:
        if not text:
            return []
        if self.sent_text and self.tool_since_text:
            text = "\n\n" + text.lstrip("\n")  # new paragraph after tool calls
        self.sent_text, self.tool_since_text = True, False
        return [("text_delta", {"text": text})]

    def feed(self, msg: Any) -> list[tuple[str, dict]]:
        out: list[tuple[str, dict]] = []
        if isinstance(msg, StreamEvent):
            ev = msg.event
            kind = ev.get("type")
            if kind == "content_block_start" and ev.get("content_block", {}).get("type") == "text":
                self.block_streamed = False
            elif kind == "content_block_delta" and ev.get("delta", {}).get("type") == "text_delta":
                text = ev["delta"].get("text", "")
                if text:
                    out += self._text(text)
                    self.block_streamed = True
        elif isinstance(msg, AssistantMessage) and msg.error:
            self.problem = msg.error  # its text is Claude Code's own ("Please run /login"), not the coach's
        elif isinstance(msg, AssistantMessage):
            for block in msg.content:
                if isinstance(block, TextBlock):
                    if not self.block_streamed:  # no partial events for this block: send it whole
                        out += self._text(block.text)
                    self.block_streamed = False
                elif isinstance(block, ToolUseBlock):
                    name = short_name(block.name)
                    self.open_tools[block.id] = name
                    self.tool_since_text = True
                    out.append(("tool_start", {"id": block.id, "name": name, "label": LABELS.get(name, "Working")}))
        elif isinstance(msg, UserMessage) and isinstance(msg.content, list):
            for block in msg.content:
                if not isinstance(block, ToolResultBlock):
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
                if ok and name in SET_TOOLS and isinstance(payload.get("set"), dict):
                    out.append(("puzzle_set", {"set": payload["set"]}))
                if ok and name == "create_opening_lesson" and isinstance(payload.get("lesson"), dict):
                    out.append(("lesson", {"lesson": payload["lesson"]}))
                if ok and name in BOARD_TOOLS and isinstance(payload.get("board"), dict):
                    out.append(("board", payload["board"]))
        elif isinstance(msg, ResultMessage):
            self.result = msg
            if msg.is_error and not self.interrupted:
                out.append(("error", error_for_result(msg, self.problem)))
        return out

    def finish(self) -> list[tuple[str, dict]]:
        """Close tool calls that never got a result (for example after an interrupt)."""
        out = [("tool_end", {"id": i, "ok": False, "summary": "Stopped"}) for i in self.open_tools]
        self.open_tools.clear()
        return out


def error_for_result(msg: ResultMessage, problem: str | None = None) -> dict:
    status = msg.api_error_status
    if status in (401, 403) or problem == "authentication_failed":
        return {"code": "signed_out", "message": "The coach is not signed in to Claude."}
    if problem == "rate_limit" or status == 429 or status in (500, 502, 503, 529):
        return {"code": "unavailable", "message": "Claude is busy right now. Please try again in a minute."}
    if msg.subtype == "error_max_turns":
        return {"code": "internal", "message": "The coach took too many steps and stopped. Please ask again."}
    return {"code": "unavailable", "message": "The coach could not finish this reply. Please try again."}

"""Stand-ins for the Claude Agent SDK in the chat tests: recorded SDK messages and a client that replays them."""

import asyncio
import json
from typing import ClassVar

from claude_agent_sdk import AssistantMessage, ResultMessage, TextBlock, ToolResultBlock, ToolUseBlock, UserMessage
from claude_agent_sdk.types import StreamEvent


def stream_event(event: dict) -> StreamEvent:
    return StreamEvent(uuid="u", session_id="s", event=event)


def text_block_events(*chunks: str) -> list:
    return [
        stream_event({"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}}),
        *(stream_event({"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": c}})
          for c in chunks),
        AssistantMessage(content=[TextBlock(text="".join(chunks))], model="m"),
        stream_event({"type": "content_block_stop", "index": 0}),
    ]  # fmt: skip


def tool_call(tool_id: str, name: str, payload: dict, is_error: bool = False) -> list:
    return [
        AssistantMessage(content=[ToolUseBlock(id=tool_id, name=f"mcp__coach__{name}", input={})], model="m"),
        UserMessage(content=[ToolResultBlock(tool_use_id=tool_id, is_error=is_error,
                                             content=[{"type": "text", "text": json.dumps(payload)}])]),
    ]  # fmt: skip


def result(is_error: bool = False, status: int | None = None, subtype: str = "success") -> ResultMessage:
    return ResultMessage(subtype=subtype, duration_ms=1, duration_api_ms=1, is_error=is_error, num_turns=1,
                         session_id="s", api_error_status=status)  # fmt: skip


class FakeClient:
    """Stands in for ClaudeSDKClient: replays recorded messages."""

    script: ClassVar[list] = []
    instances: ClassVar[list] = []
    sessions: ClassVar[set] = {"s"}  # the conversations Claude Code still has a file of

    @classmethod
    def session_info(cls, session_id, directory=None):
        return session_id in cls.sessions or None

    def __init__(self, options):
        self.options = options
        self.interrupted = False
        self.prompt = None
        self.closed = False
        self.pausing = False  # everything before the first "pause" has been read
        FakeClient.instances.append(self)

    async def connect(self):
        pass

    async def query(self, prompt, *ready):
        self.prompt = prompt

    async def receive_response(self):
        for m in FakeClient.script:
            if self.interrupted:
                yield result(True, None, "error_during_execution")
                return
            if m == "pause":
                self.pausing = True
                await asyncio.sleep(0.3)
                continue
            yield m

    async def interrupt(self):
        self.interrupted = True

    async def disconnect(self):
        self.closed = True


def parse_stream(text: str) -> list[tuple[str, dict]]:
    events = []
    for block in text.split("\n\n"):
        lines = [ln for ln in block.split("\n") if ln and not ln.startswith(":")]
        if not lines:
            continue
        assert lines[0].startswith("event: ") and lines[1].startswith("data: ") and len(lines) == 2
        events.append((lines[0][7:], json.loads(lines[1][6:])))
    return events

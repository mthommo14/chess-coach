"""The messages a coach's client hands to the chat while it answers.

They have the names and the fields of the Claude Agent SDK's messages, so the chat reads both the same way, by name.
The SDK brings a 250 MB program with it that only Claude's own client needs, so a coach on another model uses these.
"""

from dataclasses import dataclass
from typing import Any


@dataclass
class TextBlock:
    text: str


@dataclass
class ToolUseBlock:
    id: str
    name: str
    input: dict


@dataclass
class ToolResultBlock:
    tool_use_id: str
    content: str
    is_error: bool = False


@dataclass
class AssistantMessage:
    content: list
    model: str
    error: str | None = None


@dataclass
class UserMessage:
    content: list


@dataclass
class StreamEvent:
    session_id: str
    event: dict


@dataclass
class ResultMessage:
    session_id: str
    subtype: str = "success"
    is_error: bool = False
    api_error_status: int | None = None
    total_cost_usd: float | None = None
    usage: dict | None = None


def kind(message: Any) -> str:
    """The message's type by name: 'AssistantMessage' is one whether it is the SDK's or ours."""
    return type(message).__name__

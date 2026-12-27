"""The messages a coach's client hands to the chat while it answers.

They have the names and the fields of the Claude Agent SDK's messages, so the chat reads both the same way, by name.
The SDK brings a 250 MB program with it that only Claude's own client needs, so a coach on another model uses these.
"""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from chess_coach.config import time_zone
from chess_coach.words import day_and_clock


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


def used_up_until(message: Any) -> int | None:
    """When the Claude plan can be used again, as a Unix time, from the event with which Claude Code refuses it."""
    refused = kind(message) == "RateLimitEvent" and message.rate_limit_info.status == "rejected"
    return message.rate_limit_info.resets_at if refused else None


def plan_limit(until: int | None, then: str) -> str:
    """That the plan's limit is reached, and until when by the player's own clock. `then` is what to do after that. A
    time that has passed is no time to wait for, as in T3 Code's `usageLimitRecovery.ts`."""
    if until is None or until <= _now().timestamp():
        return f"The Claude plan has reached its limit for now. {then} later."
    free = datetime.fromtimestamp(until + 59, UTC)  # never a minute too early
    day, clock = day_and_clock(free, time_zone(), _now())
    return f"The Claude plan has reached its limit until {f'{day} at ' if day else ''}{clock}. {then} then."


def _now() -> datetime:
    return datetime.now(UTC)

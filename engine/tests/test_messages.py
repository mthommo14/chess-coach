"""What the chat is told when the Claude plan is used up (`coach/messages.py`)."""

from datetime import UTC, datetime

from chess_coach.coach import messages


def at(hour: int, minute: int) -> int:
    return int(datetime(2026, 12, 23, hour, minute, tzinfo=UTC).timestamp())


def test_a_time_that_has_passed_is_not_named(monkeypatch):
    """Claude Code can refuse with a time that is over already: "until 2:30 pm", read at 3:30 pm."""
    monkeypatch.setenv("CHESS_COACH_TIME_ZONE", "Australia/Perth")
    monkeypatch.setattr(messages, "_now", lambda: datetime(2026, 12, 23, 7, 30, tzinfo=UTC))  # 3:30 pm in Perth
    for over in (at(6, 30), at(7, 30)):
        assert messages.plan_limit(over, "Please ask again") == (
            "The Claude plan has reached its limit for now. Please ask again later."
        )
    assert messages.plan_limit(at(8, 30), "Please ask again") == (
        "The Claude plan has reached its limit until 4:30 pm. Please ask again then."
    )

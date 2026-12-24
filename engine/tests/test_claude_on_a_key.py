"""Claude on an API key costs money for every answer, so the day's limit holds for it as it does for the paid coach.
On the Claude plan nothing is counted."""

import asyncio

import pytest
from claude_agent_sdk import ResultMessage, SystemMessage

from chess_coach import state
from chess_coach.coach import chat
from tests.chat_fakes import FakeClient, parse_stream, text_block_events

USED_UP = {"code": "unavailable", "message": "The coach has used up today's budget. It is back tomorrow."}


def paid_by(source: str) -> SystemMessage:
    """What Claude Code says first in every session, with where its credential came from."""
    return SystemMessage(subtype="init", data={"apiKeySource": source})


def cost(usd: float | None, subtype: str = "success") -> ResultMessage:
    return ResultMessage(subtype=subtype, duration_ms=1, duration_api_ms=1, is_error=subtype != "success",
                         num_turns=1, session_id="s", total_cost_usd=usd)  # fmt: skip


def ask(client) -> list[tuple[str, dict]]:
    reply = client.post("/api/chat", json={"message": "What is a fork?"})
    assert reply.status_code == 200, reply.text
    return parse_stream(reply.text)


@pytest.fixture
def on_a_key(chat_client, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "a-key-for-the-test")
    monkeypatch.setenv("CHESS_COACH_DAILY_USD", "0.6")
    return chat_client


def test_an_answer_on_a_key_is_set_aside_before_it_and_counted_after_it(on_a_key, monkeypatch):
    aside = []
    connect = FakeClient.connect

    async def connected(self):
        aside.append(state.spent_today())
        await connect(self)

    monkeypatch.setattr(FakeClient, "connect", connected)
    FakeClient.script = [paid_by("ANTHROPIC_API_KEY"), *text_block_events("Two at once."), cost(0.07)]
    assert ("text_delta", {"text": "Two at once."}) in ask(on_a_key)
    assert aside == [chat.MOST_AN_ANSWER_USD]
    assert FakeClient.instances[0].options.max_budget_usd == chat.MOST_AN_ANSWER_USD
    assert state.spent_today() == pytest.approx(0.07)


def test_the_days_limit_stops_claude_on_a_key_in_the_words_of_the_paid_coach(on_a_key):
    FakeClient.script = [paid_by("ANTHROPIC_API_KEY"), *text_block_events("Two at once."), cost(0.2)]
    assert "error" not in dict(ask(on_a_key))
    assert dict(ask(on_a_key))["error"] == USED_UP  # 0.2 is spent, and an answer may cost 0.5 more
    assert len(FakeClient.instances) == 1 and state.spent_today() == pytest.approx(0.2)


def test_an_answer_that_never_says_what_it_cost_has_cost_the_most(on_a_key):
    FakeClient.script = [paid_by("ANTHROPIC_API_KEY"), *text_block_events("Two at")]
    ask(on_a_key)
    assert state.spent_today() == pytest.approx(chat.MOST_AN_ANSWER_USD)


def test_an_answer_that_reaches_the_most_it_may_cost_says_so(on_a_key):
    FakeClient.script = [paid_by("ANTHROPIC_API_KEY"), cost(0.5, "error_max_budget_usd")]
    assert "the most that one answer may cost" in dict(ask(on_a_key))["error"]["message"]


def test_on_the_claude_plan_nothing_is_counted_and_nothing_is_capped(chat_client, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setenv("CHESS_COACH_DAILY_USD", "0.01")
    FakeClient.script = [paid_by("none"), *text_block_events("Two at once."), cost(0.07)]
    for _ in range(2):
        assert "error" not in dict(ask(chat_client))
    assert state.spent_today() == 0
    assert [made.options.max_budget_usd for made in FakeClient.instances] == [None, None]


def test_a_key_that_only_claude_code_knows_of_counts_from_its_first_answer(chat_client, monkeypatch):
    """Nothing in the environment says that a key pays, so the first answer is counted when Claude Code has said so."""
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setenv("CHESS_COACH_DAILY_USD", "0.6")
    FakeClient.script = [paid_by("/login managed key"), *text_block_events("Two at once."), cost(0.2)]
    assert "error" not in dict(ask(chat_client))
    assert state.spent_today() == pytest.approx(0.2)
    assert dict(ask(chat_client))["error"] == USED_UP


def test_the_question_at_the_start_is_paid_for_too(built, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "a-key-for-the-test")
    monkeypatch.setattr(chat.sdk, "ClaudeSDKClient", FakeClient)
    FakeClient.instances, FakeClient.script = [], [paid_by("ANTHROPIC_API_KEY"), cost(0.002)]
    assert asyncio.run(chat.ChatManager().probe()) == "ready"
    assert FakeClient.instances[0].options.max_budget_usd == chat.MOST_AT_THE_START_USD
    assert state.spent_today() == pytest.approx(0.002)

    monkeypatch.setenv("CHESS_COACH_DAILY_USD", "0.01")
    assert asyncio.run(chat.ChatManager().probe()) == "unavailable"  # no room for it today: it is not asked
    assert len(FakeClient.instances) == 1

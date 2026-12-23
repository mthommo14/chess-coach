"""Whether the coach can answer, as `GET /api/health` tells it. Asked of Claude once, when the server starts."""

import time

import pytest
from fastapi.testclient import TestClient

from chess_coach import server
from chess_coach.coach import chat
from tests.chat_fakes import FakeClient, result
from tests.test_adding_players import nobody  # noqa: F401  (a fixture)


@pytest.fixture
def started(data_dir, monkeypatch):
    """Starts the server as the player does, and returns a function that asks it for its health."""
    monkeypatch.delenv("CHESS_COACH_TOKEN", raising=False)
    monkeypatch.setattr(chat.sdk, "ClaudeSDKClient", FakeClient)
    FakeClient.instances = []

    def start(*script):
        FakeClient.script = list(script)
        client = TestClient(server.create_app(), base_url="http://localhost")
        running.append(client.__enter__())
        return lambda: client.get("/api/health").json()["claude"]

    running: list[TestClient] = []
    yield start
    for client in running:
        client.__exit__(None, None, None)


def in_the_end(health) -> str:
    until = time.monotonic() + 10
    while (said := health()) == "unknown" and time.monotonic() < until:
        time.sleep(0.05)
    return said


def test_a_new_installation_knows_that_the_coach_answers(started, nobody):  # noqa: F811
    health = started("pause", result())
    assert health() == "unknown"  # nobody is told that the coach is away before it has had time to answer
    assert in_the_end(health) == "ready"
    assert not FakeClient.instances[0].options.system_prompt  # which needs a player


def test_a_coach_that_cannot_answer_is_unavailable(started):
    assert in_the_end(started(result(is_error=True))) == "unavailable"

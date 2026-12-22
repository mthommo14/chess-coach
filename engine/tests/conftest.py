import pytest
from fastapi.testclient import TestClient

from tests import world
from tests.chat_fakes import FakeClient


@pytest.fixture(autouse=True)
def player(monkeypatch):
    """A neutral player, so no test depends on this machine's .local/player.json."""
    monkeypatch.setenv("CHESS_COACH_USERNAME", "example_player")
    monkeypatch.setenv("CHESS_COACH_PLAYER_NAME", "Alex")


@pytest.fixture
def data_dir(tmp_path, monkeypatch):
    """An empty, isolated data directory for the test."""
    monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(tmp_path))
    return tmp_path


@pytest.fixture
def built(data_dir):
    world.build(data_dir)
    return data_dir


@pytest.fixture
def chat_client(built, monkeypatch):
    from chess_coach import server
    from chess_coach.coach import chat

    monkeypatch.delenv("CHESS_COACH_TOKEN", raising=False)
    monkeypatch.setattr(chat, "ClaudeSDKClient", FakeClient)
    FakeClient.instances = []
    with TestClient(server.create_app(probe=False)) as c:
        yield c

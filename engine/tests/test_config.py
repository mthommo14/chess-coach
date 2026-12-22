import json

import pytest

from chess_coach import config
from chess_coach.coach import chat


@pytest.fixture
def no_player(monkeypatch, tmp_path):
    monkeypatch.delenv("CHESS_COACH_USERNAME")
    monkeypatch.delenv("CHESS_COACH_PLAYER_NAME")
    path = tmp_path / "player.json"
    monkeypatch.setattr(config, "player_file", lambda: path)
    return path


def test_missing_username_says_how_to_set_it(no_player):
    with pytest.raises(config.PlayerNotSetError, match="CHESS_COACH_USERNAME"):
        config.username()
    assert config.player_name() is None


def test_player_file_is_read_and_the_environment_wins(no_player, monkeypatch):
    no_player.write_text(json.dumps({"username": "Example_File", "name": "Sam"}), encoding="utf-8")
    assert (config.username(), config.player_name()) == ("example_file", "Sam")
    monkeypatch.setenv("CHESS_COACH_USERNAME", "Example_Env")
    assert config.username() == "example_env"


def test_prompt_uses_no_name_when_none_is_set(monkeypatch):
    monkeypatch.setenv("CHESS_COACH_PLAYER_NAME", "")
    monkeypatch.setattr(config, "player_file", lambda: config.data_dir() / "missing.json")
    text = chat.system_prompt()
    assert "example_player" in text and "do not address them by one" in text and "{{" not in text

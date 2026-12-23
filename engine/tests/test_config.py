import json
from datetime import UTC, datetime

import pytest

from chess_coach import config, postgres, published, state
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


def test_the_file_is_only_about_the_player_it_names(no_player, monkeypatch):
    said = {"username": "Example_File", "name": "Alex", "coaching_start": "2026-11-01T11:45", "coaching_focus": "Look."}
    no_player.write_text(json.dumps(said), encoding="utf-8")
    monkeypatch.setenv("CHESS_COACH_USERNAME", "example_file")
    assert config.player_name() == "Alex" and config.coaching().focus == "Look."
    monkeypatch.setenv("CHESS_COACH_USERNAME", "example_friend")
    assert config.player_name() is None and config.coaching() == config.Coaching()


def test_coaching_settings_are_read_and_written(no_player):
    assert config.coaching() == config.Coaching(None, None, config.DEFAULT_TIME_ZONE)
    given = {"coaching_start": "2026-11-01T11:45", "coaching_focus": " Look twice. ", "time_zone": ""}
    read = config.Coaching.read(given)
    assert read.start == datetime(2026, 11, 1, 3, 45, tzinfo=UTC) and read.focus == "Look twice."
    assert config.Coaching.read(read.settings()) == read
    there = config.Coaching.read(given | {"time_zone": "Europe/London"})  # the time is meant where the player is
    assert there.start == datetime(2026, 11, 1, 11, 45, tzinfo=UTC) and there.time_zone.key == "Europe/London"
    assert config.Coaching.read({"coaching_start": "2026-11-01T11:45+01:00"}).start.hour == 10


@pytest.mark.parametrize(
    "wrong", [{"time_zone": "Mars/Olympus"}, {"time_zone": "../etc/passwd"}, {"coaching_start": "last November"}]
)
def test_wrong_coaching_settings_are_named(wrong):
    with pytest.raises(ValueError, match="time zone" if "time_zone" in wrong else "coaching_start"):
        config.Coaching.read(wrong)


def test_the_hosted_copy_never_guesses_whose_data_is_meant(data_dir, monkeypatch):
    assert config.data_dir() == data_dir and state.counts()["attempts"] == 0  # here, it is the usual player's
    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    for ask in (config.data_dir, config.username, config.coaching, state.counts, postgres.schema, published.ensure):
        with pytest.raises(config.NobodyChosenError):
            ask()
    with config.playing_as(None):
        assert config.data_dir() == data_dir and postgres.schema() == "chess_coach"


def test_prompt_uses_no_name_when_none_is_set(monkeypatch):
    monkeypatch.setenv("CHESS_COACH_PLAYER_NAME", "")
    monkeypatch.setattr(config, "player_file", lambda: config.data_dir() / "missing.json")
    text = chat.system_prompt()
    assert "example_player" in text and "do not address them by one" in text and "{{" not in text

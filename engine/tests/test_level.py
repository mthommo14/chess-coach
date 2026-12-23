"""How well a player plays: what they say, else their rating, else a careful guess."""

import json

import pytest

from chess_coach import config, level, state


def rated(**kinds: int) -> None:
    config.raw_dir().mkdir(parents=True, exist_ok=True)
    stats = {f"chess_{kind}": {"last": {"rating": value}} for kind, value in kinds.items()}
    (config.raw_dir() / "stats.json").write_text(json.dumps(stats))


def test_the_rating_decides_until_the_player_says_otherwise(data_dir):
    rated(rapid=1134)
    assert config.level() == level.Level("club", "rating", 1134, "club")
    level.say("beginner")
    assert config.level() == level.Level("beginner", "said", 999, "club")  # as near to the rating as the step goes
    level.say("master")
    assert config.level().rating == 2200
    level.say(None)
    assert config.level().source == "rating"


def test_without_a_rating_or_a_word_it_is_a_beginner(data_dir):
    assert config.level() == level.Level("beginner", "unknown", 800, None)
    level.say("strong")
    assert config.level() == level.Level("strong", "said", 1850, None)


def test_somebody_can_be_taught_before_anybody_is_set_up(data_dir, monkeypatch):
    monkeypatch.delenv("CHESS_COACH_USERNAME")
    monkeypatch.setattr(config, "player_file", lambda: data_dir / "no-player.json")
    assert config.level() == level.Level("beginner", "unknown", 800, None)


@pytest.mark.parametrize("rating, name", [
    (100, "beginner"), (999, "beginner"), (1000, "club"), (1599, "club"), (1600, "strong"), (2199, "strong"),
    (2200, "master"), (3100, "master"),
])  # fmt: skip
def test_the_steps_meet(rating, name):
    assert level.of_rating(rating) == name


def test_a_player_who_plays_no_rapid_is_known_by_what_they_play(data_dir, monkeypatch):
    rated(blitz=1700, bullet=900)
    assert config.level().by_rating == "strong"
    monkeypatch.setenv("CHESS_COACH_TIME_CLASS", "bullet")
    assert config.level().by_rating == "beginner"


def test_a_lichess_rating_counts_for_less(data_dir):
    who = config.Player("p1", "example_friend", None, data_dir / "p1", site=config.LICHESS)
    with config.playing_as(who):
        rated(rapid=1200)
        assert config.level() == level.Level("beginner", "rating", 950, "beginner")


def test_a_word_that_is_no_level_is_refused(data_dir):
    with pytest.raises(ValueError, match="new, beginner, club, strong, master"):
        level.say("wizard")
    assert state.get_setting(level.SETTING) is None

"""How well a player plays: what they say, else their rating, else a careful guess."""

import json
import os
from datetime import timedelta

import polars as pl
import pytest

from chess_coach import config, db, level, schemas, state, strength
from chess_coach.coach import chat, direct, doing
from tests import world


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


def test_chances_are_told_in_percent_from_club_level_up_and_more_lines_to_the_strong(data_dir):
    told = {}
    for name in level.STEPS:
        level.say(name)
        told[name] = (level.reads_numbers(), level.is_strong())
    assert told == {"new": (False, False), "beginner": (False, False), "club": (True, False), "strong": (True, True),
                    "master": (True, True)}  # fmt: skip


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


def with_games(ratings: list[int | None], kind: str = "rapid") -> None:
    """Rated games of one kind with the rating they had in each, the newest first, and before them all one that was
    not rated and counts for nothing."""
    config.parquet_dir().mkdir(parents=True, exist_ok=True)
    row = {c: None for c in schemas.GAMES} | {"time_class": kind, "rated": True}
    games = [
        row | {"game_id": str(n), "my_rating": rating, "end_time": world.END - timedelta(days=n)}
        for n, rating in enumerate([*ratings, None])
    ]
    games[-1]["rated"] = False
    pl.DataFrame(games, schema=schemas.GAMES).write_parquet(config.games_parquet())
    db.build()


def test_the_rating_in_their_games_is_kept_until_a_rebuild_and_for_each_player_alone(data_dir, monkeypatch):
    with_games([1134, 1700])
    assert config.level().rating == 1134
    with config.playing_as(config.Player("p1", "example_friend", None, data_dir / "p1")):
        with_games([1650, 900], "blitz")
        at_once = (data_dir / "coach.duckdb").stat().st_mtime_ns  # as if both were built in the same moment
        os.utime(config.coach_db(), ns=(at_once, at_once))
        assert config.level().rating == 1650
    with_games([1201, 1134, 1700])
    assert config.level().rating == 1201
    monkeypatch.setattr(db, "connect", None)
    assert config.level().rating == 1201  # and nobody opened the games again for it


def test_a_rating_they_say_counts_until_their_own_games_are_enough(data_dir):
    """A strong player said "I'm 2100", and was given an opponent for 1850."""
    level.say("strong")
    assert level.say_rating(2100, None) and config.level() == level.Level("strong", "said", 2100, None)
    assert strength.player()["level"] == strength.nearest(strength.of_people(2100), strength.given_away())
    assert level.say_rating(1950, config.LICHESS) and config.level().rating == 1700
    rated(rapid=1134)
    assert config.level() == level.Level("strong", "said", 1700, "club")  # nobody knows yet what the 1134 rests on
    with_games([None] * (level.ENOUGH_GAMES - 1))
    assert config.level().rating == 1700
    with_games([None] * level.ENOUGH_GAMES)
    assert config.level() == level.Level("club", "rating", 1134, "club")
    assert not level.say_rating(2100, None) and config.level().name == "club"
    said = doing.set_level({"rating": 2100})
    assert said["says"].startswith("Noted. Your 20 rated games here say 1134, though, and I go by them.")
    level.say("strong")  # what they choose for how they are spoken to still wins
    assert config.level() == level.Level("strong", "said", 1600, "club")


def test_the_step_and_the_rating_they_said_are_asked_for_together(data_dir, monkeypatch):
    level.say("strong")
    state.set_setting(level.SAID_RATING, "2100")
    asked, ask = [], state.get_settings
    monkeypatch.setattr(state, "get_settings", lambda *keys: asked.append(keys) or ask(*keys))
    assert config.level() == level.Level("strong", "said", 2100, None)
    assert asked == [(level.SETTING, level.SAID_RATING)]


def test_a_level_that_is_chosen_takes_a_rating_back_that_does_not_fit(data_dir):
    level.say_rating(2100, None)
    level.say("strong")
    assert config.level().rating == 2100
    level.say("club")
    assert config.level() == level.Level("club", "said", 1300, None)
    level.say_rating(2100, None)
    level.say(None)
    assert config.level().source == "unknown"


@pytest.mark.parametrize(
    ("message", "alone", "rating"),
    [
        ("I'm 2100", True, (2100, None)),
        ("I\u2019m about 1500 on Lichess.", True, (1500, "lichess")),
        ("My rapid rating is 1850", True, (1850, None)),
        ("I am rated 1620 on chess.com!", True, (1620, "chess.com")),
        ("I'm 2100 and I want to learn the Catalan", False, (2100, None)),
        ("Hi, I'm a 1400 player. What now?", False, (1400, None)),
        ("I'm 2100 and I want to learn the Catalan", True, None),
        ("I'm 1200 games in", False, None),
        ("My opponent is 2100", False, None),
        ("I'm 35", False, None),
        ("What is a good rating? 1500?", False, None),
    ],
)
def test_a_rating_is_heard_in_what_they_write(message, alone, rating):
    assert level.named(message, alone=alone) == rating


def test_the_rating_alone_needs_no_coach(data_dir):
    do = direct.find("I'm 2100", None, "s1")
    assert do == direct.Do("set_level", {"rating": 2100})
    said, ok = direct.run(do, None, "s1")
    assert ok and said["says"] == "Noted: 2100. I choose your puzzles and how strong Stockfish plays by that."
    assert "`set_level` with `rating`" not in chat._prompt("I'm 2100 and I like the Catalan", None, "s1")
    assert "[They say their own rating is 1900:" in chat._prompt("I'm 1900 and I like the Catalan", None, "s1")


def test_a_word_that_is_no_level_is_refused(data_dir):
    with pytest.raises(ValueError, match="new, beginner, club, strong, master"):
        level.say("wizard")
    assert state.get_setting(level.SETTING) is None

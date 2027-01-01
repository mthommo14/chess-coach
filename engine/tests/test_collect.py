"""The games on disk are the player's own, also when the username changes."""

import json
from datetime import UTC, datetime

import pytest

from chess_coach import analyse, collect, config, endpoints
from chess_coach.lazy import pl

MONTHS = ("2026/09", "2026/10", "2026/11", "2026/12")


def game(number: int, white: str, black: str) -> dict:
    return {
        "url": f"https://www.chess.com/game/live/{number}", "time_class": "rapid", "time_control": "600",
        "end_time": 1_797_000_000 + number, "rated": True, "rules": "chess", "pgn": "1. e4 *",
        "white": {"username": white, "rating": 1150, "result": "win"},
        "black": {"username": black, "rating": 1134, "result": "resigned"},
    }  # fmt: skip


@pytest.fixture
def chess_com(data_dir, monkeypatch):
    """A stand-in for Chess.com, where every player has one game a month. Returns the months that were asked for."""
    asked = []

    def get(url: str, at_once: bool = False) -> dict:
        path = url.removeprefix(f"{endpoints.BASE}/player/")
        user, _, rest = path.partition("/")
        if rest == "games/archives":
            return {"archives": [f"{endpoints.BASE}/player/{user}/games/{m}" for m in MONTHS]}
        if rest.startswith("games/"):
            month = rest.removeprefix("games/")
            asked.append(f"{user} {month}")
            return {"games": [game(100 * len(user) + MONTHS.index(month), user.title(), "opponent")]}
        return {"username": user} if not rest else {"chess_rapid": {"last": {"rating": 1000 + len(user)}}}

    monkeypatch.setattr(endpoints, "get", get)
    monkeypatch.setattr(endpoints, "get_if_new", lambda url, tag: (get(url), None))
    return asked


def play_as(monkeypatch, name: str) -> pl.DataFrame:
    monkeypatch.setenv("CHESS_COACH_USERNAME", name)
    collect.run()
    config.parquet_dir().mkdir(exist_ok=True)
    return analyse.build_games()


def test_a_new_username_brings_its_own_games_and_none_of_the_old(chess_com, monkeypatch):
    first = play_as(monkeypatch, "example_player")
    other = play_as(monkeypatch, "Second")
    assert first.height == other.height == 4 and not set(first["game_id"]) & set(other["game_id"])
    assert set(other["my_color"]) == {"w"} and set(other["outcome"]) == {"W"}
    chess_com.clear()
    assert play_as(monkeypatch, "example_player").equals(first)
    assert chess_com == ["example_player 2026/12", "example_player 2026/11"]  # the rest was still there


def test_the_folder_people_have_today_is_still_the_one(chess_com, data_dir, monkeypatch):
    play_as(monkeypatch, "example_player")
    config.raw_dir().rename(data_dir / "old")
    (data_dir / "raw").rmdir()
    (data_dir / "old").rename(data_dir / "raw")  # one player's files, straight in `raw`
    chess_com.clear()
    assert play_as(monkeypatch, "example_player").height == 4
    assert chess_com == ["example_player 2026/12", "example_player 2026/11"]
    assert config.raw_dir() == data_dir / "raw" and [p.name for p in config.raw_dir().iterdir() if p.is_dir()] == [
        "games"
    ]
    assert play_as(monkeypatch, "Second").height == 4 and config.raw_dir() == data_dir / "raw" / "second"


def test_a_month_that_holds_someone_elses_games_is_fetched_again(chess_com, monkeypatch, capsys):
    """Left by a change of username from before each had a folder."""
    play_as(monkeypatch, "example_player")
    path = config.raw_dir() / "games" / "2026-09.json"
    path.write_text(json.dumps({"games": [game(1, "Second", "stranger")]}))
    chess_com.clear()
    assert play_as(monkeypatch, "example_player").height == 4
    assert "example_player 2026/09" in chess_com

    path.write_text(json.dumps({"games": [game(1, "Second", "stranger"), game(2, "opponent", "Example_Player")]}))
    games = analyse.build_games()
    assert "1" not in set(games["game_id"]) and "2" in set(games["game_id"])
    assert "1 game on disk is not example_player's" in capsys.readouterr().out


@pytest.mark.parametrize("since", [None, "2026-09-20"])
def test_after_a_break_the_rest_of_the_month_of_the_last_look_comes_too(data_dir, monkeypatch, since):
    """They looked on 20 October and then not before 2 December, when October is no longer one of the newest two."""
    now = [datetime(2026, 10, 20, tzinfo=UTC)]
    played = [datetime(2026, month, day, tzinfo=UTC) for month, day in ((9, 25), (10, 5), (10, 31), (11, 10), (12, 1))]
    asked = []

    def get(url: str) -> dict:
        months = sorted({f"{d:%Y/%m}" for d in played if d <= now[0]})
        return {"archives": [f"{endpoints.BASE}/player/example_player/games/{m}" for m in months]}

    def get_month(url: str, tag: str | None) -> tuple[dict, None]:
        asked.append(url[-7:])
        there = [d for d in played if d <= now[0] and f"{d:%Y/%m}" == url[-7:]]
        return {"games": [game(1, "Example_Player", "x") | {"end_time": int(d.timestamp())} for d in there]}, None

    def here() -> int:
        return sum(len(json.loads(p.read_text())["games"]) for p in (config.raw_dir() / "games").glob("*.json"))

    monkeypatch.setenv("CHESS_COACH_USERNAME", "example_player")
    monkeypatch.setattr(endpoints, "get", get)
    monkeypatch.setattr(endpoints, "get_if_new", get_month)
    monkeypatch.setattr(collect.time, "time", lambda: now[0].timestamp())
    monkeypatch.setattr(collect, "starts", lambda: since and datetime.fromisoformat(since).timestamp())
    collect.run()
    assert here() == 2
    now[0] = datetime(2026, 12, 2, tzinfo=UTC)
    collect.run()
    assert here() == 5
    asked.clear()
    collect.run()
    assert asked == ["2026/12", "2026/11"]  # October is whole now, and is not asked for again

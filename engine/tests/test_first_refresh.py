"""The first refresh of someone new, who may have played nothing yet, or nothing at this speed."""

import json
import urllib.error
from datetime import UTC, datetime, timedelta

import pytest

from chess_coach import analyse, cli, config, jobs, openings, queries, state
from tests import games


def played(number: int, time_class: str, days_ago: int) -> dict:
    """A game as Chess.com sends it."""
    return {
        "url": f"https://www.chess.com/game/live/{number}", "time_class": time_class, "time_control": "600",
        "end_time": int((datetime.now(UTC) - timedelta(days=days_ago)).timestamp()), "rated": True, "rules": "chess",
        "white": {"username": "Example_Player", "rating": 1150, "result": "checkmated"},
        "black": {"username": "opponent", "rating": 1134, "result": "win"},
        "pgn": games.game()["pgn"],
    }  # fmt: skip


@pytest.fixture
def new_player(data_dir, monkeypatch):
    """Their games are on disk already, and the opening book is downloaded but empty."""
    monkeypatch.setenv("CHESS_COACH_OFFLINE", "1")
    monkeypatch.setattr(openings, "refresh", openings.refresh_games)

    def have(*found: dict) -> None:
        folder = config.raw_dir() / "games"
        folder.mkdir(parents=True)
        (folder / "2026-12.json").write_text(json.dumps({"games": found}))

    return have


@pytest.mark.parametrize(
    ("found", "says"),
    [
        ([], "There are no games in the last 7 days."),
        (
            [("blitz", 1), ("blitz", 2), ("bullet", 2)],
            "There are no rapid games in the last 7 days, only 2 blitz and 1 bullet.",
        ),
        ([("rapid", 40)], "There are no games in the last 7 days."),
    ],
)
def test_a_first_refresh_with_nothing_to_analyse_finishes_and_says_so(new_player, capsys, found, says):
    new_player(*[played(i, *g) for i, g in enumerate(found)])
    cli.main(["refresh", "--days", "7"])
    assert says in capsys.readouterr().out
    assert queries.profile()["player"]["analysed_games"] == 0

    job, _ = state.add_job("refresh", {"days": 7})
    jobs.run(job["id"])
    done = jobs.get(job["id"])
    assert (done["status"], done["step"], done["result"]) == ("done", says, {"new_games": 0, "note": says})


def test_a_refresh_with_nothing_new_does_not_say_there_are_no_games(new_player, monkeypatch, capsys):
    new_player(played(1, "rapid", 1))
    monkeypatch.setattr(analyse, "analyse", lambda *_: None)
    analyse.run(days=7)
    assert "There are no" not in capsys.readouterr().out


def test_the_kind_of_game_can_be_chosen(new_player, monkeypatch):
    new_player(played(1, "rapid", 1), played(2, "blitz", 1))
    chosen = []
    monkeypatch.setattr(analyse, "analyse", lambda todo, *_: chosen.append([g["game_id"] for g in todo]))
    cli.main(["refresh", "--days", "7", "--time-class", "blitz"])
    job, _ = state.add_job("refresh", {"days": 7, "time_class": "all"})
    jobs.run(job["id"])
    assert [sorted(c) for c in chosen] == [["2"], ["1", "2"]]


def test_a_missing_file_is_not_blamed_on_chess_com():
    assert "Chess.com could not be reached" in jobs._plain(urllib.error.URLError("no network"))
    assert "Chess.com could not be reached" in jobs._plain(TimeoutError("slow"))
    for err in (FileNotFoundError("moves.parquet"), PermissionError("moves.parquet")):
        assert "Chess.com" not in jobs._plain(err) and "file" in jobs._plain(err)

"""How the player scores by the first moves of their games. Asked which opening did best as Black, the coach had counted
the games by the first two words of their names: "60% over 36 games" of 1...Nc6, which they had played 25 times."""

import polars as pl

from chess_coach import config, db, openings, progress, queries, schemas
from chess_coach.coach import tools

E4_NC6 = "1. e4 Nc6 2. d4 d5 1-0"


def _games(*kinds: tuple[int, str, str, str, str]) -> None:
    rows = []
    for number, (count, color, outcome, pgn, kind) in enumerate(kinds):
        one = {"my_color": color, "outcome": outcome, "pgn": pgn, "time_class": kind, "rules": "chess"}
        named = {"opening": "Nimzowitsch Defense", "end_time": None}  # the name says nothing here
        rows += [{c: None for c in schemas.GAMES} | one | named | {"game_id": f"{number}-{i}"} for i in range(count)]
    pl.DataFrame(rows, schema=schemas.GAMES).write_parquet(config.games_parquet())
    openings.build_opening_moves()
    db.build()


def test_the_record_goes_by_the_moves_and_not_by_the_name(built):
    _games(
        (9, "b", "W", E4_NC6, "rapid"),
        (2, "b", "D", E4_NC6, "rapid"),
        (1, "b", "L", E4_NC6, "rapid"),
        (30, "b", "L", E4_NC6, "bullet"),  # not the kind of game their numbers are about
        (12, "b", "L", "1. d4 Nc6 2. d5 1-0", "rapid"),
        (4, "b", "W", "1. b3 e5 0-1", "rapid"),  # too few to say anything about
        (10, "w", "W", "1. e4 e5 2. Nc3 1-0", "rapid"),
        (11, "w", "L", "1. e4 e5 2. Nf3 0-1", "rapid"),
        (1, "w", "W", "1. e4 1-0", "rapid"),
    )
    found = tools.get_profile()["by_first_moves"]
    assert found["as_black"] == [
        {"moves": "1.e4 Nc6", "games": 12, "score_pct": 83},
        {"moves": "1.d4 Nc6", "games": 12, "score_pct": 0},
    ]
    assert found["as_white"] == [
        {"moves": "1.e4 e5 2.Nf3", "games": 11, "score_pct": 0},
        {"moves": "1.e4 e5 2.Nc3", "games": 10, "score_pct": 100},
    ]
    assert found["what"].startswith("all 50 rapid games")


def test_progress_has_the_beginnings_with_what_came_of_them(built):
    _games(
        (6, "b", "W", E4_NC6, "rapid"),
        (3, "b", "D", E4_NC6, "rapid"),
        (4, "b", "L", E4_NC6, "rapid"),
        (10, "w", "W", "1. e4 e5 2. Nc3 1-0", "rapid"),
        (9, "w", "W", "1. d4 d5 2. c4 1-0", "rapid"),  # too few
    )
    white, black = progress.beginnings()
    assert (white["color"], white["moves"], white["games"]) == ("white", "1.e4 e5 2.Nc3", 10)
    assert (black["color"], black["moves"]) == ("black", "1.e4 Nc6")
    assert (black["games"], black["won"], black["drew"], black["lost"]) == (13, 6, 3, 4)
    after = {"fen": "r1bqkbnr/pppppppp/2n5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 1 2", "orientation": "black"}
    assert black["board"] == after | {"last_move": {"uci": "b8c6", "san": "Nc6"}}
    assert black["name"] is None  # no book here


def test_a_player_without_these_games_has_no_record(built):
    assert queries.by_first_moves() is None and tools.get_profile()["by_first_moves"] is None
    assert progress.beginnings() == []

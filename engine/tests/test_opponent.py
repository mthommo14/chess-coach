"""Looking at an opponent's public games for one question."""

import pytest

from chess_coach import config, openings, players
from chess_coach.coach import tools
from tests.sites_fake import chess_com_game, lichess_game, pgn

NOW = 1_797_000_000
DAY = 86_400
CARO = "1. e4 c6 2. d4 d5 3. e5 Bf5"


@pytest.fixture
def her_games(sites):
    """Four games as Black against 1.e4, all but one of them a Caro-Kann, one against 1.d4, and one as White."""
    played = [("one", "example_foe", CARO), ("two", "example_foe", "1. d4 d5 2. e4 c6 3. e5 Bf5"),
              ("three", "example_foe", "1. e4 c6 2. Nf3 d5"), ("four", "example_foe", "1. e4 e5 2. Nf3 Nc6"),
              ("five", "example_foe", "1. d4 Nf6 2. c4 g6"), ("example_foe", "six", "1. c4 e5")]  # fmt: skip
    sites.chess_com["example_foe"] = [
        chess_com_game(n, white, black, NOW - n * 20 * DAY, moves=moves)
        for n, (white, black, moves) in enumerate(played)
    ]
    return sites


def ask(**more) -> dict:
    return tools.look_at_opponent({"username": "Example_Foe", "site": "chess.com", "they_have": "black"} | more)


def test_what_they_answer_to_each_first_move(her_games):
    found = ask()
    assert found["games_as_that_side"] == 5 and found["after"] == "the first move"
    first = found["against"][0]
    assert (first["move"], first["games"]) == ("1.e4", 3)
    assert first["they_answer"][0] == {"move": "1...c6", "games": 2, "won": 0, "drawn": 0, "lost": 2,
                                       "mostly": "Caro-Kann Defense"}  # fmt: skip
    assert found["against"][1]["move"] == "1.d4"


def test_a_position_counts_in_whatever_order_it_came_about(her_games):
    found = ask(after=["e4", "c6", "d4", "d5", "e5"])
    assert found["games_that_reached_it"] == 2
    assert [(m["move"], m["games"]) for m in found["they_play"]] == [("3...Bf5", 2)]
    assert ask(after=["e4", "c5"])["games_that_reached_it"] == 0


def test_a_lichess_account_is_read_the_same_way(sites):
    game = lichess_game("abc", "example_foe", "somebody", NOW, pgn=pgn("1. e4 e5", "example_foe", "somebody", "1-0"))
    sites.lichess["example_foe"] = [game, game | {"id": "abd", "variant": "atomic"}]
    found = ask(site="lichess", they_have="white")
    assert found["they_play"] == [{"move": "1.e4", "games": 1, "won": 1, "drawn": 0, "lost": 0,
                                   "mostly": "King's Pawn Game"}]  # fmt: skip


def test_nothing_about_them_stays(her_games, data_dir):
    ask()
    left = [p for p in [*data_dir.rglob("*"), *config.shared_dir().rglob("*")] if p.is_file()]
    assert not [p for p in left if b"example_foe" in p.read_bytes().lower() or "example_foe" in p.name.lower()]
    assert players.added() == []


def test_somebody_who_is_not_there_and_a_site_that_does_not_answer(her_games):
    with pytest.raises(tools.ToolError, match="no player called nobody_here on Chess"):
        ask(username="nobody_here")
    her_games.refuse = [500]
    with pytest.raises(tools.ToolError, match="could not answer just now"):
        ask()
    with pytest.raises(tools.ToolError, match="cannot be a username"):
        ask(username="a b")


@pytest.fixture(autouse=True)
def named(monkeypatch):
    """A book of a few names, so that no test needs the dataset."""
    lines = {"King's Pawn Game": "1. e4", "Caro-Kann Defense": "1. e4 c6", "Queen's Pawn Game": "1. d4"}
    made = [openings.Opening("A00", name, *map(tuple, openings.parse_pgn_moves(text))) for name, text in lines.items()]
    monkeypatch.setattr(openings, "book", lambda: openings.Book(made))

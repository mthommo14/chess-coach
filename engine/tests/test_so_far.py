"""The way a player's own game went up to a puzzle of it."""

import chess
import polars as pl
import pytest
from fastapi.testclient import TestClient

from chess_coach import api, config, db, queries, schemas, state

GAME = ["e2e4", "e7e5", "d1h5", "b8c6", "f1c4", "g8f6", "h5f3", "c6d4"]
SAFE, REFUTE, LIBRARY = "mine:1:7:safe_move", "mine:1:7:refute_mine", "lichess:tst01"


def _moves(game: list[str], first: int = 1) -> None:
    """Puts the moves of the game into the database, from this ply on."""
    board, rows = chess.Board(), []
    like = pl.read_parquet(config.moves_parquet()).row(0, named=True)
    for ply, uci in enumerate(game, start=1):
        move = chess.Move.from_uci(uci)
        if ply >= first:
            rows.append(like | {"ply": ply, "uci": uci, "san": board.san(move), "fen_before": board.fen()})
        board.push(move)
    pl.DataFrame(rows, schema=schemas.MOVES).write_parquet(config.moves_parquet())
    db.build()


@pytest.fixture
def got(built):
    """What the app gets of a set with these puzzles."""

    def ask(*ids: str) -> list[dict]:
        found = queries.get_puzzles(list(ids))
        made = state.create_set("Test set", "Because.", [found[i] for i in ids])
        with TestClient(api.create_app(claude_status=lambda: "ready")) as client:
            return client.get(f"/api/puzzle-sets/{made['id']}").json()["puzzles"]

    return ask


def test_the_game_leads_to_the_position_that_is_asked_about(got):
    _moves(GAME)
    for puzzle, plies in zip(got(SAFE, REFUTE), (5, 6), strict=True):
        way = puzzle["game_so_far"]
        assert way["moves"] == GAME[:plies]
        board = chess.Board(way["start_fen"])
        for uci in way["moves"]:
            board.push_uci(uci)
        assert board.fen() == puzzle["fen_before_lead_in"]
        board.push_uci(puzzle["lead_in"]["uci"])
        assert board.fen() == puzzle["fen"]


def test_nothing_is_told_of_what_came_after(got):
    _moves(GAME)
    (puzzle,) = got(SAFE)
    assert "h5f3" not in puzzle["game_so_far"]["moves"] and "c6d4" not in puzzle["game_so_far"]["moves"]


def test_a_puzzle_of_the_library_has_no_game(got):
    assert got(LIBRARY)[0]["game_so_far"] is None


@pytest.mark.parametrize(
    ("game", "first"),
    [
        (GAME, 3),  # its beginning is not known
        (GAME[:4], 1),  # it ends before the puzzle
        (["e2e4", "e7e5", "d1h5", "g8f6", "f1c4", "b8c6", "h5f3"], 1),  # it comes to the same place by another way
    ],
)
def test_a_game_that_does_not_lead_there_is_not_shown(got, game, first):
    _moves(game, first)
    assert got(SAFE)[0]["game_so_far"] is None

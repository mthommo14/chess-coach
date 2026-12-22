"""A game between two models, with scripted answers in place of the models."""

import asyncio
import json

import chess
import pytest

from chess_coach import aigame


def script(*moves: str):
    left = list(moves)
    seen: list[str] = []

    async def ask(prompt: str) -> dict:
        seen.append(prompt)
        return {"move": left.pop(0), "said": "A plan \u2014 of sorts."}

    return ask, seen


def test_a_move_that_is_not_legal_is_asked_for_again():
    ask, seen = script("Ke4", "e4")
    move, said, refused = asyncio.run(aigame.choose(ask, chess.Board()))
    assert move == chess.Move.from_uci("e2e4") and refused == ["Ke4"] and "\u2014" not in said
    assert '"Ke4" is not in the list' in seen[1] and "Legal moves: " in seen[0]


def test_a_player_that_never_names_a_legal_move_gives_up_the_turn():
    ask, _ = script("x", "y", "z")
    move, _, refused = asyncio.run(aigame.choose(ask, chess.Board()))
    assert move is None and refused == ["x", "y", "z"]


@pytest.fixture
def fools_mate(monkeypatch, tmp_path):
    turns = {"White": ["f3", "g4"], "Black": ["e5", "Qh4#"]}

    class Client:
        async def connect(self): ...

        async def disconnect(self): ...

    class Fake:
        def __init__(self, model, side, effort):
            self.client, self.side = Client(), side

        async def ask(self, prompt):
            return {"move": turns[self.side].pop(0), "said": "A plan."}

    monkeypatch.setattr(aigame, "Player", Fake)
    return tmp_path / "2026-01-01-a-vs-b.json", turns


def test_a_game_is_played_to_mate_and_kept(fools_mate):
    path, _ = fools_mate
    game = asyncio.run(aigame.play(path, "claude-a", "claude-b", "low"))
    assert game["result"] == "0-1" and game["ended_by"] == "checkmate"
    assert json.loads(path.read_text()) == game and [m["san"] for m in game["moves"]] == ["f3", "e5", "g4", "Qh4#"]


def test_a_game_that_was_cut_off_carries_on(fools_mate):
    path, turns = fools_mate
    turns["White"].pop()
    with pytest.raises(IndexError):
        asyncio.run(aigame.play(path, "claude-a", "claude-b", "low"))
    assert len(json.loads(path.read_text())["moves"]) == 2
    turns["White"].append("g4")
    assert asyncio.run(aigame.play(path, "claude-a", "claude-b", "low"))["result"] == "0-1"


def test_nobody_watching_is_called_you(monkeypatch):
    monkeypatch.setattr(aigame.commentary, "comments", lambda rows: [
        {"comment": "Lets them win a rook. Your win chance went from 60% to 20%."},
        {"comment": "You leave the knight to be taken, and it still works."},
    ])  # fmt: skip
    assert aigame._neutral([]) == ["Lets Black win a rook. White's win chance went from 60% to 20%.",
                                   "White leaves the knight to be taken, and it still works."]  # fmt: skip


def test_a_stored_game_is_served_and_an_unknown_one_is_not():
    games = aigame.stored()
    assert games and "moves" not in games[0] and games[0]["plies"] > 0
    game = aigame.load(games[0]["id"])
    assert len(game["moves"]) == games[0]["plies"]
    assert aigame.load("../README") is None and aigame.load("nope") is None


def test_the_turning_point_is_the_losers_costliest_move():
    game = aigame.load("2026-12-22-opus-5-5-vs-opus-5-6")
    turn = game["moves"][game["turning_ply"] - 1]
    assert (turn["san"], turn["label"]) == ("g3", "Blunder")
    assert (game["white"]["name"], game["black"]["name"]) == ("Opus 5.5", "Opus 5.6")

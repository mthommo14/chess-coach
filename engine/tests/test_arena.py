"""The AI games of the app over HTTP: one at a time, paused and resumed, taken over, and never on the hosted copy."""

import threading
import time

import chess
import pytest
from fastapi.testclient import TestClient

from chess_coach import aigame, api, arena, commentary, players, steps


class Side:
    """Plays its first legal move once `gate` is open, or fails when `trouble` is set."""

    gate = threading.Event()
    trouble: str | None = None

    seated = 0  # how many sit at a board now
    sat_down = 0  # and how many ever did

    def __init__(self, side: str, color: chess.Color, effort: str):
        Side.seated += 1
        Side.sat_down += 1

    async def choose(self, board: chess.Board) -> aigame.Choice:
        import asyncio

        while not self.gate.is_set():
            await asyncio.sleep(0.01)
        if self.trouble:
            raise aigame.SideFailedError(self.trouble)
        await asyncio.sleep(0.01)
        return aigame.Choice(min(board.legal_moves, key=lambda m: m.uci()), "A plan.")

    async def close(self) -> None:
        Side.seated -= 1


@pytest.fixture
def client(built, monkeypatch):
    monkeypatch.delenv("CHESS_COACH_TOKEN", raising=False)
    monkeypatch.delenv("CHESS_COACH_AI_GAMES", raising=False)
    play_on = aigame.play_on
    monkeypatch.setattr(aigame, "play_on", lambda game, save, player_moved: play_on(game, save, Side, player_moved))

    def review(game, engine, on_move=None):
        for m in game["moves"]:
            m |= {"label": "Best", "eval_cp": 0, "best": m["san"], "comment": "Fine."}
        game["analysis"] = {"engine": "test", "depth": 1}

    monkeypatch.setattr(aigame, "review", review)
    monkeypatch.setattr(Side, "gate", threading.Event())
    monkeypatch.setattr(Side, "trouble", None)
    monkeypatch.setattr(Side, "seated", 0)
    monkeypatch.setattr(Side, "sat_down", 0)
    with TestClient(api.create_app()) as c:
        yield c
    arena.close()


OPUS = {"white": "claude-opus-5-5", "black": "claude-opus-5-6"}


def until(client, game_id: str, *status: str) -> dict:
    for _ in range(6000):
        game = client.get(f"/api/ai-games/{game_id}").json()
        if game["status"] in status:
            return game
        time.sleep(0.01)
    raise AssertionError(f"It never was {status}, but {game['status']}.")


def refused(resp, status: int, code: str) -> str:
    assert resp.status_code == status and resp.json()["error"]["code"] == code, resp.text
    return resp.json()["error"]["message"]


def test_a_game_is_watched_from_its_start_to_its_review(client):
    game = client.post("/api/ai-games", json=OPUS | {"max_moves": 2}).json()
    assert game["status"] == "playing" and game["thinking"]["color"] == "white" and game["moves"] == []
    assert game["white"]["name"] == "Opus 5.5" and game["white"]["accuracy"] is None
    assert client.get("/api/ai-games").json()["running"] == game["id"]
    Side.gate.set()
    done = until(client, game["id"], "done")
    assert len(done["moves"]) == done["reviewed"] == 4 and done["result"] == "*" and done["thinking"] is None
    assert done["moves"][0]["said"] == "A plan." and done["moves"][0]["label"] == "Best" and "1. " in done["pgn"]
    listed = client.get("/api/ai-games").json()
    assert listed["running"] is None and listed["games"][0]["id"] == game["id"] and listed["games"][0]["plies"] == 4
    assert "moves" not in listed["games"][0]
    b, last = chess.Board(), done["moves"][-1]
    for m in done["moves"]:
        b.push_uci(m["uci"])
    board = {"fen": b.fen(), "orientation": "white", "last_move": {"uci": last["uci"], "san": last["san"]}}
    assert listed["games"][0]["board"] == board and listed["games"][0]["turning_move"] is None


def test_only_one_plays_at_a_time(client):
    first = client.post("/api/ai-games", json=OPUS).json()
    refused(client.post("/api/ai-games", json=OPUS), 409, "conflict")
    client.post(f"/api/ai-games/{first['id']}/pause")
    second = client.post("/api/ai-games", json=OPUS).json()
    assert second["status"] == "playing"
    refused(client.post(f"/api/ai-games/{first['id']}/resume"), 409, "conflict")


def test_a_game_is_paused_in_the_middle_of_a_thought_and_goes_on(client):
    game = client.post("/api/ai-games", json=OPUS | {"max_moves": 1}).json()
    paused = client.post(f"/api/ai-games/{game['id']}/pause").json()
    assert paused["status"] == "paused" and paused["pause"]["why"] == "asked" and paused["moves"] == []
    assert client.post(f"/api/ai-games/{game['id']}/pause").json()["status"] == "paused"
    assert client.post(f"/api/ai-games/{game['id']}/resume").json()["status"] == "playing"
    refused(client.post(f"/api/ai-games/{game['id']}/resume"), 400, "bad_request")
    Side.gate.set()
    until(client, game["id"], "done")
    refused(client.post(f"/api/ai-games/{game['id']}/resume"), 400, "bad_request")


def test_a_restart_leaves_the_game_paused_where_it_was(client):
    game = client.post("/api/ai-games", json=OPUS).json()
    Side.gate.set()
    for _ in range(6000):
        if len(client.get(f"/api/ai-games/{game['id']}").json()["moves"]) >= 3:
            break
        time.sleep(0.01)
    arena.close()
    after = client.get(f"/api/ai-games/{game['id']}").json()
    assert after["status"] == "paused" and after["pause"]["why"] == "restarted" and len(after["moves"]) >= 3
    Side.gate.clear()
    again = client.post(f"/api/ai-games/{game['id']}/resume").json()
    assert again["status"] == "playing" and again["moves"] == after["moves"]


def test_a_review_that_was_cut_off_is_done_at_the_next_start(client):
    game = aigame.new("aigame_1", "claude-opus-5-5", "claude-opus-5-6") | {"result": "*", "ended_by": "stopped"}
    arena._write(game)
    assert client.get("/api/ai-games/aigame_1").json()["status"] == "reviewing"
    arena.recover()
    until(client, "aigame_1", "done")


def test_a_side_that_does_not_answer_pauses_the_game(client, monkeypatch):
    monkeypatch.setattr(Side, "trouble", "The Claude plan has reached its limit for now. Resume the game later.")
    Side.gate.set()
    game = client.post("/api/ai-games", json=OPUS).json()
    paused = until(client, game["id"], "paused")
    assert paused["pause"] == {"why": "trouble", "message": Side.trouble}


def test_a_side_is_taken_over_and_played_on(client):
    Side.gate.set()
    first = client.post("/api/ai-games", json=OPUS | {"max_moves": 3}).json()
    first = until(client, first["id"], "done")
    mine = client.post(
        "/api/ai-games",
        json={"white": "you", "black": "claude-opus-5-6", "from": {"id": first["id"], "ply": 4}},
    ).json()
    assert mine["status"] == "your_move" and mine["from"] == {"id": first["id"], "ply": 4}
    assert [m["uci"] for m in mine["moves"]] == [m["uci"] for m in first["moves"][:4]]
    assert "label" not in mine["moves"][0] and client.get("/api/ai-games").json()["running"] is None
    url = f"/api/ai-games/{mine['id']}/moves"
    refused(client.post(url, json={"move": "Ke5"}), 400, "bad_request")
    refused(client.post(url, json={"move": "e2e4", "seen": 2}), 409, "moved_on")
    board = chess.Board()
    for m in mine["moves"]:
        board.push_uci(m["uci"])
    legal = next(iter(board.legal_moves)).uci()
    assert len(client.post(url, json={"move": legal, "seen": 4}).json()["moves"]) >= 5
    back = until(client, mine["id"], "your_move")
    assert len(back["moves"]) == 6 and back["moves"][4]["seconds"] is None and back["moves"][5]["said"] == "A plan."
    assert client.post(url, json={"move": "nonsense"}).status_code == 400
    assert client.get(f"/api/ai-games/{first['id']}").json()["moves"] == first["moves"]
    over = client.post(f"/api/ai-games/{mine['id']}/stop").json()
    assert over["result"] == "*" and over["ended_by"] == "stopped"
    refused(client.post(url, json={"move": legal}), 400, "bad_request")


AGAINST_ME = {"white": "you", "black": "claude-opus-5-6"}


def answer(client, game: dict) -> dict:
    """The player's first legal move, and the game once it is their turn again."""
    board = chess.Board(game["start_fen"])
    for m in game["moves"]:
        board.push_uci(m["uci"])
    url = f"/api/ai-games/{game['id']}/moves"
    out = client.post(url, json={"move": next(iter(board.legal_moves)).uci(), "seen": len(game["moves"])})
    assert out.status_code == 200, out.text
    return until(client, game["id"], "your_move")


def test_the_other_side_stays_seated_while_the_player_thinks(client):
    Side.gate.set()
    game = client.post("/api/ai-games", json=AGAINST_ME).json()
    for _ in range(3):
        game = answer(client, game)
    assert len(game["moves"]) == 6 and Side.sat_down == 1
    assert client.post(f"/api/ai-games/{game['id']}/pause").json()["status"] == "your_move"
    client.post(f"/api/ai-games/{game['id']}/stop")
    assert Side.seated == 0


def test_a_game_somebody_plays_in_is_only_theirs(client, friend):
    Side.gate.set()
    them = {players.HEADER: "friend"}
    for who, other in (({}, them), (them, {})):
        mine = client.post("/api/ai-games", json=AGAINST_ME, headers=who).json()
        url = f"/api/ai-games/{mine['id']}"
        assert client.get(url, headers=who).json()["status"] == "your_move"
        assert mine["id"] in [g["id"] for g in client.get("/api/ai-games", headers=who).json()["games"]]
        assert mine["id"] not in [g["id"] for g in client.get("/api/ai-games", headers=other).json()["games"]]
        refused(client.get(url, headers=other), 404, "not_found")
        for way, body in (("moves", {"move": "e2e4"}), ("pause", None), ("resume", None), ("stop", None)):
            refused(client.post(f"{url}/{way}", json=body, headers=other), 404, "not_found")
        taken = {"white": "claude-opus-5-5", "black": "you", "from": {"id": mine["id"], "ply": 0}}
        refused(client.post("/api/ai-games", json=taken, headers=other), 404, "not_found")
        assert client.post(f"{url}/moves", json={"move": "e2e4"}, headers=who).status_code == 200
        assert client.post(f"{url}/stop", headers=who).json()["ended_by"] == "stopped"
    watched = client.post("/api/ai-games", json=OPUS | {"max_moves": 1}).json()
    assert client.get(f"/api/ai-games/{watched['id']}", headers=them).status_code == 200


def test_a_player_who_takes_long_can_still_move(client, monkeypatch):
    monkeypatch.setattr(arena, "WAIT_SECONDS", 0.05)
    Side.gate.set()
    game = answer(client, client.post("/api/ai-games", json=AGAINST_ME).json())
    for _ in range(6000):
        if Side.seated == 0:
            break
        time.sleep(0.01)
    assert Side.seated == 0
    assert len(answer(client, game)["moves"]) == 4 and Side.sat_down == 2


def test_another_game_can_be_played_while_one_waits_for_the_player(client):
    Side.gate.set()
    mine = answer(client, client.post("/api/ai-games", json=AGAINST_ME).json())
    for _ in range(6000):
        if client.get("/api/ai-games").json()["running"] is None:
            break
        time.sleep(0.01)
    other = client.post("/api/ai-games", json=OPUS | {"max_moves": 2}).json()
    until(client, other["id"], "done")
    assert len(answer(client, mine)["moves"]) == 4


def test_a_game_starts_from_any_position(client):
    fen = "4k3/8/8/8/8/8/4P3/4K3 b - - 0 1"
    game = client.post("/api/ai-games", json=OPUS | {"fen": fen, "max_moves": 1}).json()
    assert game["start_fen"] == fen and game["thinking"]["color"] == "black"
    Side.gate.set()
    done = until(client, game["id"], "done")
    assert "FEN" in done["pgn"] and done["black"]["refused"] == 0


@pytest.mark.parametrize("wrong", [
    {"white": "gpt"}, {"white": "you", "black": "you"}, {"fen": "nonsense"}, {"fen": "8/8/8/8/8/8/8/8 w - - 0 1"},
    {"fen": "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"}, {"max_moves": 0}, {"max_minutes": 1000}, {"effort": "max"},
    {"fen": chess.STARTING_FEN, "from": {"id": "2026-12-22-opus-5-5-vs-opus-5-6", "ply": 2}},
    {"from": {"id": "2026-12-22-opus-5-5-vs-opus-5-6", "ply": 500}},
])  # fmt: skip
def test_what_cannot_be_started_is_refused(client, wrong):
    refused(client.post("/api/ai-games", json=OPUS | wrong), 400, "bad_request")
    assert client.get("/api/ai-games").json()["running"] is None


def test_a_game_nobody_has_is_not_found(client):
    refused(client.get("/api/ai-games/nope"), 404, "not_found")
    for what in ("pause", "resume", "stop"):
        refused(client.post(f"/api/ai-games/nope/{what}"), 404, "not_found")
    refused(client.post("/api/ai-games", json=OPUS | {"from": {"id": "nope", "ply": 1}}), 404, "not_found")


@pytest.mark.parametrize(("name", "value"), [("CHESS_COACH_AI_GAMES", "0"), ("CHESS_COACH_HOSTED", "1")])
def test_the_switch_refuses_everything_that_would_play(client, monkeypatch, name, value):
    game = client.post("/api/ai-games", json=OPUS).json()
    client.post(f"/api/ai-games/{game['id']}/pause")
    monkeypatch.setenv(name, value)
    if name == "CHESS_COACH_HOSTED":  # below the sign-in, which has tests of its own
        for call in (lambda: arena.start(**OPUS), lambda: arena.resume(game["id"]), lambda: arena.stop(game["id"]),
                     lambda: arena.pause(game["id"]), lambda: arena.move(game["id"], "e4")):  # fmt: skip
            with pytest.raises(arena.NotHereError):
                call()
        assert arena.setup()["can_start"] is False
        return
    setup = client.get("/api/ai-players").json()
    assert setup["can_start"] is False and setup["why_not"]
    refused(client.post("/api/ai-games", json=OPUS), 503, "unavailable")
    for what in ("pause", "resume", "stop"):
        refused(client.post(f"/api/ai-games/{game['id']}/{what}"), 503, "unavailable")
    refused(client.post(f"/api/ai-games/{game['id']}/moves", json={"move": "e4"}), 503, "unavailable")
    assert client.get(f"/api/ai-games/{game['id']}").json()["status"] == "paused"


def test_what_a_game_can_be_started_with(client):
    setup = client.get("/api/ai-players").json()
    ids = {one["id"] for one in setup["players"]}
    assert setup["can_start"] and {setup["defaults"]["white"], setup["defaults"]["black"], "you"} <= ids
    assert len([i for i in ids if i.startswith("stockfish-")]) == len(steps.LEVELS)


def test_a_game_from_a_position_has_no_opening_names(data_dir):
    game = aigame.new("g", "claude-a", "claude-b", start=chess.Board("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"))
    aigame.add_move(game, aigame.board_of(game), aigame.Choice(chess.Move.from_uci("e2e4")), 1.0)
    assert commentary.comments([]) == [] and aigame.pgn(game).count("1. e4") == 1

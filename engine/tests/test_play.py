import os
import signal

import chess
import chess.engine
import pytest

from chess_coach import play, state, steps
from chess_coach.coach import engine

MATE_IN_1 = "6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1"


@pytest.fixture(autouse=True)
def stockfish_replies(data_dir, monkeypatch):
    """Stockfish plays its first legal move, so these tests need no engine."""
    state.init()
    monkeypatch.setattr(steps, "reply", lambda b, level: min(b.legal_moves, key=lambda m: m.uci()))


def test_a_game_from_a_position():
    sim = play.start(fen=chess.STARTING_FEN)
    assert sim["color"] == "white" and sim["your_turn"] and sim["moves"] == []
    sim = play.move(sim["id"], "e4")
    assert [m["san"] for m in sim["moves"]] == ["e4", "a5"] and sim["stockfish_played"] == "a5"
    assert sim["line"] == "1.e4 a5"
    assert play.get(sim["id"]) == sim | {"stockfish_played": None}


def test_stockfish_opens_when_it_is_its_move():
    sim = play.start(fen=chess.STARTING_FEN, color="black")
    assert len(sim["moves"]) == 1 and sim["your_turn"]
    with pytest.raises(play.PlayError):  # its opening move is not the player's to take back
        play.take_back(sim["id"])


def test_mate_ends_the_game_and_can_be_taken_back():
    sim = play.start(fen=MATE_IN_1)
    over = play.move(sim["id"], "a1a8")
    assert over["result"] == "1-0" and not over["your_turn"]
    with pytest.raises(play.PlayError):
        play.move(sim["id"], "Kd1")
    back = play.take_back(sim["id"])
    assert back["result"] is None and back["your_turn"] and back["fen"] == sim["fen"]


def test_a_game_goes_on_while_a_draw_could_only_be_reached():
    """White to move could repeat the position a third time, or mate."""
    moves = ["g8h8", "c1b1", "h8g8", "b1c1", "g8h8"]
    sim = state.add_simulation("6k1/8/6K1/8/8/8/8/2Q5 b - - 0 1", "white", 3, None, None)
    state.save_simulation(sim["id"], moves, None, [])
    now = play.move(sim["id"], "Qb1")
    assert now["stockfish_played"] == "Kg8" and now["result"] is None and now["your_turn"]
    assert play.move(sim["id"], "Qb8")["result"] == "1-0"
    play.take_back(sim["id"])
    assert play.move(sim["id"], "Qc1")["result"] == "1/2-1/2", "this is the third time"


def test_fifty_moves_without_a_capture_or_a_pawn_move_are_a_draw():
    sim = play.start(fen="7k/8/8/8/8/8/8/KR6 w - - 98 90")
    over = play.move(sim["id"], "Rb2")
    assert over["result"] == "1/2-1/2" and len(over["moves"]) == 2


def test_what_cannot_be_played_is_explained():
    sim = play.start(fen=chess.STARTING_FEN)
    with pytest.raises(play.PlayError, match="not a legal move"):
        play.move(sim["id"], "e5")
    for bad in ({}, {"fen": "nonsense"}, {"fen": chess.STARTING_FEN, "level": 11},
                {"fen": "8/8/8/8/8/8/8/8 w - - 0 1"}, {"fen": chess.STARTING_FEN, "color": "red"}):  # fmt: skip
        with pytest.raises(play.PlayError):
            play.start(**bad)
    with pytest.raises(play.PlayError):
        play.get("sim_none")


@pytest.mark.parametrize("moves", [["0000"], ["e1d1", "0000"], ["e1f2"]])
def test_a_game_from_the_apps_board_is_kept_only_with_legal_moves(moves):
    in_check = "4k3/8/8/8/7q/8/8/4K2R w K - 0 1"  # a pass would leave the king to be taken
    with pytest.raises(play.PlayError, match="not a legal move"):
        play.keep("sim_passed", in_check, "white", 3, moves)
    assert state.get_simulation("sim_passed") is None
    assert play.keep("sim_played", in_check, "white", 3, ["e1d1", "h4h1"]) == {"id": "sim_played", "result": None}


def test_a_move_made_while_stockfish_was_thinking_wins(monkeypatch):
    sim = play.start(fen=chess.STARTING_FEN)

    def slow(b, level):
        state.save_simulation(sim["id"], ["d2d4", "d7d5"], None, expected=[])
        return min(b.legal_moves, key=lambda m: m.uci())

    monkeypatch.setattr(steps, "reply", slow)
    with pytest.raises(play.PlayConflict):
        play.move(sim["id"], "e4")
    assert [m["uci"] for m in play.get(sim["id"])["moves"]] == ["d2d4", "d7d5"]


def test_a_stockfish_that_died_is_replaced():
    board = chess.Board()
    limit = chess.engine.Limit(depth=4)

    def kill() -> None:
        os.kill(engine._shared.engines[0]._process.transport.get_pid(), signal.SIGTERM)

    engine.analyse(board, limit)
    kill()
    assert engine.analyse(board, limit)["pv"]
    kill()
    assert engine.play(board, limit, {"Skill Level": 0}) in board.legal_moves
    engine.close()

"""A Stockfish that hangs, dies or never starts is killed and replaced, and the search is done again."""

import os
import sys
import threading
import time
from pathlib import Path

import chess
import pytest

from chess_coach import api, jobs, stockfish
from chess_coach.coach import engine

FAKE = str(Path(__file__).with_name("uci_fake.py"))
LIMITS = [chess.engine.Limit(depth=5), chess.engine.Limit(depth=5, time=0.1)]


@pytest.fixture
def program(tmp_path, monkeypatch):
    """Say how each start of the program behaves, and get back the process numbers it has had."""
    monkeypatch.setattr(stockfish, "command", lambda: [sys.executable, FAKE, str(tmp_path)])
    monkeypatch.setattr(stockfish, "GRACE", 5.0)
    monkeypatch.setattr(engine, "_engine", stockfish.Engine(deadline=2.0))

    def starts(*ways: str):
        (tmp_path / "ways").write_text("\n".join(ways))
        return lambda: [int(pid) for pid in (tmp_path / "starts").read_text().split()]

    yield starts
    engine.close()


def running(pid: int) -> bool:
    for _ in range(50):
        stat = Path(f"/proc/{pid}/stat")
        if not stat.exists() or stat.read_text().rsplit(")", 1)[1].split()[0] == "Z":
            return False
        time.sleep(0.05)
    return True


@pytest.mark.parametrize("limit", LIMITS, ids=["depth", "time"])
@pytest.mark.parametrize("way", ["hang", "die", "deaf"])
def test_a_search_is_done_again_on_a_new_process(program, way, limit):
    pids = program(way)
    assert engine.analyse(chess.Board(), limit)["pv"] == [chess.Move.from_uci("e2e4")]
    first, second = pids()
    assert not running(first)
    assert engine.play(chess.Board(), limit, {"Skill Level": 3}).uci() == "e2e4"
    assert pids() == [first, second]  # and it is kept
    os.kill(second, 0)


def test_one_that_goes_wrong_twice_says_so_and_the_next_search_starts_afresh(program):
    pids = program("hang", "die")
    with pytest.raises(stockfish.EngineFailedError, match="did not answer"):
        engine.analyse(chess.Board(), LIMITS[0])
    assert engine.analyse(chess.Board(), LIMITS[0])["score"]
    assert len(pids()) == 3 and not any(running(pid) for pid in pids()[:2])


def test_a_search_that_hangs_does_not_block_the_others_for_ever(program):
    program("hang", "hang")
    found = []

    def search() -> None:
        try:
            found.append(engine.analyse(chess.Board(), LIMITS[0]))
        except stockfish.EngineFailedError as err:
            found.append(err)

    threads = [threading.Thread(target=search) for _ in range(3)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(60)
    assert sum(isinstance(f, dict) for f in found) == 2 and len(found) == 3


def test_a_mistake_of_ours_is_not_tried_again(program):
    pids = program()
    with pytest.raises(ZeroDivisionError):
        engine._engine._search(lambda process: process.ping() or 1 / 0)
    assert len(pids()) == 1
    assert engine.analyse(chess.Board(), LIMITS[0])["pv"]


def test_letting_go_kills_one_that_hangs(program):
    pids = program("deaf", "well")
    engine.analyse(chess.Board(), LIMITS[0])
    os.kill(pids()[1], 19)  # stopped: it cannot answer `quit`
    engine.close()
    assert not running(pids()[1])


def test_letting_go_ends_a_search_and_starts_nothing_new(program, tmp_path):
    """A worker of the pipeline may still be searching when the pipeline stops."""
    pids = program("hang")
    one, found = stockfish.Engine(), []

    def search() -> None:
        try:
            one.analyse(chess.Board(), LIMITS[0])
        except stockfish.EngineFailedError as err:
            found.append(err)

    worker = threading.Thread(target=search)
    worker.start()
    while not (tmp_path / "searching").exists():
        time.sleep(0.05)
    one.quit()
    worker.join(30)
    assert len(found) == 1 and len(pids()) == 1


def test_the_player_is_told_in_words(client, monkeypatch):
    def fail(*_):
        raise stockfish.EngineFailedError

    monkeypatch.setattr(api.lessons, "read", fail)
    answer = client.get("/api/lessons/les_1")
    assert answer.status_code == 503 and "Stockfish did not answer" in answer.json()["error"]["message"]
    assert "Stockfish did not answer" in jobs._plain(stockfish.EngineFailedError())


@pytest.fixture
def client(built):
    from fastapi.testclient import TestClient

    with TestClient(api.create_app(claude_status=lambda: "ready")) as c:
        yield c

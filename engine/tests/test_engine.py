"""A Stockfish that hangs, dies or never starts is killed and replaced, and the search is done again."""

import logging
import subprocess
import sys
import threading
import time
from concurrent.futures import Future
from pathlib import Path

import chess
import pytest

from chess_coach import api, cli, jobs, level, stockfish
from chess_coach.coach import engine, explain, tools

FAKE = str(Path(__file__).with_name("uci_fake.py"))
ANALYSE = next(s for s in tools.specs("mcp") if s.name == "analyse_position")
MIDDLEGAME = "r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P1B2/2PBPN2/PP1N1PPP/R2QK2R w KQ - 0 8"
LIMITS = [chess.engine.Limit(depth=5), chess.engine.Limit(depth=5, time=0.1)]


@pytest.fixture
def program(tmp_path, monkeypatch):
    """Say how each start of the program behaves, and get back the process numbers it has had."""
    monkeypatch.setattr(stockfish, "command", lambda: [sys.executable, FAKE, str(tmp_path)])
    monkeypatch.setattr(engine, "SILENCE", 2.0)
    monkeypatch.setattr(engine, "PROCESSES", 1)
    monkeypatch.setattr(engine, "_shared", engine._Shared())

    def starts(*ways: str):
        # Only one that never answers is waited for to the end. The others have what a busy computer needs.
        monkeypatch.setattr(stockfish, "GRACE", 10.0 if "deaf" in ways else 60.0)
        (tmp_path / "ways").write_text("\n".join(ways))
        (tmp_path / "starts").mkdir(exist_ok=True)
        return lambda: [
            int(f.name) for f in sorted((tmp_path / "starts").iterdir(), key=lambda f: f.stat().st_mtime_ns)
        ]

    yield starts
    engine.close()


def listed(pid: int) -> bool:
    if sys.platform == "win32":
        found = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True, check=True)
        return str(pid) in found.stdout
    found = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True, check=False)
    return found.stdout.strip()[:1] not in ("", "Z")


def running(pid: int) -> bool:
    """Whether it still runs after it has had a moment to end."""
    until = time.monotonic() + 60
    while listed(pid):
        if time.monotonic() > until:
            return True
        time.sleep(0.05)
    return False


@pytest.mark.parametrize("limit", LIMITS, ids=["depth", "time"])
@pytest.mark.parametrize("way", ["hang", "die", "deaf"])
def test_a_search_is_done_again_on_a_new_process(program, way, limit):
    pids = program(way)
    assert engine.analyse(chess.Board(), limit)["pv"] == [chess.Move.from_uci("e2e4")]
    first, second = pids()
    assert not running(first)
    assert engine.play(chess.Board(), limit, {"Skill Level": 3}).uci() == "e2e4"
    assert pids() == [first, second]  # and it is kept
    assert listed(second)


@pytest.mark.parametrize("said, depth", [("club", 18), ("strong", 22)])
def test_a_strong_player_is_told_what_was_looked_at_deep_enough(data_dir, monkeypatch, said, depth):
    """The coach said that a line kept a pawn, from moves at its end that the search had hardly looked at."""
    asked, line = [], ["d4", "Nf6", "c4", "e6", "g3", "d5", "Bg2", "dxc4"]
    score = chess.engine.PovScore(chess.engine.Cp(30), chess.WHITE)

    def analyse(b, limit, multipv=None):
        asked.append(limit.depth)
        c = b.copy()
        return [{"score": score, "pv": [c.push_san(san) for san in line], "depth": limit.depth}]

    monkeypatch.setattr(engine, "analyse", analyse)
    monkeypatch.setattr(explain, "_search", lambda b, depth: {"score": score})
    level.say(said)
    told = tools.analyse_position({})
    assert asked == [depth] and told["lines"][0]["line"] == "1. d4 Nf6 2. c4 e6 3. g3 d5"
    assert (f"depth {depth}" in told.get("next", "")) == (said == "strong")


@pytest.mark.parametrize("said", ["club", "strong"])
def test_a_line_stops_before_a_move_that_makes_its_score_wrong(data_dir, monkeypatch, said):
    """Told as 55% for White, and White is winning after 8...c6 9.Nxd5: a deep search had little left for its end."""
    before = ["d4", "Nf6", "c4", "e6", "g3", "d5", "Bg2", "dxc4", "Nf3", "a6", "O-O"]
    looked = []

    def score(cp: int) -> chess.engine.PovScore:
        return chess.engine.PovScore(chess.engine.Cp(cp), chess.WHITE)

    def pv(b: chess.Board, line: str) -> list[chess.Move]:
        c = b.copy()
        return [c.push_san(san) for san in line.split()]

    def analyse(b, limit, multipv=None):
        lines = {"b5 Ne5 Nd5 Nc3 c6 Nxd5": 60, "Nc6 Nc3 Rb8 e4 b5 h3": 40}
        return [{"score": score(cp), "pv": pv(b, line), "depth": limit.depth} for line, cp in lines.items()]

    def search(b, depth):
        looked.append(b.fen())
        lost = b.piece_at(chess.C6) == chess.Piece.from_symbol("p")  # after 8...c6
        return {"score": score(200 if lost else 45)}

    monkeypatch.setattr(engine, "analyse", analyse)
    monkeypatch.setattr(explain, "_search", search)
    level.say(said)
    told = tools.analyse_position({"moves": before})["lines"]
    assert [found["line"] for found in told] == ["6...b5 7. Ne5 Nd5 8. Nc3", "6...Nc6 7. Nc3 Rb8 8. e4 b5 9. h3"]
    assert len(looked) == 4  # the first line three times, the other one once


def test_a_line_to_mate_is_told_to_its_end(monkeypatch):
    b = chess.Board("6k1/5ppp/8/8/8/8/7P/3RR1K1 w - - 0 1")
    mate = [chess.Move.from_uci("e1e8")]
    longer = [chess.Move.from_uci(uci) for uci in ("h2h3", "h7h6", "e1e8", "g8h7")]
    sure = chess.engine.PovScore(chess.engine.Mate(5), chess.WHITE)
    monkeypatch.setattr(explain, "_search", lambda b, depth: {"score": sure})
    assert explain.that_hold(b, [(stockfish.MATE_CP - 1, mate), (stockfish.MATE_CP - 3, longer)]) == [mate, longer]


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
        engine._shared.engines[0]._search(lambda process, _: process.ping() or 1 / 0, LIMITS[0])
    assert len(pids()) == 1
    assert engine.analyse(chess.Board(), LIMITS[0])["pv"]


def test_a_slow_search_that_keeps_talking_is_left_to_finish(program):
    """It takes twice as long as Stockfish may be silent here. A busy computer is not a broken engine."""
    pids = program("slow")
    assert engine.analyse(chess.Board(), LIMITS[0])["depth"] == 8
    assert len(pids()) == 1


def test_the_log_and_the_player_are_told_whether_it_was_slow_or_died(program, caplog, monkeypatch):
    program("hang", "hang", "die", "die")
    with pytest.raises(stockfish.EngineFailedError, match="too slow"):
        engine.analyse(chess.Board(), LIMITS[0])
    assert [
        r.message for r in caplog.records if "said nothing for 2 seconds" in r.message
    ] and "ended" not in caplog.text
    # One that dies can be slow to start on a busy computer, and that is not silence.
    monkeypatch.setattr(engine, "SILENCE", 60.0)
    engine.close()  # the next ones are made with it
    caplog.clear()
    with pytest.raises(stockfish.EngineFailedError, match="did not answer"):
        engine.analyse(chess.Board(), LIMITS[0])
    assert "ended by itself" in caplog.text and "said nothing" not in caplog.text


def test_people_share_a_few_processes_and_wait_for_one_that_is_free(program, monkeypatch):
    monkeypatch.setattr(engine, "SILENCE", 10.0)
    monkeypatch.setattr(engine, "PROCESSES", 2)
    monkeypatch.setattr(engine, "_shared", engine._Shared())
    pids, found = program("slow", "slow"), []
    threads = [
        threading.Thread(target=lambda: found.append(engine.analyse(chess.Board(), LIMITS[0]))) for _ in range(4)
    ]
    for t in threads:
        t.start()
    for t in threads:
        t.join(60)
    assert len(found) == 4 and len(pids()) == 2


def test_who_waits_too_long_for_a_free_one_is_told(program, monkeypatch):
    program("well")
    monkeypatch.setattr(engine, "WAIT", 0.1)
    with engine._shared.one(), pytest.raises(stockfish.EngineFailedError, match="busy with other questions"):
        engine.analyse(chess.Board(), LIMITS[0])
    assert engine.analyse(chess.Board(), LIMITS[0])["pv"]


def test_letting_go_kills_one_that_hangs(program, monkeypatch):
    pids = program("deaf", "stubborn")
    engine.analyse(chess.Board(), LIMITS[0])
    engine.close()
    assert not running(pids()[1])


def test_letting_go_ends_a_search_and_starts_nothing_new(program, tmp_path, caplog):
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
    worker.join(60)
    assert len(found) == 1 and len(pids()) == 1
    assert not [r for r in caplog.records if r.levelno >= logging.WARNING]  # nothing went wrong


def after(*found) -> list[Future]:
    """Searches that have ended, each with what it found or the error it failed with."""
    out = []
    for one in found:
        search = Future()
        search.set_exception(one) if isinstance(one, Exception) else search.set_result(one)
        out.append(search)
    return out


def test_a_long_run_leaves_out_what_failed_and_stops_when_nothing_works():
    failed = stockfish.EngineFailedError()
    assert sorted(stockfish.finished(after(1, failed, 2, failed))) == [1, 2]
    assert list(stockfish.finished([])) == []
    with pytest.raises(stockfish.EngineFailedError):
        list(stockfish.finished(after(failed)))  # such as the one game somebody asked for
    with pytest.raises(stockfish.EngineFailedError):
        list(stockfish.finished(after(1, *[failed] * (2 * stockfish.GIVE_UP))))  # in any order, that many in a row
    with pytest.raises(ZeroDivisionError):
        list(stockfish.finished(after(1, ZeroDivisionError())))


def test_the_player_is_told_in_words(client, monkeypatch):
    def fail(*_):
        raise stockfish.EngineFailedError

    monkeypatch.setattr(api.lessons, "read", fail)
    answer = client.get("/api/lessons/les_1")
    assert answer.status_code == 503 and "Stockfish did not answer" in answer.json()["error"]["message"]
    assert "Stockfish did not answer" in jobs._plain(stockfish.EngineFailedError())


def test_without_stockfish_a_question_is_refused_in_words_and_the_server_stays_up(client, monkeypatch):
    monkeypatch.setattr(stockfish, "ENGINE_JS", Path("nowhere.js"))
    monkeypatch.setattr(engine, "_shared", engine._Shared())  # nothing runs yet
    answer = client.post("/api/wrong-move", json={"fen": MIDDLEGAME, "move": "f3e5"})
    assert answer.status_code == 503 and "Stockfish was not found" in answer.json()["error"]["message"]
    said, ok = tools.call(ANALYSE, {"fen": chess.STARTING_FEN}, "s1")  # as a chat turn asks
    assert not ok and "npm ci" in said["error"]
    assert client.get("/api/health").status_code == 200

    def needs_it(_):
        stockfish.command()

    monkeypatch.setattr(cli, "_analyse", needs_it)
    with pytest.raises(SystemExit) as stopped:
        cli.main(["analyse"])
    assert "Stockfish was not found" in str(stopped.value)


@pytest.fixture
def client(built):
    from fastapi.testclient import TestClient

    with TestClient(api.create_app(claude_status=lambda: "ready")) as c:
        yield c

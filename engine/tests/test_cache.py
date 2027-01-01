"""What Stockfish found is kept, given back only for the same question, and never in the way."""

import sqlite3
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor

import chess
import pytest

from chess_coach import cache, stockfish
from chess_coach.coach import engine as shared

DEPTH = chess.engine.Limit(depth=12)
ITALIAN = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3"


@pytest.fixture
def one(data_dir, monkeypatch):
    """An engine whose real searches are counted, with the cache on."""
    cache.use()
    engine = stockfish.Engine()
    engine.searches = 0
    search = engine._search

    def counted(*args):
        engine.searches += 1
        return search(*args)

    monkeypatch.setattr(engine, "_search", counted)
    yield engine
    engine.quit()


def same(a: dict, b: dict) -> bool:
    return all(a[k] == b[k] for k in ("score", "pv", "depth", "seldepth", "nodes", "multipv"))


@pytest.mark.parametrize("fen", [chess.STARTING_FEN, ITALIAN, "6k1/5ppp/8/8/8/8/8/K2R4 w - - 0 1"],
                         ids=["white", "black", "mate"])  # fmt: skip
def test_the_same_question_is_answered_without_a_search(one, fen):
    board = chess.Board(fen)
    first = one.analyse(board, DEPTH, multipv=3)
    again = one.analyse(board, DEPTH, multipv=3)
    assert one.searches == 1 and len(again) == 3
    assert all(same(a, b) for a, b in zip(first, again, strict=True))
    assert first[0]["score"].turn == again[0]["score"].turn == board.turn


def test_another_depth_number_of_lines_or_choice_of_moves_is_another_question(one):
    board = chess.Board(ITALIAN)
    moves = [chess.Move.from_uci("g8f6"), chess.Move.from_uci("f8c5")]
    one.analyse(board, chess.engine.Limit(depth=13))
    assert one.analyse(board, DEPTH)["depth"] == 12  # not the deeper one, which would not compare with others at 12
    one.analyse(board, DEPTH, multipv=2)
    one.analyse(board, DEPTH, multipv=2, root_moves=moves)
    assert one.searches == 4
    one.analyse(board, DEPTH, multipv=2, root_moves=moves[::-1])
    one.analyse(board, DEPTH, multipv=1)
    assert one.searches == 4


def test_the_way_to_a_position_does_not_matter_unless_it_was_there_twice(one):
    there = chess.Board()
    for san in ("Nf3", "Nf6", "Nc3", "Nc6"):
        there.push_san(san)
    otherwise = chess.Board()
    for san in ("Nc3", "Nc6", "Nf3", "Nf6"):
        otherwise.push_san(san)
    one.analyse(there, DEPTH)
    one.analyse(otherwise, DEPTH)
    assert one.searches == 1
    for san in ("Ng1", "Ng8", "Nf3", "Nf6"):
        there.push_san(san)
    assert cache.question("x", there, DEPTH) is None
    there.push_san("e4")  # a pawn move: nothing before it can come back
    assert cache.question("x", there, DEPTH)


def test_a_search_that_ran_out_of_time_is_not_kept(one):
    board = chess.Board(ITALIAN)
    short = chess.engine.Limit(depth=40, time=0.2)
    one.analyse(board, short)
    one.analyse(board, short)
    assert one.searches == 2
    one.analyse(board, chess.engine.Limit(depth=12, time=60))
    one.analyse(board, DEPTH)  # it got to the end, so its time made no difference
    assert one.searches == 3


@pytest.mark.parametrize("limit", [chess.engine.Limit(depth=5), chess.engine.Limit(time=0.05),
                                   chess.engine.Limit(depth=12, nodes=900)], ids=str)  # fmt: skip
def test_what_is_not_worth_keeping_or_not_a_depth_is_searched(one, limit):
    for _ in range(2):
        assert one.analyse(chess.Board(), limit)["pv"]
    assert one.searches == 2


def test_what_was_found_in_another_way_is_not_the_answer(one):
    """Before the memory was cleared for every search, an answer hung on what was asked earlier. Those are still kept
    on the computers of players, under the bare name of the program."""
    board = chess.Board()
    found = one.analyse(board, DEPTH)
    cache.file().unlink()
    cache.keep(cache.question(stockfish.ENGINE_NAME, board, DEPTH), DEPTH, [found])
    one.analyse(board, DEPTH)
    assert one.searches == 2


def test_nothing_is_kept_unless_the_application_turned_it_on(one, data_dir):
    cache.use(False)
    one.analyse(chess.Board(), DEPTH)
    assert not cache.file().exists()


def test_the_coach_finds_what_the_pipeline_searched_while_every_process_is_busy(one, monkeypatch):
    monkeypatch.setattr(shared, "WAIT", 0.1)
    monkeypatch.setattr(shared, "PROCESSES", 1)
    monkeypatch.setattr(shared, "_shared", shared._Shared())
    found = one.analyse(chess.Board(), DEPTH)
    with shared._shared.one():
        assert same(shared.analyse(chess.Board(), DEPTH), found)
        assert same(shared.analyse(chess.Board(), DEPTH, multipv=1)[0], found)


def test_every_player_uses_the_same_file(one, friend):
    from chess_coach import config

    with config.playing_as(friend):
        one.analyse(chess.Board(), DEPTH)
    one.analyse(chess.Board(), DEPTH)
    assert one.searches == 1 and not (friend.data / cache.file().name).exists()


def test_a_damaged_file_is_replaced(one, caplog):
    cache.file().write_bytes(b"not a database, and long enough to be read as the start of one" * 100)
    assert one.analyse(chess.Board(), DEPTH)["pv"]
    assert "could not be used" in caplog.text
    one.analyse(chess.Board(), DEPTH)
    one.analyse(chess.Board(), DEPTH)
    assert one.searches <= 2


def test_a_file_another_process_holds_costs_a_search_and_no_error(one, monkeypatch):
    one.analyse(chess.Board(), DEPTH)
    con = sqlite3.connect(cache.file(), isolation_level=None)
    con.execute("BEGIN IMMEDIATE")
    assert same(one.analyse(chess.Board(), DEPTH), one.analyse(chess.Board(), DEPTH))  # reading goes on
    assert one.analyse(chess.Board(ITALIAN), DEPTH)["pv"]
    con.execute("ROLLBACK")
    con.close()
    assert one.searches == 2


FILL = """
import sys, chess
from chess_coach import cache
cache.use()
real = cache.sqlite3.connect  # whoever waits for more than 2 seconds goes on without the file, as it should elsewhere
cache.sqlite3.connect = lambda path, timeout, **more: real(path, timeout=120, **more)
info = {"depth": 12, "score": chess.engine.PovScore(chess.engine.Cp(int(sys.argv[1])), True), "pv": [chess.Move.from_uci("e2e4")]}
for n in range(150):
    board = chess.Board(); board.halfmove_clock = n
    asked = cache.question(sys.argv[1], board, chess.engine.Limit(depth=12))
    cache.keep(asked, chess.engine.Limit(depth=12), [info])
    assert cache.find(asked)[0]["score"] == info["score"]
"""  # noqa: E501


def test_several_processes_write_at_once(data_dir):
    started = [subprocess.Popen([sys.executable, "-c", FILL, str(n)], stderr=subprocess.PIPE, text=True)
               for n in range(4)]  # fmt: skip
    for process in started:
        assert process.communicate(timeout=300)[1] == ""
    with sqlite3.connect(cache.file()) as con:
        assert con.execute("SELECT count(*) FROM searches").fetchone() == (600,)
    con.close()


def test_a_full_file_drops_what_was_unused_the_longest(data_dir, monkeypatch):
    cache.use()
    monkeypatch.setattr(cache, "MAX_BYTES", 40_000)
    info = {"depth": 12, "score": chess.engine.PovScore(chess.engine.Cp(1), True), "pv": [chess.Move.null()] * 20}
    board, today = chess.Board(), cache._today()
    asked = []
    for n in range(300):
        board.halfmove_clock = n
        asked.append(cache.question("x", board, DEPTH))
        monkeypatch.setattr(cache, "_today", lambda n=n: today + n)
        cache.keep(asked[-1], DEPTH, [info])
        assert cache.find(asked[0])  # asked for every day
    with sqlite3.connect(cache.file()) as con:
        assert 50 < con.execute("SELECT count(*) FROM searches").fetchone()[0] < 250
    con.close()
    assert cache.find(asked[-1]) and not cache.find(asked[1])


def test_several_threads_that_need_the_new_file_at_once_all_keep_theirs(data_dir, caplog, monkeypatch):
    monkeypatch.setattr(cache, "WAIT", 60)  # a full computer may need more than two seconds for eight writes
    cache.use()
    board = chess.Board()
    score = chess.engine.PovScore(chess.engine.Cp(20), chess.WHITE)
    info = {"score": score, "pv": [chess.Move.from_uci("e2e4")], "depth": 12, "seldepth": 14, "nodes": 1}
    for again in range(20):
        asked = [cache.question(f"engine {n}", board, DEPTH) for n in range(8)]
        together = threading.Barrier(len(asked))

        def keep(one, together=together):
            together.wait()
            cache.keep(one, DEPTH, [info])

        with ThreadPoolExecutor(len(asked)) as pool:
            list(pool.map(keep, asked))
        assert all(cache.find(one) for one in asked), again
        for file in cache.file().parent.glob("stockfish.sqlite*"):
            file.unlink()
    assert not caplog.records

"""Every depth of a search is told as Stockfish found it, and kept for good under the name of that Stockfish."""

import sqlite3
from pathlib import Path

import chess
import pytest

from chess_coach import depths, published, stockfish

DEPTH = 10
ITALIAN = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3"
MATE = "6k1/5ppp/8/8/8/8/K7/3R4 w - - 0 1"
MATED = "6k1/8/6K1/8/8/8/8/R7 b - - 0 1"


@pytest.fixture
def one(data_dir):
    engine = Counted()
    yield engine
    engine.quit()


class Counted(stockfish.Engine):
    """An engine whose searches are counted."""

    searches = 0

    def _search(self, *args):
        self.searches += 1
        return super()._search(*args)


@pytest.mark.parametrize("fen", [chess.STARTING_FEN, ITALIAN, MATE, MATED], ids=["white", "black", "mate", "mated"])
@pytest.mark.parametrize("full", [False, True], ids=["small", "full"])
def test_the_last_depth_is_what_analyse_says(fen, full):
    board, limit = chess.Board(fen), chess.engine.Limit(depth=DEPTH)
    engine = stockfish.Engine(full=full)
    try:
        found = engine.every_depth(board, DEPTH, lines=2)
        assert list(found) == list(range(1, DEPTH + 1))
        same = engine.analyse(board, limit, multipv=2)
        assert found == engine.every_depth(board, DEPTH, lines=2)  # whatever was asked in between
    finally:
        engine.quit()
    assert found[DEPTH] == [
        {
            "cp": info["score"].relative.score(),
            "mate": info["score"].relative.mate(),
            "pv": [move.uci() for move in info["pv"][: stockfish.LINE_MOVES]],
        }
        for info in same
    ]


def test_a_mate_is_told_for_the_side_to_move(one):
    assert one.every_depth(chess.Board(MATE), DEPTH)[DEPTH] == [{"cp": None, "mate": 1, "pv": ["d1d8"]}]
    [line] = one.every_depth(chess.Board(MATED), DEPTH)[DEPTH]
    assert line["cp"] is None and line["mate"] < 0


def test_a_position_is_the_same_however_the_game_came_to_it(one):
    """A search that knew the moves before would see a repetition, and the row is for every game with this position."""
    there = chess.Board()
    for san in ("Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8"):
        there.push_san(san)
    assert one.every_depth(there, DEPTH) == one.every_depth(chess.Board(there.fen()), DEPTH)


def test_what_was_searched_is_not_searched_again(one):
    board = chess.Board(ITALIAN)
    found = depths.search(one, board, DEPTH, lines=2)
    assert depths.search(one, board, DEPTH, lines=2) == found and one.searches == 1
    board.fullmove_number = 40
    assert depths.search(one, board, DEPTH, lines=2) == found and one.searches == 1
    depths.search(one, board, DEPTH)
    depths.search(one, board, DEPTH - 1)
    board.halfmove_clock = 60
    depths.search(one, board, DEPTH)
    assert one.searches == 4


def test_the_answer_of_another_stockfish_is_not_taken_for_it(one):
    board = chess.Board(ITALIAN)
    small, full = depths.search(one, board, DEPTH), Counted(full=True)
    try:
        assert depths.search(full, board, DEPTH) != small and full.searches == 1
        assert depths.search(full, board, DEPTH) != small and full.searches == 1
    finally:
        full.quit()
    with sqlite3.connect(depths.file()) as con:
        names = {name for (name,) in con.execute("SELECT engine FROM depths")}
    con.close()
    assert names == {"stockfish@19.0.1 lite-single, 128 MB, cleared", "stockfish@19.0.1 single, 128 MB, cleared"}


def test_a_search_that_was_kept_in_part_is_made_again(one, caplog):
    board = chess.Board(ITALIAN)
    found = depths.search(one, board, DEPTH)
    with sqlite3.connect(depths.file()) as con:
        con.execute("UPDATE depths SET found = substr(found, 1, length(found) / 2)")
    con.close()
    assert depths.search(one, board, DEPTH) == found and one.searches == 2
    assert "cannot be read" in caplog.text
    assert depths.search(one, board, DEPTH) == found and one.searches == 2


def test_a_damaged_file_is_put_aside_and_a_new_one_begun(one, caplog):
    depths.file().write_bytes(b"not a database, and long enough to be read as the start of one" * 100)
    board = chess.Board(ITALIAN)
    depths.search(one, board, DEPTH)
    depths.search(one, board, DEPTH)
    assert one.searches == 1 and "could not be used" in caplog.text
    [aside] = depths.file().parent.glob("damaged-*-depths.sqlite")
    assert aside.read_bytes().startswith(b"not a database")


def test_searching_once_more_replaces_what_was_kept(one):
    board = chess.Board(ITALIAN)
    found = depths.search(one, board, DEPTH)
    assert depths.search(one, board, DEPTH, again=True) == found and one.searches == 2
    with sqlite3.connect(depths.file()) as con:
        assert con.execute("SELECT count(*) FROM depths").fetchone() == (1,)
    con.close()


def test_all_players_share_the_file_and_nobody_publishes_it(one, friend):
    from chess_coach import config

    with config.playing_as(friend):
        depths.search(one, chess.Board(), DEPTH)
        assert depths.file() not in [file.path() for file in published._files("friend")]
    depths.search(one, chess.Board(), DEPTH)
    assert one.searches == 1 and not (friend.data / depths.file().name).exists()
    assert depths.file() not in [file.path() for file in published._files(published.SHARED)]


def test_without_the_full_size_stockfish_it_says_which_one_is_missing(monkeypatch):
    monkeypatch.setattr(stockfish, "FULL_JS", Path("nowhere") / stockfish.FULL_JS.name)
    engine = stockfish.Engine(full=True)
    with pytest.raises(stockfish.EngineFailedError, match=r"full-size Stockfish \(stockfish-19-single\) was not found"):
        engine.every_depth(chess.Board(), DEPTH)
    assert stockfish.command()  # the small one is there and goes on as before

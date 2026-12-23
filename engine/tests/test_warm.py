"""What everyone asks for is searched beforehand, once."""

import chess
import pytest

from chess_coach import cache, openings, stockfish, warm
from chess_coach.coach import engine


@pytest.fixture
def few(data_dir, monkeypatch):
    """Two positions and quick questions, with the real searches counted."""
    cache.use()
    asked = []
    search = stockfish.Engine._search

    def counted(self, *args):
        asked.append(args)
        return search(self, *args)

    monkeypatch.setattr(stockfish.Engine, "_search", counted)
    monkeypatch.setattr(warm, "QUESTIONS", ((12, 3), (12, None)))
    start = chess.Board()
    after = chess.Board()
    after.push_san("e4")
    monkeypatch.setattr(warm, "positions", lambda: [start, after])
    return asked


def test_a_second_run_searches_nothing_and_the_coach_does_not_wait(few):
    warm.run(minutes=5)
    assert len(few) == 4
    warm.run(minutes=5)
    assert len(few) == 4
    assert engine.analyse(chess.Board(), chess.engine.Limit(depth=12, time=8), multipv=3)[0]["pv"]
    assert len(few) == 4


def test_it_stops_when_its_time_is_up_and_says_so(few, capsys):
    warm.run(minutes=0)
    assert few == []
    assert "0 of 2 positions are ready" in capsys.readouterr().out


def test_the_main_openings_come_first_and_then_the_notes(monkeypatch):
    e4, e5, nf3 = "e2e4", "e7e5", "g1f3"
    named = [openings.Opening("C20", "King's Pawn Game", (e4, e5), ("e4", "e5"))] * warm.COMMON
    rare = openings.Opening("C40", "King's Knight Opening", (e4, e5, nf3), ("e4", "e5", "Nf3"))
    monkeypatch.setattr(openings, "book", lambda: openings.Book([*named, rare]))
    found = warm.positions()
    fens = [board.fen().split()[0] for board in found]
    assert fens[0] == chess.STARTING_BOARD_FEN
    assert fens[1].endswith("/4P3/8/PPPP1PPP/RNBQKBNR") and "4p3" in fens[2]
    assert len(found) > 1000  # the notes, which bring most openings with them
    assert len({f"{board.epd()} {board.halfmove_clock}" for board in found}) == len(found)
    assert not any(board.is_game_over() for board in found)

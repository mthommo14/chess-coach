"""The one Stockfish process the coach's tools share while the API runs, used by one search at a time."""

import threading

import chess
import chess.engine

from chess_coach import stockfish

DEADLINE = 60.0  # someone is waiting

_engine = stockfish.Engine(DEADLINE)
_lock = threading.Lock()


def analyse(board: chess.Board, limit: chess.engine.Limit, **kwargs):
    """`SimpleEngine.analyse` on the shared engine, started on first use. Blocking: call it from a worker thread."""
    with _lock:
        return _engine.analyse(board, limit, **kwargs)


def play(board: chess.Board, limit: chess.engine.Limit, options: dict) -> chess.Move:
    """The move Stockfish plays with these options, such as a lower Skill Level. python-chess restores the options
    before the next search, so analysis stays at full strength."""
    with _lock:
        move = _engine.play(board, limit, options=options).move
    assert move is not None
    return move


def close() -> None:
    """End the process. The next search starts another."""
    global _engine
    with _lock:
        _engine.quit()
        _engine = stockfish.Engine(DEADLINE)

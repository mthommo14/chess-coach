"""The one Stockfish process the coach's tools share while the API runs, used by one search at a time."""

import threading

import chess
import chess.engine

from chess_coach import stockfish

_engine: chess.engine.SimpleEngine | None = None
_lock = threading.Lock()


def analyse(board: chess.Board, limit: chess.engine.Limit, **kwargs):
    """`SimpleEngine.analyse` on the shared engine, started on first use. Blocking: call it from a worker thread."""
    global _engine
    with _lock:
        if _engine is None:
            _engine = stockfish.open_engine()
        return _engine.analyse(board, limit, **kwargs)


def close() -> None:
    global _engine
    with _lock:
        if _engine is not None:
            try:
                _engine.quit()
            finally:
                _engine = None

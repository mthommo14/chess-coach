"""The few Stockfish processes that everyone using the app shares. Whoever finds them all busy waits for the next one.

Each search has a core to itself and each process takes about 200 MB, so more of them at once would make every answer
later and not sooner. A process starts when it is first needed: one person alone uses one.
"""

import contextlib
import os
import queue
from collections.abc import Iterator

import chess
import chess.engine

from chess_coach import cache, stockfish

PROCESSES = max(1, min(3, (os.cpu_count() or 2) // 2))
SILENCE = 60.0  # someone is waiting
WAIT = 60.0  # seconds in the queue before a player is told that it is busy


class _Shared:
    def __init__(self) -> None:
        self.engines = [stockfish.Engine(SILENCE) for _ in range(PROCESSES)]
        # The last one used is the next one taken: it is running, and remembers the position it was just asked about.
        self._free: queue.LifoQueue[stockfish.Engine] = queue.LifoQueue()
        for one in reversed(self.engines):
            self._free.put(one)

    @contextlib.contextmanager
    def one(self) -> Iterator[stockfish.Engine]:
        try:
            engine = self._free.get(timeout=WAIT)
        except queue.Empty:
            raise stockfish.EngineFailedError("Stockfish is busy with other questions.") from None
        try:
            yield engine
        finally:
            self._free.put(engine)


_shared = _Shared()


def analyse(board: chess.Board, limit: chess.engine.Limit, multipv: int | None = None, **kwargs):
    """`stockfish.Engine.analyse` on a shared process. Blocking: call it from a worker thread."""
    asked = cache.question(stockfish.ENGINE_NAME, board, limit, multipv, **kwargs)
    if asked and (known := cache.find(asked)):  # nobody has to wait for a process to hear what is known
        return known if multipv is not None else known[0]
    with _shared.one() as engine:
        return engine.analyse(board, limit, multipv, **kwargs)


def play(board: chess.Board, limit: chess.engine.Limit, options: dict) -> chess.Move:
    """The move Stockfish plays with these options, such as a lower Skill Level. python-chess restores the options
    before the next search, so analysis stays at full strength."""
    with _shared.one() as engine:
        move = engine.play(board, limit, options=options).move
    assert move is not None
    return move


def close() -> None:
    """End the processes, and any search in them. The next search starts another."""
    global _shared
    ended, _shared = _shared, _Shared()
    for engine in ended.engines:
        engine.quit()

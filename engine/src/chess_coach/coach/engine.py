"""The few Stockfish processes that everyone using the app shares. Whoever finds them all busy waits for the next one.

Each search has a core to itself and each process takes about 200 MB, so more of them at once would make every answer
later and not sooner. A process starts when it is first needed: one person alone uses one.

On the hosted copy the time they may take in a day has ceilings (`ceilings.py`), because the site stops for everyone
when the processor time of its plan is gone. What was found before costs nothing, and is given also when they are
reached.
"""

import contextlib
import logging
import os
import queue
import time
from collections.abc import Iterator

import chess
import chess.engine

from chess_coach import cache, ceilings, state, stockfish, words
from chess_coach.config import hosted

log = logging.getLogger("chess_coach.engine")

PROCESSES = max(1, min(3, (os.cpu_count() or 2) // 2))
SILENCE = 60.0  # someone is waiting
WAIT = 60.0  # seconds in the queue before a player is told that it is busy


class RestingError(stockfish.EngineFailedError):
    """Stockfish has searched as long as it may today. The words say for whom, and until when."""

    def __init__(self, whose: str) -> None:
        self.until = ceilings.midnight()
        super().__init__(
            f"Stockfish on this site has thought as long as it can today for {whose}.",
            f"It is back {words.moment(self.until, state.clock())}. Reviews, puzzles and games still work.",
        )


@contextlib.contextmanager
def _counted() -> Iterator[None]:
    """A search of the hosted copy: not begun when a ceiling is reached, and counted by the clock, which is what its one
    processor was busy for. Those that are under way when a ceiling is reached go on to their end."""
    if not hosted():
        yield
        return
    account = state.spender()
    own, accounts, everyone = state.engine_use(account)
    if account and own >= ceilings.ONE_DAY_SECONDS:
        raise RestingError("you")
    if everyone >= ceilings.SITE_DAY_SECONDS or (account and accounts >= ceilings.ALL_DAY_SECONDS):
        raise RestingError("everyone here together")
    began = time.monotonic()
    try:
        yield
    finally:
        try:
            state.note_engine(account, time.monotonic() - began)
        except Exception as err:  # what was found is not lost for that
            log.warning("a search could not be counted: %s", type(err).__name__)


class _Shared:
    def __init__(self) -> None:
        self.engines = [stockfish.Engine(SILENCE) for _ in range(PROCESSES)]
        # The last one used is the next one taken: it is running, and the others may never have to start.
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
            with _counted():
                yield engine
        finally:
            self._free.put(engine)


_shared = _Shared()


def analyse(board: chess.Board, limit: chess.engine.Limit, multipv: int | None = None, **kwargs):
    """`stockfish.Engine.analyse` on a shared process. Blocking: call it from a worker thread."""
    asked = cache.question(stockfish.SEARCHED_BY, board, limit, multipv, **kwargs)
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

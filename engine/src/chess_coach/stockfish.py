"""The Stockfish engine every chess fact comes from: npm stockfish@19.0.1, the lite single-threaded build, run by Node.

This is the build Chess.com runs in the browser. Install it with `npm ci` in engine/.
"""

import concurrent.futures
import contextlib
import logging
import math
import shutil
import threading
import uuid
from collections.abc import Callable

import chess
import chess.engine

from chess_coach.config import ENGINE_ROOT, shared_dir

log = logging.getLogger("chess_coach.stockfish")

ENGINE_JS = ENGINE_ROOT / "node_modules" / "stockfish" / "bin" / "stockfish-19-lite-single.js"
ENGINE_NAME = "stockfish@19.0.1 lite-single"
MATE_CP = 10_000  # mate scores are stored as +/-10000 centipawns
HASH_MB = 128
DEADLINE = 300.0  # seconds for one search in the pipeline, where most take one and none is known to take a minute
GRACE = 10.0  # seconds for everything that is not a search, such as starting
# What a hosted copy brings along, because its computer has no Node: put there by scripts/deploy.sh and hosting/trim.py.
BROUGHT_ALONG = ENGINE_ROOT.parent / "stockfish"


def win_pct(cp: int) -> float:
    """White's win chance (0-100) from centipawns, Lichess's published logistic."""
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * cp)) - 1)


def command() -> list[str]:
    if BROUGHT_ALONG.exists():
        return [_unpacked_node(), str(BROUGHT_ALONG / ENGINE_JS.name)]
    node = shutil.which("node")
    if not node or not ENGINE_JS.exists():
        raise SystemExit("Stockfish not found: run `npm ci` in engine/ (needs Node.js).")
    return [node, str(ENGINE_JS)]


def _unpacked_node() -> str:
    """Node, which is compressed until the first time it is needed."""
    node = shared_dir() / "node"
    if not node.exists():
        from compression import zstd  # new in Python 3.14, which the hosted copy runs on

        node.parent.mkdir(parents=True, exist_ok=True)
        part = node.with_name(f"node-{uuid.uuid4().hex}")
        with zstd.open(BROUGHT_ALONG / "node.zst") as packed, part.open("wb") as program:
            shutil.copyfileobj(packed, program, 1 << 20)
        part.chmod(0o755)
        part.replace(node)  # whole or not there at all, for another request that starts at the same moment
    return str(node)


class EngineFailedError(RuntimeError):
    """Stockfish hung or died, and so did the one that replaced it."""

    def __init__(self) -> None:
        super().__init__("Stockfish did not answer, and nor did a new one. Try again in a minute.")


# A process that ends can also cancel the search that waits for it.
_BROKEN = (chess.engine.EngineError, concurrent.futures.CancelledError, TimeoutError)


class Engine:
    """One Stockfish process with one search thread, started on first use, for one search at a time.

    A search that takes longer than `deadline`, or whose process dies, is done again on a new process, once. It is
    not cut short instead, because the results are kept under the depth that was asked for. A search with a time in
    its limit has that long, and `GRACE` more to answer.
    """

    def __init__(self, deadline: float = DEADLINE):
        self._deadline = deadline
        self._process: chess.engine.SimpleEngine | None = None
        self._over = False

    def analyse(self, board: chess.Board, limit: chess.engine.Limit, **kwargs):
        return self._search(lambda process: process.analyse(board, limit, **kwargs))

    def play(self, board: chess.Board, limit: chess.engine.Limit, **kwargs) -> chess.engine.PlayResult:
        return self._search(lambda process: process.play(board, limit, **kwargs))

    def _search(self, work: Callable):
        for _ in range(2):
            if self._over:
                break
            watch = None
            try:
                process = self._process = self._process or _start()
                if self._over:  # by now
                    break
                watch = threading.Timer(self._deadline, process.close)  # which kills it, and that ends the wait
                watch.start()
                return work(process)
            except _BROKEN as err:
                log.warning("Stockfish stopped in the middle of a search: %s: %s", type(err).__name__, err)
                self._kill()
            except BaseException:  # not its fault, but it may still be busy with that search
                self._kill()
                raise
            finally:
                if watch is not None:
                    watch.cancel()
        self._kill()
        raise EngineFailedError

    def _kill(self) -> None:
        process, self._process = self._process, None
        if process is not None:
            process.close()

    def quit(self) -> None:
        """End the process, also when another thread waits for it. No search starts another after this."""
        self._over = True
        if process := self._process:
            with contextlib.suppress(*_BROKEN):
                process.quit()
        self._kill()


def _start() -> chess.engine.SimpleEngine:
    process = chess.engine.SimpleEngine.popen_uci(command(), timeout=GRACE)
    try:
        process.configure({"Hash": HASH_MB})
    except BaseException:
        process.close()
        raise
    return process


def score_cp(score: chess.engine.PovScore, pov: chess.Color) -> int:
    """Centipawns from `pov`'s point of view, mates as +/-MATE_CP minus the distance."""
    return score.pov(pov).score(mate_score=MATE_CP)

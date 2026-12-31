"""The Stockfish engine every chess fact comes from: npm stockfish@19.0.1, the lite single-threaded build, run by Node.

This is the build Chess.com runs in the browser. Install it with `npm ci` in engine/.

The same package has a full-size build, 99 MB where this one is 2. It sees more and takes longer. Only the labels of
moves ask it (`move_labels`), and only on the computer that analyses games.
"""

import asyncio
import concurrent.futures
import contextlib
import logging
import math
import queue
import shutil
import threading
import time
import uuid
from collections.abc import Callable, Iterable, Iterator
from typing import Protocol, TypedDict

import chess
import chess.engine

from chess_coach import cache, fullspeed
from chess_coach.config import ENGINE_ROOT, shared_dir

log = logging.getLogger("chess_coach.stockfish")

ENGINE_JS = ENGINE_ROOT / "node_modules" / "stockfish" / "bin" / "stockfish-19-lite-single.js"
ENGINE_NAME = "stockfish@19.0.1 lite-single"
FULL_JS = ENGINE_JS.with_name("stockfish-19-single.js")
FULL_NAME = "stockfish@19.0.1 single"
MATE_CP = 10_000  # mate scores are stored as +/-10000 centipawns, less the moves until it
MATE_FROM = MATE_CP - 1000  # no other score comes near this
HASH_MB = 128
# What decides an answer: the program, the size of its memory, and that a search starts with nothing in it. An answer is
# kept under this name, so one that was found in another way is never given for it.
SEARCHED_BY = f"{ENGINE_NAME}, {HASH_MB} MB, cleared"
FULL_SEARCHED_BY = f"{FULL_NAME}, {HASH_MB} MB, cleared"
LINE_MOVES = 8  # moves of a line that are told for each depth
# Seconds without a word from Stockfish after which it is taken to hang. It says something each time it is done with a
# line of a depth. On a laptop at a twentieth of its speed, a sound search of ten minutes was silent for two of them.
SILENCE = 300.0
GRACE = 30.0  # seconds for everything that is not a search, such as starting
# What a hosted copy brings along, because its computer has no Node: put there by scripts/deploy.sh and hosting/trim.py.
BROUGHT_ALONG = ENGINE_ROOT.parent / "stockfish"


def win_pct(cp: int) -> float:
    """White's win chance (0-100) from centipawns, Lichess's published logistic."""
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * cp)) - 1)


def chance(cp: int) -> int:
    """The same as a person is told it, in whole percent. The other side has what is left of 100, and only a mate is 100
    or 0. The app has the same (`chanceOf` in format.ts)."""
    if abs(cp) >= MATE_FROM:
        return 100 if cp > 0 else 0
    return min(99, max(1, round(win_pct(cp))))


def whole(win: float) -> int:
    """`chance` of a win chance that is stored already, as 0 to 100 with a decimal or two."""
    return round(win) if win < 0.005 or win > 99.995 else min(99, max(1, round(win)))


def told_from(board: chess.Board, cp: int) -> int:
    """A score as people are told it: a game begins at 50 and 50, whatever the first move is worth."""
    return 0 if board.fen() == chess.STARTING_FEN else cp


def command(full: bool = False) -> list[str]:
    """What starts Stockfish. A hosted copy brings only the small build along."""
    if BROUGHT_ALONG.exists() and not full:
        return [_unpacked_node(), str(BROUGHT_ALONG / ENGINE_JS.name)]
    node = shutil.which("node")
    if not node or not ENGINE_JS.exists():
        raise EngineFailedError(
            "Stockfish was not found on this computer.", "Run `npm ci` in engine/. It needs Node.js."
        )
    if full and not (FULL_JS.exists() and FULL_JS.with_suffix(".wasm").exists()):
        raise EngineFailedError(
            f"The full-size Stockfish ({FULL_JS.stem}) was not found on this computer, only the small one.",
            "Both are in the same package: run `npm ci` in engine/ again.",
        )
    return [node, str(FULL_JS if full else ENGINE_JS)]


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
    """Stockfish gave no answer, and nor did the one that replaced it. The words are for the player: why, and what to
    do about it."""

    def __init__(
        self, why: str = "Stockfish did not answer, and nor did a new one.", then: str = "Try again in a minute."
    ) -> None:
        super().__init__(f"{why} {then}")


GIVE_UP = 5  # failures one after the other: then it is Stockfish, and not the positions


def finished[T](searches: Iterable[concurrent.futures.Future[T]]) -> Iterator[T]:
    """What the searches of a long run found, as they finish. One that Stockfish failed on is left out, so the run
    keeps the hours of work it has done, and the next run finds it still to do. If all of them failed, it raises."""
    failed, any_found = 0, False
    for search in concurrent.futures.as_completed(searches):
        try:
            found = search.result()
        except EngineFailedError as err:
            failed, last = failed + 1, err
            if failed == GIVE_UP:
                raise
            log.warning("One search is left for the next run: %s", err)
            continue
        failed, any_found = 0, True
        yield found
    if failed and not any_found:
        raise last


class Quits(Protocol):
    def quit(self) -> None: ...


@contextlib.contextmanager
def side_by_side[E: Quits](
    count: int, make: Callable[[], E] | None = None
) -> Iterator[Callable[[Callable[[E], object]], concurrent.futures.Future]]:
    """So many Stockfish processes, and a way to ask them: a question goes to the first that is free, in the order the
    questions came. `make` makes something else to ask, such as two processes in one."""
    engines: queue.Queue[E] = queue.Queue()
    started = [(make or Engine)() for _ in range(count)]
    for engine in started:
        engines.put(engine)

    def work(question):
        engine = engines.get()
        try:
            return question(engine)
        finally:
            engines.put(engine)

    pool = concurrent.futures.ThreadPoolExecutor(count)
    try:
        yield lambda question: pool.submit(work, question)
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
        for engine in started:
            with contextlib.suppress(Exception):
                engine.quit()


TOO_SLOW = "Stockfish was too slow to answer, twice. This computer may be busy with something else."

# A process that ends can also cancel the search that waits for it.
_BROKEN = (chess.engine.EngineError, concurrent.futures.CancelledError, TimeoutError)


class Line(TypedDict):
    """A line of one depth, for the side to move: its score in centipawns, or a mate in so many moves (below 0: against
    that side). The other of the two is None."""

    cp: int | None
    mate: int | None
    pv: list[str]


Depths = dict[int, list[Line]]  # depth: its lines, the best one first


class Engine:
    """One Stockfish process with one search thread, started on first use, for one search at a time. It is the small
    build unless it is asked to be `full`.

    What `analyse` has found before comes from `cache`, when the application has turned that on.

    The memory of the process is cleared before every search (`ucinewgame`). So a search to a depth finds the same
    whatever was asked before, on any computer and with any number of processes. One that its time limit cuts short
    does not: that depends on how fast the computer is.

    How long a search takes says nothing about whether it still works, because that depends on the position and on what
    else the computer does. So a process is given up when it has said nothing for `silence` seconds, or has died. The
    search is then done again on a new one, once. It is not cut short instead, because the results are kept under the
    depth that was asked for. A search with a time in its limit has that long, and `GRACE` more to answer.
    """

    def __init__(self, silence: float = SILENCE, full: bool = False):
        self._silence, self._full = silence, full
        self.searched_by = FULL_SEARCHED_BY if full else SEARCHED_BY
        self._process: chess.engine.SimpleEngine | None = None
        self._over = False

    def analyse(self, board: chess.Board, limit: chess.engine.Limit, multipv: int | None = None, **kwargs):
        """As `SimpleEngine.analyse`: a list with an entry for each line when `multipv` is given, else one entry."""
        asked = cache.question(self.searched_by, board, limit, multipv, **kwargs)
        infos = cache.find(asked) if asked else None
        if infos is None:

            def work(process: chess.engine.SimpleEngine, heard: Callable[[], None]) -> list[chess.engine.InfoDict]:
                with process.analysis(board, limit, multipv=multipv, game=object(), **kwargs) as search:
                    for _ in search:
                        heard()
                    return search.multipv

            infos = self._search(work, limit)
            if asked:
                cache.keep(asked, limit, infos)
        return infos if multipv is not None else infos[0]

    def every_depth(self, board: chess.Board, depth: int, lines: int = 1) -> Depths:
        """What the search says at each depth from 1 to `depth`, where `analyse` tells only the last one. A line has its
        first `LINE_MOVES` moves.

        The position is searched by itself, without the moves that led to it, so it is found the same in every game.
        `depths` keeps what this finds."""
        alone, limit = chess.Board(board.fen()), chess.engine.Limit(depth=depth)

        def work(process: chess.engine.SimpleEngine, heard: Callable[[], None]) -> Depths:
            found: dict[tuple[int, int], Line] = {}
            with process.analysis(alone, limit, multipv=lines, game=object()) as search:
                for info in search:
                    heard()
                    if info.get("pv") and "score" in info and not (info.get("lowerbound") or info.get("upperbound")):
                        score = info["score"].relative
                        moves = [move.uci() for move in info["pv"][:LINE_MOVES]]
                        found[info["depth"], info.get("multipv", 1)] = Line(
                            cp=score.score(), mate=score.mate(), pv=moves
                        )
            out: Depths = {}
            for at, line in sorted(found):
                out.setdefault(at, []).append(found[at, line])
            return out

        return self._search(work, limit)

    def play(self, board: chess.Board, limit: chess.engine.Limit, **kwargs) -> chess.engine.PlayResult:
        return self._search(lambda process, _: process.play(board, limit, **kwargs), limit)

    def _search(self, work: Callable, limit: chess.engine.Limit):
        silence = self._silence if limit.time is None else min(self._silence, limit.time + GRACE)
        slow = False
        for _ in range(2):
            if self._over:
                break
            watch = None
            try:
                process = self._process = self._process or _start(self._full)
                if self._over:  # by now
                    break
                with _Watch(process, silence) as watch:
                    return work(process, watch.heard)
            except _BROKEN as err:
                self._kill()
                if self._over:  # it was told to stop, so nothing went wrong
                    break
                slow = watch is not None and watch.gave_up
                if slow:
                    log.warning("Stockfish said nothing for %.0f seconds and was stopped (%s).", silence, limit)
                else:
                    log.warning("Stockfish ended by itself (%s): %s: %s", limit, type(err).__name__, err)
            except BaseException:  # not its fault, but it may still be busy with that search
                self._kill()
                raise
        self._kill()
        raise EngineFailedError(TOO_SLOW) if slow else EngineFailedError()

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


class _Watch:
    """Closes a process that has not been `heard` for `silence` seconds, which ends the wait for it."""

    def __init__(self, process: chess.engine.SimpleEngine, silence: float):
        self._process, self._silence = process, silence
        self._done = threading.Event()
        self._last = time.monotonic()
        self.gave_up = False

    def heard(self) -> None:
        self._last = time.monotonic()

    def _look(self) -> None:
        while (left := self._last + self._silence - time.monotonic()) > 0:
            if self._done.wait(left):
                return
        self.gave_up = True
        self._process.close()

    def __enter__(self) -> "_Watch":
        threading.Thread(target=self._look, name="watching Stockfish", daemon=True).start()
        return self

    def __exit__(self, *_: object) -> None:
        self._done.set()


class _FromTheStart(chess.engine.UciProtocol):
    """Asks for full speed before the first word, or the start alone can take longer than `GRACE`."""

    def connection_made(self, transport: asyncio.SubprocessTransport) -> None:
        fullspeed.ask(transport.get_pid())
        super().connection_made(transport)


def _start(full: bool) -> chess.engine.SimpleEngine:
    process = chess.engine.SimpleEngine.popen(_FromTheStart, command(full), timeout=GRACE)
    try:
        process.configure({"Hash": HASH_MB})
    except BaseException:
        process.close()
        raise
    return process


def score_cp(score: chess.engine.PovScore, pov: chess.Color) -> int:
    """Centipawns from `pov`'s point of view, mates as +/-MATE_CP minus the distance."""
    return score.pov(pov).score(mate_score=MATE_CP)

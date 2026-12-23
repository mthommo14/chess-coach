"""`chess-coach warm`: ask Stockfish beforehand what everyone asks for, so that the first player does not wait for it.

These are the positions most named openings go through, and every position in the coach's notes, which are what lessons
are taught from. Each gets the questions that the coach's tools ask. The answers land in the kept searches (`cache`),
and what is there already is not searched again, so a run that was stopped carries on where it was.
"""

import logging
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import chess
import chess.engine

from chess_coach import cache, knowledge, openings, puzzles, stockfish
from chess_coach.coach import board as practice
from chess_coach.coach import engine

log = logging.getLogger("chess_coach.warm")

COMMON = 10  # an opening position that this many named lines go through is one that people reach

# (depth, lines): a verdict with three lines, a move explained or a lesson drafted, a position shown, and
# a line shown.
QUESTIONS = (
    (puzzles.REFINE_DEPTH, 3),
    (puzzles.REFINE_DEPTH, None),
    (practice.SHOW_DEPTH, None),
    (practice.LINE_DEPTH, None),
)


def positions() -> list[chess.Board]:
    """What to ask about, the most wanted first."""
    out: dict[str, chess.Board] = {}

    def add(board: chess.Board) -> None:
        if not board.is_game_over():
            out.setdefault(f"{board.epd()} {board.halfmove_clock}", board)

    through = Counter(o.uci[:n] for o in openings.book().openings for n in range(len(o.uci) + 1))
    for moves, lines in through.most_common():
        if lines < COMMON:
            break
        board = chess.Board()
        for uci in moves:
            board.push_uci(uci)
        add(board)
    notes = knowledge.notes()
    for name in sorted(notes, key=lambda name: not name.startswith("openings/")):
        for shown in notes[name].boards:
            for board in shown.positions:
                add(board)
    return list(out.values())


def _ask(board: chess.Board, until: float) -> int | None:
    """How many of the questions had to be searched, or None when the time was up."""
    if time.monotonic() > until:
        return None
    searched = 0
    for depth, lines in QUESTIONS:
        limit = chess.engine.Limit(depth=depth)
        asked = cache.question(stockfish.ENGINE_NAME, board, limit, lines)
        if asked and cache.find(asked):
            continue
        engine.analyse(board, limit, lines, game=object())  # from an empty memory, so that it can be repeated
        searched += 1
    return searched


def run(minutes: float) -> None:
    wanted = positions()
    began = time.monotonic()
    until = began + minutes * 60
    log.info("%d positions, %d at a time, for at most %g minutes.", len(wanted), engine.PROCESSES, minutes)
    done = searched = 0
    try:
        with ThreadPoolExecutor(engine.PROCESSES) as pool:
            for found in stockfish.finished([pool.submit(_ask, board, until) for board in wanted]):
                if found is None:
                    continue
                done += 1
                searched += found
                if done % 100 == 0:
                    log.info(
                        "%d of %d positions, %d searches, %.0f s", done, len(wanted), searched, time.monotonic() - began
                    )
    finally:
        engine.close()
    log.info("%d of %d positions are ready, after %d searches in %.0f s.%s", done, len(wanted), searched,
             time.monotonic() - began, "" if done == len(wanted) else " Run it again to carry on.")  # fmt: skip

"""`chess-coach warm`: ask Stockfish beforehand what everyone asks for, so that the first player does not wait for it.

These are the positions most named openings go through, and every position in the coach's notes, which are what lessons
are taught from. Each gets the questions that the coach's tools ask. The answers land in the kept searches (`cache`),
and what is there already is not searched again, so a run that was stopped carries on where it was.
"""

import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import chess
import chess.engine

from chess_coach import cache, knowledge, openings, puzzles, stockfish
from chess_coach.coach import board as practice
from chess_coach.coach import engine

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
    print(f"{len(wanted)} positions, {engine.PROCESSES} at a time, for at most {minutes:g} minutes", flush=True)
    done = searched = 0
    try:
        with ThreadPoolExecutor(engine.PROCESSES) as pool:
            for found in stockfish.finished([pool.submit(_ask, board, until) for board in wanted]):
                if found is None:
                    continue
                done += 1
                searched += found
                if done % 100 == 0:
                    print(f"  {done} positions, {searched} searches, {time.monotonic() - began:.0f} s", flush=True)
    finally:
        engine.close()
    print(f"{done} of {len(wanted)} positions are ready, after {searched} searches")
    if done < len(wanted):
        print("Run it again to carry on.")

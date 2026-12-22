"""Adapter for the vendored Lichess puzzle tagger (third_party/lichess-puzzler-tagger, AGPL-3.0, unmodified).

The tagger's modules import each other by bare name (`model`, `util`, `cook`), so they are loaded with the vendored
folder briefly on sys.path and then removed from sys.modules again, so they cannot clash with anything else.
"""

import contextlib
import functools
import importlib
import logging
import sys
from types import ModuleType

import chess
import chess.pgn

from chess_coach.config import ENGINE_ROOT

TAGGER_DIR = ENGINE_ROOT.parent / "third_party" / "lichess-puzzler-tagger"
_MODULES = ("model", "util", "cook")
MATE_CP = 999_999_999  # what the Lichess generator passes as `cp` for mate puzzles
LENGTH_TAGS = frozenset({"oneMove", "short", "long", "veryLong"})


@functools.cache
def _load() -> tuple[ModuleType, ModuleType]:
    saved = {name: sys.modules.pop(name) for name in _MODULES if name in sys.modules}
    root = logging.getLogger()
    handlers, level = list(root.handlers), root.level
    sys.path.insert(0, str(TAGGER_DIR))
    try:
        cook = importlib.import_module("cook")
        model = sys.modules["model"]
    finally:
        sys.path.remove(str(TAGGER_DIR))
        for name in _MODULES:
            sys.modules.pop(name, None)
        sys.modules.update(saved)
        # cook.py calls logging.basicConfig() at import time; undo it so the host's logging is unchanged.
        root.handlers[:] = handlers
        root.setLevel(level)
    logging.getLogger("cook").setLevel(logging.WARNING)
    return cook, model


def tag(fen: str, moves: list[str], cp: int) -> list[str]:
    """Lichess themes for a puzzle in the Lichess convention.

    `fen` is the position before the lead-in, `moves` are UCI moves: the lead-in (the move that sets up the puzzle)
    followed by the solution, which starts and ends with a solver move, so `moves` has even length.
    `cp` is the solver's engine score in centipawns (MATE_CP for a forced mate); it only decides between the
    `equality`, `advantage` and `crushing` tags when the line does not end in mate.
    """
    if len(moves) < 2 or len(moves) % 2:
        raise ValueError("moves must have even length: the lead-in plus an odd-length solution")
    cook, model = _load()
    board = chess.Board(fen)
    node: chess.pgn.GameNode = chess.pgn.Game.from_board(board)
    for uci in moves:
        move = chess.Move.from_uci(uci)
        if move not in node.board().legal_moves:
            raise ValueError(f"illegal move {uci} in {node.board().fen()}")
        node = node.add_main_variation(move)
    puzzle = model.Puzzle("adapter", node.game(), cp)
    return list(cook.cook(puzzle))


def tag_line(fen: str, lead_in: str, line: list[str], cp: int, drop_length_tags: bool = False) -> list[str]:
    """Themes for `line` played after `lead_in`, trimmed to end on a solver move; [] when there is nothing to tag.

    Tagger failures on unusual lines are swallowed (returning []) so one odd position cannot stop a pipeline run.
    """
    if len(line) % 2 == 0:
        line = line[:-1]
    if not line:
        return []
    with contextlib.suppress(Exception):
        tags = tag(fen, [lead_in, *line], cp)
        return [t for t in tags if t not in LENGTH_TAGS] if drop_length_tags else tags
    return []

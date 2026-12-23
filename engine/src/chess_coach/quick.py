"""A fast first look at a game: a shallow scan of every position, then depth 18 only where it can matter.

A full depth-18 analysis takes minutes per game on a small machine. The scan takes seconds, and `triage` picks the
moves whose loss it cannot be trusted on, which are then searched at the game-analysis depth. The result has the same
rows as `analyse`, with the depth each move was seen at, but it is never written to moves.parquet: the stored history
stays at one depth, so weeks can be compared.
"""

from collections.abc import Callable

import chess
import chess.engine

from chess_coach import analyse, stockfish, triage

SCAN_DEPTH = 10
DEEP_DEPTH = 18


def analyse_game(engine: stockfish.Engine, game: dict, deep: bool = True) -> list[dict]:
    """Move rows for one game. With `deep` False only the scan runs."""
    return look(game, lambda b, depth: analyse.evaluate(engine, b, depth, game["game_id"]),
                triage.flagged if deep else lambda rows: [])  # fmt: skip


def look(
    game: dict, evaluate: Callable[[chess.Board, int], tuple], worth: Callable[[list[dict]], list[int]]
) -> list[dict]:
    """The same with any `evaluate(board, depth)`; `worth` picks from the scan's rows the moves to search again."""
    nodes, positions = analyse.read_positions(game)
    evals = [evaluate(b, SCAN_DEPTH) for b in positions]
    depths = [SCAN_DEPTH] * len(positions)
    rows = analyse.move_rows(game, nodes, positions, evals, depths)
    again = positions_of(worth(rows))
    if not again:
        return rows
    for i in again:
        evals[i] = evaluate(positions[i], DEEP_DEPTH)
        depths[i] = DEEP_DEPTH
    return analyse.move_rows(game, nodes, positions, evals, depths)


def positions_of(moves: list[int]) -> list[int]:
    """Both sides of every move: the position before it and the one after."""
    return sorted({i + side for i in moves for side in (0, 1)})

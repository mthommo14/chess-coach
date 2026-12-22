"""A fast first look at a game: a shallow scan of every position, then depth 18 only where it can matter.

A full depth-18 analysis takes minutes per game on a small machine. The scan takes seconds, and `triage` picks the
moves whose loss it cannot be trusted on, which are then searched at the game-analysis depth. The result has the same
rows as `analyse`, with the depth each move was seen at, but it is never written to moves.parquet: the stored history
stays at one depth, so weeks can be compared.
"""

import chess.engine

from chess_coach import analyse, triage

SCAN_DEPTH = 10
DEEP_DEPTH = 18


def analyse_game(engine: chess.engine.SimpleEngine, game: dict, deep: bool = True) -> list[dict]:
    """Move rows for one game. With `deep` False only the scan runs."""
    nodes, positions = analyse.read_positions(game)
    evals = [analyse.evaluate(engine, b, SCAN_DEPTH, game["game_id"]) for b in positions]
    depths = [SCAN_DEPTH] * len(positions)
    rows = analyse.move_rows(game, nodes, positions, evals, depths)
    if not deep:
        return rows
    for i in positions_to_search(rows):
        evals[i] = analyse.evaluate(engine, positions[i], DEEP_DEPTH, game["game_id"])
        depths[i] = DEEP_DEPTH
    return analyse.move_rows(game, nodes, positions, evals, depths)


def positions_to_search(rows: list[dict]) -> list[int]:
    """Both sides of every move the triage flags: the position before it and the one after."""
    return sorted({i + side for i in triage.flagged(rows) for side in (0, 1)})

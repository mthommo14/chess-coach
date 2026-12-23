"""Which moves are searched again, because a search was not deep enough to trust its number for them.

`flagged` is for a fast scan, whose doubtful moves are searched again at full depth.

The rule is a plain threshold on the loss the depth-10 scan sees. `experiments/triage.py` measured it on 300 open
Lichess games (18,964 moves, 12.0% of them mistakes or blunders by a deep evaluation), each scored by models that
had not seen the game:

    moves searched again to catch 95% of the mistakes (95% interval over games)
    this threshold          24.1% (21.4%-27.4%)
    logistic regression     23.2% (21.3%-26.3%)
    boosted trees           22.5% (20.5%-25.8%)

Seventeen features and a trained model save one or two moves in a hundred, inside the noise, so there is no model to
ship. At 0.04 the rule caught 95.8% of the mistakes and searched 26.7% of the moves again. The full analysis that
follows a quick look searches everything, so what the rule misses is found then.

`endings` is for full depth itself. With few pieces left, what a move does can lie further off than depth 18 sees, and
the drop in the score comes a move or two after the move that threw the game away. So the moves with a mark there are
searched deeper, with the move before it by the same side, and that goes on for as long as a mark moves to another move.
`depth_of` is the same for one position that somebody waits for.
"""

import chess

from chess_coach import exchange

SCAN_LOSS = 0.04
FEW_PIECES = 16  # points of both sides together, without pawns: a rook and a bishop each
ENDING_DEPTH = 22
PAWNS_DEPTH = 26  # with only pawns: a race is longer than that depth now and then, and most searches there are short
MARKED = ("Inaccuracy", "Mistake", "Blunder")


def flagged(rows: list[dict]) -> list[int]:
    """Indexes of the rows worth a deep look."""
    return [i for i, r in enumerate(rows) if r["loss"] >= SCAN_LOSS]


def endings(rows: list[dict], deep: set[int]) -> list[int]:
    """Indexes of the positions to search as deep as an ending needs, without those in `deep`, which were: before and
    after every marked move of an ending, and before and after the move that its side made before it."""
    marked = [i for i, r in enumerate(rows) if r["cls"] in MARKED and r["non_pawn"] <= FEW_PIECES]
    return sorted({p for i in marked for p in range(max(0, i - 2), i + 2)} - deep)


def depth_of(b: chess.Board, depth: int) -> int:
    """How deep to search a position that is searched at `depth` in the rest of a game."""
    pieces = [p.piece_type for p in b.piece_map().values() if p.piece_type not in (chess.PAWN, chess.KING)]
    if not pieces:
        return max(depth, PAWNS_DEPTH)
    return max(depth, ENDING_DEPTH) if sum(exchange.VALUES[kind] for kind in pieces) <= FEW_PIECES else depth

"""When a game is over, for every game that is played in ChessBrain."""

import chess


def over(board: chess.Board) -> chess.Outcome | None:
    """How the game on `board` has ended, or None while it goes on.

    A position that is there for the third time and fifty moves without a capture or a pawn move are draws at once,
    as nobody has to claim them. `outcome(claim_draw=True)` would also end a game in which the side to move could
    still bring that about, and might mate instead."""
    if ended := board.outcome():
        return ended
    if board.is_repetition(3):
        return chess.Outcome(chess.Termination.THREEFOLD_REPETITION, None)
    if board.is_fifty_moves():
        return chess.Outcome(chess.Termination.FIFTY_MOVES, None)
    return None

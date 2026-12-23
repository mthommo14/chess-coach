"""Why a king is mated: who gives the check, why nobody can take it or step in between, and why the king cannot go.

A coach that is only told "allows mate in 1" fills in the rest itself, and a small model says that nothing guarded f7
when the king did. All of it can be read off the board.
"""

import chess

from chess_coach.coach.facts import Voice, piece_on


def how(board: chess.Board, voice: Voice) -> str:
    """`Your king cannot take the queen, because their bishop on c4 guards it, and it has no free square to go to.`
    `board` is the position in which it is mate."""
    side, king = board.turn, board.king(board.turn)
    assert king is not None
    mine, checkers = voice.whose(side), board.checkers()
    if len(checkers) > 1:
        both = " and ".join(_named(board, s, voice) for s in checkers)
        return f"{_capital(both)} give check together, so only the king could move, and {_nowhere(board, king, 'it')}."
    checker = next(iter(checkers))
    it = f"the {chess.piece_name(board.piece_type_at(checker) or 1)}"
    said = []
    if chess.square_distance(king, checker) == 1:
        guard = _least(board, board.attackers(not side, checker))
        said.append(f"{mine} king cannot take {it}, because {_named(board, guard, voice)} guards it")
    for square in board.attackers(side, checker) - chess.SquareSet([king]):
        pin = next(iter(board.pin(side, square) & board.attackers(not side, square)), None)
        if pin is not None and board.is_pinned(side, square):
            said.append(
                f"{_named(board, square, voice)} cannot take {it}, because {_named(board, pin, voice)} "
                f"pins it to {mine} king"
            )
    if not said:
        far = bool(chess.SquareSet.between(king, checker))
        said.append(f"{_named(board, checker, voice)} gives the check and nothing can take it" + (
            " or step in between" if far else ""))  # fmt: skip
    return f"{_capital(', '.join(said))}, and {_nowhere(board, king, f'{mine} king')}."


def _nowhere(board: chess.Board, king: chess.Square, name: str) -> str:
    around = chess.SquareSet(chess.BB_KING_ATTACKS[king])
    if around.issubset(board.occupied_co[board.turn]):
        return f"{name} is shut in by its own pieces on every side"
    return f"{name} has no free square to go to"


def _least(board: chess.Board, squares: chess.SquareSet) -> chess.Square:
    return min(squares, key=lambda s: board.piece_type_at(s) or chess.KING)


def _named(board: chess.Board, square: chess.Square, voice: Voice) -> str:
    return f"{piece_on(board, square, voice)} on {chess.square_name(square)}"


def _capital(text: str) -> str:
    return text[:1].upper() + text[1:]

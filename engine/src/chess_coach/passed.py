"""A pawn on its way to the last rank: how far it still has to go, and whether anything can stop it.

All of it is read off the board by the rules. Nothing is searched, so where the rules alone do not settle it, nothing is
claimed.
"""

import chess

from chess_coach import exchange

NEAR = 2  # moves: from here on a passed pawn can be worth more than what is taken elsewhere


def to_go(board: chess.Board, square: chess.Square) -> int | None:
    """How many moves a pawn is from the last rank, when it is at most NEAR of them, no pawn can stop it any more, and
    it cannot be won where it stands."""
    piece = board.piece_at(square)
    if piece is None or piece.piece_type != chess.PAWN:
        return None
    file, rank = chess.square_file(square), chess.square_rank(square)
    ahead = range(rank + 1, 8) if piece.color else range(rank)
    in_its_way = [chess.square(f, r) for f in (file - 1, file, file + 1) if 0 <= f < 8 for r in ahead]
    theirs = board.pieces(chess.PAWN, not piece.color)
    if not 0 < len(ahead) <= NEAR or any(s in theirs for s in in_its_way):
        return None
    if board.turn != piece.color and exchange.gain(board.copy(stack=False), square) > 0:
        return None
    return len(ahead)


def cannot_be_stopped(board: chess.Board, square: chess.Square) -> bool:
    """Whether the pawn becomes a queen that stays, whatever the side to move does, when it is only ever pushed.

    Every answer is tried, so only ask it near the last rank. A check has to be met before the pawn goes on, so where
    the side to move has one, this does not say yes."""
    answers = list(board.legal_moves)
    if not answers or any(board.gives_check(answer) for answer in answers):
        return False
    b = board.copy(stack=False)
    for answer in answers:
        b.push(answer)
        goes_on = _pushed(b, square)
        b.pop()
        if not goes_on:
            return False
    return True


def _pushed(b: chess.Board, square: chess.Square) -> bool:
    if b.piece_type_at(square) != chess.PAWN or b.color_at(square) != b.turn:
        return False  # it was taken
    to = square + (8 if b.turn else -8)
    last = chess.square_rank(to) in (0, 7)
    push = chess.Move(square, to, chess.QUEEN if last else None)
    if push not in b.legal_moves:
        return False
    b.push(push)
    taken = last and any(m.to_square == to for m in b.legal_moves)
    stays = not taken if last else b.is_checkmate() or cannot_be_stopped(b, to)
    b.pop()
    return stays

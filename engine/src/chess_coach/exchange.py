"""Counting material along one of Stockfish's lines, only at points where the count means something.

In the middle of a trade, or while a check is being answered, the balance says nothing about who came out ahead. So a
line is read at its settled points: nobody is in check, the next move takes nothing, and the side to move has nothing
to win by taking.
"""

from dataclasses import dataclass

import chess

from chess_coach import events


def balance(board: chess.Board, color: chess.Color) -> int:
    """`color`'s material less the other side's, in pawns."""
    return sum(v * (len(board.pieces(p, color)) - len(board.pieces(p, not color)))
               for p, v in events.EXCHANGE_VALUES.items())  # fmt: skip


def offered(board: chess.Board) -> int:
    """The most the side to move can win by simply taking something, each side trading as it likes."""
    squares = {m.to_square for m in board.legal_moves if board.is_capture(m)}
    return max((events._exchange_gain(board.copy(stack=False), s) for s in squares), default=0)


@dataclass(frozen=True)
class Swing:
    """What a side wins (or loses, below 0) over a line, in pawns."""

    first: int = 0  # at the first settled point
    last: int = 0  # at the last one
    ply: int = 0  # how many moves of the line it takes to reach `last`; 0 when nothing settled

    @property
    def sure(self) -> int:
        """What holds from the first settled point to the last: the smaller of the two, 0 when they disagree."""
        if self.first > 0 and self.last > 0:
            return min(self.first, self.last)
        if self.first < 0 and self.last < 0:
            return max(self.first, self.last)
        return 0


def swing(board: chess.Board, line: list[str], color: chess.Color) -> Swing:
    b = board.copy(stack=False)
    start = balance(b, color)
    points: list[tuple[int, int]] = []
    for i, uci in enumerate(line):
        b.push_uci(uci)
        following = chess.Move.from_uci(line[i + 1]) if i + 1 < len(line) else None
        if b.is_check() or (following is not None and b.is_capture(following)) or offered(b) > 0:
            continue
        points.append((i + 1, balance(b, color) - start))
    if not points:
        return Swing()
    last = points[-1][1]
    return Swing(points[0][1], last, next(ply for ply, gained in points if gained == last))


def forks(board: chess.Board, move: chess.Move) -> list[chess.PieceType]:
    """The pieces `move` attacks at once, when there are two or more worth taking and the attacker cannot be won."""
    after = board.copy(stack=False)
    me = board.turn
    after.push(move)
    if events._exchange_gain(after.copy(stack=False), move.to_square) > 0:
        return []
    mover = after.piece_type_at(move.to_square)
    assert mover is not None
    out = []
    for square in after.attacks(move.to_square):
        target = after.piece_at(square)
        if target is None or target.color == me:
            continue
        if target.piece_type == chess.KING:
            out.append(chess.KING)
            continue
        value = events.EXCHANGE_VALUES[target.piece_type]
        worth = value > events.EXCHANGE_VALUES[mover] or not after.attackers(not me, square)
        if value >= 3 and worth and not after.is_pinned(me, move.to_square):
            out.append(target.piece_type)
    return sorted(out, reverse=True) if len(out) >= 2 else []

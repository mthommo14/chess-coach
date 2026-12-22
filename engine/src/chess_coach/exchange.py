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


def _other_to_move(board: chess.Board) -> chess.Board:
    """The same position with the other side to move. Only for a side that is not in check."""
    other = board.copy(stack=False)
    other.turn = not board.turn
    other.ep_square = None
    return other


def _mates(board: chess.Board) -> bool:
    for move in list(board.legal_moves):
        board.push(move)
        mate = board.is_checkmate()
        board.pop()
        if mate:
            return True
    return False


def threatens_mate(board: chess.Board, move: chess.Move) -> bool:
    """Whether `move` threatens a mate in one that was not there before it."""
    after = board.copy(stack=False)
    after.push(move)
    return not after.is_check() and _mates(_other_to_move(after)) and not _mates(board.copy(stack=False))


def threats(board: chess.Board, move: chess.Move) -> list[chess.Square]:
    """The pieces the moved piece could now win by taking and could not before, dearest first.

    Empty when the moved piece can itself be won, or gives check: then the other side is not free to choose."""
    after = board.copy(stack=False)
    after.push(move)
    if after.is_check() or events._exchange_gain(after.copy(stack=False), move.to_square) > 0:
        return []
    again = _other_to_move(after)
    out = [
        square
        for square in again.attacks(move.to_square) & again.occupied_co[not board.turn]
        if events._exchange_gain(again, square) > events._exchange_gain(board.copy(stack=False), square)
        and again.piece_type_at(square) != chess.KING
    ]
    return sorted(out, key=lambda s: (-events.EXCHANGE_VALUES[again.piece_type_at(s)], s))


def saves(board: chess.Board, move: chess.Move) -> chess.Square | None:
    """The dearest piece (not a pawn) that could be won before `move` and cannot be after it, by where it stood."""
    if board.is_check() or board.is_capture(move):
        return None
    before = _other_to_move(board)
    after = board.copy(stack=False)
    after.push(move)
    if after.is_check():
        return None
    out = []
    for square in chess.SquareSet(board.occupied_co[board.turn]):
        piece = board.piece_type_at(square)
        now = move.to_square if square == move.from_square else square
        if (
            piece not in (chess.PAWN, chess.KING)
            and events._exchange_gain(before, square) > 0
            and events._exchange_gain(after, now) == 0
        ):
            out.append(square)
    return max(out, key=lambda s: events.EXCHANGE_VALUES[board.piece_type_at(s)], default=None)

"""Counting material along one of Stockfish's lines, only at points where the count means something.

In the middle of a trade, or while a check is being answered, the balance says nothing about who came out ahead. So a
line is read at its settled points: nobody is in check, the next move takes nothing, and the side to move has nothing
to win by taking.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache

import chess

from chess_coach import events


def balance(board: chess.Board, color: chess.Color) -> int:
    """`color`'s material less the other side's, in pawns."""
    return sum(v * (len(board.pieces(p, color)) - len(board.pieces(p, not color)))
               for p, v in events.EXCHANGE_VALUES.items())  # fmt: skip


def offered(board: chess.Board) -> int:
    """The most the side to move can win by simply taking something, each side trading as it likes."""
    # The lines of a game run through the same positions again and again: four in five of these are repeats.
    return _offered(board.fen())


@lru_cache(maxsize=20_000)
def _offered(fen: str) -> int:
    board = chess.Board(fen)
    squares = {m.to_square for m in board.generate_legal_captures()}
    return max((events._exchange_gain(board.copy(stack=False), s) for s in squares), default=0)


COUNT = {2: "two", 3: "three", 4: "four"}


@dataclass(frozen=True)
class Swing:
    """What a side wins (or loses, below 0) over a line, in pawns."""

    first: int = 0  # at the first settled point
    last: int = 0  # at the last one
    ply: int = 0  # how many moves of the line it takes to reach `last`; 0 when nothing settled
    end: int = 0  # where the line stops, settled or not

    @property
    def sure(self) -> int:
        """What holds from the first settled point to the last: the smaller of the two, 0 when they disagree."""
        if self.first > 0 and self.last > 0:
            return max(0, min(self.first, self.last, self.end))
        if self.first < 0 and self.last < 0:
            return max(self.first, self.last)
        return 0


def settled(board: chess.Board, line: list[str]) -> list[tuple[int, chess.Board]]:
    """The points of a line where a count means something: how many moves in, and the position there."""
    b, points = board.copy(stack=False), []
    for i, uci in enumerate(line):
        b.push_uci(uci)
        following = chess.Move.from_uci(line[i + 1]) if i + 1 < len(line) else None
        if b.is_check() or (following is not None and b.is_capture(following)) or offered(b) > 0:
            continue
        points.append((i + 1, b.copy(stack=False)))
    return points


def swing(board: chess.Board, line: list[str], color: chess.Color) -> Swing:
    start = balance(board, color)
    points = [(ply, balance(b, color) - start) for ply, b in settled(board, line)]
    if not points:
        return Swing()
    last = points[-1][1]
    b = board.copy(stack=False)
    for uci in line:
        b.push_uci(uci)
    return Swing(points[0][1], last, next(ply for ply, gained in points if gained == last), balance(b, color) - start)


def new_pieces(start: chess.Board, line: list[str], color: chess.Color) -> list[chess.PieceType]:
    """What `color`'s pawns turned into over a line, for those still on the board at the end of it."""
    board = start.copy(stack=False)
    made: dict[chess.Square, chess.PieceType] = {}
    for uci in line:
        move = chess.Move.from_uci(uci)
        mover = board.turn
        piece = made.pop(move.from_square, None) if mover == color else None
        made.pop(move.to_square, None)
        if mover == color and (piece := move.promotion or piece):
            made[move.to_square] = piece
        board.push(move)
    return list(made.values())


def haul(start: chess.Board, end: chess.Board, color: chess.Color, made: Iterable[chess.PieceType] = ()) -> str:
    """What `color` won between two positions, as a player would say it: 'a knight', 'a rook for a bishop'.

    `made` is what its pawns turned into: "a new queen", so nobody looks for a queen that was taken."""
    end = end.copy(stack=False)
    new = [f"a new {chess.piece_name(piece)}" for piece in sorted(made, reverse=True)]
    for piece in made:  # count each as the pawn it was
        square = next(iter(end.pieces(piece, color)))
        end.set_piece_at(square, chess.Piece(chess.PAWN, color))
    won: list[str] = []
    paid: list[str] = []
    for piece in (chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT, chess.PAWN):
        net = sum(
            (1 if side != color else -1) * (len(start.pieces(piece, side)) - len(end.pieces(piece, side)))
            for side in chess.COLORS
        )
        if net:
            name = chess.piece_name(piece)
            text = f"a {name}" if abs(net) == 1 else f"{COUNT.get(abs(net), abs(net))} {name}s"
            (won if net > 0 else paid).append(text)
    won += new
    if not won or len(won) > 2 or len(paid) > 1:
        return "material"
    return " and ".join(won) + (f" for {paid[0]}" if paid else "")


def material(board: chess.Board) -> dict:
    """What each side has, in words, and who has more. For a reader who must not count pieces for themselves."""

    def side(color: chess.Color) -> str:
        have = [(chess.piece_name(p), len(board.pieces(p, color)))
                for p in (chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT, chess.PAWN)]  # fmt: skip
        return ", ".join(f"{n} {name}{'s' if n > 1 else ''}" for name, n in have if n) or "only the king"

    lead = balance(board, chess.WHITE)
    ahead = f"{'White' if lead > 0 else 'Black'} is ahead by {abs(lead)} point{'s' if abs(lead) > 1 else ''}"
    return {"White": side(chess.WHITE), "Black": side(chess.BLACK), "lead": ahead if lead else "level in points"}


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

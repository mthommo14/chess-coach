"""Counting material along one of Stockfish's lines, only at points where the count means something.

In the middle of a trade, or while a check is being answered, the balance says nothing about who came out ahead. So a
line is read at its settled points: nobody is in check, the next move takes nothing, and the side to move has nothing
to win by taking.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache

import chess

VALUES = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}


def balance(board: chess.Board, color: chess.Color) -> int:
    """`color`'s material less the other side's, in pawns."""
    return sum(v * (len(board.pieces(p, color)) - len(board.pieces(p, not color)))
               for p, v in VALUES.items())  # fmt: skip


def _attacker_order(board: chess.Board, move: chess.Move) -> int:
    """Least valuable attacker first; the king captures last."""
    piece = board.piece_at(move.from_square)
    return 100 if piece is None or piece.piece_type == chess.KING else VALUES[piece.piece_type]


def _capture(board: chess.Board, square: chess.Square) -> chess.Move | None:
    """How the side to move takes on `square`: with the piece it can best afford to lose. A pawn that promotes there
    makes a queen."""
    captures = [
        m for m in board.generate_legal_moves(to_mask=chess.BB_SQUARES[square])
        if board.is_capture(m) and m.promotion in (None, chess.QUEEN)
    ]  # fmt: skip
    return min(captures, key=lambda m: (_attacker_order(board, m), m.uci()), default=None)


def gain(board: chess.Board, square: chess.Square) -> int:
    """Material the side to move can win by capturing on `square`, each side free to stop (static exchange)."""
    move = _capture(board, square)
    if move is None:
        return 0
    taken = VALUES[board.piece_type_at(square) or chess.PAWN]  # nothing stands there en passant
    promoted = VALUES[move.promotion] - 1 if move.promotion else 0
    board.push(move)
    try:
        return max(0, taken + promoted - gain(board, square))
    finally:
        board.pop()


def in_turn(board: chess.Board, square: chess.Square) -> list[str]:
    """The captures on `square` as `gain` counts them: each side takes for as long as that wins something."""
    b, line = board.copy(stack=False), []
    while (move := _capture(b, square)) and gain(b, square) > 0:
        line.append(move.uci())
        b.push(move)
    return line


def offered(board: chess.Board, but: chess.Square | None = None) -> int:
    """The most the side to move can win by simply taking something, each side trading as it likes. What stands on
    `but` is left out."""
    # The lines of a game run through the same positions again and again: four in five of these are repeats.
    return _offered(board.fen(), but)


@lru_cache(maxsize=20_000)
def _offered(fen: str, but: chess.Square | None) -> int:
    board = chess.Board(fen)
    squares = {m.to_square for m in board.generate_legal_captures()} - {but}
    return max((gain(board.copy(stack=False), s) for s in squares), default=0)


ENOUGH = 8  # pawns ahead: beyond that a score does not grow with what is won


def _new_queen(board: chess.Board) -> int:
    """The most the side to move can win with a pawn that steps onto the last rank, less what is taken there."""
    most = 0
    for move in board.generate_legal_moves(board.pawns, chess.BB_BACKRANKS):
        if move.promotion == chess.QUEEN and not board.is_capture(move):
            made = board.copy(stack=False)
            made.push(move)
            most = max(most, VALUES[chess.QUEEN] - VALUES[chess.PAWN] - gain(made, move.to_square))
    return most


def plain_capture(board: chess.Board, cp: int, least: int) -> chess.Move | None:
    """The capture that wins the side to move the most, where nobody has searched and `cp` is all there is: its score
    for that side. None when it wins less than `least`, or when there is a catch: a much lower score says so, or an
    answer to it or to a later capture on its square mates, takes as much somewhere else or makes a new queen."""
    takes = [(gain(board.copy(stack=False), m.to_square), m) for m in board.generate_legal_captures()]
    most = max((won for won, _ in takes), default=0)
    if most < least or min(balance(board, board.turn) + most, ENOUGH) - cp / 100 >= 2:
        return None
    on = {m.to_square for won, m in takes if won == most}
    move = _capture(board, max(on, key=lambda s: (VALUES[board.piece_type_at(s) or chess.PAWN], s)))
    after = board.copy(stack=False)
    for uci in in_turn(board, move.to_square):
        after.push_uci(uci)
        if after.turn == board.turn:
            continue
        if _mates(after) or most - max(offered(after, move.to_square), _new_queen(after)) < least:
            return None
    return move


def led_up(
    fen: str, first: str, earlier: Iterable[tuple[str, str]], *, anywhere: bool = False
) -> tuple[str, list[str]]:
    """Where the count of a line begins whose first move is `first`, played in `fen`, and the moves that come before it
    from there: the captures on its square that led up to it, or the captures `anywhere`. Counted without them, a
    recapture is a piece that was won, and the end of a trade is all of it. A pawn that became a piece where it is then
    taken belongs to them as well: without that move the new queen counts as one that somebody had.

    `earlier` are the moves before, the latest first, each as the position it was played in and the move."""
    square, led = chess.Move.from_uci(first).to_square, []
    for before, uci in earlier:
        move = chess.Move.from_uci(uci)
        same = move.to_square == square
        if not (same and move.promotion) and not ((same or anywhere) and chess.Board(before).is_capture(move)):
            break
        fen, led, square = before, [uci, *led], move.to_square
    return fen, led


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
    b = board.copy(stack=False)
    for uci in line:
        b.push_uci(uci)
    # Where a line stops, two pieces of the side that is ahead can be in danger, and one move does not save both.
    if points and points[-1][0] == len(line):
        gained = points[-1][1]
        if gained and (gained > 0) == (b.turn == color) and len({m.to_square for m in in_danger(b)}) > 1:
            points.pop()
    if not points:
        return Swing()
    last = points[-1][1]
    return Swing(points[0][1], last, next(ply for ply, gained in points if gained == last), balance(b, color) - start)


def played_out(board: chess.Board, line: list[str], color: chess.Color) -> Swing:
    """`swing` for a line that ends with a whole exchange (`in_turn`), which is counted to its end. What else could be
    taken there, or a check, does not undo it: `plain_capture` has looked at the rest of the board."""
    end = board.copy(stack=False)
    for uci in line:
        end.push_uci(uci)
    gained = balance(end, color) - balance(board, color)
    return Swing(gained, gained, len(line), gained)


def borne_out(board: chess.Board, line: list[str], color: chess.Color, cp: int) -> bool:
    """Whether `cp`, the score for `color`, agrees with the material it has at the end of a line. When it is far lower
    and not winning, the piece is not kept or is paid for later, and saying that it is won would oversell the move.

    It has to agree more closely when the other side threatens to take as much back at the last point that is counted:
    half a trade looks like a pawn won there, only because it is not their turn."""
    if cp >= 300:
        return True
    won, ends = swing(board, line, color).last, settled(board, line)
    loose = bool(ends) and ends[-1][1].turn == color and at_risk(ends[-1][1]) >= won
    return balance(board, color) + won - cp / 100 < (1 if loose else 2)


@dataclass(frozen=True)
class Given:
    """What a move of a game gave away, as the game went."""

    index: int  # of the move
    points: int
    won: str  # what the other side has for it: "a rook", "a queen for a bishop"


def given_away(start: chess.Board, moves: list[str], color: chess.Color) -> list[Given]:
    """The moves of `color` after which something was taken and not won back with the next move, dearest first."""
    boards = [start.copy(stack=False)]
    for uci in moves:
        boards.append(boards[-1].copy(stack=False))
        boards[-1].push_uci(uci)
    out = []
    for i, before in enumerate(boards[:-2]):
        taken = chess.Move.from_uci(moves[i + 1])
        if before.turn != color or not boards[i + 1].is_capture(taken):
            continue
        end = max(range(i + 2, min(i + 4, len(boards))), key=lambda n: balance(boards[n], color))
        points = balance(before, color) - balance(boards[end], color)
        if points > 0:
            out.append(Given(i, points, won(before, moves[i:end], not color)))
    return sorted(out, key=lambda g: -g.points)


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


def won(start: chess.Board, line: list[str], color: chess.Color) -> str:
    """What `color` has won by the end of a line, in the words of `haul`: a pawn that became a queen in it is "a new
    queen". One each is an even trade."""
    end = start.copy(stack=False)
    for uci in line:
        end.push_uci(uci)
    made = new_pieces(start, line, color)
    for piece in new_pieces(start, line, not color):
        if piece in made:
            made.remove(piece)
    return haul(start, end, color, made)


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
    if gain(after.copy(stack=False), move.to_square) > 0:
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
        value = VALUES[target.piece_type]
        if value <= VALUES[mover] and any(
            after.generate_legal_moves(chess.BB_SQUARES[square], chess.BB_SQUARES[move.to_square])
        ):
            continue  # it takes the attacker off: that is a trade
        worth = value > VALUES[mover] or not after.attackers(not me, square)
        if value >= 3 and worth and not after.is_pinned(me, move.to_square):
            out.append(target.piece_type)
    return sorted(out, reverse=True) if len(out) >= 2 else []


def _other_to_move(board: chess.Board) -> chess.Board:
    """The same position with the other side to move. Only for a side that is not in check."""
    other = board.copy(stack=False)
    other.turn = not board.turn
    other.ep_square = None
    return other


def at_risk(board: chess.Board) -> int:
    """The most that the side to move, which is not in check, would lose to a capture if it did nothing about it. A
    pawn counts too."""
    return offered(_other_to_move(board))


def _mates(board: chess.Board) -> bool:
    for move in list(board.legal_moves):
        board.push(move)
        mate = board.is_checkmate()
        board.pop()
        if mate:
            return True
    return False


def mate_at_hand(board: chess.Board) -> bool:
    """Whether either side can mate with its next move: the one to move, which is not in check, or the other one if it
    is left to it. With that on the board a count of the pieces says nothing."""
    return _mates(board.copy(stack=False)) or _mates(_other_to_move(board))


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
    if after.is_check() or gain(after.copy(stack=False), move.to_square) > 0:
        return []
    again = _other_to_move(after)
    out = [
        square
        for square in again.attacks(move.to_square) & again.occupied_co[not board.turn]
        if gain(again, square) > gain(board.copy(stack=False), square) and again.piece_type_at(square) != chess.KING
    ]
    return sorted(out, key=lambda s: (-VALUES[again.piece_type_at(s)], s))


def in_danger(board: chess.Board) -> list[chess.Move]:
    """How the other side could win a piece (not a pawn) of the side to move by taking it, if nothing is done about it,
    the dearest piece first. Empty in check, which comes before everything else."""
    if board.is_check():
        return []
    theirs = _other_to_move(board)
    pieces = board.occupied_co[board.turn] & ~board.pawns & ~board.kings
    out = [move for s in chess.SquareSet(pieces) if gain(theirs, s) > 0 and (move := _capture(theirs, s))]
    return sorted(out, key=lambda m: -VALUES[board.piece_type_at(m.to_square)])


def saves(board: chess.Board, move: chess.Move) -> chess.Square | None:
    """The dearest piece (not a pawn) that could be won before `move` and cannot be after it, by where it stood."""
    if board.is_capture(move):
        return None
    after = board.copy(stack=False)
    after.push(move)
    if after.is_check():
        return None
    stood = [m.to_square for m in in_danger(board)]
    if board.is_castling(move):  # the rook goes too: it has not protected the corner that it has left
        rank = chess.square_rank(move.to_square)
        stood = [s for s in stood if s != chess.square(7 if board.is_kingside_castling(move) else 0, rank)]
    return next((s for s in stood if gain(after, move.to_square if s == move.from_square else s) == 0), None)

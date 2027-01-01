"""Whether a tactic that Lichess's tagger finds in a line is what wins the material there.

The tagger names what it sees anywhere on the board while the line is played: a pin on the other side of it, or castling
with check as a discovered attack. In "misses a way to win a rook with a pin" that is false when the rook simply stood
free, and whoever looks for the pin finds the wrong move. So each name is held against the moves that win something.
"""

import chess

from chess_coach import exchange

FORK_ENDS = 5  # plies: a fork with check can be followed by one more check before anything is taken


def winning(board: chess.Board, line: list[str], themes: list[str]) -> list[str]:
    """Those of the themes that win what the side to move has won by the end of `line`. The tagger has seen its first
    move, the answer and the move after that, so the reason has to be in them."""
    won = exchange.swing(board, line, board.turn).last
    return (
        [theme for theme in themes if theme in _CHECKS and _CHECKS[theme](_Line(board, line, won))] if won > 0 else []
    )


class _Line:
    """The first three moves of a line, with the position before each of the two that are ours."""

    def __init__(self, board: chess.Board, line: list[str], won: int) -> None:
        self.won, self.me, self.moves = won, board.turn, line
        self.before, self.first = board, chess.Move.from_uci(line[0])
        self.after = board.copy(stack=False)
        self.after.push(self.first)
        self.then, self.second = self.after.copy(stack=False), None
        if len(line) > 2:
            self.then.push_uci(line[1])
            self.second = chess.Move.from_uci(line[2])

    def simply_taken(self) -> bool:
        """Whether one plain capture, here and now, wins it all."""
        return any(
            move and self.before.is_legal(move) and _takes(self.before, move) >= self.won
            for move in (self.first, self.second)
        )

    def pays(self) -> bool:
        """Whether the second move takes what the first one has made it possible to take, or makes a queen."""
        if self.second is None or self.simply_taken():
            return False
        return self.second.promotion is not None or _takes(self.then, self.second) > 0


def _takes(board: chess.Board, move: chess.Move) -> int:
    return exchange.gain(board.copy(stack=False), move.to_square) if board.is_capture(move) else 0


def _pinned_guard(board: chess.Board, square: chess.Square) -> bool:
    """Whether a piece of the side that is not to move looks at `square` and may not take there, because of a pin."""
    them = not board.turn
    return any(square not in board.pin(them, guard) for guard in board.attackers(them, square))


def _pin(line: _Line) -> bool:
    if _takes(line.before, line.first) >= line.won and _pinned_guard(line.before, line.first.to_square):
        return True
    if not line.pays():
        return False
    target = line.second.to_square
    stood = line.after.piece_at(target) is not None and line.after.piece_at(target) == line.then.piece_at(target)
    return _pinned_guard(line.then, target) or (stood and line.after.is_pinned(not line.me, target))


def _fork(line: _Line) -> bool:
    """One of the pieces that were attacked at once is taken, where it stood or where it went, and perhaps only after
    another check."""
    if line.simply_taken():
        return False
    b = line.after.copy(stack=False)
    attacked = {s for s in b.attacks(line.first.to_square) if b.color_at(s) == b.turn}
    for uci in line.moves[1:FORK_ENDS]:
        move = chess.Move.from_uci(uci)
        if b.turn != line.me and move.from_square in attacked:
            attacked = attacked - {move.from_square} | {move.to_square}
        elif b.turn == line.me and move.to_square in attacked and _takes(b, move) > 0:
            return True
        b.push(move)
    return False


def _discovers(board: chess.Board, move: chess.Move) -> bool:
    """Whether `move` opens a line for a check by another piece. The rook that castles has moved itself."""
    after = board.copy(stack=False)
    after.push(move)
    return not board.is_castling(move) and any(square != move.to_square for square in after.checkers())


def _discovered(line: _Line) -> bool:
    if line.second and not line.simply_taken() and _discovers(line.then, line.second):
        return True
    if not line.pays() or line.before.is_castling(line.first):
        return False
    opened = chess.SquareSet.between(line.second.from_square, line.second.to_square)
    moved = line.second.from_square == line.first.to_square
    return _discovers(line.before, line.first) or (line.first.from_square in opened and not moved)


def _double_check(line: _Line) -> bool:
    again = line.then.copy(stack=False)
    if line.second:
        again.push(line.second)
    return not line.simply_taken() and max(len(line.after.checkers()), len(again.checkers())) > 1


def _promotes(line: _Line) -> bool:
    return any(move and move.promotion for move in (line.first, line.second))


_CHECKS = {
    "pin": _pin, "fork": _fork, "discoveredAttack": _discovered, "doubleCheck": _double_check, "promotion": _promotes,
    # The tagger looks for these in what the second move takes.
    **dict.fromkeys(
        ("skewer", "trappedPiece", "capturingDefender", "deflection", "intermezzo", "xRayAttack"), _Line.pays
    ),
}  # fmt: skip

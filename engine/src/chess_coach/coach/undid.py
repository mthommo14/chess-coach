"""What a move gave up: the square its piece had guarded, or the line it had blocked.

"Rxa2 allows Rd8, mate" leaves out that the rook had guarded d8 from a8, which is the thing to learn from it. A small
model that is asked for the reason makes one up. All of it can be read off the board, by letting the other side play
the same reply against a piece that never moved.
"""

import chess

from chess_coach import exchange, words
from chess_coach.coach.facts import Voice, piece_on


def sentence(start: chess.Board, move: chess.Move, reply: chess.Move, voice: Voice) -> str:
    """`Until then your rook on a8 guarded d8.`, or nothing when the move gave up nothing that the reply uses."""
    if start.is_check() or start.piece_type_at(move.from_square) == chess.KING:
        return ""
    side, home = start.turn, move.from_square
    was, now = start.copy(stack=False), start.copy(stack=False)
    was.push(chess.Move.null())
    now.push(move)
    now.push(reply)
    mine = _named(start, home, voice)
    if not was.is_legal(reply):
        blocked = home in chess.SquareSet.between(reply.from_square, reply.to_square)
        return f"Until then {mine} was in the way." if blocked else ""
    was.push(reply)
    if (_takes(was, home, reply.to_square) and not _takes(now, move.to_square, reply.to_square)) and (
        now.is_checkmate() or exchange.gain(was, reply.to_square) > exchange.gain(now, reply.to_square)
    ):
        return f"Until then {mine} guarded {chess.square_name(reply.to_square)}."
    if now.is_checkmate() and was.is_check():
        between = chess.SquareSet.between(reply.to_square, was.king(side) or 0)
        for step in was.generate_legal_moves(from_mask=chess.BB_SQUARES[home], to_mask=int(between)):
            return f"From {chess.square_name(home)} {_named(start, home, voice, square_too=False)} could still have " \
                   f"stepped in between, on {chess.square_name(step.to_square)}."  # fmt: skip
    for target in _worth_most(now, now.attacks(reply.to_square) & now.occupied_co[side]):
        if home in chess.SquareSet.between(reply.to_square, target):
            return f"Until then {mine} blocked the line to {_named(now, target, voice)}."
    return ""


def opens(before: chess.Board, line: list[str], voice: Voice) -> str:
    """`9.Bb5+ opens the line from their queen on d1 to your queen on d4.`, when the line goes on to use it. `line` is
    the reply and what comes after it."""
    reply = chess.Move.from_uci(line[0])
    after = before.copy(stack=False)
    after.push(reply)
    for uci in line[2::2]:
        later = chess.Move.from_uci(uci)
        behind, target = later.from_square, later.to_square
        if behind == reply.to_square or after.color_at(target) != after.turn:
            continue
        if reply.from_square in chess.SquareSet.between(behind, target) and target in after.attacks(behind):
            return (
                f"{words.numbered(before.fen(), line[:1])} opens the line from {_named(after, behind, voice)} to "
                f"{_named(after, target, voice)}."
            )
    return ""


def _takes(board: chess.Board, by: chess.Square, target: chess.Square) -> bool:
    return any(board.generate_legal_moves(from_mask=chess.BB_SQUARES[by], to_mask=chess.BB_SQUARES[target]))


def _worth_most(board: chess.Board, squares: chess.SquareSet) -> list[chess.Square]:
    return sorted(squares, key=lambda s: -(board.piece_type_at(s) or 0))


def _named(board: chess.Board, square: chess.Square, voice: Voice, *, square_too: bool = True) -> str:
    piece = piece_on(board, square, voice)
    return f"{piece} on {chess.square_name(square)}" if square_too else piece

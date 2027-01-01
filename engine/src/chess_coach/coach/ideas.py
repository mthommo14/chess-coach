"""What a move is for, in one short sentence: "Your knight comes out and looks at d4 and e5."

`captions.py` says what a move does on the board. In a lesson that is not enough for the quiet moves of an opening, so
this adds what they are good for. Fixed rules over the position, as there: nothing is searched, and nothing is said
that cannot be checked on the board.
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass

import chess

from chess_coach import captions, commentary, events, exchange

OPENING = 26  # pieces and pawns that are still there
MIDDLE = (chess.D4, chess.E4, chess.D5, chess.E5)
_PLAIN = re.compile(r"(?:You|They) (?:play |castle\.)")  # the caption of a move that takes and threatens nothing


@dataclass(frozen=True)
class Idea:
    says: str
    aims: list[str]  # the squares the moved piece is aimed at, when that is the point
    concrete: bool  # it takes, checks, threatens or gives something up: a player can find it by looking
    gives: bool = False  # it is a gambit or a sacrifice


def line(fen: str, ucis: Sequence[str], you: chess.Color) -> list[Idea]:
    """What each move of a line is for. The last one also sums up what the line has won, when it has."""
    board, out = chess.Board(fen), []
    for uci, caption in zip(ucis, captions.captions(fen, list(ucis), you), strict=True):
        move = chess.Move.from_uci(uci)
        out.append(_idea(board, move, you, caption))
        board.push(move)
    return out


def hint(board: chess.Board, move: chess.Move) -> str | None:
    """Where to look for a quiet opening move, without naming it. None for a move with something to find in it, which
    `facts.clue` is for."""
    if line(board.fen(), [move.uci()], board.turn)[0].concrete:
        return None
    if board.is_castling(move):
        return "Your king is still in the middle. Bring it to safety."
    kind = board.piece_type_at(move.from_square) or chess.PAWN
    if kind == chess.PAWN:
        return "Take space in the middle." if move.to_square in MIDDLE else "A quiet pawn move helps here."
    if kind in (chess.KNIGHT, chess.BISHOP) and chess.square_rank(move.from_square) == (0 if board.turn else 7):
        return f"One of your {commentary.PIECES[kind]}s is still at home. Bring it out."
    return f"Your {commentary.PIECES[kind]} has a better square."


def _idea(board: chess.Board, move: chess.Move, you: chess.Color, caption: dict) -> Idea:
    after = board.copy(stack=False)
    after.push(move)
    if after.is_checkmate():  # nothing else about the move is news
        return Idea(caption["says"], [], True)
    if given := _gives(board, after, move, you):
        return Idea(given, [], True, True)
    if _pawn_back(board, after, move):
        return Idea(f"{'You have your' if board.turn == you else 'They have their'} pawn back.", [], True)
    said, plain = caption["says"], _PLAIN.match(caption["says"])
    if not plain and not said.endswith("out of danger."):
        return Idea(said, caption["attacks"], True)
    purpose = _purpose(board, after, move, you)
    if purpose and (plain or purpose[1]):
        return Idea(*purpose, not plain)
    return Idea(said, [], not plain)


def _pawn_back(board: chess.Board, after: chess.Board, move: chess.Move) -> bool:
    """Whether a move of the opening takes back the one pawn its side was short of. With every piece still there, a pawn
    is all that a gambit has cost."""
    if board.piece_type_at(move.to_square) != chess.PAWN or exchange.balance(board, board.turn) != -1:
        return False
    white, black = (board.occupied_co[color] & ~board.pawns for color in chess.COLORS)
    whole = chess.popcount(white) == chess.popcount(black) and chess.popcount(board.occupied) >= OPENING
    return whole and exchange.gain(after.copy(stack=False), move.to_square) == 0


def _given(board: chess.Board, after: chess.Board, move: chess.Move) -> int:
    """How much more the moved piece costs than it took, in pawns, when the other side takes it."""
    taken = board.piece_type_at(move.to_square)
    got = events.EXCHANGE_VALUES[taken] if taken and board.is_capture(move) else 0
    return events._exchange_gain(after.copy(stack=False), move.to_square) - got


def _gives(board: chess.Board, after: chess.Board, move: chess.Move, you: chess.Color) -> str | None:
    """A gambit or a sacrifice: "You give your knight for their pawn on f7. If the king takes, it can never castle." """
    if board.is_en_passant(move) or move.promotion or _given(board, after, move) <= 0:
        return None
    mine = board.turn == you
    who, own, their = ("You", "your", "their") if mine else ("They", "their", "your")
    piece = commentary.PIECES[board.piece_type_at(move.from_square) or chess.PAWN]
    to = chess.square_name(move.to_square)
    if not board.is_capture(move):
        return f"{who} offer {own} {piece} on {to}{', with check' if after.is_check() else ''}."
    taken = commentary.PIECES[board.piece_type_at(move.to_square) or chess.PAWN]
    said = f"{who} give {own} {piece} for {their} {taken} on {to}."
    takers = {after.piece_type_at(m.from_square) for m in after.legal_moves if m.to_square == move.to_square}
    if takers == {chess.KING} and after.has_castling_rights(after.turn):
        said += f" If {their} king takes, it can never castle."
    return said


def _purpose(
    board: chess.Board, after: chess.Board, move: chess.Move, you: chess.Color
) -> tuple[str, list[str]] | None:
    mine = board.turn == you
    who, whose, other = ("You", "Your", "their") if mine else ("They", "Their", "your")
    own = whose.lower()
    if board.is_castling(move):
        return f"{who} castle: {own} king is safer, and {own} rook comes to the middle.", []
    kind = board.piece_type_at(move.from_square) or chess.PAWN
    piece, to = commentary.PIECES[kind], chess.square_name(move.to_square)
    aimed = after.attacks(move.to_square)
    if kind == chess.PAWN:
        return _pawn(board, after, move, whose, other)
    home = chess.square_rank(move.from_square) == (0 if board.turn else 7)
    does = "comes out" if home and kind in (chess.KNIGHT, chess.BISHOP) else f"goes to {to}"
    if found := _pin(after, move.to_square):
        at, behind = found
        what = commentary.PIECES[after.piece_type_at(at) or chess.PAWN]
        at = chess.square_name(at)
        return f"{whose} {piece} {does} and pins {other} {what} on {at}: behind it stands the {behind}.", [at]
    weak = chess.F7 if board.turn else chess.F2
    king = after.king(after.turn)
    if kind in (chess.KNIGHT, chess.BISHOP) and weak in aimed and king and chess.square_distance(king, weak) == 1:
        return f"{whose} {piece} {does} and looks at {chess.square_name(weak)}, beside {other} king.", [
            chess.square_name(weak)
        ]
    looks = [chess.square_name(q) for q in MIDDLE if q in aimed]
    if kind in (chess.KNIGHT, chess.BISHOP) and looks:
        return f"{whose} {piece} {does} and looks at {_and(looks[:2])}.", []
    if home and kind in (chess.KNIGHT, chess.BISHOP) and _can_castle_next(after, board.turn):
        return f"{whose} {piece} comes out, and {own} king has room to castle.", []
    pawns = after.pieces_mask(chess.PAWN, board.turn)  # who has none has no file that is open
    if kind == chess.ROOK and pawns and not pawns & chess.BB_FILES[chess.square_file(move.to_square)]:
        file = chess.FILE_NAMES[chess.square_file(move.to_square)]
        return f"{whose} rook goes to the {file} file, where none of {own} pawns is in its way.", []
    return None


def _pin(after: chess.Board, square: chess.Square) -> tuple[chess.Square, str] | None:
    """The piece a bishop, rook or queen now holds in front of the king or the queen, and which of the two it is. A
    piece that can take the one that holds it is not held."""
    them = after.turn
    for at in after.attacks(square) & after.occupied_co[them]:
        if after.piece_type_at(at) in (chess.PAWN, chess.QUEEN, chess.KING) or after.is_legal(chess.Move(at, square)):
            continue
        without = after.copy(stack=False)
        without.remove_piece_at(at)
        for behind in without.attacks(square) & ~after.attacks(square) & after.occupied_co[them]:
            if (kind := after.piece_type_at(behind)) in (chess.KING, chess.QUEEN):
                return at, commentary.PIECES[kind]
    return None


def _pawn(
    board: chess.Board, after: chess.Board, move: chess.Move, whose: str, other: str
) -> tuple[str, list[str]] | None:
    to = chess.square_name(move.to_square)
    aimed = after.attacks(move.to_square)
    hit = [q for q in aimed & after.pieces(chess.PAWN, after.turn)]
    if hit:
        at = chess.square_name(hit[0])
        return f"{whose} pawn on {to} challenges {other} pawn on {at}.", [at]
    if move.to_square in MIDDLE:
        opened = _opened(board, after, move)
        does = f"goes to {to}, takes space in the middle and lets the {opened} out" if opened else (
            f"goes to {to} and takes space in the middle")  # fmt: skip
        return f"{whose} pawn {does}.", []
    guards = [chess.square_name(q) for q in aimed if q in MIDDLE]
    return (f"{whose} pawn on {to} keeps an eye on {guards[0]}.", []) if guards else None


def _opened(board: chess.Board, after: chess.Board, move: chess.Move) -> str:
    """The pieces behind the pawn that can move now and could not before."""
    out = []
    for kind in (chess.BISHOP, chess.QUEEN):
        for square in after.pieces(kind, board.turn):
            free = after.attacks(square) & ~after.occupied_co[board.turn]
            if free and not board.attacks(square) & ~board.occupied_co[board.turn]:
                out.append(commentary.PIECES[kind])
    return _and(out)


def _can_castle_next(after: chess.Board, color: chess.Color) -> bool:
    b = after.copy(stack=False)
    b.turn = color
    return any(b.generate_castling_moves())


def _and(words: list[str]) -> str:
    return " and ".join(words)

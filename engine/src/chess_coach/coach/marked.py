"""What a marked square is about: who attacks it, who guards it, and what is weak there. A red cross asks what happens
when that piece goes.

All of it is counted on the board, except for the move that does something about it, which Stockfish picks.
"""

from collections.abc import Sequence

import chess
import chess.engine

from chess_coach import exchange
from chess_coach.coach import board as practice
from chess_coach.coach import engine, explain, facts

MOST = 8  # squares told one by one
_COLOUR = {chess.BB_LIGHT_SQUARES: "light", chess.BB_DARK_SQUARES: "dark"}


def about(board: chess.Board, square: chess.Square, voice: facts.Voice) -> str:
    """`Your knight on f3 attacks their pawn on e5, and their knight on c6 guards it.`"""
    return " ".join([_who(board, square, voice), *_goes(board, square, voice), *_weak(board, square, voice)])


def _who(board: chess.Board, square: chess.Square, voice: facts.Voice) -> str:
    """Who attacks and who guards what stands there, or who looks at an empty square."""
    piece, name = board.piece_at(square), chess.square_name(square)
    if piece is None:
        first = chess.WHITE if voice.player is None else voice.player
        mine, theirs = (board.attackers(c, square) for c in (first, not first))
        if not mine and not theirs:
            return f"Nothing looks at {name}."
        if not mine or not theirs:
            idle = _whom(voice, first if theirs else not first)
            return f"{_named(board, mine or theirs, voice, 'look')} at {name}, and nothing of {idle} does."
        return (f"{_named(board, mine, voice, 'look')} at {name}, and so "
                f"{'do' if len(theirs) > 1 else 'does'} {_list(board, theirs, voice)}.")  # fmt: skip
    what, them = f"{facts.piece_on(board, square, voice)} on {name}", not piece.color
    attack, guard = board.attackers(them, square), board.attackers(piece.color, square)
    if piece.piece_type == chess.KING:
        beside = chess.SquareSet(chess.BB_KING_ATTACKS[square])
        hit = [chess.square_name(s) for s in beside if board.is_attacked_by(them, s)]
        check = f"{_named(board, attack, voice, 'give')} check. " if attack and board.turn == piece.color else ""
        who, verb = facts.capital(voice.who(them)), "looks" if voice.player is None else "look"
        return f"{check}{who} {verb} at {_and(hit) if hit else 'no square'} beside {what}."
    attacks = _named(board, attack, voice, "attack") if attack else f"Nothing of {_whom(voice, them)} attacks"
    by = _named(board, guard, voice, "guard") if guard else "nothing guards"
    return f"{attacks} {what}, and {by[0].lower() if voice.player is not None else by[0]}{by[1:]} it."


def _goes(board: chess.Board, square: chess.Square, voice: facts.Voice) -> list[str]:
    goes = chess.SquareSet(m.from_square for m in board.legal_moves if m.to_square == square)
    if board.piece_at(square) or not goes:
        return []
    return [f"{facts.capital(_list(board, goes, voice))} can go to {chess.square_name(square)} now."]


def _weak(board: chess.Board, square: chess.Square, voice: facts.Voice) -> list[str]:
    """What can be won or is pinned there, and whose pawns have left the square alone."""
    piece, name, said = board.piece_at(square), chess.square_name(square), []
    if piece is None:
        # A hole is only worth a word where a side would want its pawns to guard it: its own half, in front of them.
        return [f"No pawn of {_whom(voice, c)} can guard {name} any more, so none can chase a piece away from there."
                for c in chess.COLORS
                if 2 <= _rank(square, c) <= 4 and not _pawn_could_guard(board, square, c)]  # fmt: skip
    if piece.piece_type == chess.KING:
        return []
    what = f"{facts.piece_on(board, square, voice)} on {name}"
    if _can_be_won(board, square):
        said.append(f"By the count of takers and guards {voice.who(not piece.color)} can win it.")
    if board.is_pinned(piece.color, square):
        said.append(f"{facts.capital(what)} is pinned to {voice.whose(piece.color)} king.")
    return said + (_of_a_pawn(board, square, voice) if piece.piece_type == chess.PAWN else [])


def at_a_glance(board: chess.Board, squares: Sequence[chess.Square], voice: facts.Voice) -> str:
    """Several squares in a few sentences: who looks at which of them, what they have in common, and what is weak."""
    said, verb = [], "looks" if voice.player is None else "look"
    for color in (chess.WHITE, chess.BLACK) if voice.player is not False else (chess.BLACK, chess.WHITE):
        seen = [chess.square_name(s) for s in squares if board.is_attacked_by(color, s)]
        at = "none" if not seen else "all" if len(seen) == len(squares) else _and(seen)
        said.append(f"{voice.who(color)} {verb} at {at}")
    weak = [one for s in squares for one in _weak(board, s, voice)]
    looks = f"Of these squares, {', and '.join(said)}."
    return " ".join(filter(None, [looks, together(board, squares, voice), *weak[:3]]))


def together(board: chess.Board, squares: Sequence[chess.Square], voice: facts.Voice) -> str:
    """What several squares have in common: one colour, one file or a king beside them. Empty when that is nothing."""
    said, all_of_them = [], int(chess.SquareSet(squares))
    if len(squares) < 2:
        return ""
    for mask, colour in _COLOUR.items():
        if len(squares) > 2 and not all_of_them & ~mask:
            without = [c for c in chess.COLORS if not board.pieces_mask(chess.BISHOP, c) & mask]
            said.append(f"{colour} squares" + "".join(
                f", and {voice.who(c)} {voice.have(c)} no bishop on that colour" for c in without))  # fmt: skip
    for file, mask in zip(chess.FILE_NAMES, chess.BB_FILES, strict=True):
        if not all_of_them & ~mask:
            said.append(f"on the {file} file, which is {_open(board, mask, voice)}")
    for color in chess.COLORS:
        king = board.king(color)
        if king is not None and not all_of_them & ~(chess.BB_KING_ATTACKS[king] | chess.BB_SQUARES[king]):
            said.append(f"beside {voice.whose(color)} king")
    all_are = "Both are" if len(squares) == 2 else "All of them are"
    return " ".join(f"{all_are} {one}." for one in said)


def without(board: chess.Board, square: chess.Square, voice: facts.Voice) -> str:
    """What a piece does where it stands, and what the other side could win if it were gone."""
    piece = board.piece_at(square)
    if piece is None or piece.piece_type == chess.KING:
        return ""
    name, us, them = facts.piece_on(board, square, voice), piece.color, not piece.color
    sees = board.attacks(square)
    guards = [s for s in sees & board.occupied_co[us] if s != board.king(us)]
    attacks = [s for s in sees & board.occupied_co[them] if s != board.king(them)]
    said = [f"{verb} {_list(board, squares, voice)}" for verb, squares in (("guards", guards), ("attacks", attacks))
            if squares]  # fmt: skip
    out = [f"{facts.capital(name)} on {chess.square_name(square)} {' and '.join(said)}."] if said else []
    now, gone = _with_the_move(board, them), board.copy(stack=False)
    gone.remove_piece_at(square)
    gone = _with_the_move(gone, them)
    if now.is_valid() and gone.is_valid():
        free = [s for s in guards if exchange.gain(gone, s) > exchange.gain(now, s)]
        if free:
            out.append(f"Without it {voice.who(them)} could win {_list(board, free, voice)}.")
    return " ".join(out)


def way(board: chess.Board, square: chess.Square, *, gone: bool) -> chess.Move | None:
    """The best move, by Stockfish, that takes the piece on a square or attacks it so that it has to do something, or
    that goes to an empty one. `gone` asks for a trade of the mover's own piece as well."""
    found = [m for m in board.legal_moves if m.promotion in (None, chess.QUEEN) and _does(board, m, square, gone=gone)]
    if len(found) < 2:
        return found[0] if found else None
    limit = chess.engine.Limit(depth=explain.EXTEND_DEPTH)
    return engine.analyse(board, limit, root_moves=found)["pv"][0]


def shown(board: chess.Board, squares: Sequence[chess.Square], voice: facts.Voice) -> dict:
    """The squares as `show_position` takes them: what looks at them as arrows, the player's in green, the other side's
    in red."""
    first = chess.WHITE if voice.player is None else voice.player
    looks = [(start, square, color) for square in squares for color in (first, not first)
             for start in board.attackers(color, square)]  # fmt: skip
    arrows = [{"from": chess.square_name(start), "to": chess.square_name(end), "tone": "good" if c == first else "bad"}
              for start, end, c in looks[: practice.MAX_ARROWS]]  # fmt: skip
    names = [chess.square_name(s) for s in squares[: practice.MAX_HIGHLIGHTS]]
    what = names[0] if len(names) == 1 else "these squares"
    some = "Some of what" if len(looks) > len(arrows) else "What"
    caption = f"{some} looks at {what}: {_whom(voice, first)} in green, {_whom(voice, not first)} in red."
    return {
        "fen": board.fen(), "caption": caption if looks else f"Nothing looks at {what}.", "arrows": arrows,
        "highlights": names,
    }  # fmt: skip


def _does(board: chess.Board, move: chess.Move, square: chess.Square, *, gone: bool) -> bool:
    piece, mover = board.piece_at(square), board.turn
    if move.to_square == square:
        return True
    if piece is None or piece.piece_type == chess.KING:
        return False
    worth = exchange.VALUES[piece.piece_type]
    if piece.color == mover:  # a piece of their own goes when it is traded for one like it
        if not gone or move.from_square != square:
            return False
        if taken := board.piece_type_at(move.to_square):
            return exchange.VALUES[taken] >= worth
        after = _after(board, move)
        likes = after.attacks(move.to_square) & after.occupied_co[not mover]
        return any(exchange.VALUES[after.piece_type_at(s) or 0] == worth for s in likes)
    after = _after(board, move)
    new = after.attackers(mover, square) & ~board.attackers(mover, square)
    return any(exchange.VALUES[after.piece_type_at(s) or 0] <= worth and after.piece_type_at(s) != chess.KING
               for s in new)  # fmt: skip


def _after(board: chess.Board, move: chess.Move) -> chess.Board:
    out = board.copy(stack=False)
    out.push(move)
    return out


def _with_the_move(board: chess.Board, color: chess.Color) -> chess.Board:
    return board.copy(stack=False) if board.turn == color else exchange._other_to_move(board)


def _can_be_won(board: chess.Board, square: chess.Square) -> bool:
    them = _with_the_move(board, not board.color_at(square))
    return them.is_valid() and exchange.gain(them, square) > 0


def _of_a_pawn(board: chess.Board, square: chess.Square, voice: facts.Voice) -> list[str]:
    color = board.color_at(square)
    assert color is not None
    file, name, said = chess.square_file(square), chess.square_name(square), []
    whose, file_name = facts.capital(voice.whose(color)), chess.FILE_NAMES[file]
    ahead = chess.SquareSet(s for s in chess.SQUARES if _rank(s, color) > _rank(square, color)
                            and abs(chess.square_file(s) - file) <= 1)  # fmt: skip
    if not ahead & board.pieces(chess.PAWN, not color):
        said.append(f"The pawn on {name} is a passed pawn.")
    if not _beside(file) & board.pieces_mask(chess.PAWN, color):
        beside = " or ".join(chess.FILE_NAMES[f] for f in (file - 1, file + 1) if 0 <= f <= 7)
        said.append(f"No pawn of {_whom(voice, color)} is on the {beside} file, so only pieces can guard {name}.")
    elif _rank(square, color) >= 2 and not _pawn_could_guard(board, square, color):
        said.append(f"{whose} pawns on the files beside it have gone past {name}, so only pieces can guard it.")
    if len(board.pieces(chess.PAWN, color) & chess.SquareSet(chess.BB_FILES[file])) > 1:
        said.append(f"{whose} pawns on the {file_name} file are doubled.")
    return said


def _pawn_could_guard(board: chess.Board, square: chess.Square, color: chess.Color) -> bool:
    """Whether a pawn guards the square or could still come to guard it by going forward."""
    pawns = board.pieces(chess.PAWN, color) & chess.SquareSet(_beside(chess.square_file(square)))
    return any(_rank(p, color) < _rank(square, color) for p in pawns)


def _beside(file: int) -> int:
    return sum(chess.BB_FILES[f] for f in (file - 1, file + 1) if 0 <= f <= 7)


def _rank(square: chess.Square, color: chess.Color) -> int:
    rank = chess.square_rank(square)
    return rank if color else 7 - rank


def _open(board: chess.Board, mask: int, voice: facts.Voice) -> str:
    have = [c for c in chess.COLORS if board.pieces_mask(chess.PAWN, c) & mask]
    if len(have) == 1:
        return f"half open: only {voice.whose(have[0])} pawns are on it"
    return "closed: both sides have a pawn on it" if have else "open"


# ---------- words ----------


def _whom(voice: facts.Voice, color: chess.Color) -> str:
    return {"you": "yours", "they": "theirs"}.get(voice.who(color), voice.whose(color))


def _named(board: chess.Board, squares: chess.SquareSet, voice: facts.Voice, verb: str) -> str:
    """`Your bishop on c4 and knight on f3 attack`."""
    return f"{facts.capital(_list(board, squares, voice))} {verb if len(squares) > 1 else f'{verb}s'}"


def _list(board: chess.Board, squares: chess.SquareSet | Sequence[chess.Square], voice: facts.Voice) -> str:
    """`your pawns on c4 and e4 and knight on c3`: pieces of one side, the ones that are worth least first."""
    out = []
    for kind in chess.PIECE_TYPES:
        if at := [chess.square_name(s) for s in squares if board.piece_type_at(s) == kind]:
            out.append(f"{chess.piece_name(kind)}{'s' if len(at) > 1 else ''} on {_and(at)}")
    return f"{voice.whose(board.color_at(next(iter(squares))) or chess.BLACK)} {_and(out)}"


def _and(words: Sequence[str]) -> str:
    return words[0] if len(words) == 1 else f"{', '.join(words[:-1])} and {words[-1]}"

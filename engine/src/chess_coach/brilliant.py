"""Brilliant moves: what makes a move one, what kind it is, and how hard it is to see.

The rule is this app's own, in words a player can check on the board (docs/api.md, "Brilliant"):

1. It gives something up. If the other side takes a piece, they come out at least 2 points ahead, after everything that
   can be taken in return. A pawn that becomes less than a queen gives up the queen it could have been.
2. It is a choice: not the answer to a check, and another legal move would have cost no more than a pawn, or at least 2
   points less. Beside a move that takes back, one that leaves the piece that took has lost it already.
3. It is clearly the best move: Stockfish puts it first, or as good as, and every other move well behind.
4. It is sound: the side that plays it is not worse against the best defence.
5. The game was not won anyway: the best other move leaves it open.

The first two are counted on the board, with no engine (`gift`). The other three need Stockfish (`judge`). A Lichess
puzzle passes those three by the way it was made: the answer wins or saves the game, every other move is far behind,
and the position before it was not won. So the puzzle library is only searched with the first two.
"""

from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache

import chess
import chess.engine

from chess_coach import events
from chess_coach.stockfish import score_cp, win_pct

VERSION = 4  # bump when the rule, the kinds or the score change, so that what was worked out with it is made again
LEAST = 2  # points given up
AS_GOOD = 2.0  # points of win chance: two searches of the best move can differ by that much
CLEAR = 5.0  # every other move is at least an inaccuracy
SOUND = 50.0
DEPTH = 18  # as deep as the game analysis

VALUES = events.EXCHANGE_VALUES
PIECES = events.PIECE_NAMES
Lead = tuple[str, str] | None  # the position before the last move, and that move


# ---------- what a move gives up ----------


@dataclass(frozen=True)
class Gift:
    cost: int  # points the other side is ahead when they take it
    take: chess.Move | None  # the taking move that costs the most, or None when only a queen was passed up


Taken = tuple[chess.Square | None, int]  # where the other side has just taken something, and what it was worth
NOTHING: Taken = (None, 0)


def _just_taken(board: chess.Board) -> Taken:
    if not board.move_stack:
        return NOTHING
    before = board.copy(stack=1)
    last = before.pop()
    return last.to_square, _won_by(before, last)


def _won_by(board: chess.Board, move: chess.Move, taken: Taken = NOTHING) -> int:
    """The points a move takes or makes at once. Taking back is the other half of a trade: it wins the difference, and
    never less than nothing, because what was lost before it is not this move's doing."""
    piece = board.piece_type_at(move.to_square)
    points = VALUES[piece] if piece else int(board.is_en_passant(move))
    if move.to_square == taken[0]:
        points = max(0, points - taken[1])
    return points + (VALUES[move.promotion] - 1 if move.promotion else 0)


def _owed(board: chess.Board, taken: Taken) -> int:
    """How far a move that does not take back is behind one that does: the piece that took, up to what it took.
    Nothing when no move can take it back."""
    square, points = taken
    if not points or not any(board.generate_legal_captures(chess.BB_ALL, chess.BB_SQUARES[square])):
        return 0
    return min(points, VALUES[board.piece_type_at(square)])


def _by_taking(board: chess.Board, enough: int = 100, deep: int = 4, taken: Taken = NOTHING) -> int:
    """How far the side to move comes out ahead when both sides only take, each free to stop. Need not be exact once it
    is `enough`."""
    best = 0
    takes = [(_won_by(board, move, taken), move.uci()) for move in board.generate_legal_captures()]
    for points, uci in sorted(takes, reverse=True):
        if points <= best or best >= enough:
            break
        board.push_uci(uci)
        best = max(best, points - (_by_taking(board, points - best, deep - 1) if deep else 0))
        board.pop()
    return best


def _in_reach(board: chess.Board, points: int) -> bool:
    """Whether the side to move attacks anything worth more than `points`. Quick, and settles most moves."""
    me, them = board.turn, not board.turn
    if board.pawns & board.occupied_co[me] & (chess.BB_RANK_7 if me else chess.BB_RANK_2):
        return True  # taking can make a queen as well
    return any(board.attackers_mask(me, square) for piece, value in VALUES.items() if value > points
               for square in board.pieces(piece, them))  # fmt: skip


def _cost(board: chess.Board, move: chess.Move, taken: Taken, over: int) -> Gift | None:
    """How far the other side can come out ahead by taking a piece after `move`, when that is more than `over`: what
    they take, less what `move` won and what can be taken in return."""
    won = _won_by(board, move, taken)
    after = board.copy(stack=False)
    after.push(move)
    if not _in_reach(after, won + over):
        return None
    found = None
    for take in list(after.generate_legal_captures(chess.BB_ALL, after.occupied & ~after.pawns)):
        ahead = _won_by(after, take) - won
        if ahead <= over:
            continue
        after.push(take)
        later = NOTHING if taken[0] in (move.to_square, take.to_square) else taken
        ahead -= _by_taking(after, enough=ahead - over, taken=later)
        after.pop()
        if ahead > over:
            over, found = ahead, Gift(ahead, take)
    return found


def gift(board: chess.Board, move: chess.Move) -> Gift | None:
    """What `move` gives up by choice, or None when that is too little or could not be helped.

    The board should carry the move before it, because taking back is not the same as taking."""
    if board.is_check():
        return None
    taken = _just_taken(board)
    found = _cost(board, move, taken, LEAST - 1)
    if move.promotion and move.promotion != chess.QUEEN:
        return found or Gift(VALUES[chess.QUEEN] - VALUES[move.promotion], None)
    if found is None:
        return None
    least = max(LEAST - 1, found.cost - LEAST)
    owed = _owed(board, taken) if move.to_square == taken[0] else 0
    others = (other for other in board.legal_moves if other != move)
    return found if any(_spares(board, other, taken, least, owed) for other in others) else None


def _spares(board: chess.Board, other: chess.Move, taken: Taken, least: int, owed: int) -> bool:
    """Whether `other` would have cost no more than `least`. Beside a move that takes back, one that does not is `owed`
    behind before anything else is taken, and what it takes back later then counts in full."""
    if not owed or other.to_square == taken[0]:
        return _cost(board, other, taken, least) is None
    return owed <= least and _cost(board, other, NOTHING, least - owed) is None


# ---------- kinds ----------

KINDS = {
    "underpromotion": (
        "Underpromotion",
        "A pawn becomes a knight, a bishop or a rook, because a queen is not as good.",
    ),
    "queen": ("Queen sacrifice", "The queen can be taken, and it works anyway."),
    "left": ("Piece left hanging", "A piece is left where it can be taken, and another one moves."),
    "exchange": ("Exchange sacrifice", "A rook takes a knight or a bishop and can be taken for it."),
    "check": ("Sacrifice with check", "A piece gives check where it can be taken."),
    "capture": ("Sacrifice by capture", "A piece takes something worth less than itself and can be taken for it."),
    "quiet": ("Quiet sacrifice", "A piece moves to where it can be taken, with no check and nothing taken."),
}  # in the order they are tried: a move is of the first kind that fits


def _kind(board: chess.Board, move: chess.Move, found: Gift) -> str:
    if move.promotion and move.promotion != chess.QUEEN:
        return "underpromotion"
    assert found.take is not None
    square, moved = found.take.to_square, board.piece_type_at(move.from_square)
    given = moved if square == move.to_square else board.piece_type_at(square)
    if given == chess.QUEEN:
        return "queen"
    if square != move.to_square:
        return "left"
    if given == chess.ROOK and board.piece_type_at(square) in (chess.KNIGHT, chess.BISHOP):
        return "exchange"
    if board.gives_check(move):
        return "check"
    return "capture" if board.is_capture(move) else "quiet"


# ---------- how hard it is to see ----------

# How many rating points each trait of the move adds to a puzzle, fitted on 9,488 library puzzles that pass `gift`, with
# the length of the solution, mates and endgames allowed for (engine/README.md, "Brilliant moves"). A move that gives
# check and has none of them is the easiest kind to find.
TRAITS = {
    "underpromotion": (220, "A pawn nearly always becomes a queen."),
    "quiet": (260, "It gives no check and takes nothing."),
    "no_check": (100, "It gives no check."),
    "beside_king": (140, "It goes right next to the other king."),
    "passes_up": (90, "There was something to win by simply taking."),
    "pawn": (70, "A pawn can take the {given}."),
    "backwards": (60, "The {moved} goes backwards."),
    "left": (40, "The piece that can be taken is not the one that moves."),
    "unguarded": (40, "Nothing guards the {given}."),
}
HARDEST = 500  # the traits together: about one move in a thousand has more


def _traits(board: chess.Board, move: chess.Move, found: Gift) -> list[str]:
    me, moved = board.turn, board.piece_type_at(move.from_square)
    after = board.copy(stack=False)
    after.push(move)
    check, capture = after.is_check(), board.is_capture(move)
    king = after.king(not me)
    ranks = chess.square_rank(move.to_square) - chess.square_rank(move.from_square)
    have = {
        "underpromotion": move.promotion not in (None, chess.QUEEN),
        "quiet": not check and not capture,
        "no_check": not check and capture,
        "beside_king": king is not None and chess.square_distance(move.to_square, king) == 1,
        "passes_up": _by_taking(board.copy(stack=False)) >= max(LEAST, _won_by(board, move) + 1),
        "backwards": moved != chess.PAWN and (ranks < 0 if me else ranks > 0),
    }
    if found.take is not None:
        have["pawn"] = after.piece_type_at(found.take.from_square) == chess.PAWN
        have["left"] = found.take.to_square != move.to_square
        have["unguarded"] = not after.attackers_mask(me, found.take.to_square)
    return [name for name in TRAITS if have.get(name)]


def _score(traits: list[str]) -> int:
    """How hard the move is to see, 0 to 100."""
    return min(100, round(100 * sum(TRAITS[name][0] for name in traits) / HARDEST))


def look(board: chess.Board, move: chess.Move) -> tuple[str, int] | None:
    """The kind and the score of a move that gives something up by choice, or None. What the index keeps."""
    found = gift(board, move)
    return (_kind(board, move, found), _score(_traits(board, move, found))) if found else None


def set_up(fen: str, lead: Lead = None) -> chess.Board:
    """The position, with the move that led to it when that is known."""
    if lead is None:
        return chess.Board(fen)
    board = chess.Board(lead[0])
    board.push_uci(lead[1])
    return board


@lru_cache(maxsize=4096)
def _described(fen: str, uci: str, lead: Lead) -> dict | None:
    board, move = set_up(fen, lead), chess.Move.from_uci(uci)
    found = gift(board, move)
    if found is None:
        return None
    after = board.copy(stack=False)
    after.push(move)
    square = found.take.to_square if found.take else move.to_square
    given = PIECES[after.piece_type_at(square)]
    traits = _traits(board, move, found)
    kind = _kind(board, move, found)
    said = {"given": given, "moved": PIECES[board.piece_type_at(move.from_square)]}
    reasons = [TRAITS[name][1].format(**said) for name in traits[:3]]
    if found.take:
        reasons.append(f"At first sight it just loses the {given}.")
    return {
        "kind": kind, "title": KINDS[kind][0], "gives": given if found.take else None,
        "square": chess.square_name(square), "cost": found.cost, "score": _score(traits), "reasons": reasons,
    }  # fmt: skip


def describe(fen: str, uci: str, lead: Lead = None) -> dict | None:
    """The API's `Brilliant` for a move already known to be clearly best, sound and needed, or None when it gives
    nothing up. The caller gets the kept object, so it must not change it."""
    return _described(fen, uci, lead)


# ---------- the rule, with Stockfish ----------

Search = Callable[..., list[chess.engine.InfoDict]]  # (board, multipv=) at DEPTH or deeper, best line first


@dataclass(frozen=True)
class Verdict:
    """Whether a move is brilliant. `fails` says which part of the rule it breaks, as the end of a sentence."""

    fails: str | None
    win_after: float | None = None  # the mover's win chance after the move, and after the best other one
    win_otherwise: float | None = None


def judge(board: chess.Board, move: chess.Move, search: Search) -> Verdict:
    """The whole rule. Stockfish is only asked when the move gives something up."""
    if gift(board, move) is None:
        if _cost(board, move, _just_taken(board), LEAST - 1) is None:
            return Verdict("it gives nothing up")
        return Verdict("it answers a check" if board.is_check() else "what it leaves could not be saved anyway")
    win = {info["pv"][0]: win_pct(score_cp(info["score"], board.turn)) for info in search(board, multipv=2)}
    best, after = max(win.values()), win.pop(move, None)
    if after is None or after < best - AS_GOOD:
        return Verdict("there is a better move")
    otherwise = max(win.values(), default=0.0)
    fails = None
    if after < SOUND:
        fails = "it leaves you worse against the best defence"
    elif otherwise >= events.DECIDED_ABOVE:
        fails = "the game was won without it"
    elif after - otherwise < CLEAR:
        fails = "another move is about as good"
    return Verdict(fails, after, otherwise)

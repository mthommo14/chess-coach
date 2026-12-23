"""Endgames to play out against Stockfish: "set up a rook endgame and make me win it".

A won or a level endgame comes from the Lichess library, so it is one that people really reached, at about the
player's strength. The basic mates are set up here, because any legal position of theirs will do. Every one is checked
with Stockfish before the player is told it can be won or held.
"""

import random
from dataclasses import dataclass

import chess
import chess.engine

from chess_coach import events, queries, training
from chess_coach.coach import engine
from chess_coach.stockfish import MATE_CP, win_pct

GOALS = ("win", "draw")
ENDGAMES = {  # as the coach asks for it: (what it is called, its theme in the library)
    "pawn": ("pawn endgame", "pawnEndgame"),
    "rook": ("rook endgame", "rookEndgame"),
    "knight": ("knight endgame", "knightEndgame"),
    "bishop": ("bishop endgame", "bishopEndgame"),
    "queen": ("queen endgame", "queenEndgame"),
    "queen_and_rook": ("endgame with queens and rooks", "queenRookEndgame"),
}
MATES = {  # as the coach asks for it: (what you mate with, the pieces)
    "queen_mate": ("a queen", (chess.QUEEN,)),
    "rook_mate": ("a rook", (chess.ROOK,)),
    "two_rooks_mate": ("two rooks", (chess.ROOK, chess.ROOK)),
    "two_bishops_mate": ("two bishops", (chess.BISHOP, chess.BISHOP)),
    "bishop_knight_mate": ("bishop and knight", (chess.BISHOP, chess.KNIGHT)),
}
PAWN_GAME = "pawn_game"
KINDS = (*ENDGAMES, *MATES, PAWN_GAME)

LOOKED_AT = 12  # positions from the library that Stockfish may turn down
POPULAR = 80
LIMIT = chess.engine.Limit(depth=18, time=1.5)
AT_ONCE = 8  # moves by both sides: a piece won in as many is a puzzle, and not an endgame to play out
WON, LEVEL = 85.0, (40.0, 60.0)  # the player's win chance
_THEME = {"win": "crushing", "draw": "equality"}  # Lichess's words for a puzzle that wins and one that holds


class SetupError(ValueError):
    """There is no such position to give, in words the player can read."""


@dataclass(frozen=True)
class Setup:
    title: str
    fen: str
    color: str
    goal: str


def find(kind: str, goal: str = "win") -> Setup:
    """A new position each time, with the player to move."""
    if kind not in KINDS or goal not in GOALS:
        raise SetupError(f"There is an endgame for each of these: {', '.join(KINDS)}; to {' or '.join(GOALS)}.")
    if kind == PAWN_GAME:  # nobody has to win it: it is a first game for a child, and the path has it too
        return Setup("A game with pawns only", "4k3/pppppppp/8/8/8/8/PPPPPPPP/4K3 w - - 0 1", "white", "queen")
    if kind in MATES:
        if goal != "win":
            raise SetupError("A basic mate is there to be won.")
        return _mate(*MATES[kind])
    return _from_the_library(*ENDGAMES[kind], goal)


def _from_the_library(name: str, theme: str, goal: str) -> Setup:
    low, high = training.rating_band()
    for band in ((low, high), (None, None)):
        found, _ = queries.search_library([theme, _THEME[goal]], rating_min=band[0], rating_max=band[1],
                                          min_popularity=POPULAR, limit=LOOKED_AT)  # fmt: skip
        for puzzle in found:
            board = chess.Board(puzzle["fen"])
            if _holds(board, goal):
                title = f"{'Win' if goal == 'win' else 'Hold'} the {name}"
                return Setup(title, board.fen(), puzzle["orientation"], goal)
    raise SetupError(f"There is no {name} to {goal} in the puzzle library here.")


def _holds(board: chess.Board, goal: str) -> bool:
    """Whether the side to move has what it is told it has, and has to play for it."""
    found = engine.analyse(board, LIMIT)
    win = win_pct(found["score"].pov(board.turn).score(mate_score=MATE_CP))
    if not (win >= WON if goal == "win" else LEVEL[0] <= win <= LEVEL[1]):
        return False
    later = board.copy(stack=False)
    for move in found.get("pv", [])[:AT_ONCE]:
        later.push(move)
    return _pieces(later) == _pieces(board)


def _pieces(board: chess.Board) -> int:
    """How far White is ahead in pieces, in pawns, without the pawns themselves."""
    return sum(
        events.EXCHANGE_VALUES[p.piece_type] * (1 if p.color else -1)
        for p in board.piece_map().values()
        if p.piece_type not in (chess.PAWN, chess.KING)
    )


def _mate(name: str, pieces: tuple[chess.PieceType, ...], rng: random.Random | None = None) -> Setup:
    rng = rng or random.Random()
    while True:
        squares = rng.sample(chess.SQUARES, 2 + len(pieces))
        board = chess.Board(None)
        board.set_piece_at(squares[0], chess.Piece(chess.KING, chess.WHITE))
        board.set_piece_at(squares[1], chess.Piece(chess.KING, chess.BLACK))
        for square, kind in zip(squares[2:], pieces, strict=True):
            board.set_piece_at(square, chess.Piece(kind, chess.WHITE))
        if _fair(board, squares[2:], pieces) and _holds(board, "win"):
            return Setup(f"Mate with {name}", board.fen(), "white", "win")


def _fair(board: chess.Board, squares: list[int], pieces: tuple[chess.PieceType, ...]) -> bool:
    """A legal start in which nothing hangs, there is no mate at once and two bishops stand on both colours."""
    if not board.is_valid() or any(board.is_attacked_by(chess.BLACK, s) for s in squares):
        return False
    if pieces == (chess.BISHOP, chess.BISHOP) and len({chess.BB_SQUARES[s] & chess.BB_LIGHT_SQUARES > 0
                                                       for s in squares}) == 1:  # fmt: skip
        return False
    for move in board.legal_moves:
        after = board.copy(stack=False)
        after.push(move)
        if after.is_checkmate():
            return False
    return True

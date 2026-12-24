"""Stockfish's steps of strength as an opponent, from someone's first games to all it has.

The upper steps are Stockfish's own Skill Level at a small depth. It has nothing for a beginner: even its lowest level
sees every capture and rarely leaves a piece to be taken. So the lower steps make the mistakes a beginner makes, on
purpose. Stockfish looks at every legal move at a small depth, and then the opponent

- does not think of some of its moves at all (`thinks_of`), though it always sees that it can take back;
- does not see what some moves run into (`sees`): the threat it overlooks is overlooked for every move that allows it,
  and a move whose point comes later is overlooked in the same way;
- likes one harmless move better than another for no good reason (`taste`).

What it overlooks looks to it like an ordinary move, plus whatever it takes. So most of its moves are sensible, and
now and then it leaves a piece hanging, takes a guarded pawn with its queen, or misses a mate.

The browser gets the table from `GET /api/steps` and plays by the same rules in
`app/src/features/desktop/engine/steps.ts`. `experiments/strength.py` measures them, and engine/README.md has the
results.
"""

import random
import statistics
from collections.abc import Callable
from dataclasses import asdict, dataclass

import chess
import chess.engine

from chess_coach import exchange
from chess_coach.coach import engine

REPLY_SECONDS = 5.0  # a slow computer answers a little weaker rather than late


@dataclass(frozen=True)
class Beginner:
    depth: int  # how far Stockfish looks at each legal move
    thinks_of: float  # the chance that it thinks of a move
    sees: float  # the chance that it sees what a move runs into, or leads to
    taste: int  # centipawns, the spread of its likes and dislikes


@dataclass(frozen=True)
class Skill:
    depth: int
    skill: int  # Stockfish's Skill Level, 0 to 20


LEVELS: dict[int, Beginner | Skill] = {
    1: Beginner(depth=4, thinks_of=0.45, sees=0.4, taste=60),
    2: Beginner(depth=4, thinks_of=0.65, sees=0.7, taste=50),
    3: Beginner(depth=4, thinks_of=0.85, sees=0.86, taste=40),
    4: Skill(depth=3, skill=0),
    5: Skill(depth=5, skill=2),
    6: Skill(depth=6, skill=5),
    7: Skill(depth=8, skill=8),
    8: Skill(depth=10, skill=12),
    9: Skill(depth=13, skill=16),
    10: Skill(depth=16, skill=20),
}

VALUE = {piece: 100 * pawns for piece, pawns in exchange.VALUES.items()}  # in centipawns
MATE = 5000  # centipawns for a mate, which nothing else is worth
SOONER = 200  # and for each move it comes earlier, which is more than any taste
NOTICEABLE = 100  # a move that turns out this much better or worse than it looks has something to see
FEELING = 100  # how much of a position's score, beyond the count of the pieces, anybody feels


@dataclass(frozen=True)
class Look:
    """One legal move as Stockfish sees it."""

    move: chess.Move
    score: int  # centipawns for the side to move
    reply: chess.Move | None  # the best answer to it


def table() -> list[dict]:
    """The steps for the browser, which plays them itself."""
    return [{"step": n, **asdict(step)} for n, step in LEVELS.items()]


def reply(board: chess.Board, level: int) -> chess.Move:
    """The opponent's move at this step."""
    step = LEVELS[level]
    limit = chess.engine.Limit(depth=step.depth, time=REPLY_SECONDS)
    if isinstance(step, Skill):
        return engine.play(board, limit, {"Skill Level": step.skill})
    found = engine.analyse(board, limit, multipv=board.legal_moves.count())
    looks = [
        Look(info["pv"][0], _score(info["score"], board.turn), info["pv"][1] if len(info["pv"]) > 1 else None)
        for info in found
    ]
    return pick(board, looks, step, random.random, random.gauss)


def pick(board: chess.Board, looks: list[Look], step: Beginner, chance: Callable[[], float],
         gauss: Callable[[float, float], float]) -> chess.Move:  # fmt: skip
    """The move a beginner plays, from what Stockfish sees in each of them."""
    back = board.peek().to_square if board.move_stack else None
    thought_of = [k for k in looks if (k.move.to_square == back and gain(board, k.move)) or chance() < step.thinks_of]
    thought_of = thought_of or looks

    # What the position looks like without seeing anything: the pieces, and a feeling for the rest.
    pieces = _pieces(board)
    best = max(k.score for k in looks)
    looks_like = pieces + max(-FEELING, min(FEELING, best - pieces))
    harmless = [best - k.score for k in looks if best - k.score < NOTICEABLE]
    ordinary = statistics.median(harmless)

    seen: dict[chess.Move, bool] = {}

    def worth(look: Look) -> float:
        score, on_the_face = look.score, looks_like + gain(board, look.move)
        if abs(score - on_the_face) >= NOTICEABLE and look.reply is not None:
            # One threat is seen or overlooked once, whichever move allows it.
            what = look.reply if score < on_the_face else look.move
            if what not in seen:
                seen[what] = chance() < step.sees
            if not seen[what]:
                score = on_the_face - ordinary
        return score + gauss(0, step.taste)

    return max(thought_of, key=worth).move


def _score(found: chess.engine.PovScore, side: chess.Color) -> int:
    score = found.pov(side)
    n = score.mate()
    if n is None:
        return score.score()
    return MATE - SOONER * n if n > 0 else -MATE - SOONER * n


def _pieces(board: chess.Board) -> int:
    """How far the side to move is ahead by the count of the pieces, in centipawns."""
    return sum(VALUE[p.piece_type] * (1 if p.color == board.turn else -1) for p in board.piece_map().values())


def gain(board: chess.Board, move: chess.Move) -> int:
    """What the move takes, and what a promotion adds, at first sight."""
    taken = chess.PAWN if board.is_en_passant(move) else board.piece_type_at(move.to_square)
    return (VALUE[taken] if taken else 0) + (VALUE[move.promotion] - VALUE[chess.PAWN] if move.promotion else 0)

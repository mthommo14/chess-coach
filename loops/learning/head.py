"""The made-up learner of the measure `learn`: how well they see, what they are blind to, and what they still know of a
puzzle they have met.

Nothing in it knows how the app chooses its puzzles. The moves come from Stockfish held back in the way of
`chess_coach.steps`: it does not think of some moves, and does not see what some of them run into. So how hard a puzzle
is comes out of the position and not out of its rating, and a puzzle with a higher rating is solved less often
(loops/learn.md has the numbers).

What the learner forgets follows the simple curve that spaced repetition goes by: half of it is gone after `half` days,
and a meeting that goes well makes that time longer, the more so the closer to forgetting it was. That is a model from
the research on memory and nothing that was seen in this app's players.
"""

import random
from collections import Counter
from dataclasses import dataclass, field

import chess
import chess.engine
from chess_coach import steps, stockfish

BLIND = 0.6  # how much of their sight is left for the kinds of moves they keep overlooking
FIRST_HALF = 2.0  # days until half of what they were shown is gone
GROWS = 1.5  # by how much a good meeting at the right time makes that longer
LATER = 14  # days after the last visit, when it is asked what is left
TRIES = 24  # how often a position is looked at to say how likely they are to solve it


@dataclass(frozen=True)
class Sight:
    """How well somebody sees, as a step of Stockfish between the ones the app has."""

    depth: int
    thinks_of: float
    sees: float
    taste: int

    def step(self, share: float = 1.0) -> steps.Beginner:
        return steps.Beginner(self.depth, self.thinks_of * share, self.sees * share, self.taste)


SIGHT = {
    "weak": Sight(4, 0.70, 0.72, 50),
    "club": Sight(4, 0.90, 0.86, 40),
    "strong": Sight(6, 0.95, 0.93, 25),
}


@dataclass
class Trace:
    """What is left of one puzzle: when it was met last, and in how many days half of it is gone."""

    on: float
    half: float

    def left(self, day: float) -> float:
        return 0.5 ** (max(0.0, day - self.on) / self.half)

    def met(self, day: float, knew: bool) -> None:
        """Shown again. Two meetings on the same day are worth hardly more than one."""
        if knew:
            self.half *= 1 + GROWS * min(1.0, (day - self.on) / self.half)
        self.on = day


@dataclass
class Learner:
    sight: Sight
    blind: frozenset[str]  # Lichess themes
    seed: int
    traces: dict[str, Trace] = field(default_factory=dict)
    met: Counter = field(default_factory=Counter)
    _looks: dict = field(default_factory=dict)
    _engine: stockfish.Engine | None = None

    # ---------- moves ----------

    def _seen(self, board: chess.Board) -> list[steps.Look]:
        """What Stockfish sees in each legal move, looked at once for each position."""
        key = (board.epd(), self.sight.depth)
        if key not in self._looks:
            self._engine = self._engine or stockfish.Engine()
            limit = chess.engine.Limit(depth=self.sight.depth)
            found = self._engine.analyse(board, limit, multipv=board.legal_moves.count())
            self._looks[key] = [
                steps.Look(i["pv"][0], steps._score(i["score"], board.turn), i["pv"][1] if len(i["pv"]) > 1 else None)
                for i in found
            ]
        return self._looks[key]

    def _pick(self, board: chess.Board, luck: random.Random, without: frozenset[str], themes: frozenset[str]) -> str:
        looks = [k for k in self._seen(board) if k.move.uci() not in without] or self._seen(board)
        share = BLIND if themes & self.blind else 1.0
        return steps.pick(board, looks, self.sight.step(share), luck.random, luck.gauss).uci()

    def move(self, board: chess.Board, *what: object, without: frozenset[str] = frozenset(),
             themes: frozenset[str] = frozenset()) -> str:  # fmt: skip
        """Their move here. The luck hangs on the position and on `what`, so that the same player does the same thing in
        the same place in both versions of the app."""
        return self._pick(board, random.Random(f"{self.seed}:{board.epd()}:{what}"), without, themes)

    def chance(self, puzzle: dict) -> float:
        """How likely they are to solve it at the first try when they have never met it."""
        themes, right = frozenset(puzzle["themes"]), 0
        for n in range(TRIES):
            luck, board = random.Random(f"{puzzle['id']}:{n}"), chess.Board(puzzle["fen"])
            for i, wanted in enumerate(line_of(puzzle)):
                if i % 2 == 0 and not is_right(puzzle, i, board, self._pick(board, luck, frozenset(), themes)):
                    break
                board.push_uci(wanted)
            else:
                right += 1
        return right / TRIES

    # ---------- memory ----------

    def begins(self, puzzle: str, day: float) -> bool:
        """They meet it now. Whether they still know the answer."""
        self.met[puzzle] += 1
        trace = self.traces.get(puzzle)
        return trace is not None and random.Random(f"{self.seed}:{puzzle}:{day:.0f}").random() < trace.left(day)

    def ends(self, puzzle: str, day: float, knew: bool) -> None:
        if puzzle in self.traces:
            self.traces[puzzle].met(day, knew)
        else:
            self.traces[puzzle] = Trace(day, FIRST_HALF)

    def close(self) -> None:
        if self._engine:
            self._engine.quit()


def line_of(puzzle: dict) -> list[str]:
    """The moves from the puzzle's position that solve it, theirs and the answers."""
    return [m["uci"] for m in puzzle["solution"]] or [puzzle["acceptable"][0]["uci"]]


def is_right(puzzle: dict, at: int, board: chess.Board, uci: str) -> bool:
    """Whether the app takes this move, by the contract: the move of the solution, another mate, or one of those that
    are as good."""
    if puzzle["kind"] == "safe_move":
        return uci in {m["uci"] for m in puzzle["acceptable"]}
    after = board.copy(stack=False)
    after.push_uci(uci)
    return uci == puzzle["solution"][at]["uci"] or after.is_checkmate()

"""The steps of Stockfish that play like a beginner: what they overlook, and what they never do."""

import chess
import chess.engine

from chess_coach import steps
from chess_coach.steps import Beginner, Look

QUEEN_AND_A_GUARDED_PAWN = "4k3/2p5/3p4/8/8/8/8/3QK3 w - - 0 1"


def look(board: chess.Board, san: str, score: int, reply: str | None = None) -> Look:
    move = board.parse_san(san)
    board.push(move)
    answer = board.parse_san(reply) if reply else None
    board.pop()
    return Look(move, score, answer)


def pick(board: chess.Board, looks: list[Look], step: Beginner) -> str:
    return board.san(steps.pick(board, looks, step, lambda: 0.5, lambda middle, spread: middle))


def test_a_beginner_takes_a_guarded_pawn_when_it_does_not_see_the_answer():
    board = chess.Board(QUEEN_AND_A_GUARDED_PAWN)
    looks = [look(board, "Kd2", 700, "Kd7"), look(board, "Qe2+", 690, "Kd7"), look(board, "Qxd6", -100, "cxd6")]
    assert pick(board, looks, Beginner(4, thinks_of=1, sees=0, taste=0)) == "Qxd6"
    assert pick(board, looks, Beginner(4, thinks_of=1, sees=1, taste=0)) == "Kd2"


def test_a_beginner_that_thinks_of_nothing_still_takes_back():
    board = chess.Board("4k3/8/8/3p4/4P3/3P4/8/4K3 b - - 0 1")
    board.push_san("dxe4")
    looks = [look(board, "Ke2", -100, "Kd7"), look(board, "dxe4", 100, "Kd7")]
    assert pick(board, looks, Beginner(4, thinks_of=0, sees=0, taste=0)) == "dxe4"


def test_a_quicker_mate_is_worth_more_than_any_taste():
    in_one, in_two = (chess.engine.PovScore(chess.engine.Mate(n), chess.WHITE) for n in (1, 2))
    apart = steps._score(in_one, chess.WHITE) - steps._score(in_two, chess.WHITE)
    tastes = [step.taste for step in steps.LEVELS.values() if isinstance(step, Beginner)]
    assert apart >= 3 * max(tastes)
    assert steps._score(in_one, chess.BLACK) < steps._score(in_two, chess.BLACK) < 0


def test_the_browser_gets_every_step_in_order():
    table = steps.table()
    assert [one["step"] for one in table] == list(range(1, 11))
    assert table[0] == {"step": 1, "depth": 4, "thinks_of": 0.45, "sees": 0.4, "taste": 60}
    assert table[9] == {"step": 10, "depth": 16, "skill": 20}


def test_what_a_move_takes_at_first_sight():
    board = chess.Board("1n2k3/P7/8/3pP3/8/8/8/4K3 w - d6 0 1")
    worth = {san: steps.gain(board, board.parse_san(san)) for san in ("exd6", "axb8=Q", "a8=Q", "Ke2")}
    assert worth == {"exd6": 100, "axb8=Q": 1100, "a8=Q": 800, "Ke2": 0}

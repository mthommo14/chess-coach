"""Questions as a player types them, answered by code and the real Stockfish without a model.

Each one is a slip a coach once made: the position is the one it happened in."""

import chess
import pytest

from chess_coach.coach import board, engine, first, ready, tools


@pytest.fixture(autouse=True)
def fresh_memory():
    board.forget_all()
    yield
    board.forget_all()


@pytest.fixture(scope="module", autouse=True)
def stop_engine():
    yield
    engine.close()


class Talk:
    """A conversation over one position, in which every question has to be answered without a model."""

    def __init__(self, fen: str):
        self.told: list[dict] = []
        self.color = chess.Board(fen).turn
        self.seen = board.parse_state({
            "mode": "free", "event_id": None, "puzzle": None, "lesson": None, "game": None,
            "orientation": "white" if self.color else "black", "start_fen": fen, "moves": [], "fen": fen,
            "answer": None,
        })  # fmt: skip

    def ask(self, message: str) -> str | None:
        board.describe(self.seen, "s1")
        board.sit("s1", self.color, None)
        fresh = []
        for call in first.calls(message, self.seen):
            spec = next(s for s in tools.specs("app") if s.name == call.tool)
            payload, ok = tools.call(spec, call.args, "s1", board=True)
            assert ok, payload
            fresh.append(payload)
        said = ready.answer(message, fresh, self.told, first.opening(message, self.seen))
        self.told += fresh
        return said


def test_taking_back_something_the_line_leaves_alone(built):
    # 8...cxd4 takes a pawn, and Stockfish's line goes on without taking back: 9.Nxd4 loses the knight.
    talk = Talk("rnbqk1nr/1p3ppp/p3p3/2ppP3/3P4/P1b2N2/1PPB1PPP/R2QKB1R w KQkq - 0 8")
    talk.ask("why is b4 bad")
    said = talk.ask("why cant i just take back after that")
    assert said == "You can take back, but it costs you: after Nxd4 and Bxd4, they win a knight for a pawn."


def test_taking_back_when_the_reply_attacks_another_piece(built):
    # 13...g5 takes nothing. It attacks the bishop on h4, which is taken later in the line.
    talk = Talk("r3kb1r/ppp2pp1/2b1q2p/3pPn2/3Q3B/2P2N2/PP1N1PPP/R4RK1 w kq - 6 13")
    first_said = talk.ask("why is Qg4 bad")
    assert "13...g5" in first_said
    said = talk.ask("why cant i just take back after that")
    assert "nothing to take back" not in said.lower()
    assert said == "You can take back, but it costs you: after gxh4 and Nxh4, they win a bishop for a pawn."


def test_a_free_piece_is_named_and_not_the_whole_line(built):
    # The knight on h6 has no guard. More comes off later in the line, which is not what 19.Bxh6 takes.
    talk = Talk("4k1r1/pp3pBp/2p1p2n/b7/3P4/P1N4P/1P3PP1/4R1K1 w - - 1 19")
    said = talk.ask("why is Be5 bad")
    assert "a bishop and a pawn" not in said
    assert "misses their knight on h6, which nothing guards" in said
    assert "19.Bxh6 was better: it takes their knight on h6 for free." in said

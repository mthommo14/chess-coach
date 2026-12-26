"""Runs the server of a checkout on the day that the measure says, and with the same luck each time.

`visits.py` hands the text of this file to the Python of the checkout. The day comes with each request, in the header
X-Learner-Now (milliseconds since 1970). Whatever the app draws by lot depends on where it draws it, on how often it has
drawn there and on LEARNER_SEED, so that two checkouts give the same player the same puzzles as long as they ask for
them in the same way.

Stockfish is given no time but only a depth, because what it finds in a time hangs on what else the computer does. That
depth is a little less than the app asks for, because eight servers share the computer.

No model can be asked: what the app answers by itself works, such as the steps of a lesson, and any other question ends
with an error. Without this the server would use Claude on the login of this computer, once when it starts already.
"""

import dataclasses
import datetime
import hashlib
import os
import random
import secrets
import sys
import threading
import time
from collections import Counter

import chess.engine
import claude_agent_sdk
import duckdb  # noqa: F401  these three look at the real clock, so they have to be here before it is changed
import pydantic  # noqa: F401
import uvicorn

DEEPEST = 16
_real, _now = datetime.datetime, time.time
_ahead = float(os.environ["LEARNER_NOW"]) - _now()
_seed, _drawn, _lock = os.environ["LEARNER_SEED"], Counter(), threading.Lock()


class _Same(type):
    def __instancecheck__(cls, one: object) -> bool:
        return isinstance(one, _real)


class _Datetime(_real, metaclass=_Same):
    @classmethod
    def now(cls, tz=None):
        return _real.fromtimestamp(time.time(), tz)


def _luck() -> random.Random:
    """The next draw of whoever asks for it."""
    asks = sys._getframe(2)
    where = f"{asks.f_code.co_filename.replace(os.sep, '/').split('/src/')[-1]}:{asks.f_code.co_name}"
    with _lock:
        _drawn[where] += 1
        return random.Random(hashlib.sha256(f"{_seed}:{where}:{_drawn[where]}".encode()).digest())


def _token_hex(nbytes: int | None = None) -> str:
    return _luck().randbytes(nbytes or 32).hex()


def _by_lot(how: str):
    """`random.<how>` with the luck of its place."""
    return lambda *given, **named: getattr(_luck(), how)(*given, **named)


def _without_time(search):
    def asked(self, board, limit, *given, **named):
        if limit is not None and limit.depth is not None:
            limit = dataclasses.replace(limit, time=None, depth=min(limit.depth, DEEPEST))
        return search(self, board, limit, *given, **named)

    return asked


class _Nobody(claude_agent_sdk.ClaudeSDKClient):
    """Says that it is there, which the server asks once, and has no answer to anything else."""

    async def connect(self, *_, **__) -> None:
        self._asked = ""

    async def query(self, prompt, *_, **__) -> None:
        self._asked = str(prompt)

    async def receive_response(self):
        there = self._asked.endswith("the single word: ready")
        yield claude_agent_sdk.ResultMessage(
            subtype="success" if there else "error_during_execution", duration_ms=1, duration_api_ms=1,
            is_error=not there, num_turns=1, session_id="nobody",
        )  # fmt: skip

    async def disconnect(self) -> None:
        pass


def app():
    from chess_coach.server import create_app

    made = create_app()

    async def on_its_day(scope, receive, send):
        global _ahead
        if said := dict(scope.get("headers") or ()).get(b"x-learner-now"):
            _ahead = int(said) / 1000 - _now()
        await made(scope, receive, send)

    return on_its_day


if __name__ == "__main__":
    time.time = lambda: _now() + _ahead
    datetime.datetime = _Datetime
    secrets.token_hex, secrets.choice = _token_hex, _by_lot("choice")
    for how in ("random", "gauss", "choice", "choices", "sample", "shuffle", "randint", "uniform"):
        setattr(random, how, _by_lot(how))
    for how in ("analysis", "play"):
        setattr(chess.engine.SimpleEngine, how, _without_time(getattr(chess.engine.SimpleEngine, how)))
    claude_agent_sdk.ClaudeSDKClient = _Nobody
    uvicorn.run(app(), host="127.0.0.1", port=int(sys.argv[1]), log_level="warning")

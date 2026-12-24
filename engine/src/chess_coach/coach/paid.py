"""What every paid call has in common: what a day may cost, and for OpenRouter the key and who may see what is sent.

The most a call can cost is set aside before it is made (`set_aside`), and when the calls since midnight UTC leave no
room for that, it is not made. Claude counts too when an API key pays for it and not the plan (`chat.py`).
"""

import asyncio
import contextlib
import os
from collections.abc import AsyncIterator

from pydantic import BaseModel

from chess_coach import state

API = "https://openrouter.ai/api/v1"
# What every provider must agree to, also one that OpenRouter picks itself: a player's games and questions are not kept
# after the answer, and nobody learns from them.
PRIVACY = {"zdr": True, "data_collection": "deny"}
DAILY_USD = 1.0
UNPRICED_USD = 0.01  # what a call counts as when its price is not reported: unknown is not free


class Usage(BaseModel):
    """What a reply says that the call cost, when it does."""

    cost: float | None = None


class OverBudgetError(RuntimeError):
    """The day's money for the coach is spent."""


def daily_usd() -> float:
    return float(os.environ.get("CHESS_COACH_DAILY_USD") or DAILY_USD)


class Call:
    """One call that money is set aside for. `cost` is what it cost, once that is known."""

    cost: float | None = None


@contextlib.asynccontextmanager
async def set_aside(most: float) -> AsyncIterator[Call]:
    """Set the most that a call can cost aside before it is made, and put what it cost in its place when it is over.
    Raises OverBudgetError when the day has no room for it. A call that never says what it cost has cost the most."""
    reserved = await asyncio.to_thread(state.reserve_spend, most, daily_usd())
    if reserved is None:
        raise OverBudgetError
    call = Call()
    try:
        yield call
    finally:
        if call.cost is not None:
            await asyncio.to_thread(state.settle_spend, reserved, call.cost)


def headers() -> dict[str, str]:
    key = os.environ.get("OPENROUTER_API_KEY")
    if not key:
        raise RuntimeError("OPENROUTER_API_KEY is not set.")
    return {"Authorization": f"Bearer {key}"}

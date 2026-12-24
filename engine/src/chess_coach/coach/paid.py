"""What every paid call to OpenRouter has in common: the key, who may see what is sent, and what a day may cost.

The most a call can cost is set aside before it is made (`state.reserve_spend`), and when the calls since midnight UTC
leave no room for that, it is not made.
"""

import os

from pydantic import BaseModel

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


def headers() -> dict[str, str]:
    key = os.environ.get("OPENROUTER_API_KEY")
    if not key:
        raise RuntimeError("OPENROUTER_API_KEY is not set.")
    return {"Authorization": f"Bearer {key}"}

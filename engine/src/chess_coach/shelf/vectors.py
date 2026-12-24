"""What a text means, as a list of numbers: texts that say the same in other words, or in another language, lie close.

A model on OpenRouter makes them. The passages have theirs from `chess-coach shelf build`, and a question gets its own
when it is asked, in a little under a second for next to nothing. Nobody waits long for it, and nothing depends on it:
without it the shelf is searched by words. CHESS_COACH_MEANING=1 turns it on, and the key alone does not, because what a
player writes then goes to one more company. That one must not keep it either (`paid.PRIVACY`).
"""

import functools
import logging
import math
import os
import threading
from collections.abc import Sequence

import httpx
from pydantic import BaseModel

from chess_coach import harness, state
from chess_coach.coach import paid

log = logging.getLogger("chess_coach.shelf")

FIND = harness.step("find")
MODEL = FIND.setting("model")
DIMENSIONS = FIND.count("numbers")  # the first ones: the model is made so that they say the most
NAME = f"{MODEL} {DIMENSIONS}"  # the store says by it whose vectors it has
USD_A_TOKEN = 0.01e-6
PROVIDERS = {"sort": "latency"}
ASKED = FIND.words("a question", "question")
PATIENCE = FIND.number("wait")  # seconds for a question
AT_ONCE = 64  # passages in one request, when the shelf is built
BUILDING = 60.0  # seconds for one of those

_http: httpx.Client | None = None
_opening = threading.Lock()


class _Vector(BaseModel):
    index: int
    embedding: list[float]


class _Reply(BaseModel):
    data: list[_Vector]
    usage: paid.Usage | None = None


def enabled() -> bool:
    return os.environ.get("CHESS_COACH_MEANING") == "1" and bool(os.environ.get("OPENROUTER_API_KEY"))


def of_questions(texts: Sequence[str]) -> list[tuple[float, ...]] | None:
    """One for each text, or None when they cannot be had now."""
    if not enabled():
        return None
    try:
        return _of_questions(tuple(texts))
    except (httpx.HTTPError, paid.OverBudgetError, RuntimeError, ValueError) as err:
        log.warning("The shelf is searched by words alone: %s: %s", type(err).__name__, str(err)[:200])
        return None


@functools.lru_cache(maxsize=256)
def _of_questions(texts: tuple[str, ...]) -> list[tuple[float, ...]]:
    return _ask([harness.fill(ASKED, question=text) for text in texts], PATIENCE)[0]


def of_passages(texts: Sequence[str]) -> tuple[list[tuple[float, ...]], float]:
    """One for each text, and the dollars they cost."""
    out, usd = [], 0.0
    for at in range(0, len(texts), AT_ONCE):
        made, cost = _ask(list(texts[at : at + AT_ONCE]), BUILDING)
        out += made
        usd += cost
    return out, usd


def _ask(texts: list[str], patience: float) -> tuple[list[tuple[float, ...]], float]:
    most = sum(len(text.encode()) for text in texts) * USD_A_TOKEN  # a token is a byte at the least
    reserved = state.reserve_spend(most, paid.daily_usd())
    if reserved is None:
        raise paid.OverBudgetError("the day's budget is used up")
    usd = most
    try:
        response = _client().post(
            f"{paid.API}/embeddings",
            json={"model": MODEL, "input": texts, "provider": paid.PRIVACY | PROVIDERS},
            headers=paid.headers(),
            timeout=patience,
        )
        if response.status_code != 200:
            usd = 0.0  # refused before it ran
        response.raise_for_status()
        told = _Reply.model_validate(response.json())
        if told.usage and told.usage.cost is not None:
            usd = told.usage.cost
        if len(told.data) != len(texts):
            raise ValueError(f"{len(told.data)} vectors for {len(texts)} texts")
        return [_short(one.embedding) for one in sorted(told.data, key=lambda one: one.index)], usd
    finally:
        state.settle_spend(reserved, usd)


def _client() -> httpx.Client:
    """One for all questions, so that several in a row need not each open a connection."""
    global _http
    with _opening:
        if _http is None:
            _http = httpx.Client()
        return _http


def _short(vector: Sequence[float]) -> tuple[float, ...]:
    """The first DIMENSIONS, with the length 1."""
    part = vector[:DIMENSIONS]
    length = math.sqrt(sum(x * x for x in part))
    if len(part) != DIMENSIONS or not length:
        raise ValueError(f"{len(vector)} numbers, and {DIMENSIONS} are needed")
    return tuple(x / length for x in part)

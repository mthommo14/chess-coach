"""Jev, a small model that decides and writes nothing (TypeSafe's `jev-1.16`, through OpenRouter's Decisions API).

It gets what is known (`about`) and any number of questions, reads each of them by itself, and answers with how likely a
yes is. A request takes about half a second, however many questions it has, and costs 0.002 cents for 1,000 tokens.
So it is asked where a slower model would only say yes or no: which passages an answer needs, and whether a checked
answer says what was asked (`streams.py`).

Nobody ever waits for it long, and nothing depends on it. When it does not answer, `Decisions.failed` says why, and the
coach goes on as it does without it. CHESS_COACH_JEV=1 turns it on, and the key alone does not, because what a player
writes then goes to one more company. That one must not keep it either (`paid.PRIVACY`).
"""

import asyncio
import json
import logging
import os
import time
from collections.abc import Mapping
from dataclasses import dataclass, field

import httpx

from chess_coach import state
from chess_coach.coach import paid, trace

log = logging.getLogger("chess_coach.jev")

# Its thresholds were measured with this version (`streams.py`), so it is named, and no newer one takes its place.
MODEL = "typesafe/jev-1.16"
PATIENCE = 1.0  # seconds, twice what it usually takes; the slowest of 230 trials took 1.23
USD_A_TOKEN = 0.042e-6  # its price from January 2027; until then it is half of that
TOKENS_A_QUESTION = 40  # what a question counts beyond its own text, near enough


@dataclass(frozen=True)
class Decisions:
    yes: dict[str, float] = field(default_factory=dict)  # for each question how likely a yes is, 0 to 1
    seconds: float = 0.0
    usd: float = 0.0
    failed: str = ""  # why there is no answer


def enabled() -> bool:
    return os.environ.get("CHESS_COACH_JEV") == "1" and bool(os.environ.get("OPENROUTER_API_KEY"))


def question(asks: str, *, yes: str = "", no: str = "", **about) -> dict:
    """One question of a request. `about` is what this question alone is about, by the name that `asks` calls it."""
    out = {"type": "noul", "instructions": {"question": asks, **about} if about else asks}
    return out | ({"criteria": {"true": yes, "false": no}} if yes else {})


async def decide(
    about: Mapping, questions: Mapping[str, dict], *, what: str, http: httpx.AsyncClient | None = None,
    patience: float = PATIENCE,
) -> Decisions:  # fmt: skip
    """How likely a yes is to each of the questions. `what` says for the trace what is being decided. `http` is a client
    with an open connection to OpenRouter, which saves a quarter of a second. It has to send the key."""
    if not questions:
        return Decisions()
    began = time.monotonic()
    body = {"model": MODEL, "state": about, "questions": questions, "provider": paid.PRIVACY}
    out = Decisions()
    try:
        out = await _ask(body, http, patience)
    except TimeoutError:
        out = Decisions(failed=f"no answer in {patience:g} seconds")
    except paid.OverBudgetError:
        out = Decisions(failed="the day's budget is used up")
    except (httpx.HTTPError, RuntimeError, ValueError, KeyError) as err:
        out = Decisions(failed=f"{type(err).__name__}: {err}"[:200])
    if out.failed:
        log.warning("Jev did not decide on %s: %s", what, out.failed)
    seconds = time.monotonic() - began
    trace.note("jev", what=what, questions=len(questions), usd=out.usd, seconds=seconds, failed=out.failed)
    return Decisions(out.yes, seconds, out.usd, out.failed)


async def _ask(body: dict, http: httpx.AsyncClient | None, patience: float) -> Decisions:
    tokens = len(json.dumps(body, ensure_ascii=False).encode()) + TOKENS_A_QUESTION * len(body["questions"])
    reserved = await asyncio.to_thread(state.reserve_spend, tokens * USD_A_TOKEN, paid.daily_usd())
    if reserved is None:
        raise paid.OverBudgetError
    usd = tokens * USD_A_TOKEN  # until it is known: one that broke off may still have run
    try:
        async with asyncio.timeout(patience):
            if http is None:
                async with httpx.AsyncClient(headers=paid.headers()) as own:
                    response = await own.post(f"{paid.API}/decisions", json=body)
            else:
                response = await http.post(f"{paid.API}/decisions", json=body)
        if response.status_code != 200:
            usd = 0.0  # refused before it ran
        response.raise_for_status()
        told = response.json()
        cost = (told.get("usage") or {}).get("cost")
        usd = usd if cost is None else float(cost)
        return Decisions({i: float(a["noul"]) for i, a in told["answers"].items()}, usd=usd)
    finally:
        state.settle_spend(reserved, usd)

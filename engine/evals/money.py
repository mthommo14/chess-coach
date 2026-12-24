"""What paid models cost: the total of every run ever, the price list, and what a run will cost before it starts.

A name with a slash, such as `qwen/qwen4-35b-a3b`, is a paid model on OpenRouter. Any other runs on the Claude login.
"""

import contextlib
import json
import os
import time
import urllib.request
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / ".scratch_evals"
PAID = OUT / "paid.txt"
ASIDE = OUT / "aside.json"
MOST_A_TALK = 0.05  # dollars: the limit a conversation runs with, and what the ceiling counts for one that is asked now
ASIDE_SECONDS = 1800  # no conversation is waited for as long, so what is older was set aside by a program that died
PRICES = "https://openrouter.ai/api/v1/models"  # public, and asked without a key
# The most a question to the coach takes, near enough. Over 700 of them came to 17,000 to 31,000 tokens in and 260 to
# 560 out, with Qwen4 35B and with DeepSeek V4.1 Flash. All but about 3,000 of the first were read from the provider's
# cache, which costs a tenth or less and which this does not count on: a run comes to well under half of what it says.
TOKENS_IN, TOKENS_OUT = 30_000, 900


@dataclass(frozen=True)
class Price:
    """Dollars a million tokens."""

    prompt: float
    completion: float

    def question(self) -> float:
        return (TOKENS_IN * self.prompt + TOKENS_OUT * self.completion) / 1e6


def is_paid(model: str) -> bool:
    return "/" in model


def limit() -> None:
    """A conversation that is asked from here on may cost `MOST_A_TALK` and no more. Its data is its own, so the
    coach's limit for a day is the limit for the conversation."""
    os.environ["CHESS_COACH_DAILY_USD"] = str(MOST_A_TALK)


def paid_here() -> float:
    """Dollars that the paid models have cost in the data folder that is used now, ever. A conversation has a folder of
    its own, so this is what it cost, also when midnight UTC fell in the middle of it."""
    from chess_coach import state

    with state.common() as con:
        return con.execute("SELECT coalesce(sum(usd), 0) FROM model_spend").fetchone()[0]


def spent() -> float:
    """Dollars spent on paid models by every run so far."""
    return float(PAID.read_text()) if PAID.exists() else 0.0


def _aside() -> dict[str, list[float]]:
    """What is set aside for conversations that are asked now, by any program: dollars, and until when."""
    kept = json.loads(ASIDE.read_text()) if ASIDE.exists() else {}
    return {key: one for key, one in kept.items() if one[1] > time.time()}


def set_aside(budget: float) -> str | None:
    """Sets the most that a conversation may cost aside before it is asked, and returns a name for `settle`. None when
    all paid runs, with what is set aside for those still running, could then go over the budget. Looking and writing
    are one step, so that neither two workers nor two programs take the last of it together."""
    with _alone():
        kept = _aside()
        if spent() + sum(usd for usd, _ in kept.values()) + MOST_A_TALK > budget:
            return None
        key = uuid.uuid4().hex
        ASIDE.parent.mkdir(parents=True, exist_ok=True)
        ASIDE.write_text(json.dumps(kept | {key: [MOST_A_TALK, time.time() + ASIDE_SECONDS]}))
        return key


def settle(key: str | None, usd: float) -> None:
    """What a conversation really cost, in the place of what was set aside for it."""
    with _alone():
        kept = _aside()
        if kept.pop(key, None):
            ASIDE.write_text(json.dumps(kept))
        if usd:
            PAID.write_text(f"{spent() + usd:.6f}\n")


@contextlib.contextmanager
def _alone() -> Iterator[None]:
    """One program at a time adds to the total, or what another one paid would be lost."""
    lock = PAID.with_suffix(".lock")
    for _ in range(200):
        try:
            os.close(os.open(lock, os.O_CREAT | os.O_EXCL))
            break
        except FileExistsError:
            time.sleep(0.05)
    try:
        yield
    finally:
        lock.unlink(missing_ok=True)


def pay(usd: float) -> None:
    if usd:
        with _alone():
            PAID.write_text(f"{spent() + usd:.6f}\n")


def price(model: str) -> Price:
    with urllib.request.urlopen(PRICES, timeout=30) as response:
        listed = {m["id"]: m["pricing"] for m in json.load(response)["data"]}
    if model not in listed:
        raise SystemExit(f"OpenRouter has no model called {model}.")
    # The list shows the cheapest provider. Another one may answer, so count on twice that.
    return Price(2e6 * float(listed[model]["prompt"]), 2e6 * float(listed[model]["completion"]))

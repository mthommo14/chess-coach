"""What paid models cost: the total of every run ever, the price list, and what a run will cost before it starts.

A name with a slash, such as `qwen/qwen4-35b-a3b`, is a paid model on OpenRouter. Any other runs on the Claude login.
"""

import contextlib
import json
import os
import time
import urllib.request
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / ".scratch_evals"
PAID = OUT / "paid.txt"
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


def spent() -> float:
    """Dollars spent on paid models by every run so far."""
    return float(PAID.read_text()) if PAID.exists() else 0.0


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

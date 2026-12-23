"""What paid models cost: the running total of every run ever, the price list, and what a run will cost before it starts.

A name with a slash, such as `qwen/qwen4-35b-a3b`, is a paid model on OpenRouter. Any other runs on the Claude login.
"""

import json
import urllib.request
from dataclasses import dataclass
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / ".scratch_evals"
PAID = OUT / "paid.txt"
PRICES = "https://openrouter.ai/api/v1/models"  # public, and asked without a key
# One question to the coach, as measured on 60 of them with Qwen4 35B: the prompt and the tools are sent about three
# times, and part of that is read from the provider's cache, which this does not count on.
TOKENS_IN, TOKENS_OUT = 30_000, 900
# Providers to ask first, cheapest first, where the coach's own choice does not serve the model.
ROUTES = {
    "deepseek/deepseek-v4.1-flash-1214": "ornn/fp8,morph/fp8,siliconflow/fp8,deepseek",
}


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


def pay(usd: float) -> None:
    if usd:
        PAID.write_text(f"{spent() + usd:.6f}\n")


def price(model: str) -> Price:
    with urllib.request.urlopen(PRICES, timeout=30) as response:
        listed = {m["id"]: m["pricing"] for m in json.load(response)["data"]}
    if model not in listed:
        raise SystemExit(f"OpenRouter has no model called {model}.")
    # The list shows the cheapest provider. Another one may answer, so count on twice that.
    return Price(2e6 * float(listed[model]["prompt"]), 2e6 * float(listed[model]["completion"]))

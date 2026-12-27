"""How many tokens Claude read and wrote, a line for every call, so that a loop can say what one judgement costs.

It listens at the one place that every call of this computer's login goes through, the client of the Agent SDK, so
nothing that asks has to know about it.
"""

import json
import time
from collections import Counter
from collections.abc import AsyncIterator
from pathlib import Path

FIELDS = {
    "fresh": "input_tokens",
    "kept": "cache_creation_input_tokens",  # read now, and kept for the next call
    "again": "cache_read_input_tokens",  # which the plan counts for a tenth
    "written": "output_tokens",
}


def count(into: Path) -> None:
    """From here on every call that this process makes adds a line to the file."""
    from claude_agent_sdk import AssistantMessage, ClaudeSDKClient, ResultMessage

    plain = ClaudeSDKClient.receive_response

    async def listening(self: ClaudeSDKClient) -> AsyncIterator:
        model = ""
        async for msg in plain(self):
            if isinstance(msg, AssistantMessage):
                model = msg.model
            elif isinstance(msg, ResultMessage):
                usage = msg.usage or {}
                row = {"at": round(time.time(), 1), "model": model} | {k: usage.get(v) or 0 for k, v in FIELDS.items()}
                with into.open("a", encoding="utf-8") as out:
                    out.write(json.dumps(row) + "\n")
            yield msg

    ClaudeSDKClient.receive_response = listening


def since(files: list[Path], at: float) -> dict[str, Counter]:
    """By model: how many calls, and how many tokens of each kind."""
    out: dict[str, Counter] = {}
    for file in files:
        for line in file.read_text(encoding="utf-8").splitlines() if file.exists() else ():
            row = json.loads(line)
            if row["at"] >= at:
                out.setdefault(row["model"], Counter()).update({"calls": 1} | {k: row[k] for k in FIELDS})
    return out


def in_words(found: dict[str, Counter]) -> str:
    return "; ".join(
        f"{model}: {n['calls']} calls, {(n['fresh'] + n['kept']) / 1e6:.2f} million tokens read, "
        f"{n['again'] / 1e6:.2f} million read again from the cache, {n['written'] / 1e6:.2f} million written"
        for model, n in sorted(found.items())
    )

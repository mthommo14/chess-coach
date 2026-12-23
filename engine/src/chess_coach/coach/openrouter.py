"""The coach on a model from OpenRouter, for where there is no Claude login (the hosted site).

`OpenRouterClient` stands where `ClaudeSDKClient` does and hands out messages of the same shape, so the chat, its
events and the evals do not know which one is talking. It uses the same tools and the same instructions.

Every call costs money, so a day has a ceiling (CHESS_COACH_DAILY_USD): the most a call can cost is set aside before
it is made, and when the calls since midnight UTC leave no room for that, it is not made. Turned on with
CHESS_COACH_PROVIDER=openrouter, and never by the key alone.
"""

import asyncio
import contextlib
import json
import os
from collections.abc import AsyncIterator
from typing import Any

import httpx

from chess_coach import state
from chess_coach.coach import tools
from chess_coach.coach.messages import (
    AssistantMessage,
    ResultMessage,
    StreamEvent,
    TextBlock,
    ToolResultBlock,
    ToolUseBlock,
    UserMessage,
)

URL = "https://openrouter.ai/api/v1/chat/completions"
DEFAULT_MODEL = "qwen/qwen4-35b-a3b"
DEFAULT_PROVIDERS = "primeintellect/flex,alibaba"  # the cheapest first, and one to fall back on
MAX_PRICE = {"prompt": 0.06, "completion": 0.36}  # dollars a million tokens: nothing dearer may answer
DAILY_USD = 1.0
UNPRICED_USD = 0.01  # what a call counts as when its price is not reported: unknown is not free
MAX_ROUNDS = 12  # replies that ask for tools; the last call has its tools off, so a turn always ends in words
MAX_TOKENS = 6000


class OverBudgetError(RuntimeError):
    """The day's money for the coach is spent."""


def enabled() -> bool:
    return os.environ.get("CHESS_COACH_PROVIDER") == "openrouter"


def model() -> str:
    return os.environ.get("CHESS_COACH_MODEL") or DEFAULT_MODEL


def daily_usd() -> float:
    return float(os.environ.get("CHESS_COACH_DAILY_USD") or DAILY_USD)


def _tools() -> list[dict]:
    return [
        {"type": "function", "function": {"name": s.name, "description": s.description, "parameters": s.schema}}
        for s in tools.specs("app")
    ]


def _event(event: dict, session_id: str) -> StreamEvent:
    return StreamEvent(session_id=session_id, event=event)


class OpenRouterClient:
    def __init__(self, session_id: str, system: str, transport: httpx.AsyncBaseTransport | None = None):
        self.session_id = session_id
        self.system = system
        self.usage = {"input_tokens": 0, "cache_read_input_tokens": 0, "output_tokens": 0}
        self.cost = 0.0
        self._transport = transport
        self._http: httpx.AsyncClient | None = None
        self._messages: list[dict] = []
        self._stop = asyncio.Event()

    async def connect(self) -> None:
        key = os.environ.get("OPENROUTER_API_KEY")
        if not key:
            raise RuntimeError("OPENROUTER_API_KEY is not set.")
        self._http = httpx.AsyncClient(
            headers={"Authorization": f"Bearer {key}"}, timeout=httpx.Timeout(90, connect=10), transport=self._transport
        )
        self._messages = state.chat_messages(self.session_id)

    async def disconnect(self) -> None:
        if self._http is not None:
            await self._http.aclose()

    async def query(self, prompt: str) -> None:
        self._stop.clear()
        self._new = [{"role": "user", "content": prompt}]

    async def interrupt(self) -> None:
        self._stop.set()

    async def receive_response(self) -> AsyncIterator[Any]:
        """The turn, as Claude's client would tell it. It is stored only when it ends well, so a turn that broke
        off never leaves a tool call without its answer in the conversation."""
        status, failed = None, None
        try:
            for round_no in range(MAX_ROUNDS + 1):
                reply: dict = {}
                async for piece in self._complete(use_tools=round_no < MAX_ROUNDS, reply=reply):
                    yield piece
                if self._stop.is_set():
                    failed = "error_during_execution"
                    break
                self._new.append(reply)
                calls = reply.get("tool_calls") or []
                if not calls:
                    break
                asked = [(c, *_arguments(c)) for c in calls]
                yield AssistantMessage(
                    content=[ToolUseBlock(id=c["id"], name=c["function"]["name"], input=args) for c, args, _ in asked],
                    model=model(),
                )
                for c, args, problem in asked:
                    text, ok = await self._run(c["function"]["name"], args, problem)
                    self._new.append({"role": "tool", "tool_call_id": c["id"], "content": text})
                    yield UserMessage(content=[ToolResultBlock(tool_use_id=c["id"], content=text, is_error=not ok)])
                if self._stop.is_set():
                    failed = "error_during_execution"
                    break
        except httpx.HTTPStatusError as err:
            status, failed = err.response.status_code, "error_during_execution"
        except httpx.HTTPError:
            status, failed = 503, "error_during_execution"
        if failed is None:
            self._messages += self._new
            state.add_chat_messages(self.session_id, self._new)
        yield ResultMessage(
            subtype=failed or "success", is_error=failed is not None, session_id=self.session_id,
            api_error_status=status, total_cost_usd=self.cost, usage=dict(self.usage),
        )  # fmt: skip

    async def _run(self, name: str, args: dict, problem: str | None) -> tuple[str, bool]:
        spec = next((s for s in tools.specs("app") if s.name == name), None)
        if spec is None:
            problem = f"There is no tool called {name}."
        if problem:
            return tools.as_text({"error": problem, "summary": problem}), False
        payload, ok = await asyncio.to_thread(tools.call, spec, args, self.session_id, board=True)
        return tools.as_text(payload), ok

    async def _complete(self, use_tools: bool, reply: dict) -> AsyncIterator[Any]:
        """One call to the model. Its words are handed on as they come; `reply` is filled with the whole message."""
        body = {
            "model": model(),
            "messages": [{"role": "system", "content": self.system}, *self._messages, *self._new],
            "tools": _tools(),
            "tool_choice": "auto" if use_tools else "none",
            "stream": True,
            "max_tokens": MAX_TOKENS,
            "reasoning": {"effort": os.environ.get("CHESS_COACH_EFFORT") or "medium"},
            "provider": {
                "order": (os.environ.get("CHESS_COACH_ROUTE") or DEFAULT_PROVIDERS).split(","),
                "allow_fallbacks": True,
                "max_price": MAX_PRICE,
            },
        }
        reserved = state.reserve_spend(_most(body), daily_usd())
        if reserved is None:
            raise OverBudgetError
        text, calls, usage = "", {}, None
        try:
            async with self._http.stream("POST", URL, json=body) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if self._stop.is_set():
                        break
                    if not line.startswith("data: ") or line == "data: [DONE]":
                        continue  # comments keep the connection open
                    chunk = json.loads(line[6:])
                    if chunk.get("error"):
                        raise httpx.ReadError(str(chunk["error"].get("message")))
                    usage = chunk.get("usage") or usage
                    delta = (chunk.get("choices") or [{}])[0].get("delta") or {}
                    if delta.get("content"):
                        if not text:
                            yield _event(
                                {"type": "content_block_start", "content_block": {"type": "text"}}, self.session_id
                            )
                        text += delta["content"]
                        yield _event(
                            {"type": "content_block_delta", "delta": {"type": "text_delta", "text": delta["content"]}},
                            self.session_id,
                        )
                    for part in delta.get("tool_calls") or []:
                        _add_call(calls, part)
        except httpx.HTTPStatusError:
            usage = {"cost": 0}  # refused before it ran
            raise
        finally:
            self._count(usage, reserved)
        if text:
            yield AssistantMessage(content=[TextBlock(text=text)], model=model())
        reply |= {"role": "assistant", "content": text or None}
        if calls:
            reply["tool_calls"] = [calls[i] for i in sorted(calls)]

    def _count(self, usage: dict | None, reserved: int) -> None:
        usage = usage or {}
        cost = usage.get("cost")
        cost = UNPRICED_USD if cost is None else float(cost)
        cached = (usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0
        self.usage["input_tokens"] += (usage.get("prompt_tokens") or 0) - cached
        self.usage["cache_read_input_tokens"] += cached
        self.usage["output_tokens"] += usage.get("completion_tokens") or 0
        self.cost += cost
        state.settle_spend(reserved, cost)


def _most(body: dict) -> float:
    """The most a call can cost: a token is at least one byte, and nothing dearer than MAX_PRICE may answer."""
    size = len(json.dumps(body, ensure_ascii=False).encode())
    dollars = (size * MAX_PRICE["prompt"] + MAX_TOKENS * MAX_PRICE["completion"]) / 1e6
    return max(UNPRICED_USD, dollars)


def _add_call(calls: dict[int, dict], part: dict) -> None:
    """A tool call arrives in pieces: its id and name first, then its arguments bit by bit."""
    call = calls.setdefault(
        part.get("index", 0), {"id": "", "type": "function", "function": {"name": "", "arguments": ""}}
    )
    call["id"] = part.get("id") or call["id"]
    given = part.get("function") or {}
    call["function"]["name"] = given.get("name") or call["function"]["name"]
    call["function"]["arguments"] += given.get("arguments") or ""


def _arguments(call: dict) -> tuple[dict, str | None]:
    with contextlib.suppress(ValueError):
        args = json.loads(call["function"]["arguments"] or "{}")
        if isinstance(args, dict):
            return args, None
    call["function"]["arguments"] = "{}"  # providers refuse a conversation that holds broken JSON
    return {}, "The arguments were not a JSON object. Call the tool again."

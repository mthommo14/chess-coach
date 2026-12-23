"""Puts a question to the coach the way a player would, and writes down everything that happened.

Two ways in, the same as in real use: `mcp` starts the real `chess-coach mcp` process and connects Claude Code to it;
`app` uses the app's own chat settings and prompt. The model runs on this machine's Claude login, never on an API key.
"""

import contextlib
import json
import os
import sys
import time
import uuid
from dataclasses import dataclass, field

from claude_agent_sdk import ClaudeAgentOptions, ClaudeSDKClient

from chess_coach.coach.messages import kind
from chess_coach.config import ENGINE_ROOT
from evals import money

PLAN_SOURCES = ("none", None)  # what the CLI reports as its key source when it runs on the Claude login
KEPT_ENV = ("CHESS_COACH_DATA_DIR", "CHESS_COACH_USERNAME", "CHESS_COACH_PLAYER_NAME", "CHESS_COACH_OFFLINE")


class Billed(RuntimeError):
    """The model would run on something other than the Claude login."""


@dataclass
class Call:
    name: str
    args: dict
    turn: int
    result: dict = field(default_factory=dict)
    failed: bool = False
    text: str = ""

    @property
    def facts(self) -> str:
        """What the tool said about chess and the player, without the coaching notes and their made-up examples."""
        if not self.result:
            return self.text
        return json.dumps({k: v for k, v in self.result.items() if k not in ("how_to", "how_to_coach")})


@dataclass
class Turn:
    asked: str
    sent: str = ""  # the same with the board the app describes before it
    said: str = ""  # everything the player reads in this turn
    last: str = ""  # the text after the last tool call: the answer itself
    seconds: float = 0.0


@dataclass
class Talk:
    turns: list[Turn] = field(default_factory=list)
    calls: list[Call] = field(default_factory=list)
    model: str = ""
    door: str = "mcp"
    usage: dict = field(default_factory=dict)
    providers: dict = field(default_factory=dict)  # of a paid model: who answered, and how many calls
    sent_back: list = field(default_factory=list)  # and its answers that were not shown, with what was wrong with them

    @property
    def reply(self) -> str:
        return self.turns[-1].said

    def named(self, *names: str) -> list[Call]:
        return [c for c in self.calls if c.name in names]


def _options(door: str, model: str, effort: str | None, session: str) -> ClaudeAgentOptions:
    from chess_coach.coach import chat, tools

    kept = {k: os.environ[k] for k in KEPT_ENV if k in os.environ}
    if door == "app":
        out = chat.options(session, False, tools.build_server(session))
        out.model = model
    else:
        out = ClaudeAgentOptions(
            model=model, tools=[], permission_mode="dontAsk", setting_sources=[], strict_mcp_config=True,
            system_prompt={"type": "preset", "preset": "claude_code"}, cwd=str(chat.workdir()), max_turns=40,
            allowed_tools=["mcp__chess-coach"],
            mcp_servers={"chess-coach": {
                "command": sys.executable, "args": ["-m", "chess_coach.cli", "mcp"],
                "env": kept | {"PYTHONPATH": str(ENGINE_ROOT / "src")},
            }},
            env={"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1", "CLAUDE_CODE_DISABLE_CLAUDE_MDS": "1",
                 "ENABLE_CLAUDEAI_MCP_SERVERS": "false"},
        )  # fmt: skip
    if effort:
        out.effort = effort
    return out


@contextlib.asynccontextmanager
async def _connected(door: str, model: str, effort: str | None, session: str, price: money.Price | None):
    """The coach to ask: Claude on this machine's login, or the paid model with the most it may charge."""
    if not money.is_paid(model):
        async with ClaudeSDKClient(options=_options(door, model, effort, session)) as client:
            yield client
        return
    if door != "app":
        raise SystemExit("A model on OpenRouter can only be asked through --door app.")
    from chess_coach.coach import openrouter, prompts

    os.environ |= {"CHESS_COACH_PROVIDER": "openrouter", "CHESS_COACH_MODEL": model}
    if effort:
        os.environ["CHESS_COACH_EFFORT"] = effort
    if model != openrouter.DEFAULT_MODEL:  # the coach's own limit and providers are for its own model
        openrouter.MAX_PRICE = {"prompt": price.prompt, "completion": price.completion}
        os.environ.setdefault("CHESS_COACH_ROUTE", money.ROUTES.get(model, ""))
    client = openrouter.OpenRouterClient(session, prompts.app_prompt())
    await client.connect()
    try:
        yield client
    finally:
        await client.disconnect()


def _result_text(block) -> str:
    if isinstance(block.content, str):
        return block.content
    return "\n".join(part.get("text", "") for part in block.content or [])


def _as_sent(asked: str, shown: dict | None, session: str, door: str) -> str:
    """What the coach is sent: in the app, the board as the backend describes it and then the player's words."""
    from chess_coach.coach import board, chat

    return chat._prompt(asked, board.parse_state(shown) if shown else None, session) if door == "app" else asked


async def talk(
    turns: list,
    door: str,
    model: str,
    effort: str | None = None,
    shown: dict | None = None,
    price: money.Price | None = None,
) -> Talk:
    """One conversation. A turn is the player's words, or a function of the talk so far that returns them.
    `shown` is the board on the player's screen, for the app, and `price` the most a paid model may charge."""
    out = Talk(model=model, door=door)
    session = str(uuid.uuid4())
    async with _connected(door, model, effort, session, price) as client:
        for turn in turns:
            asked = turn(out) if callable(turn) else turn
            now = Turn(asked, _as_sent(asked, shown, session, door))
            out.turns.append(now)
            waiting: dict[str, Call] = {}
            started = time.monotonic()
            if money.is_paid(model):
                from chess_coach.coach import board, first

                await client.query(now.sent, *first.ready_for(asked, board.parse_state(shown) if shown else None))
            else:
                await client.query(now.sent)
            async for msg in client.receive_response():
                if kind(msg) == "SystemMessage" and msg.subtype == "init":
                    if msg.data.get("apiKeySource") not in PLAN_SOURCES:
                        raise Billed("The model would not run on the Claude login. Stopped before it answered.")
                elif kind(msg) == "AssistantMessage":
                    for block in msg.content:
                        if kind(block) == "TextBlock":
                            now.said += ("\n\n" if now.said else "") + block.text
                            now.last += ("\n\n" if now.last else "") + block.text
                        elif kind(block) == "ToolUseBlock":
                            call = Call(block.name.rsplit("__", 1)[-1], dict(block.input), len(out.turns))
                            waiting[block.id] = call
                            out.calls.append(call)
                            now.last = ""
                elif kind(msg) == "UserMessage" and isinstance(msg.content, list):
                    for block in msg.content:
                        if kind(block) == "ToolResultBlock" and block.tool_use_id in waiting:
                            call = waiting.pop(block.tool_use_id)
                            call.text, call.failed = _result_text(block), bool(block.is_error)
                            try:
                                call.result = json.loads(call.text)
                            except ValueError:
                                call.result = {}
                elif kind(msg) == "ResultMessage":
                    before = {} if money.is_paid(model) else out.usage  # OpenRouter's client counts up by itself
                    for k, v in (msg.usage or {}).items():
                        if isinstance(v, int):
                            out.usage[k] = before.get(k, 0) + v
                    if money.is_paid(model) and msg.is_error:
                        raise RuntimeError(f"The model did not answer: {msg.subtype} {msg.api_error_status}")
            now.seconds = round(time.monotonic() - started, 1)
        out.providers = dict(getattr(client, "providers", {}))
        out.sent_back = list(getattr(client, "sent_back", []))
    return out

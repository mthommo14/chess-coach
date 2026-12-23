"""Puts a question to the coach the way a player would, and writes down everything that happened.

Two ways in, the same as in real use: `mcp` starts the real `chess-coach mcp` process and connects Claude Code to it;
`app` is the app's own chat from the question to the last event, with what it answers without a model. Claude runs on
this machine's login, never on an API key.
"""

import json
import os
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass, field

from claude_agent_sdk import ClaudeAgentOptions, ClaudeSDKClient

from chess_coach.coach.messages import kind
from chess_coach.config import ENGINE_ROOT
from evals import money

PLAN_SOURCES = ("none", None)  # what the CLI reports as its key source when it runs on the Claude login
KEPT_ENV = ("CHESS_COACH_DATA_DIR", "CHESS_COACH_USERNAME", "CHESS_COACH_PLAYER_NAME", "CHESS_COACH_OFFLINE")
IN_TALK = ("session", "text_delta", "tool_start", "tool_end", "done")  # events that are in a `Talk` already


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
    shown: list = field(default_factory=list)  # what the app got beside the words: boards, buttons, a new set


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

    def shown(self, event: str) -> list[dict]:
        """What the app got under this name (`board`, `choices`, `puzzle_set`), in every turn so far."""
        return [e["data"] for t in self.turns for e in t.shown if e["event"] == event]


class _Listener:
    """Writes the messages of a turn into the talk, whoever sends them."""

    def __init__(self, talk: Talk):
        self.talk = talk
        self.waiting: dict[str, Call] = {}
        self.stopped: Exception | None = None

    def hear(self, msg) -> None:
        now = self.talk.turns[-1]
        if kind(msg) == "SystemMessage" and msg.subtype == "init" and msg.data.get("apiKeySource") not in PLAN_SOURCES:
            self.stopped = Billed("The model would not run on the Claude login. Stopped before it answered.")
            raise self.stopped
        if kind(msg) == "AssistantMessage":
            for block in msg.content:
                if kind(block) == "TextBlock":
                    now.said += ("\n\n" if now.said else "") + block.text
                    now.last += ("\n\n" if now.last else "") + block.text
                elif kind(block) == "ToolUseBlock":
                    call = Call(block.name.rsplit("__", 1)[-1], dict(block.input), len(self.talk.turns))
                    self.waiting[block.id] = call
                    self.talk.calls.append(call)
                    now.last = ""
        elif kind(msg) == "UserMessage" and isinstance(msg.content, list):
            for block in msg.content:
                if kind(block) == "ToolResultBlock" and block.tool_use_id in self.waiting:
                    call = self.waiting.pop(block.tool_use_id)
                    call.text, call.failed = _result_text(block), bool(block.is_error)
                    try:
                        call.result = json.loads(call.text)
                    except ValueError:
                        call.result = {}
        elif kind(msg) == "ResultMessage":
            for k, v in (msg.usage or {}).items():
                if isinstance(v, int):
                    self.talk.usage[k] = self.talk.usage.get(k, 0) + v


def _result_text(block) -> str:
    if isinstance(block.content, str):
        return block.content
    return "\n".join(part.get("text", "") for part in block.content or [])


# ---------- the two doors ----------


class _Mcp:
    """Claude Code with the chess-coach MCP server, as in a chat outside the app."""

    def __init__(self, model: str, effort: str | None, price: money.Price | None):
        from chess_coach.coach import chat

        if money.is_paid(model):
            raise SystemExit("A model on OpenRouter can only be asked through --door app.")
        kept = {k: os.environ[k] for k in KEPT_ENV if k in os.environ}
        self.client = ClaudeSDKClient(options=ClaudeAgentOptions(
            model=model, tools=[], permission_mode="dontAsk", setting_sources=[], strict_mcp_config=True,
            system_prompt={"type": "preset", "preset": "claude_code"}, cwd=str(chat.workdir()), max_turns=40,
            allowed_tools=["mcp__chess-coach"], effort=effort,
            mcp_servers={"chess-coach": {
                "command": sys.executable, "args": ["-m", "chess_coach.cli", "mcp"],
                "env": kept | {"PYTHONPATH": str(ENGINE_ROOT / "src")},
            }},
            env={"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1", "CLAUDE_CODE_DISABLE_CLAUDE_MDS": "1",
                 "ENABLE_CLAUDEAI_MCP_SERVERS": "false"},
        ))  # fmt: skip

    async def __aenter__(self):
        await self.client.connect()
        return self

    async def __aexit__(self, *_):
        await self.client.disconnect()

    async def ask(self, talk: Talk, listener: _Listener, board: dict | None) -> None:
        talk.turns[-1].sent = talk.turns[-1].asked
        await self.client.query(talk.turns[-1].asked)
        async for msg in self.client.receive_response():
            listener.hear(msg)


class _App:
    """The app's chat (`coach/chat.py`): Claude on this machine's login, or a paid model with the most it may charge."""

    def __init__(self, model: str, effort: str | None, price: money.Price | None):
        from chess_coach.coach import chat, openrouter

        os.environ["CHESS_COACH_MODEL"] = model
        if money.is_paid(model):
            os.environ["CHESS_COACH_PROVIDER"] = "openrouter"
            if effort:
                os.environ["CHESS_COACH_EFFORT"] = effort
            if model != openrouter.DEFAULT_MODEL:  # the coach's own limit and providers are for its own model
                openrouter.MAX_PRICE = {"prompt": price.prompt, "completion": price.completion}
                os.environ.setdefault("CHESS_COACH_ROUTE", money.ROUTES.get(model, ""))
        elif effort:
            options = chat.options

            def with_effort(*args, **more):
                out = options(*args, **more)
                out.effort = effort
                return out

            chat.options = with_effort
        self.manager, self.session = chat.ChatManager(), None

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        pass

    async def ask(self, talk: Talk, listener: _Listener, board: dict | None) -> None:
        from chess_coach.coach import board as practice
        from chess_coach.coach import chat

        now = talk.turns[-1]
        now.sent, describe = now.asked, chat._prompt  # as it stands when the app answers without a model

        def keep_prompt(*args) -> str:
            now.sent = describe(*args)
            return now.sent

        chat._prompt = keep_prompt
        try:
            self.session = await self.manager.begin(self.session, now.asked, board)
            turn = self.manager.turns[self.session]
            feed = turn.translator.feed

            def listen(msg):
                listener.hear(msg)
                return feed(msg)

            turn.translator.feed = listen
            async for _ in self.manager.stream(self.session, now.asked, practice.parse_state(board) if board else None):
                pass
        finally:
            chat._prompt = describe
        if listener.stopped:
            raise listener.stopped
        now.shown = [e for e in turn.events if e["event"] not in IN_TALK]
        for name, count in getattr(turn.client, "providers", {}).items():
            talk.providers[name] = talk.providers.get(name, 0) + count
        talk.sent_back += getattr(turn.client, "sent_back", [])
        if failed := talk.shown("error"):
            raise RuntimeError(f"The coach did not answer: {failed[-1]}")


async def talk(
    turns: list[str | Callable[[Talk], str]],
    door: str,
    model: str,
    effort: str | None = None,
    shown: dict | Callable[[Talk], dict | None] | None = None,
    price: money.Price | None = None,
) -> Talk:
    """One conversation. A turn is the player's words, or a function of the talk so far that returns them.
    `shown` is the board on the player's screen, for the app, or a function that says what it is by then, and `price`
    the most a paid model may charge."""
    out = Talk(model=model, door=door)
    listener = _Listener(out)
    async with (_App if door == "app" else _Mcp)(model, effort, price) as coach:
        for turn in turns:
            asked = turn(out) if callable(turn) else turn
            board = shown(out) if callable(shown) else shown
            out.turns.append(Turn(asked))
            started = time.monotonic()
            await coach.ask(out, listener, board)
            out.turns[-1].seconds = round(time.monotonic() - started, 1)
    return out

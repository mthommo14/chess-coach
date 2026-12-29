"""Claude on this machine's login, in the place of the paid model that coaches in production.

`take_over` stands at the last door before the network: whatever the coach sends to OpenRouter is answered here, and
everything else is refused. So all of the coach's own code runs as it does online (`coach/openrouter.py` and what it
uses: the checked answers, the answers by code, the tools, the proof, the second reading), nothing of it is copied, and
no paid call can be made, whatever a round has changed.

One request is one call of Claude, which gets nothing but what stands in that request. So the answer depends on the
request alone, and a request that two versions of the coach send alike can have one answer for both (`Replies`).

What it does not go through: the paid model itself, its habits and its speed; Jev and the search by meaning, which are
off; and the shape of a conversation, because Claude gets what was said and what the tools returned as one text.
"""

import asyncio
import hashlib
import json
import os
import random
import re
import secrets
import tempfile
import time
from collections import Counter
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING

import httpx

from loops.talks.child import PlanUsedUpError

if TYPE_CHECKING:
    from claude_agent_sdk.types import SystemPromptFile

MODEL, EFFORT = "claude-haiku-5-5", "low"
SERVER = "coach"  # Claude Code calls a tool `mcp__coach__explain_move`
PATIENCE = 90  # seconds for one call, and then it is made again
TRIES = 3
GO_ON = "[Go on from here. Call a tool, or write what the player reads next and nothing else.]"
ONLY_WORDS = "[Go on from here. Write what the player reads next and nothing else.]"
KEY = "nobody-pays"  # in the place of the key, so that a request that got out would be refused


@dataclass
class Reply:
    text: str = ""
    calls: list[dict] = field(default_factory=list)  # `name` and `args`
    written: int = 0  # tokens
    seconds: float = 0.0


# ---------- what Claude gets ----------


def _words(content: object) -> str:
    return content if isinstance(content, str) else "" if content is None else json.dumps(content, ensure_ascii=False)


def paper(body: dict) -> tuple[str, str]:
    """The instructions and the one message that Claude gets for a request. The first message of a conversation goes
    in as it is, and anything longer as what was said and done, in order."""
    messages = body["messages"]
    system = "\n\n".join(_words(m["content"]) for m in messages if m["role"] == "system")
    rest = [m for m in messages if m["role"] != "system"]
    if len(rest) == 1:
        return system, _words(rest[0]["content"])
    out = ["[What was said and done so far, the oldest first.]"]
    for m in rest:
        if m["role"] == "tool":
            out.append(f"## It returned\n{_words(m['content'])}")
            continue
        if said := _words(m.get("content")):
            out.append(f"## {'You answered' if m['role'] == 'assistant' else 'You were sent'}\n{said}")
        for call in m.get("tool_calls") or []:
            out.append(f"## You used the tool {call['function']['name']}\n{call['function']['arguments']}")
    return system, "\n\n".join([*out, GO_ON if _with_tools(body) else ONLY_WORDS])


def _with_tools(body: dict) -> bool:
    return bool(body.get("tools")) and body.get("tool_choice") != "none"


_ID = re.compile(r"\b[a-z]+_(?:[0-9A-HJKMNP-TV-Z]{26}|[0-9a-f]{12})\b")  # of a job, a puzzle set, a call
_TIME = re.compile(r"\b20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00:00)")


def ids(body: dict) -> list[str]:
    """The names that code made up while the coach ran, in the order in which they stand in the request."""
    return list(dict.fromkeys(_ID.findall(json.dumps(body["messages"], ensure_ascii=False))))


def _just_now(found: re.Match) -> str:
    seconds = datetime.now(UTC) - datetime.fromisoformat(found[0])
    return "now" if abs(seconds) < timedelta(hours=6) else found[0]


def same(body: dict) -> str:
    """A mark that two requests share when a model could not tell them apart: the names that code makes up, the time
    of the day, who may answer and at what price say nothing about the question."""
    asked = {k: body.get(k) for k in ("messages", "tools", "tool_choice", "reasoning", "max_tokens")}
    text = without_chance(json.dumps(asked, sort_keys=True, ensure_ascii=False))
    return hashlib.sha256(text.encode()).hexdigest()[:20]


def without_chance(text: str) -> str:
    """The text without the names that code made up in it and the time of the day."""
    return _TIME.sub(_just_now, _named(text, list(dict.fromkeys(_ID.findall(text)))))


def _named(text: str, known: list[str]) -> str:
    """The text with a number in the place of each made up name."""
    places = {name: n for n, name in enumerate(known)}
    return _ID.sub(lambda m: f"<name {places[m[0]]}>" if m[0] in places else m[0], text)


def _told(text: str, known: list[str]) -> str:
    """And the way back, with the names of the request that is answered now."""
    return re.sub(r"<name (\d+)>", lambda m: known[int(m[1])] if int(m[1]) < len(known) else m[0], text)


def size(body: dict) -> int:
    """About how many tokens a request is, instructions and tools with it."""
    return len(json.dumps([body["messages"], body.get("tools") or []], ensure_ascii=False)) // 4


# ---------- the answers that were given before ----------


class Replies:
    """What Claude answered in one conversation, kept in a file. `also` is the file of the same conversation with the
    coach that this one is held against: a request that both send gets the same answer, so they only differ where the
    coach differs, and not by what a model says one time and not the next. `before` are those of earlier versions of
    this coach, the newest first: what a mend left alone keeps its answer, and nobody can ask until luck says yes."""

    def __init__(self, file: Path, also: Path | None = None, before: Iterable[Path] = ()):
        self.file = file
        self.kept: dict[str, dict] = _read(file)
        self.also: dict[str, dict] = _read(also) if also else {}
        self.before = [_read(f) for f in before]
        self.seen: Counter[str] = Counter()
        self.asked = self.shared = 0

    def key(self, body: dict) -> str:
        """The same request twice in one conversation is two questions."""
        mark = same(body)
        self.seen[mark] += 1
        return f"{mark}.{self.seen[mark]}"

    def find(self, key: str, body: dict) -> Reply | None:
        found = next((had[key] for had in (self.kept, self.also, *self.before) if key in had), None)
        self.asked += 1
        self.shared += key in self.also
        return Reply(**json.loads(_told(json.dumps(found, ensure_ascii=False), ids(body)))) if found else None

    def keep(self, key: str, body: dict, reply: Reply) -> None:
        self.kept[key] = json.loads(_named(json.dumps(asdict(reply), ensure_ascii=False), ids(body)))
        self.file.parent.mkdir(parents=True, exist_ok=True)
        half = self.file.with_suffix(".half")
        half.write_text(json.dumps(self.kept, ensure_ascii=False), encoding="utf-8")
        half.replace(self.file)


def _read(file: Path) -> dict[str, dict]:
    return json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}


# ---------- asking Claude ----------


async def _noted(_: dict) -> dict:
    return {"content": [{"type": "text", "text": "noted"}]}  # the coach runs the tool, and tells it in the next request


def _in_a_file(system: str) -> "SystemPromptFile":
    """The coach's instructions are longer than Windows allows a command to be. One file for each text, so that all
    the calls of a run that say the same read the same file."""
    folder = Path(tempfile.gettempdir()) / "chessbrain-loops"
    file = folder / f"{hashlib.sha256(system.encode()).hexdigest()[:20]}.txt"
    if not file.exists():
        folder.mkdir(exist_ok=True)
        half = file.with_suffix(f".{os.getpid()}.half")
        half.write_text(system, encoding="utf-8", newline="\n")
        half.replace(file)
    return {"type": "file", "path": str(file)}


async def ask_claude(body: dict) -> Reply:
    """One request to Claude Code, with the tools of the request to choose from and none that does anything."""
    import claude_agent_sdk as sdk
    from chess_coach import fullspeed
    from evals import client

    system, prompt = paper(body)
    told = [t["function"] for t in body["tools"]] if _with_tools(body) else []
    tools = [sdk.SdkMcpTool(t["name"], t["description"], t["parameters"], _noted) for t in told]
    thinks = (body.get("reasoning") or {}).get("effort") != "none"
    options = sdk.ClaudeAgentOptions(
        model=MODEL, system_prompt=_in_a_file(system), effort=EFFORT, thinking=None if thinks else {"type": "disabled"},
        tools=[], allowed_tools=[f"mcp__{SERVER}"], strict_mcp_config=True, max_turns=1, permission_mode="dontAsk",
        mcp_servers={SERVER: sdk.create_sdk_mcp_server(SERVER, tools=tools)} if tools else {},
        setting_sources=[], skills=[], plugins=[],
        env={"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1", "CLAUDE_CODE_DISABLE_CLAUDE_MDS": "1",
             "CLAUDE_CODE_DISABLE_ATTACHMENTS": "1", "ENABLE_CLAUDEAI_MCP_SERVERS": "false",
             "ENABLE_TOOL_SEARCH": "false"},
    )  # fmt: skip
    out, began = Reply(), time.monotonic()
    async with sdk.ClaudeSDKClient(options=options) as claude:
        if pid := getattr(getattr(claude._transport, "_process", None), "pid", None):
            fullspeed.ask(pid)  # or Windows keeps it on the slow cores
        await claude.query(prompt)
        async for msg in claude.receive_response():
            if isinstance(msg, sdk.SystemMessage) and msg.subtype == "init":
                if msg.data.get("apiKeySource") not in client.PLAN_SOURCES:
                    raise client.Billed("Claude would not run on the login. Stopped before it answered.")
            elif isinstance(msg, sdk.AssistantMessage):
                if msg.model != MODEL:  # Claude Code itself speaks, such as when the plan is used up
                    said = "".join(b.text for b in msg.content if isinstance(b, sdk.TextBlock))
                    raise (PlanUsedUpError if "limit" in said else RuntimeError)(said[:300])
                out.text += "".join(b.text for b in msg.content if isinstance(b, sdk.TextBlock))
                out.calls += [{"name": b.name.removeprefix(f"mcp__{SERVER}__"), "args": dict(b.input)}
                              for b in msg.content if isinstance(b, sdk.ToolUseBlock)]  # fmt: skip
            elif usage := getattr(msg, "usage", None):
                out.written = usage.get("output_tokens") or 0
    out.seconds = round(time.monotonic() - began, 2)
    return out


async def patiently(body: dict, ask: Callable[[dict], Awaitable[Reply]] = ask_claude) -> Reply:
    """Asked again when nothing came. What cannot be had again, such as the plan, is not tried twice."""
    from evals import client

    for left in reversed(range(TRIES)):
        try:
            async with asyncio.timeout(PATIENCE):
                return await ask(body)
        except (PlanUsedUpError, client.Billed):
            raise
        except Exception as err:
            if not left:
                raise
            print(f"Claude did not answer, asking again: {err!r}"[:300], flush=True)
            await asyncio.sleep(5)
    raise AssertionError  # the last try returned or raised


# ---------- in the place of the network ----------


def stream(reply: Reply, tokens: int) -> bytes:
    """The reply as OpenRouter would send it."""
    calls = [{"index": n, "id": f"call_{os.urandom(6).hex()}",
              "function": {"name": c["name"], "arguments": json.dumps(c["args"], ensure_ascii=False)}}
             for n, c in enumerate(reply.calls)]  # fmt: skip
    delta = {"content": reply.text} | ({"tool_calls": calls} if calls else {})
    usage = {"cost": 0, "prompt_tokens": tokens, "completion_tokens": reply.written}
    told = [{"provider": "stand-in", "choices": [{"delta": delta}]}, {"usage": usage, "choices": []}]
    return "".join(f"data: {json.dumps(t)}\n\n" for t in told).encode() + b"data: [DONE]\n\n"


class StandIn:
    """Answers the requests of one conversation after the other. `begin` says which one it is now."""

    def __init__(self, ask: Callable[[dict], Awaitable[Reply]] = ask_claude):
        self.ask = ask
        self.replies: Replies | None = None
        self.standing: dict[tuple[bool, str], int] = {}  # characters that say how to answer, for each kind of request
        self.fatal: Exception | None = None  # a request of this conversation that nobody answered

    def begin(self, replies: Replies) -> None:
        self.replies, self.fatal, self.standing = replies, None, {}

    def _measured(self, body: dict) -> None:
        system = "".join(_words(m["content"]) for m in body["messages"] if m["role"] == "system")
        tools = json.dumps(body["tools"], ensure_ascii=False) if body.get("tools") else ""
        kind = bool(tools), system[:60]
        self.standing[kind] = max(self.standing.get(kind, 0), len(system) + len(tools))

    async def answer(self, request: httpx.Request) -> httpx.Response:
        if request.url.host != "openrouter.ai":
            raise httpx.ConnectError(f"Nothing goes out of a measure: {request.url.host}")
        if not request.url.path.endswith("/chat/completions"):
            return httpx.Response(503, request=request)  # Jev, or the numbers for the meaning
        body = json.loads(await request.aread())
        assert self.replies is not None, "no conversation has begun"
        self._measured(body)
        key = self.replies.key(body)
        if (reply := self.replies.find(key, body)) is None:
            try:
                reply = await patiently(body, self.ask)
            except Exception as err:
                self.fatal = err
                return httpx.Response(503, request=request)
        elif any(name.startswith("job_") for name in ids(body)):
            await asyncio.sleep(reply.seconds)  # a game is looked at meanwhile, and must not be further on or less far
        self.replies.keep(key, body, reply)
        return httpx.Response(200, content=stream(reply, size(body)), request=request)


def take_over(stand_in: StandIn) -> None:
    """From here on this process reaches nobody but the stand-in, whoever opens the connection."""

    async def answer(_: httpx.AsyncHTTPTransport, request: httpx.Request) -> httpx.Response:
        return await stand_in.answer(request)

    def refuse(_: httpx.HTTPTransport, request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(f"Nothing goes out of a measure: {request.url.host}")

    httpx.AsyncHTTPTransport.handle_async_request = answer
    httpx.HTTPTransport.handle_request = refuse
    os.environ["OPENROUTER_API_KEY"] = KEY
    os.environ.pop("CHESSBRAIN_OPENROUTER_API_KEY", None)
    for switch in ("CHESS_COACH_JEV", "CHESS_COACH_MEANING", "CHESS_COACH_EFFORT", "CHESS_COACH_ROUTE"):
        os.environ.pop(switch, None)


def same_chance(name: str) -> None:
    """The coach draws puzzles and names by chance. Two versions that are asked the same get the same draw."""
    drawn = random.Random(name)
    random.seed(name)
    secrets.choice = drawn.choice
    secrets.token_hex = lambda nbytes=32: drawn.randbytes(nbytes).hex()


# ---------- the time the coach gives a model ----------

_WAITS = re.compile(r"^((?:patience|wait)[a-z ]*): \S+", re.M)


def without_hurry(harness: Path, playbook: Path, to: Path) -> Path:
    """The coach's own words and numbers with all the time in the world. Claude Code takes seconds to start, and on a
    busy computer the coach would give it up: that would be a mark for the computer."""
    import shutil

    shutil.copytree(harness, to, ignore=shutil.ignore_patterns("*.py", "__pycache__"))
    shutil.copytree(playbook, to / "playbook")
    for file in to.glob("[0-9]-*.md"):
        text = file.read_text(encoding="utf-8")
        file.write_text(_WAITS.sub(rf"\1: {PATIENCE * TRIES}", text), encoding="utf-8", newline="\n")
    return to

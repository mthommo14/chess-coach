"""`chess-coach mcp`: the coach's tools for any MCP client, such as Claude Code, over stdio. No network port.

The connected Claude does the talking. This process calls no model, with one exception that is off unless the owner
turns it on: with CHESS_COACH_JEV=1 and an OPENROUTER_API_KEY, `search_knowledge` sends the question to Jev over
OpenRouter, and with CHESS_COACH_MEANING=1 to the model for the meaning as well, both within the day's limit
(CHESS_COACH_DAILY_USD). The tool is then announced with `openWorldHint` true (`tools.announced`). The tools are the
ones in `coach/tools.py`, the same the app's chat uses; the board tools, which need the app, are replaced by text
versions.

Built on the SDK's low-level server because it takes the tools' own JSON schemas as they are. That server neither
checks arguments nor turns exceptions into readable results, so `tools.call` does the first and `on_call_tool` the
second.
"""

import logging
import sys
import uuid

import anyio
import anyio.to_thread
from mcp.server import Server, ServerRequestContext
from mcp.server.stdio import stdio_server
from mcp.shared.exceptions import MCPError
from mcp.types import (
    INVALID_PARAMS,
    CallToolRequestParams,
    CallToolResult,
    GetPromptRequestParams,
    GetPromptResult,
    ListPromptsResult,
    ListResourcesResult,
    ListToolsResult,
    PaginatedRequestParams,
    Prompt,
    PromptMessage,
    ReadResourceRequestParams,
    ReadResourceResult,
    Resource,
    TextContent,
    TextResourceContents,
    Tool,
    ToolAnnotations,
)

from chess_coach import __version__, knowledge, state
from chess_coach.coach import engine, prompts, tools

NAME = "chess-coach"
NOTE_URI = "chess-coach://knowledge/"
PROMPTS = {
    "coach": ("Start a coaching session", "The coaching rules, and where to begin."),
    "review-last-game": ("Review my last game", "Fetch the newest game if needed, then review it."),
    "weekly-check": ("Weekly check", "What changed, what keeps going wrong, and what to train."),
}
ASKS = {
    "coach": "Start a coaching session with me. Call start_session, then tell me in a few sentences where I stand and "
    "what we should do today.",
    "review-last-game": "Review my last game. Make sure you have my newest games first.",
    "weekly-check": "Do my weekly check. Look at what you wanted to check, my games since then, and the mistakes I "
    "repeat. Be honest about the sample size, then set me one thing to train.",
}


def build() -> Server:
    """The server, without a transport, so tests can connect to it in memory."""
    session = f"mcp-{uuid.uuid4()}"  # one per process: positions seen in this conversation, and sets it creates
    offered = {s.name: s for s in tools.specs("mcp")}

    async def list_tools(_: ServerRequestContext, __: PaginatedRequestParams | None) -> ListToolsResult:
        return ListToolsResult(tools=[
            Tool(
                name=s.name, title=tools.LABELS.get(s.name), description=s.description, input_schema=s.schema,
                annotations=ToolAnnotations(**tools.announced(s)),
            )
            for s in offered.values()
        ])  # fmt: skip

    async def call_tool(_: ServerRequestContext, params: CallToolRequestParams) -> CallToolResult:
        spec = offered.get(params.name)
        if spec is None:
            payload, ok = {"error": f"There is no tool called {params.name}."}, False
        else:
            payload, ok = await anyio.to_thread.run_sync(tools.call, spec, params.arguments or {}, session)
        return CallToolResult(content=[TextContent(type="text", text=tools.as_text(payload))], is_error=not ok)

    async def list_prompts(_: ServerRequestContext, __: PaginatedRequestParams | None) -> ListPromptsResult:
        return ListPromptsResult(prompts=[Prompt(name=n, title=t, description=d) for n, (t, d) in PROMPTS.items()])

    async def get_prompt(_: ServerRequestContext, params: GetPromptRequestParams) -> GetPromptResult:
        if params.name not in PROMPTS:
            raise MCPError(code=INVALID_PARAMS, message=f"There is no prompt called {params.name}.")
        text = f"{prompts.rules_for_text_chat()}\n\n# What I want now\n\n{ASKS[params.name]}"
        message = PromptMessage(role="user", content=TextContent(type="text", text=text))
        return GetPromptResult(description=PROMPTS[params.name][1], messages=[message])

    async def list_resources(_: ServerRequestContext, __: PaginatedRequestParams | None) -> ListResourcesResult:
        return ListResourcesResult(resources=[
            Resource(uri=NOTE_URI + n.id, name=n.id, title=n.title, mime_type="text/markdown")
            for n in knowledge.notes().values()
        ])  # fmt: skip

    async def read_resource(_: ServerRequestContext, params: ReadResourceRequestParams) -> ReadResourceResult:
        uri = str(params.uri)
        note = knowledge.notes().get(uri.removeprefix(NOTE_URI))
        if note is None:
            raise MCPError(code=INVALID_PARAMS, message=f"There is no note at {uri}.")
        text = f"# {note.title}\n\n{note.body}\n"
        return ReadResourceResult(contents=[TextResourceContents(uri=uri, mime_type="text/markdown", text=text)])

    return Server(
        NAME, version=__version__, title="Chess Coach", instructions=prompts.INSTRUCTIONS,
        on_list_tools=list_tools, on_call_tool=call_tool, on_list_prompts=list_prompts, on_get_prompt=get_prompt,
        on_list_resources=list_resources, on_read_resource=read_resource,
    )  # fmt: skip


async def _serve() -> None:
    server = build()
    async with stdio_server() as (reading, writing):
        await server.run(reading, writing, server.create_initialization_options())


def run() -> None:
    # stdout carries the protocol, so everything else goes to stderr.
    logging.basicConfig(level=logging.INFO, stream=sys.stderr, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    state.init()
    try:
        anyio.run(_serve)
    finally:
        engine.close()

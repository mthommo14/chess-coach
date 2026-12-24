"""The MCP server as a client sees it, in memory and as the real process."""

import json
import os
import sys

import pytest
from mcp import Client, StdioServerParameters, stdio_client

from chess_coach import config, mcp_server, state
from chess_coach.config import ENGINE_ROOT

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def ready(built):
    state.init()
    return built


async def call(client: Client, name: str, args: dict | None = None) -> tuple[dict, bool]:
    out = await client.call_tool(name, args or {})
    return json.loads(out.content[0].text), bool(out.is_error)


async def test_tools_prompts_and_notes_are_listed(ready):
    async with Client(mcp_server.build()) as c:
        names = {t.name for t in (await c.list_tools()).tools}
        assert {"start_session", "review_game", "get_mistakes", "build_training_set", "refresh_games"} <= names
        assert not names & {"show_position", "show_line", "set_find_move"}  # these need the app
        assert {p.name for p in (await c.list_prompts()).prompts} == set(mcp_server.PROMPTS)
        notes = (await c.list_resources()).resources
        text = (await c.read_resource(notes[0].uri)).contents[0].text
        assert text.startswith("# ")


async def test_looking_something_up_says_when_it_asks_a_model_outside(ready, monkeypatch):
    """Off unless the owner turns it on, and then the tool is not announced as one that stays on this computer."""

    async def open_world() -> tuple[bool, bool]:
        async with Client(mcp_server.build()) as c:
            said = {t.name: t.annotations.open_world_hint for t in (await c.list_tools()).tools}
        return said["search_knowledge"], said["read_knowledge"]

    monkeypatch.delenv("CHESS_COACH_JEV", raising=False)
    assert await open_world() == (False, False)
    monkeypatch.setenv("CHESS_COACH_JEV", "1")
    monkeypatch.setenv("OPENROUTER_API_KEY", "a-key-for-the-test")
    assert await open_world() == (True, False)


async def test_the_rules_come_with_the_session_and_the_prompt(ready):
    async with Client(mcp_server.build()) as c:
        start, failed = await call(c, "start_session")
        assert not failed and "Stockfish" in start["how_to_coach"]
        prompt = (await c.get_prompt("review-last-game")).messages[0].content.text
        assert "Review my last game" in prompt and "{" not in prompt.split("# What I want now")[1]


async def test_bad_arguments_and_unknown_tools_are_readable_errors(ready):
    async with Client(mcp_server.build()) as c:
        for name, args in (("get_mistakes", {"days": "seven"}), ("no_such_tool", {}), ("job_status", {"id": "job_x"})):
            out, failed = await call(c, name, args)
            assert failed and out["error"]


async def test_a_training_set_from_request_to_result(ready):
    async with Client(mcp_server.build()) as c:
        built, failed = await call(c, "build_training_set", {"themes": ["mateIn1"], "count": 1, "source": "mine"})
        assert not failed
        sid = built["set"]["id"]
        asked, _ = await call(c, "next_puzzle", {"set_id": sid})
        puzzle = asked["puzzle"]
        out, _ = await call(c, "answer_puzzle", {"set_id": sid, "puzzle_id": puzzle["puzzle_id"], "moves": ["Qxf7#"]})
        assert out["correct"] and out["finished"]


async def test_what_the_coach_remembers_outlives_the_conversation(ready):
    async with Client(mcp_server.build()) as c:
        saved, failed = await call(c, "remember", {"kind": "goal", "text": "Check every capture before moving."})
        assert not failed, saved
    async with Client(mcp_server.build()) as c:
        start, _ = await call(c, "start_session")
        assert "Check every capture before moving." in json.dumps(start)


async def test_the_real_process_speaks_only_the_protocol(ready):
    env = os.environ | {"CHESS_COACH_DATA_DIR": str(ready)}
    params = StdioServerParameters(
        command=sys.executable, args=["-m", "chess_coach.cli", "mcp"], env=env, cwd=ENGINE_ROOT
    )
    async with Client(stdio_client(params)) as c:
        start, failed = await call(c, "start_session")
        assert not failed and start["how_to_coach"]


async def test_a_game_is_found_by_its_opponent_and_a_set_by_its_name(ready):
    async with Client(mcp_server.build()) as c:
        found, failed = await call(c, "review_game", {"game": "OPP2"})
        assert not failed and found["game_id"] == "2"
        missing, failed = await call(c, "review_game", {"game": "nobody_here"})
        assert failed and "no game against nobody_here" in missing["error"]
        none, failed = await call(c, "open_puzzle_set", {"title": "forks"})
        assert failed and "no puzzle sets yet" in none["error"]


async def test_what_was_agreed_comes_with_the_mistakes(ready):
    state.add_memory("check", "See whether you look at every capture.")
    async with Client(mcp_server.build()) as c:
        found, _ = await call(c, "get_mistakes")
        assert found["open_checks"][0]["text"] == "See whether you look at every capture."


async def test_a_note_never_talks_about_the_player_by_name(ready):
    async with Client(mcp_server.build()) as c:
        name = config.player_name() or config.username()
        out, failed = await call(c, "remember", {"kind": "session", "text": f"{name} asked about the Caro-Kann."})
        assert failed and name in out["error"]
        _, failed = await call(c, "remember", {"kind": "session", "text": "You asked about the Caro-Kann."})
        assert not failed

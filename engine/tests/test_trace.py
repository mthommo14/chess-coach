"""How the coach came to an answer, as it is kept for every turn (`coach/trace.py`)."""

import json
import re

from chess_coach import build, cli, harness, state
from chess_coach.coach import trace
from tests import world
from tests.chat_fakes import FakeClient, parse_stream, result, text_block_events, tool_call
from tests.test_apart import _addresses
from tests.test_openrouter import ask, asks, server, stream

__all__ = ["server"]  # a fixture


def steps(turn: dict, name: str) -> list[dict]:
    return [s for s in turn["steps"] if s["step"] == name]


def test_a_turn_on_a_paid_model_is_kept_from_question_to_answer(server):
    client, replies, _ = server
    replies += [stream(*asks("list_games", '{"limit": 1}')), stream({"content": "You won."})]
    board = {"mode": "free", "start_fen": world.START, "fen": world.START}
    said = {"session_id": None, "message": "How did my last game go?", "board": board}
    sid = parse_stream(client.post("/api/chat", json=said).text)[0][1]["session_id"]
    (turn,) = trace.of(sid)
    assert (turn["question"], turn["answer"], turn["status"]) == ("How did my last game go?", "You won.", "done")
    (coach,), (tool,), calls = steps(turn, "coach"), steps(turn, "tool"), steps(turn, "model")
    assert turn["steps"][0] == {"step": "rules", "at": 0.0, "version": harness.version(), "build": build.current()}
    assert coach["prompt"].startswith("[The Practice board") and coach["prompt"].endswith("How did my last game go?")
    assert tool["name"] == "list_games" and tool["args"] == {"limit": 1} and tool["ok"]
    assert json.loads(tool["result"])["games"]
    assert [c["what"] for c in calls] == ["the answer", "the answer", "a second reading"]
    assert calls[0]["provider"] == "ExampleHost"
    assert abs(turn["usd"] - 0.0008) < 1e-9 and turn["seconds"] > 0


def test_a_turn_on_claude_is_kept_too(chat_client):
    FakeClient.script = [
        *tool_call("t1", "list_games", {"games": [1], "board": {"fen": "x"}, "summary": "one"}),
        *text_block_events("You won."), result(),
    ]  # fmt: skip
    sid = ask(chat_client, "How did it go?")[0][1]["session_id"]
    (turn,) = trace.of(sid)
    (tool,) = steps(turn, "tool")
    assert (tool["name"], json.loads(tool["result"])) == ("list_games", {"games": [1], "summary": "one"})
    assert steps(turn, "model")[0]["provider"] == "Claude" and turn["answer"] == "You won."


def test_a_very_long_result_is_cut(data_dir):
    assert re.search(r"\(\d+ characters more\)$", trace._read("x" * (trace.LONGEST + 5)))


def test_nothing_is_noted_outside_a_turn():
    trace._turn.set(None)
    trace.note("search", query="fork")  # does not fail


def test_it_is_deleted_with_the_conversation(server):
    client, replies, _ = server
    replies.append(stream({"content": "Hello."}))
    sid = ask(client, "Hi there coach")[0][1]["session_id"]
    assert trace.of(sid)
    state.delete_chat(sid)
    state.forget_chats("9999")
    assert trace.of(sid) == [] and state.counts()["turn_traces"] == 0


def test_one_that_older_code_left_behind_goes_as_well(server):
    client, replies, _ = server
    replies += [stream({"content": "Hello."}), stream({"content": "Hello."})]
    gone, kept = (ask(client, "Hi there coach")[0][1]["session_id"] for _ in range(2))
    with state.connect() as con:
        for table in ("chat_history", "chat_sessions"):
            con.execute(f"DELETE FROM {table} WHERE session_id = ?", (gone,))
    state.forget_chats("2000")
    assert trace.of(kept) and state.counts()["turn_traces"] == 1


def test_no_address_and_no_query_of_the_coach_gives_it_out(server):
    from chess_coach import server as app

    assert "turn_traces" in state.NOT_SHOWN
    assert not [path for path in _addresses(app.create_app(probe=False)) if "trace" in path]


def test_the_command_lists_the_last_turns_and_tells_one(server, capsys):
    client, replies, _ = server
    replies += [stream({"content": "You win 73% of those games."}), stream({"content": "Hello."})]
    ask(client, "Which way should I take back in general, coach?")
    cli.main(["traces"])
    listed = capsys.readouterr().out
    assert "Which way should I take back" in listed
    cli.main(["traces", str(trace.last(1)[0]["id"])])
    told = capsys.readouterr().out
    assert f"the mark {harness.version()}, by the version {build.current()} of ChessBrain" in told
    assert "The player wrote:" in told and "Not shown to the player:" in told and told.rstrip().endswith("Hello.")

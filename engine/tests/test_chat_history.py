"""A conversation can be read back: the question from the moment it is asked, and the answer even when nobody was there
to read it. In SQLite and in Postgres."""

import asyncio
import json
import threading
import time
from pathlib import Path

import pytest

from chess_coach import state, turns
from chess_coach.coach import chat
from tests import world
from tests.chat_fakes import FakeClient, parse_stream, result, text_block_events, tool_call

SAID = [
    *text_block_events("You ask well. Let me ", "look."),
    *tool_call("t1", "get_mistakes", {"summary": "Checked your mistakes"}),
    *text_block_events("You hang ", "pieces."),
    result(),
]
KEPT = [
    {"event": "text_delta", "data": {"text": "You ask well. Let me look."}},
    {"event": "tool_start", "data": {"id": "t1", "name": "get_mistakes", "label": "Looking for repeated mistakes"}},
    {"event": "tool_end", "data": {"id": "t1", "ok": True, "summary": "Checked your mistakes"}},
    {"event": "text_delta", "data": {"text": "\n\nYou hang pieces."}},
]


@pytest.fixture(params=["sqlite", "postgres"])
def client(request, chat_client):
    if request.param == "postgres":
        request.getfixturevalue("shared")
    return chat_client


def ask(client, message: str, session_id: str | None = None, **more) -> str:
    sent = {"session_id": session_id, "message": message} | more
    return parse_stream(client.post("/api/chat", json=sent).text)[0][1]["session_id"]


def read(client, session_id: str) -> list[dict]:
    answer = client.get(f"/api/chat/{session_id}")
    assert answer.status_code == 200, answer.text
    body = answer.json()
    assert body["session_id"] == session_id
    return body["turns"]


def sessions() -> list[str]:
    with state.connect() as con:
        return [r[0] for r in con.execute("SELECT session_id FROM chat_sessions")]


def until(what) -> None:
    for _ in range(600):
        if what():
            return
        time.sleep(0.05)
    raise AssertionError("it did not happen")


async def leave_after(app, body: dict, part: str, spec: str = "2.3") -> None:
    """Ask as a browser does, and go away when `part` has been read. Returns when the server is done with it."""
    gone, asked = asyncio.Event(), False

    async def receive() -> dict:
        nonlocal asked
        if not asked:
            asked = True
            return {"type": "http.request", "body": json.dumps(body).encode(), "more_body": False}
        await gone.wait()
        return {"type": "http.disconnect"}

    async def send(message: dict) -> None:
        if gone.is_set():
            raise OSError("nobody is there")
        if part in message.get("body", b"").decode():
            gone.set()

    scope = {
        "type": "http", "asgi": {"version": "3.0", "spec_version": spec}, "http_version": "1.1", "method": "POST",
        "scheme": "http", "path": "/api/chat", "raw_path": b"/api/chat", "query_string": b"", "root_path": "",
        "headers": [(b"host", b"localhost"), (b"content-type", b"application/json")], "state": {},
    }  # fmt: skip
    await app(scope, receive, send)


def test_a_conversation_is_read_back_as_it_was_told(client):
    FakeClient.script = SAID
    sid = ask(client, "What do I get wrong?")
    FakeClient.script = [*text_block_events("Yes."), result()]
    ask(client, "Sure?", sid)
    first, second = read(client, sid)
    assert first["events"] == KEPT
    assert (first["message"], first["board"], first["status"]) == ("What do I get wrong?", None, "done")
    assert first["created_at"].endswith("Z") and second["events"][0]["data"] == {"text": "Yes."}
    assert client.get("/api/chat/nobody").status_code == 404


@pytest.mark.parametrize(("part", "spec"), [("look.", "2.3"), ("look.", "2.4"), ("", "2.4")])
def test_the_answer_is_finished_and_kept_when_the_reader_goes_away(client, part, spec):
    """In the middle of it, or before it began. Servers for ASGI 2.4 say so with an error when something is sent."""
    FakeClient.script = [*text_block_events("You ask well. Let me ", "look."), "pause", "pause", *SAID[4:]]
    client.portal.call(leave_after, client.app, {"message": "What do I get wrong?"}, part, spec)
    [sid] = sessions()
    [turn] = read(client, sid)
    assert (turn["status"], turn["events"]) == ("done", KEPT)
    assert not FakeClient.instances[0].interrupted and not client.app.state.chat.is_running(sid)
    FakeClient.script = [*text_block_events("Yes."), result()]
    ask(client, "Sure?", sid)
    assert len(read(client, sid)) == 2


def test_the_question_is_there_while_it_is_being_answered(client):
    FakeClient.script = [*text_block_events("Thinking. Your"), *["pause"] * 40, result()]
    board = {"mode": "free", "start_fen": "8/8/8/8/8/2k5/8/K6R w - - 0 1", "fen": "8/8/8/8/8/2k5/8/K6R w - - 0 1"}
    worker = threading.Thread(target=ask, args=(client, "long"), kwargs={"board": board})
    worker.start()
    until(sessions)
    [sid] = sessions()
    until(lambda: read(client, sid))
    [turn] = read(client, sid)
    assert (turn["message"], turn["status"], turn["events"]) == ("long", "running", [])
    assert turn["board"]["fen"] == board["fen"]
    until(lambda: any(c.pausing for c in FakeClient.instances))
    client.post(f"/api/chat/{sid}/interrupt")
    worker.join(60)
    [turn] = read(client, sid)
    assert (turn["status"], turn["events"]) == (
        "stopped",
        [{"event": "text_delta", "data": {"text": "Thinking. Your"}}],
    )


def test_the_database_is_never_waited_for_where_every_conversation_waits(client, monkeypatch):
    kept, connect = [], state.connect

    def checked():
        with pytest.raises(RuntimeError):
            asyncio.get_running_loop()
        kept.append(1)
        return connect()

    monkeypatch.setattr(state, "connect", checked)
    FakeClient.script = SAID
    sid = ask(client, "hi")
    ask(client, "again", sid)
    assert len(kept) > 5 and [t["status"] for t in read(client, sid)] == ["done", "done"]


def test_an_answer_that_failed_says_so(client):
    FakeClient.script = [*text_block_events("You ask well. Let me ", "look."), result(True, 529)]
    [turn] = read(client, ask(client, "hi"))
    assert turn["status"] == "failed" and [e["event"] for e in turn["events"]] == ["text_delta", "error"]


def test_a_question_whose_server_died_is_not_running_for_ever(client):
    state.save_chat_session("s1", None)
    state.add_chat_turn("s1", "hi", None)
    assert read(client, "s1")[0]["status"] == "failed"
    FakeClient.script = SAID
    ask(client, "again", "s1")
    assert [t["status"] for t in read(client, "s1")] == ["failed", "done"]


def test_stop_ends_a_turn_whose_board_is_still_being_looked_at(client, monkeypatch):
    """Stockfish may need seconds for the board. The coach that got ready meanwhile is asked nothing and goes away."""
    looking, go_on = threading.Event(), threading.Event()

    def slow(*_, **__):
        looking.set()
        go_on.wait(60)
        return "[A board]"

    monkeypatch.setattr(chat.board, "describe", slow)
    board = {"mode": "free", "start_fen": world.START, "fen": world.START}
    FakeClient.script = SAID
    asking = threading.Thread(target=lambda: ask(client, "Who is better?", board=board))
    asking.start()
    assert looking.wait(60)
    [sid] = sessions()
    client.post(f"/api/chat/{sid}/interrupt")
    asking.join(30)
    try:
        assert not asking.is_alive() and [(c.prompt, c.closed) for c in FakeClient.instances] == [(None, True)]
        assert [(t["status"], t["events"]) for t in read(client, sid)] == [("stopped", [])]
    finally:
        go_on.set()


def test_a_coach_that_falls_silent_is_given_up(client, monkeypatch):
    monkeypatch.setattr(chat, "SILENT_SECONDS", 0.05)
    FakeClient.script = [*text_block_events("Let me see"), "pause", *SAID]
    sid = ask(client, "Who is better?")
    [turn] = read(client, sid)
    assert turn["status"] == "failed" and turn["events"][-1]["event"] == "error"


async def told(manager: chat.ChatManager, message: str) -> tuple[str, list[tuple[str, dict]]]:
    """The conversation, and what the app hears of one question. It fails when the stream does not end."""
    sid = await manager.begin(None, message)
    async with asyncio.timeout(120):
        return sid, parse_stream("".join([part async for part in manager.stream(sid, message)]))


@pytest.mark.parametrize("hosted", [True, False])
def test_the_hosted_copy_gives_a_slow_answer_up_before_its_request_is_ended(client, monkeypatch, hosted):
    """Vercel cuts the stream after 300 seconds, however much the coach is still saying."""
    monkeypatch.setattr(chat, "hosted", lambda: hosted)
    # Enough for the first words, which take half a second in a test that is run alone, and much less than the pauses.
    monkeypatch.setattr(chat, "HOSTED_SECONDS", 10)
    pauses = ["pause"] * (200 if hosted else 2)
    FakeClient.script = [*text_block_events("You ask well. Let me ", "look."), *pauses, *SAID[4:]]
    manager = chat.ChatManager()
    sid, events = asyncio.run(told(manager, "What do I get wrong?"))
    [turn] = state.chat_turns(sid)
    names = [name for name, _ in events]
    if hosted:
        assert names[-3:] == ["text_delta", "error", "done"] and events[-2][1]["code"] == "unavailable"
        assert turn["status"] == "failed" and turn["events"][-1]["event"] == "error"
    else:
        assert "error" not in names and (turn["status"], turn["events"]) == ("done", KEPT)
    assert not manager.is_running(sid) and FakeClient.instances[-1].closed


def test_the_coach_is_done_well_before_vercel_ends_the_request():
    hosting = Path(__file__).parents[2] / "hosting" / "vercel.json"
    most = json.loads(hosting.read_text(encoding="utf-8"))["functions"]["app.py"]["maxDuration"]
    assert most > chat.HOSTED_SECONDS + 2 * chat.TAKE_OVER_SECONDS  # a question may wait for the one before it, twice


def test_an_answer_whose_last_words_cannot_be_told_ends_all_the_same(client, monkeypatch):
    """It went on for good: the app got its pings, and the conversation was never free again."""

    def broken(self) -> str:
        raise KeyError("uci")

    monkeypatch.setattr(chat.lines.Reader, "end", broken)
    FakeClient.script = [*text_block_events("You ask well. Let me ", "look.")[:3], result()]
    manager = chat.ChatManager()
    sid, events = asyncio.run(told(manager, "What do I get wrong?"))
    assert [name for name, _ in events][-2:] == ["error", "done"] and not manager.is_running(sid)
    assert [t["status"] for t in state.chat_turns(sid)] == ["failed"]


def test_a_conversation_goes_on_when_claude_code_has_deleted_its_own_record(client):
    """It does so after 30 days, and never had it on another computer. The coach is then told what was said."""
    FakeClient.script = SAID
    sid = ask(client, "What do I keep getting wrong?")
    FakeClient.sessions.clear()
    FakeClient.script = [*text_block_events("Look at every capture first."), result()]
    ask(client, "How do I stop that?", sid)
    asked = FakeClient.instances[-1]
    assert asked.options.resume is None and asked.options.session_id not in ("s", sid)
    assert "The player: What do I keep getting wrong?\nYou: You ask well. Let me look. You hang pieces." in asked.prompt
    assert asked.prompt.endswith(f"\n\nHow do I stop that?\n\n{chat.SHORT}")
    assert [t["status"] for t in read(client, sid)] == ["done", "done"]

    FakeClient.sessions.add("s")
    ask(client, "Thanks.", sid)
    assert (
        FakeClient.instances[-1].options.resume == "s" and FakeClient.instances[-1].prompt == f"Thanks.\n\n{chat.SHORT}"
    )


def test_a_long_conversation_is_told_again_from_its_end(client):
    FakeClient.script = [*text_block_events("word " * 400), result()]
    sid = ask(client, "first")
    for n in range(24):
        ask(client, f"question {n}", sid)
    FakeClient.sessions.clear()
    ask(client, "And now?", sid)
    prompt = FakeClient.instances[-1].prompt
    assert "(What came before is left out.)" in prompt and "The player: first" not in prompt
    assert "question 23" in prompt and len(prompt) < 13_000


def test_a_request_that_ends_before_the_answer_was_passed_on_frees_the_conversation(client):
    """The coach is done, the reader is slow, and then the request is cancelled."""
    FakeClient.script = SAID

    async def scenario() -> None:
        manager = chat.ChatManager()
        sid = await manager.begin(None, "hi")
        stream = manager.stream(sid, "hi")
        await anext(stream)
        await anext(stream)
        while (await manager.read(sid))["turns"][0]["status"] == "running":
            await asyncio.sleep(0.05)
        await stream.aclose()
        for _ in range(1200):
            if not manager.is_running(sid):
                return
            await asyncio.sleep(0.05)
        raise AssertionError("it is still held")

    asyncio.run(scenario())


def test_a_new_question_ends_the_answer_nobody_is_reading(client):
    """Retry right after the app is opened again, from an app that does not read back."""
    FakeClient.script = [*text_block_events("Thinking. Your"), *["pause"] * 40, result()]
    worker = threading.Thread(
        target=lambda: client.portal.call(leave_after, client.app, {"message": "long"}, "Thinking. Your")
    )
    worker.start()
    until(lambda: any(t.abandoned for t in client.app.state.chat.turns.values()))
    [sid] = sessions()
    FakeClient.script = [*text_block_events("Yes."), result()]
    ask(client, "Sure?", sid)
    worker.join(60)
    assert [(t["message"], t["status"]) for t in read(client, sid)] == [("long", "stopped"), ("Sure?", "done")]


def test_another_copy_can_end_the_answer_nobody_is_reading(shared, data_dir, monkeypatch):
    monkeypatch.setattr(chat.sdk, "ClaudeSDKClient", FakeClient)
    monkeypatch.setattr(turns, "BEAT_SECONDS", 0.05)
    FakeClient.script = [*text_block_events("Thinking. Your"), *["pause"] * 40, result()]

    async def scenario() -> None:
        here, there = chat.ChatManager(), chat.ChatManager()
        sid = await here.begin(None, "long")
        stream = here.stream(sid, "long")
        await anext(stream)
        assert (await there.read(sid))["turns"][0]["status"] == "running"
        with pytest.raises(chat.TurnTakenError):
            await there.begin(sid, "too soon")
        await stream.aclose()  # its reader goes away
        await asyncio.sleep(0.3)
        assert (await there.read(sid))["turns"][0]["status"] == "running"
        await there.begin(sid, "next")
        assert [t["status"] for t in (await there.read(sid))["turns"]] == ["stopped", "running"]

    asyncio.run(scenario())


def test_the_conversation_is_not_for_the_coachs_queries(client, built):
    from chess_coach import db

    ask(client, "secret")
    assert "chat_history" in state.STATE_TABLES
    with pytest.raises(Exception, match="chat_history"):
        db.run_readonly_query("SELECT * FROM state.chat_history")

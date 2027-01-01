"""The list of conversations beside the board: what each was about, its name and colour, and deleting one with a way
back. In SQLite and in Postgres."""

import threading
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from chess_coach import chats, config, server, state
from chess_coach.coach import chat
from tests import world
from tests.chat_fakes import FakeClient, parse_stream, result, text_block_events, tool_call
from tests.test_chat_history import until

SAID = [*text_block_events("Yes."), result()]
AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"


@pytest.fixture(params=["sqlite", "postgres"])
def client(request, chat_client):
    if request.param == "postgres":
        request.getfixturevalue("shared")
    FakeClient.script = SAID
    return chat_client


def ask(client, message: str, session_id: str | None = None, **more) -> str:
    sent = {"session_id": session_id, "message": message} | more
    answer = client.post("/api/chat", json=sent)
    assert answer.status_code == 200, answer.text
    return parse_stream(answer.text)[0][1]["session_id"]


def listed(client, **query) -> list[dict]:
    answer = client.get("/api/chats", params=query)
    assert answer.status_code == 200, answer.text
    return answer.json()["chats"]


def board(**more) -> dict:
    return {"mode": "free", "start_fen": world.START, "fen": world.START, "moves": [], "orientation": "white"} | more


def said(message: str, sent: dict | None = None, events: list = ()) -> None:
    """A conversation of one question, kept without asking the coach."""
    state.save_chat_session(f"chat {message}", None)
    state.end_chat_turn(state.add_chat_turn(f"chat {message}", message, sent), "done", list(events))


def long_ago(monkeypatch, minutes: int) -> None:
    """What is deleted from now on was deleted this long ago."""
    then = state.iso(datetime.now(UTC) - timedelta(minutes=minutes))
    monkeypatch.setattr(state, "now_iso", lambda: then)


def test_the_one_used_last_is_first(client):
    first, second = ask(client, "What do I get wrong?"), ask(client, "Teach me something")
    assert [c["session_id"] for c in listed(client)] == [second, first]
    ask(client, "Why?", first)
    found = listed(client)
    assert [c["session_id"] for c in found] == [first, second]
    assert found[0].pop("started_at").endswith("Z") and found[0].pop("used_at").endswith("Z")
    assert found[0] == {
        "session_id": first, "name": None, "color": None, "message": "What do I get wrong?", "about": None,
        "board": None, "turns": 2, "status": "done",
    }  # fmt: skip


def test_older_ones_are_asked_for_and_it_says_when_there_are_none(client):
    asked = [ask(client, f"Question {n}") for n in range(5)]
    seen, before = [], None
    for size in (2, 2, 1):
        page = client.get("/api/chats", params={"limit": 2} | ({"before": before} if before else {})).json()
        assert len(page["chats"]) == size
        seen += [c["session_id"] for c in page["chats"]]
        before = page["next"]
    assert before is None and seen == asked[::-1]
    assert client.get("/api/chats", params={"limit": 5}).json()["next"] is None
    assert client.get("/api/chats", params={"limit": 0}).status_code == 400


def test_a_long_first_message_is_cut(client):
    ask(client, "x" * 5000)
    assert listed(client)[0]["message"] == "x" * 200


def test_the_picture_is_what_the_player_had_on_screen(client):
    e4, e5 = {"uci": "e2e4", "san": "e4", "by": "me"}, {"uci": "e7e5", "san": "e5", "by": "engine"}
    sid = ask(client, "And now?", board=board(moves=[e4, e5], fen=AFTER_E4, orientation="black"))
    assert listed(client)[0]["board"] == {
        "fen": AFTER_E4, "orientation": "black", "last_move": {"uci": "e2e4", "san": "e4"},
    }  # fmt: skip
    ask(client, "And here?", sid, board=board(moves=[e4, e5]))
    assert listed(client)[0]["board"] == {"fen": world.START, "orientation": "white", "last_move": None}


@pytest.mark.parametrize(("point", "fen", "last"), [
    (None, "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", "e5"), (1, AFTER_E4, "e4"),
])  # fmt: skip
def test_the_picture_is_what_the_coach_put_there_last(client, point, fen, last):
    """A line stands where it stops playing by itself."""
    line = {
        "id": "board_1", "kind": "line", "fen": world.START, "orientation": "white", "point": point, "lead": None,
        "walk": None, "moves": [{"uci": "e2e4", "san": "e4", "note": None}, {"uci": "e7e5", "san": "e5", "note": None}],
    }  # fmt: skip
    FakeClient.script = [*tool_call("t1", "show_line", {"summary": "Shown", "board": line}), *SAID]
    sid = ask(client, "Show me", board=board())
    FakeClient.script = SAID
    ask(client, "Thanks", sid)
    [chat] = listed(client)
    assert chat["board"]["last_move"]["san"] == last
    assert chat["board"]["fen"].split()[0] == fen.split()[0]


def test_what_led_to_a_question_on_the_board_is_its_last_move(client):
    find = {
        "id": "board_2", "kind": "find_move", "fen": AFTER_E4, "orientation": "black", "moves": [], "walk": None,
        "lead": {"fen": world.START, "moves": [{"uci": "e2e4", "san": "e4", "note": None}]},
    }  # fmt: skip
    FakeClient.script = [*tool_call("t1", "set_find_move", {"summary": "Set", "board": find}), *SAID]
    ask(client, "Test me")
    assert listed(client)[0]["board"] == {
        "fen": AFTER_E4, "orientation": "black", "last_move": {"uci": "e2e4", "san": "e4"},
    }  # fmt: skip


def test_a_game_that_the_coach_starts_is_on_the_board(client):
    game = {"id": "play_1", "title": "Win it", "fen": AFTER_E4, "color": "black", "level": 3, "goal": None}
    said("Play with me", events=[{"event": "play", "data": game}])
    assert listed(client)[0]["board"] == {"fen": AFTER_E4, "orientation": "black", "last_move": None}


def test_it_says_what_each_one_is_about(client):
    puzzle = {"id": "lichess:a", "fen": world.START, "orientation": "white"}
    made = state.create_set("Forks you missed", "Because.", [puzzle])
    lesson = {
        "title": "The Italian", "opening": {"name": "Italian Game", "eco": "C50"}, "side": "white", "intro": "i",
        "lines": [{"id": "l1", "name": "n", "moves": []}], "links": [],
    }  # fmt: skip
    state.create_lesson("les_1", lesson, None, None)
    walk = state.add_walk(None, {"title": "The Alien Gambit", "parts": []}, {})
    solving = {"set_id": made["id"], "puzzle_id": "lichess:a", "index": 0, "status": "solving"}
    learning = {"lesson_id": "les_1", "line_id": "l1", "part": "learn"}
    asked = {
        "puzzles": board(mode="puzzle", puzzle=solving), "lesson": board(mode="lesson", lesson=learning),
        "walk": board(walk={"id": walk}, puzzle=solving), "game": board(game={"game_id": "1", "ply": 3}),
        "gone": board(game={"game_id": "nobody", "ply": 0}),
        "ai": board(game={"game_id": "2026-12-22-opus-5-5-vs-opus-5-6", "ply": 0}),
    }  # fmt: skip
    for name, sent in asked.items():
        said(name, sent)
    step = {
        "event": "board",
        "data": {"kind": "position", "fen": AFTER_E4, "orientation": "white", "walk": {"id": walk}},
    }
    said("opened", board(), [step])
    about = {c["message"]: c["about"] for c in listed(client)}
    assert about["puzzles"] == {"kind": "puzzles", "id": made["id"], "title": "Forks you missed"}
    assert about["lesson"] == {"kind": "lesson", "id": "les_1", "title": "The Italian"}
    assert about["walk"] == about["opened"] == {"kind": "walk", "id": walk, "title": "The Alien Gambit"}
    assert about["game"] == {"kind": "game", "id": "1", "title": "Win over opp1"}
    assert about["gone"] == {"kind": "game", "id": "nobody", "title": None}
    assert about["ai"] == {
        "kind": "ai_game", "id": asked["ai"]["game"]["game_id"], "title": "Opus 5.5 against Opus 5.6",
    }  # fmt: skip


def test_what_the_coach_made_is_what_it_is_about_and_that_stays(client):
    made = state.create_set("Forks you missed", "Because.", [{"id": "lichess:a"}])
    sid = ask(client, "Help me")
    FakeClient.script = [*tool_call("t1", "create_puzzle_set", {"summary": "Made", "set": made}), *SAID]
    ask(client, "Give me puzzles", sid)
    FakeClient.script = SAID
    ask(client, "What about this game?", sid, board=board(game={"game_id": "1", "ply": 3}))
    assert listed(client)[0]["about"] == {"kind": "puzzles", "id": made["id"], "title": "Forks you missed"}


def test_it_says_which_are_being_answered(client):
    FakeClient.script = [*text_block_events("Thinking. Your"), *["pause"] * 40, result()]
    worker = threading.Thread(target=ask, args=(client, "long"))
    worker.start()
    until(lambda: listed(client))
    assert listed(client)[0]["status"] == "running"
    client.post(f"/api/chat/{listed(client)[0]['session_id']}/interrupt")
    worker.join(60)
    assert listed(client)[0]["status"] == "stopped"
    FakeClient.script = [*text_block_events("Let me"), result(True, 529)]
    ask(client, "hi")
    state.save_chat_session("cut off", None)
    state.add_chat_turn("cut off", "Is anyone there?", None)
    assert [c["status"] for c in listed(client)] == ["failed", "failed", "stopped"]


def test_a_name_and_a_colour_are_kept_and_change_nothing_else(client):
    first, second = ask(client, "One"), ask(client, "Two")
    changed = client.patch(f"/api/chat/{first}", json={"name": "  My   Alien Gambit ", "color": "teal"}).json()
    assert (changed["name"], changed["color"]) == ("My Alien Gambit", "teal")
    assert client.patch(f"/api/chat/{first}", json={"color": "plum"}).json()["name"] == "My Alien Gambit"
    ask(client, "Three", first)
    ask(client, "Four", second)
    found = listed(client)
    assert [(c["session_id"], c["name"], c["color"]) for c in found] == [
        (second, None, None), (first, "My Alien Gambit", "plum")]  # fmt: skip
    assert client.patch(f"/api/chat/{first}", json={"name": " "}).json()["name"] is None
    assert client.patch("/api/chat/nobody", json={"name": "x"}).status_code == 404
    for wrong in ({"name": "x" * 81}, {"color": "#ff0000"}, {"status": "done"}):
        assert client.patch(f"/api/chat/{first}", json=wrong).status_code == 400


def test_a_deleted_conversation_is_gone_and_can_be_brought_back(client):
    sid, other = ask(client, "One"), ask(client, "Two")
    client.patch(f"/api/chat/{sid}", json={"name": "Mine", "color": "teal"})
    for _ in range(2):  # sent again after a lost answer
        assert client.delete(f"/api/chat/{sid}").json() == {"ok": True}
    assert [c["session_id"] for c in listed(client)] == [other]
    assert client.get(f"/api/chat/{sid}").status_code == 404
    assert client.patch(f"/api/chat/{sid}", json={"color": "plum"}).status_code == 404
    assert client.post("/api/chat", json={"session_id": sid, "message": "Still there?"}).status_code == 404
    back = client.post(f"/api/chat/{sid}/restore")
    assert back.status_code == 200 and (back.json()["name"], back.json()["color"]) == ("Mine", "teal")
    assert [t["message"] for t in client.get(f"/api/chat/{sid}").json()["turns"]] == ["One"]
    assert client.post(f"/api/chat/{sid}/restore").status_code == 200, "nothing to undo is no mistake"
    for gone in (client.delete("/api/chat/nobody"), client.post("/api/chat/nobody/restore")):
        assert gone.status_code == 404


def test_after_a_while_every_word_of_it_is_deleted(client, monkeypatch):
    sid, other = ask(client, "One", board=board()), ask(client, "Two")
    for one in (sid, other):
        state.add_chat_messages(one, [{"role": "user", "content": "One"}])
        state.save_board_event({"id": f"board {one}", "kind": "line"}, one)
    made = state.create_set("Made in it", "Because.", [{"id": "lichess:a"}], session_id=sid)
    with monkeypatch.context() as then:
        long_ago(then, 11)
        client.delete(f"/api/chat/{sid}")
    assert client.post(f"/api/chat/{sid}/restore").status_code == 404
    assert [c["session_id"] for c in listed(client)] == [other]
    kept = state.counts()
    assert [kept[t] for t in ("chat_sessions", "chat_history", "chat_messages", "board_events")] == [1, 1, 1, 1]
    assert [s["id"] for s in client.get("/api/puzzle-sets").json()["sets"]] == [made["id"]]


def test_its_words_go_at_home_although_nobody_looks_at_the_list(built, friend, monkeypatch):
    """Of everybody who plays here, once the app runs."""
    for who in (None, friend):
        with config.playing_as(who):
            said("Kept")
            said("Gone")
            with monkeypatch.context() as then:
                long_ago(then, 11)
                state.delete_chat("chat Gone")

    def left() -> list[int]:
        out = []
        for who in (None, friend):
            with config.playing_as(who):
                out.append(state.counts(["chat_history"])["chat_history"])
        return out

    monkeypatch.setattr(chats, "FIRST_TIDY", 0.0)
    assert left() == [2, 2]
    with TestClient(server.create_app(probe=False), base_url="http://localhost"):
        until(lambda: left() == [1, 1])


def test_one_player_whose_talks_cannot_be_opened_does_not_keep_those_of_the_next(built, friend, monkeypatch, caplog):
    with config.playing_as(friend):
        said("Gone")
        with monkeypatch.context() as then:
            long_ago(then, 11)
            state.delete_chat("chat Gone")
    monkeypatch.setattr(chats, "FIRST_TIDY", 0.0)
    app = server.create_app(probe=False)
    config.state_db().write_bytes(b"this is no database " * 100)
    with TestClient(app, base_url="http://localhost"), config.playing_as(friend):
        until(lambda: state.counts(["chat_history"]) == {"chat_history": 0})
    assert "the deleted conversations of main are not erased yet" in caplog.text


def test_claudes_own_file_of_it_goes_when_its_words_do(client, monkeypatch, caplog):
    """Claude Code keeps a conversation in a file of its own on this computer, for up to 30 days."""
    asked, fails = [], []

    def delete_session(session_id, directory=None):
        asked.append((session_id, directory))
        if fails:
            raise fails.pop()

    monkeypatch.setattr(chat.sdk, "delete_session", delete_session)
    first, second, third, fourth = (ask(client, said) for said in ("One", "Two", "Three", "Four"))
    client.delete(f"/api/chat/{fourth}")
    listed(client)
    assert asked == []  # it can still be brought back
    for sid, failure in ((first, None), (second, FileNotFoundError("gone after its 30 days")), (third, OSError("no"))):
        fails[:] = [failure] if failure else []
        with monkeypatch.context() as then:
            long_ago(then, 11)
            client.delete(f"/api/chat/{sid}")
        assert sid not in [c["session_id"] for c in listed(client)]
        assert client.post(f"/api/chat/{sid}/restore").status_code == 404
    assert asked == [("s", str(chat.workdir()))] * 3
    assert caplog.text.count("could not delete the Claude session") == 1  # the one that is gone already is no failure


def test_the_file_is_deleted_where_claude_code_keeps_it(data_dir, tmp_path_factory, monkeypatch):
    from claude_agent_sdk._internal import sessions

    # Short, as the path below has the temporary folder in it twice, and Windows takes no more than 259 characters.
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path_factory.mktemp("c")))
    known, never = str(uuid.uuid4()), str(uuid.uuid4())
    folder = sessions._get_project_dir(sessions._canonicalize_path(str(chat.workdir())))
    folder.mkdir(parents=True)
    (folder / f"{known}.jsonl").write_text('{"type": "user"}\n', encoding="utf-8")
    chat.forget_claudes([never, "no id of a session", known])
    assert not (folder / f"{known}.jsonl").exists()


def test_deleting_one_stops_its_answer(client):
    FakeClient.script = [*text_block_events("Thinking. Your"), *["pause"] * 40, result()]
    worker = threading.Thread(target=ask, args=(client, "long"))
    worker.start()
    until(lambda: any(c.pausing for c in FakeClient.instances))
    sid = listed(client)[0]["session_id"]
    assert client.delete(f"/api/chat/{sid}").status_code == 200
    worker.join(60)
    assert not worker.is_alive() and FakeClient.instances[0].interrupted
    assert client.post(f"/api/chat/{sid}/restore").json()["status"] == "stopped"

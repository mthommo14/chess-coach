"""The app state in Postgres: the same answers as SQLite, private tables, and one ceiling and one answer at a time
however many copies of the app are running."""

import asyncio
import re
from concurrent.futures import ThreadPoolExecutor

import duckdb
import pytest

from chess_coach import config, db, heard, migrations, postgres, state, turns
from chess_coach.coach import chat, openrouter
from tests.chat_fakes import parse_stream


def has_room(usd: float, limit: float) -> bool:
    try:
        return state.reserve_spend(usd, limit) > 0
    except state.OverBudgetError:
        return False


def _use_everything() -> dict:
    """One of each thing the app stores, and what comes back, without the parts that differ by clock or chance."""
    puzzles = [{"id": "mine:1:2:x", "fen": "8/8/8/8/8/8/8/8 w - - 0 1", "orientation": "white"}, {"id": "lichess:a"}]
    made = state.create_set("100% forks?", "Why \0 not é", puzzles)
    state.record_attempt("mine:1:2:x", "failed", False, 2, 0, 900, made["id"])
    state.record_attempt("mine:1:2:x", "solved", True, 0, 0, 900, made["id"])
    state.record_attempt("lichess:a", "solved", True, 0, 1, 900, made["id"])
    for _ in range(2):
        state.record_attempt("lichess:a", "solved", True, 0, 0, 900, None, "att_1")
    state.record_attempt("lichess:a", "good", False, 1, 0, 900, None)
    for _ in range(3):
        state.add_puzzle_mistake(made["id"], "lichess:a")
    state.save_chat_session("s1", None)
    state.save_chat_session("s1", "sdk")
    state.save_chat_session("s1", None)
    state.add_chat_messages("s1", [{"role": "user", "content": "What about 50%?"}, {"role": "assistant"}])
    state.save_board_event({"id": "b1", "kind": "line"}, "s1")
    lesson = {
        "title": "T", "opening": {"name": "Italian Game", "eco": "C50"}, "side": "white", "intro": "i",
        "lines": [{"id": "l1", "name": "n", "moves": []}, {"id": "l2", "name": "m", "moves": []}], "links": [],
    }  # fmt: skip
    state.create_lesson("les_1", lesson, None, None)
    for write_id in (None, None, "att_2", "att_2"):
        state.record_drill("les_1", "l1", 1, True, write_id)
    memory = state.add_memory("goal", "Check captures")
    state.update_memory(memory["id"], None, "done", "Did it")
    job, new = state.add_job("game", {"game_id": "1"})
    same, again = state.add_job("game", {"game_id": "1"})
    state.update_job(job["id"], status="running", done=2, result={"a": 1})
    sim = state.add_simulation("fen", "white", 3, "1", 4)
    for said in ("club", "strong"):
        state.set_setting("level", said)
    state.set_setting("gone", "x")
    state.set_setting("gone", None)
    lesson_on_the_board = state.add_walk("s1", {"title": "50% \0 off", "parts": []}, {"part": "moves", "at": 1})
    state.save_walk_plan(lesson_on_the_board, {"title": "é", "parts": [1]})
    state.save_walk_place(lesson_on_the_board, {"part": "moves", "at": 3})
    moved = [state.save_simulation(sim["id"], ["e2e4"], None, []), state.save_simulation(sim["id"], ["x"], None, [])]
    state.say_wrong("puzzle", "50% \0 wrong, é", {"position": "fen", "game": None})
    found = {
        "said_wrong": heard._said_wrong("Alex", config.time_zone(), "")[0].about,
        "set": state.get_set_summary(made["id"]), "sets": state.list_sets(), "items": state.get_set_items(made["id"]),
        "attempts": state.attempts(), "mistakes": state.puzzle_mistakes(made["id"], "lichess:a"),
        "tried": sorted(state.attempted_ids()), "solved": sorted(state.solved_ids()),
        "days": len({at[:10] for at in state.active_at()}),
        "chat": state.get_chat_session("s1"), "messages": state.chat_messages("s1"),
        "event": state.get_board_event("b1"),
        "lessons": state.list_lessons(), "lesson": state.get_lesson("les_1"), "drills": state.lesson_drills(),
        "memory": state.list_memory(include_closed=True), "open": state.list_memory(),
        "job": state.get_job(job["id"]), "jobs": state.list_jobs(active_only=True), "one_job": (new, again),
        "settings": [state.get_setting("level"), state.get_setting("gone"), state.get_settings("level", "gone")],
        "sim": state.get_simulation(sim["id"]), "moved": moved,
        "walk": state.get_walk(lesson_on_the_board), "walks": state.list_walks(5), "counts": state.counts(),
        "some_counts": state.counts(["lessons", "attempts"]),
    }  # fmt: skip
    assert same["id"] == job["id"]
    assert (len(found["attempts"]), len(found["drills"])) == (5, 3)
    return _plain(found)


def _plain(value):
    if isinstance(value, dict):
        return {k: "*" if k in ("id", "set_id") or k.endswith("_at") else _plain(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_plain(v) for v in value]
    return value.replace("\0", "") if isinstance(value, str) else value


def test_both_databases_give_the_same_answers(data_dir, request, monkeypatch):
    in_sqlite = _use_everything()
    request.getfixturevalue("shared")
    assert _use_everything() == in_sqlite
    assert (data_dir / "state.sqlite").exists()


def test_the_tables_are_private(shared):
    state.counts()
    with postgres.connect() as con:
        open_tables = con.execute(
            "SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = relnamespace "
            "WHERE nspname = ? AND relkind = 'r' AND NOT relrowsecurity", (postgres.SCHEMA_NAME,),
        ).fetchall()  # fmt: skip
        tables = con.execute("SELECT tablename FROM pg_tables WHERE schemaname = ?", (postgres.SCHEMA_NAME,)).fetchall()
    everyones = set()
    for step in migrations.MIGRATIONS:
        everyones |= set(re.findall(r"CREATE TABLE (?:IF NOT EXISTS )?(\w+)", step.hosted + step.hosted_once))
    assert open_tables == []
    assert {name for (name,) in tables} == {"migrations", *state.STATE_TABLES, *everyones}


def test_a_failed_block_is_undone(shared):
    with pytest.raises(ValueError), state.connect() as con:
        con.execute("INSERT INTO model_spend (usd, created_at) VALUES (?, ?)", (1.0, state.now_iso()))
        raise ValueError
    assert state.spent_today() == 0


@pytest.mark.parametrize("kept_in", ["sqlite", "postgres"])
def test_a_block_inside_another_is_a_part_of_it(friend, request, kept_in):
    if kept_in == "postgres":
        request.getfixturevalue("shared")
    with ThreadPoolExecutor(1) as elsewhere, pytest.raises(ValueError), state.connect() as con:
        state.set_setting("level", "club")
        with state.connect() as inside:
            assert inside is con
        assert state.get_setting("level") == "club"
        assert elsewhere.submit(state.get_setting, "level").result() is None  # it is not kept yet
        with config.playing_as(friend):
            state.set_setting("level", "master")  # another player's is a block of its own
        raise ValueError
    assert state.get_setting("level") is None
    with config.playing_as(friend):
        assert state.get_setting("level") == "master"
    with state.connect() as con:
        assert con is not inside


def test_the_ceiling_holds_when_calls_arrive_together(shared):
    with ThreadPoolExecutor(8) as pool:
        assert sum(pool.map(lambda _: has_room(0.01, 0.055), range(24))) == 5
    assert state.spent_today() == pytest.approx(0.05)


@pytest.mark.parametrize("kept_in", ["sqlite", "postgres"])
def test_one_player_cannot_use_up_the_others_day(friend, request, kept_in):
    if kept_in == "postgres":
        request.getfixturevalue("shared")

    def ask(who) -> bool:
        with config.playing_as(who):
            return has_room(0.1, 1.0)

    with ThreadPoolExecutor(8) as pool:
        assert sum(pool.map(lambda _: ask(friend), range(12))) == 6  # 60 cents of the dollar
    assert [ask(None) for _ in range(6)] == [True] * 4 + [False] * 2  # the rest of it, and the dollar holds for both
    assert state.spent_today() == pytest.approx(1.0)
    with config.playing_as(friend):
        assert state.counts()["model_spend"] == 0  # it is all in one place


def test_a_player_alone_has_the_whole_day(data_dir):
    assert [has_room(0.25, 1.0) for _ in range(5)] == [True] * 4 + [False]


@pytest.mark.parametrize("kept_in", ["sqlite", "postgres"])
def test_the_sql_tool_sees_the_state_but_not_the_conversations(kept_in, request, built):
    if kept_in == "postgres":
        request.getfixturevalue("shared")
    made = state.create_set("Forks", "r", [{"id": "mine:1:2:x"}])
    state.record_attempt("mine:1:2:x", "solved", True, 0, 0, 900, made["id"])
    sql = "SELECT s.title, a.first_try FROM state.attempts a JOIN state.puzzle_sets s ON s.id = a.set_id"
    assert db.run_readonly_query(sql)["rows"] == [["Forks", 1]]
    assert db.run_readonly_query("SELECT count(*) FROM state.lessons")["rows"] == [[0]]
    for hidden in ("chat_messages", "model_spend"):
        with pytest.raises(duckdb.CatalogException, match=hidden):
            db.run_readonly_query(f"SELECT * FROM state.{hidden}")
    rows = db.run_readonly_query("SELECT database_name, table_name FROM duckdb_tables() WHERE 'state' <> ''")["rows"]
    assert ["state", "attempts"] in rows and not {"chat_messages", "model_spend"} & {name for _, name in rows}


def test_a_conversation_is_answered_by_one_copy_at_a_time(shared, monkeypatch):
    assert turns.claim("s1", "a") == "mine"
    assert turns.claim("s1", "b") == "taken"
    assert not turns.beat("s1", "a")
    turns.stop("s1")
    assert turns.beat("s1", "a") and turns.claim("s1", "b") == "stopping"
    turns.release("s1", "b")  # not its own to give up
    assert turns.claim("s1", "b") == "stopping"
    turns.release("s1", "a")
    assert turns.claim("s1", "b") == "mine"
    monkeypatch.setattr(turns, "STALE_SECONDS", -1)  # its copy is gone
    assert turns.claim("s1", "c") == "mine" and turns.beat("s1", "b")


class Slow:
    """A coach that talks until it is stopped."""

    def __init__(self, session_id: str, system: str):
        self.stopped = asyncio.Event()

    async def connect(self) -> None: ...
    async def disconnect(self) -> None: ...
    async def query(self, prompt: str, *ready, **given) -> None: ...

    async def interrupt(self) -> None:
        self.stopped.set()

    async def receive_response(self):
        await self.stopped.wait()
        yield openrouter.ResultMessage(session_id="s", is_error=True, subtype="error_during_execution")


def test_another_copy_can_stop_the_answer_and_then_ask(shared, data_dir, monkeypatch):
    monkeypatch.setenv("CHESS_COACH_PROVIDER", "openrouter")
    monkeypatch.setattr(openrouter, "OpenRouterClient", Slow)
    monkeypatch.setattr(turns, "BEAT_SECONDS", 0.05)

    async def scenario() -> str:
        here, there = chat.ChatManager(), chat.ChatManager()
        sid = await here.begin(None)
        answer = asyncio.create_task(_read(here.stream(sid, "hi")))
        await asyncio.sleep(0.3)
        with pytest.raises(chat.TurnTakenError):
            await there.begin(sid)
        await there.interrupt(sid)
        await there.begin(sid)
        return await answer

    events = parse_stream(asyncio.run(scenario()))
    assert [name for name, _ in events] == ["session", "done"]


async def _read(stream) -> str:
    return "".join([piece async for piece in stream])


def test_a_database_that_is_away_is_said_plainly(shared, built, monkeypatch):
    from fastapi.testclient import TestClient

    from chess_coach import server

    monkeypatch.setattr(postgres, "settings", lambda: {"host": "127.0.0.1", "port": 1, "connect_timeout": 1})
    monkeypatch.setattr(postgres, "WAIT_SECONDS", 1)
    with TestClient(server.create_app(probe=False), base_url="http://localhost") as client:
        reply = client.get("/api/puzzle-sets")
    assert reply.status_code == 503 and "saved work" in reply.json()["error"]["message"]


def test_it_is_not_emptied_from_here(shared):
    with pytest.raises(state.SharedStateError):
        state.reset()
    with pytest.raises(state.SharedStateError):
        state.backup()

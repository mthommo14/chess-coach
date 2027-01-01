# ruff: noqa: E402  what comes first is for what is loaded after it
import os
import shutil
import tempfile
import threading

from chess_coach import fullspeed

fullspeed.ask()  # each of the processes that share the tests out reads this file, and so asks for itself

import httpx
import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.conninfo import conninfo_to_dict, make_conninfo

# Where everything is written that asked for no folder of its own, and what a thread writes after its test has ended.
# Without it that is the player's real data. It is set here, before a fixture can be forgotten.
_nowhere = tempfile.TemporaryDirectory(prefix="chess-coach-tests-", ignore_cleanup_errors=True)
os.environ["CHESS_COACH_DATA_DIR"] = _nowhere.name
# scikit-learn starts a thread for each core, and they wait for each other by spinning. On a busy computer that took the
# clustering of 166 mistakes from 1 second to 70. It is read when the package is loaded.
os.environ["OMP_NUM_THREADS"] = "1"

from chess_coach import cache, config, openings
from chess_coach.coach import board, engine, explain, known, reread, tools
from tests import world
from tests.chat_fakes import FakeClient

the_book = openings.book  # a test may put another one in its place
WORKERS = 4  # processes that share all the tests out. Each takes about 400 MB


def pytest_xdist_auto_num_workers(config):
    """Some files by themselves are done before four more processes have started, so they stay in this one. `-n 2` has
    another number, and `-n 0` none, which a debugger needs. So has xdist's own variable."""
    named = any(".py" in name for name in config.args)
    return 0 if named else int(os.environ.get("PYTEST_XDIST_AUTO_NUM_WORKERS") or WORKERS)


@pytest.fixture(autouse=True)
def player(monkeypatch):
    """A neutral player, so no test depends on this machine's .local/player.json."""
    monkeypatch.setenv("CHESS_COACH_USERNAME", "example_player")
    monkeypatch.setenv("CHESS_COACH_PLAYER_NAME", "Alex")
    monkeypatch.setenv("CHESS_COACH_MORE_PLAYERS", "[]")
    for name in config.COACHING_VARIABLES.values():
        monkeypatch.delenv(name, raising=False)


@pytest.fixture(autouse=True)
def nobody_pays(monkeypatch):
    """No key for Claude and no limit for the day, so no test depends on what this machine has set for them."""
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("CHESS_COACH_DAILY_USD", raising=False)


@pytest.fixture(autouse=True)
def fetching_is_allowed(monkeypatch):
    """What this machine has set about going out to Chess.com decides no test. The stand-ins are there either way."""
    monkeypatch.delenv("CHESS_COACH_OFFLINE", raising=False)


@pytest.fixture(autouse=True, scope="session")
def at_full_speed():
    """What a test starts, such as a script or the server, runs on the fast cores as well. With AT_FULL_SPEED somebody
    outside asks for all of it."""
    if os.environ.get("AT_FULL_SPEED"):
        yield
        return
    over = threading.Event()
    asking = threading.Thread(target=fullspeed.ask_for_all, args=(os.getpid(), over))
    asking.start()
    yield
    over.set()
    asking.join()


@pytest.fixture(autouse=True, scope="session")
def no_stockfish_is_left_behind():
    """The shared processes end with the last test, whichever that is. Python waits for them, and would never end."""
    yield
    engine.close()


@pytest.fixture(autouse=True, scope="module")
def stop_engine():
    """The shared processes end with each file of tests, so that no file starts with what another one left in them."""
    yield
    engine.close()


@pytest.fixture(autouse=True)
def fresh_memory():
    """The positions the coach was told of are forgotten with the test that told them."""
    board.forget_all()
    yield
    board.forget_all()


@pytest.fixture(autouse=True)
def every_search_is_a_search(monkeypatch):
    """Nothing Stockfish found in one test answers the next. Turning the cache on in a test ends with it."""
    monkeypatch.setattr(cache, "_on", False)


@pytest.fixture(autouse=True)
def every_search_ends_at_its_depth(monkeypatch):
    """And not when its time is up, or Stockfish would find something else whenever the computer is busy."""
    monkeypatch.setattr(explain, "SECONDS", 120.0)


@pytest.fixture(autouse=True)
def nobody_loses_patience(monkeypatch):
    """The coach goes on without a small model that says nothing for some seconds. The stand-ins always answer, but not
    always within that time when the computer is busy. A test about the waiting sets a time of its own."""
    monkeypatch.setattr(known, "PATIENCE", 120.0)
    monkeypatch.setattr(reread, "PATIENCE", 120.0)


@pytest.fixture(autouse=True)
def every_conversation_is_new(monkeypatch):
    """No test finds a job's notes already told in a conversation that another test had under the same id."""
    monkeypatch.setattr(tools, "_told", {})


@pytest.fixture
def data_dir(tmp_path, monkeypatch):
    """An empty, isolated data directory for the test. An opening book read from another one is not in it."""
    monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(tmp_path))
    the_book.cache_clear()
    yield tmp_path
    the_book.cache_clear()


@pytest.fixture
def nobody(data_dir, monkeypatch):
    """A new installation: no settings file and no username in the environment."""
    monkeypatch.delenv("CHESS_COACH_USERNAME")
    monkeypatch.setattr(config, "player_file", lambda: data_dir / "no-player.json")


@pytest.fixture
def sites(data_dir, monkeypatch):
    """Stand-ins for Chess.com and Lichess, at the last step before the network."""
    from chess_coach import endpoints
    from tests.sites_fake import Sites

    fake = Sites()
    monkeypatch.setattr(endpoints.urllib.request, "urlopen", fake)
    return fake


@pytest.fixture(scope="session")
def one_world(tmp_path_factory):
    """What `world.build` makes, made once: it takes a second, and more than a thousand tests want it."""
    folder = tmp_path_factory.mktemp("world")
    with pytest.MonkeyPatch.context() as here:
        here.setenv("CHESS_COACH_DATA_DIR", str(folder))
        world.build(folder)
    return folder


@pytest.fixture
def built(data_dir, one_world):
    """A copy of it, for the test to change as it likes."""
    shutil.copytree(one_world, data_dir, dirs_exist_ok=True)
    return data_dir


@pytest.fixture
def friend(built, tmp_path_factory, monkeypatch):
    """A second player with a data directory of their own, beside the usual one."""
    import json

    from chess_coach import players

    data = tmp_path_factory.mktemp("friend")
    one = {"id": "friend", "username": "Example_Friend", "name": "Sam", "data": str(data)}
    monkeypatch.setenv("CHESS_COACH_MORE_PLAYERS", json.dumps([one]))
    found = players.find("friend")
    with config.playing_as(found):
        world.build(data, opponent="pal", outcome="L")
    return found


@pytest.fixture
def visit(monkeypatch):
    """Asks for one address, and says how many times that opened the state in SQLite and how many statements it took.
    No answer may keep the state open while it asks the player's games or the library."""
    import duckdb

    from chess_coach import db, queries, state

    opened, statements, still_open, open_meanwhile = [], [], set(), []

    class Watched(state._Connection):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self.set_trace_callback(statements.append)
            opened.append(self)
            still_open.add(self)

        def close(self):
            super().close()
            still_open.discard(self)

    def watched(ask):
        def asked(*args, **kwargs):
            open_meanwhile.append(len(still_open))
            return ask(*args, **kwargs)

        return asked

    def visit(client, address: str) -> tuple[int, int]:
        for seen in (opened, statements, open_meanwhile):
            seen.clear()
        assert client.get(address).status_code == 200
        assert open_meanwhile and not any(open_meanwhile)
        return len(opened), len(statements)

    monkeypatch.setattr(state, "_Connection", Watched)
    for place, name in ((duckdb, "connect"), (db, "library_ready"), (queries, "library_ready")):
        monkeypatch.setattr(place, name, watched(getattr(place, name)))
    return visit


@pytest.fixture
def somebody_waits(monkeypatch):
    """Set when somebody waits for a search of `explain` that another one has begun."""
    import threading

    waits = threading.Event()

    class Search(explain.Future):
        def result(self, timeout=None):
            if not self.done():
                waits.set()
            return super().result(timeout)

    monkeypatch.setattr(explain, "Future", Search)
    return waits


@pytest.fixture
def chat_client(built, monkeypatch):
    from chess_coach import server
    from chess_coach.coach import chat

    monkeypatch.delenv("CHESS_COACH_TOKEN", raising=False)
    monkeypatch.setattr(chat.sdk, "ClaudeSDKClient", FakeClient)
    monkeypatch.setattr(chat.sdk, "get_session_info", FakeClient.session_info)
    FakeClient.instances, FakeClient.sessions = [], {"s"}
    with TestClient(server.create_app(probe=False), base_url="http://localhost") as c:
        yield c


@pytest.fixture(params=["sqlite", "postgres"])
def client(request, chat_client):
    """The app with either database behind it. A file that needs another `client` has its own."""
    if request.param == "postgres":
        request.getfixturevalue("shared")
    return chat_client


@pytest.fixture
def stockfish(built, monkeypatch):
    """A tiny opening book, and a scripted Stockfish to change in the test."""
    from chess_coach import openings
    from chess_coach.coach import engine, explain, walks
    from tests import walk_fakes

    fake, book = walk_fakes.Scripted(), walk_fakes.book()
    monkeypatch.setattr(openings, "book", lambda: book)
    monkeypatch.setattr(engine, "analyse", fake)
    explain._searched.cache_clear()
    yield fake
    for thread in list(walks._working.values()):  # a lesson is worked out further while the player is in it
        thread.join()


@pytest.fixture(scope="session")
def throwaway():
    """How to reach the throwaway database. With `-n` each process gets one of its own beside it, because a test empties
    the whole of it. What a test writes there need not outlast a power cut, so nothing waits for the disk."""
    where = os.environ.get("CHESS_COACH_TEST_PG")
    if not where:
        pytest.skip("CHESS_COACH_TEST_PG names no Postgres to test against")
    if process := os.environ.get("PYTEST_XDIST_WORKER"):
        name = f"{conninfo_to_dict(where)['dbname']}_{process}"
        with psycopg.connect(where, autocommit=True) as con:
            if not con.execute("SELECT 1 FROM pg_database WHERE datname = %s", (name,)).fetchone():
                con.execute(f'CREATE DATABASE "{name}"')
        where = make_conninfo(where, dbname=name)
    where = make_conninfo(where, options="-c synchronous_commit=off")
    with pytest.MonkeyPatch.context() as here:
        here.setenv("CHESS_COACH_TEST_PG", where)  # for the programs that a test starts
        yield where


@pytest.fixture
def shared(throwaway, monkeypatch):
    """The app state in Postgres, as the hosted copy keeps it. Name a throwaway database to run these tests:
    CHESS_COACH_TEST_PG="host=127.0.0.1 port=5432 user=postgres password=test dbname=postgres"."""
    from chess_coach import postgres

    monkeypatch.setenv("CHESS_COACH_STATE", "postgres")
    monkeypatch.setattr(postgres, "settings", lambda: conninfo_to_dict(throwaway))
    postgres.close()
    with psycopg.connect(throwaway, autocommit=True) as con:
        named = "SELECT nspname FROM pg_namespace WHERE nspname LIKE %s"
        for (name,) in con.execute(named, (f"{postgres.SCHEMA_NAME}%",)).fetchall():
            con.execute(f"DROP SCHEMA {name} CASCADE")
    yield postgres
    postgres.close()


@pytest.fixture
def supabase(monkeypatch):
    """A stand-in Supabase project, and the settings that point at it."""
    from chess_coach import published
    from chess_coach import supabase as calls
    from tests.supabase_fake import Supabase

    fake = Supabase()
    monkeypatch.setenv("SUPABASE_URL", "https://project.supabase.example")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "sb_secret_test")
    real = calls.client.__wrapped__()
    real._transport = httpx.MockTransport(fake)
    monkeypatch.setattr(calls, "client", lambda: real)
    published.forget()
    yield fake
    published.forget()


@pytest.fixture
def site(shared, built, supabase, resend, monkeypatch):
    """The hosted copy, open to everyone, with the owner's games published and nobody signed in. It is one browser, and
    `tests.hosted.Browser(site.app)` is another."""
    from chess_coach import published, server
    from tests import hosted

    world.opening_book()
    published.publish()
    for name, value in {
        "CHESS_COACH_HOSTED": "1", "ALLOWED_EMAIL": f" {hosted.OWNER.title()} ", "CHESS_COACH_SIGN_UP": "open",
        "SUPABASE_DB_HOST": "db", "SUPABASE_DB_PASSWORD": "test", "CHESS_COACH_PROVIDER": "openrouter",
        "OPENROUTER_API_KEY": "test",
    }.items():  # fmt: skip
        monkeypatch.setenv(name, value)
    monkeypatch.delenv("CHESS_COACH_MAIL_FROM", raising=False)
    monkeypatch.delenv("CHESS_COACH_MAIL_REPLY_TO", raising=False)
    with hosted.Browser(server.create_app(probe=False)) as client:
        yield client


@pytest.fixture
def accounts_here(data_dir, supabase, resend, monkeypatch):
    """The tables of the hosted copy in SQLite, so that what needs no more runs where there is no Postgres."""
    from chess_coach import migrations, state
    from tests import hosted

    monkeypatch.setenv("ALLOWED_EMAIL", hosted.OWNER)
    monkeypatch.setenv("CHESS_COACH_SIGN_UP", "open")
    monkeypatch.delenv("CHESS_COACH_MAIL_FROM", raising=False)
    monkeypatch.delenv("CHESS_COACH_MAIL_REPLY_TO", raising=False)
    with state.common() as con:
        for step in migrations.MIGRATIONS:
            for sql in migrations.statements(step.hosted_once):
                con.execute(sql)
    return resend


@pytest.fixture
def resend(monkeypatch):
    """A stand-in Resend, which sends no email."""
    from chess_coach import mail
    from tests.resend_fake import Resend

    fake = Resend()
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    real = mail.client.__wrapped__()
    real._transport = httpx.MockTransport(fake)
    monkeypatch.setattr(mail, "client", lambda: real)
    return fake

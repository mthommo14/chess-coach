"""The signs of life for whoever watches from outside: the health page that asks the database, and the address that is
told that the worker works."""

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from chess_coach import alive, postgres, worker
from tests import postgres_fake

SECRET = "/only-the-owner-knows"


@pytest.fixture(autouse=True)
def nothing_is_known(monkeypatch):
    monkeypatch.setattr(alive, "_said", None)
    monkeypatch.setattr(alive, "_unheard", set())


# ---------- the health page ----------


@pytest.fixture
def asked(monkeypatch):
    """How often the database was asked, and what it says: change `answers`."""

    class Asked:
        answers, times = True, 0

        def __call__(self) -> bool:
            self.times += 1
            return self.answers

    asked = Asked()
    monkeypatch.setattr(alive, "_ask", asked)
    return asked


def test_a_browser_that_opens_the_site_does_not_ask_the_database(chat_client, asked):
    assert "database" not in chat_client.get("/api/health").json() and asked.times == 0


def test_many_who_ask_at_once_cost_one_question(chat_client, asked, monkeypatch):
    def ask(_: int) -> dict:
        return chat_client.get("/api/health?database=true").json()

    with ThreadPoolExecutor(8) as pool:
        said = list(pool.map(ask, range(20)))
    assert {one["database"] for one in said} == {"ready"} and asked.times == 1

    asked.answers = False
    assert ask(0)["database"] == "ready", "it holds for some seconds"
    monkeypatch.setattr(alive, "KEEP", 0.0)
    reply = chat_client.get("/api/health?database=true")
    assert reply.status_code == 503
    assert reply.json() == {"error": {"code": "unavailable", "message": "The database does not answer."}}


def test_the_copy_on_this_computer_asks_its_own_file(chat_client):
    assert chat_client.get("/api/health?database=true").json()["database"] == "ready"


def test_a_stranger_hears_that_the_database_is_away_and_no_more(site, monkeypatch):
    """With the real database, and then with a port at which nothing answers."""
    assert site.get("/api/health?database=true").json()["database"] == "ready"
    here = postgres.settings()
    monkeypatch.setattr(postgres, "settings", lambda: here | {"port": "9"})
    monkeypatch.setattr(alive, "KEEP", 0.0)
    reply = site.get("/api/health?database=true")
    assert reply.status_code == 503 and "127.0.0.1" not in reply.text
    assert site.get("/api/health").json()["ok"] is True, "the site itself is up"


@pytest.fixture
def freezes(chat_client, monkeypatch):
    """A database that can freeze, behind the health page."""
    with postgres_fake.Postgres() as database:
        threading.Thread(target=database.serve_forever, daemon=True).start()
        monkeypatch.setenv("CHESS_COACH_STATE", "postgres")
        monkeypatch.setattr(postgres, "settings", lambda: database.settings)
        monkeypatch.setattr(alive, "ANSWER", 15.0)  # a full computer can need more than the usual
        postgres.close()
        yield database
        database.awake.set()
        postgres.close()
        database.shutdown()


@pytest.mark.parametrize("lets_in", [False, True])
def test_a_database_that_freezes_is_away_until_it_answers_again(chat_client, freezes, monkeypatch, lets_in):
    """Whether it takes no one in, or lets them in and then never answers, which psycopg has no limit for."""

    def ask() -> int:
        return chat_client.get("/api/health?database=true").status_code

    assert ask() == 200
    monkeypatch.setattr(alive, "KEEP", 0.0)
    monkeypatch.setattr(alive, "LONGEST", 0.5)
    monkeypatch.setattr(alive, "ANSWER", 1.0)
    freezes.lets_in = lets_in
    freezes.awake.clear()
    with ThreadPoolExecutor(5) as pool:
        asked = [pool.submit(ask) for _ in range(5)]
        try:
            assert [one.result(timeout=30) for one in asked] == [503] * 5
        finally:
            freezes.lose_connections()
            freezes.awake.set()

    monkeypatch.setattr(alive, "LONGEST", 30.0)
    until = time.monotonic() + 30
    while ask() != 200:
        assert time.monotonic() < until, "a question that never gets an answer says nothing about the next one"
    while freezes.open:
        assert time.monotonic() < until, "a question that got no answer keeps its connection"
        time.sleep(0.05)


def test_connections_that_were_lost_without_a_word_do_not_make_the_database_away(chat_client, freezes):
    """A copy of the server that slept may still hold some. The database is well, and takes new ones."""
    with postgres.inside(postgres.SCHEMA_NAME) as con:
        con.execute("SELECT 1")
    freezes.lose_connections()
    assert chat_client.get("/api/health?database=true").status_code == 200


# ---------- telling an address ----------


@pytest.fixture
def watcher():
    """A service that waits for a sign of life. It answers with `answers`."""

    class Listens(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            server.heard.append(self.path)
            self.send_response(server.answers)
            self.end_headers()

        def log_message(self, *_: object) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Listens)
    server.heard, server.answers = [], 200
    server.address = f"http://127.0.0.1:{server.server_port}{SECRET}"
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()
    server.server_close()


def test_the_address_is_told_when_there_is_one(watcher, monkeypatch):
    alive.tell(alive.WORKER)
    assert watcher.heard == []
    monkeypatch.setenv(alive.WORKER, f" {watcher.address}\n")
    alive.tell(alive.WORKER)
    alive.tell(alive.BACKUP)
    assert watcher.heard == [SECRET]


@pytest.mark.parametrize(
    "address", [None, "http://127.0.0.1:9" + SECRET, "not an address" + SECRET, "http://[" + SECRET]
)
def test_an_address_that_does_not_answer_is_named_once_and_stops_nothing(watcher, monkeypatch, caplog, address):
    watcher.answers = 404
    monkeypatch.setenv(alive.WORKER, address or watcher.address)
    for _ in range(3):
        alive.tell(alive.WORKER)
    [line] = caplog.messages
    assert alive.WORKER in line and SECRET not in line, "whoever has the address can give the sign of life"


# ---------- the worker ----------


@pytest.fixture
def one(data_dir, monkeypatch):
    """A worker with nothing to do, and what it told and when."""
    monkeypatch.setattr(worker.Worker, "_look", lambda self: None)
    one = worker.Worker()
    one.told = []
    monkeypatch.setattr(alive, "tell", one.told.append)
    return one


def test_the_worker_tells_that_it_is_alive_once_a_minute(one, monkeypatch):
    now = 1000.0
    monkeypatch.setattr(worker.time, "monotonic", lambda: now)
    for _ in range(40):  # two minutes of looks
        one.look()
        now += worker.LOOK
    assert one.told == [alive.WORKER] * 2


def test_a_worker_that_cannot_reach_the_database_is_silent(one, monkeypatch):
    """It runs, and nobody's games are looked at. That is what the owner has to hear of."""

    def away(self) -> None:
        raise postgres.UnavailableError("away")

    with monkeypatch.context() as broken:
        broken.setattr(worker.Worker, "_look", away)
        one.look()
    assert one.told == []
    one.look()
    assert one.told == [alive.WORKER]

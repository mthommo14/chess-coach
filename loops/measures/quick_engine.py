"""What the engine of one checkout does for each address of its API: statements, rows, modules, time.

    python quick_engine.py <out.json> counts|times|start|hosted [checkout]

`quick.py` starts it in a process of its own, with that checkout's Python, over a fresh copy of the made-up data. The
connections are wrapped here, from outside, so the engine that is counted is the engine that runs. `counts` and `times`
are two runs, because counting costs time.
"""

import asyncio
import json
import os
import runpy
import sqlite3
import sys
import threading
import time
from pathlib import Path
from urllib.parse import unquote, urlsplit

QUESTION = "Why do people castle early? Say it in one sentence."
WORDS = ["It brings ", "the king ", "to safety ", "and a rook ", "into play."]
FIRST_PAGE = ("health", "player", "steps", "strength", "jobs", "threads", "walks", "games", "training-options", "path",
              "brilliant", "ai-games", "chats")  # fmt: skip


# ---------- counting ----------


class Count:
    """What was asked of the databases since it was last taken."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._zero()

    def _zero(self) -> None:
        self.now = {"statements": 0, "handed": 0, "scanned": 0, "steps": 0, "opened": 0}
        self.said: list[str] = []

    def add(self, what: str, many: int = 1) -> None:
        with self._lock:
            self.now[what] += many

    def statement(self, sql: object) -> None:
        if str(sql).startswith("--"):
            return  # what the text search of SQLite asks of its own tables
        with self._lock:
            self.now["statements"] += 1
            self.said.append(" ".join(str(sql).split())[:160])

    def take(self) -> dict:
        with self._lock:
            now, said = self.now, self.said
            self._zero()
        return now | {"said": said}


def scanned(profile: dict) -> int:
    """The rows that DuckDB read from its tables for one statement."""
    return profile.get("rows_scanned", 0) + sum(map(scanned, profile.get("children", profile.get("operator", []))))


class Duck:
    """A connection of DuckDB, whose own class cannot be made larger."""

    def __init__(self, con, count: Count):
        self.__dict__.update(_con=con, _count=count, _open=False)

    def __getattr__(self, name: str):
        got = getattr(self._con, name)
        if name in ("sql", "query", "from_query", "table", "view", "read_parquet"):
            raise RuntimeError(f"`{name}` on a DuckDB connection is not counted yet: teach it to quick_engine.py.")
        return got

    def __enter__(self) -> "Duck":
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def _ended(self) -> None:
        if self._open:
            self.__dict__["_open"] = False
            told = self._con.get_profiling_information("json")
            self._count.add("scanned", scanned(json.loads(told) if isinstance(told, str) else told))

    def _ask(self, how: str, sql, *more) -> "Duck":
        self._ended()
        self._count.statement(sql)
        getattr(self._con, how)(sql, *more)
        self.__dict__["_open"] = True
        return self

    def execute(self, sql, *more) -> "Duck":
        return self._ask("execute", sql, *more)

    def executemany(self, sql, *more) -> "Duck":
        return self._ask("executemany", sql, *more)

    def cursor(self) -> "Duck":
        return duck(self._con.cursor(), self._count)

    def fetchone(self):
        row = self._con.fetchone()
        self._count.add("handed", row is not None)
        return row

    def fetchmany(self, *size):
        return self._many(self._con.fetchmany(*size))

    def fetchall(self):
        return self._many(self._con.fetchall())

    def _many(self, rows):
        self._count.add("handed", len(rows))
        return rows

    def pl(self, *a, **k):
        return self._many(self._con.pl(*a, **k))

    def df(self, *a, **k):
        return self._many(self._con.df(*a, **k))

    def close(self) -> None:
        self._ended()
        self._con.close()


def duck(con, count: Count) -> Duck:
    con.execute("PRAGMA enable_profiling='no_output'")
    con.execute("SET threads = 1")  # with more, a LIMIT stops after another number of rows each time
    return Duck(con, count)


def counting_cursor(count: Count) -> type[sqlite3.Cursor]:
    class Cursor(sqlite3.Cursor):
        def fetchone(self):
            row = super().fetchone()
            count.add("handed", row is not None)
            return row

        def fetchmany(self, *size):
            rows = super().fetchmany(*size)
            count.add("handed", len(rows))
            return rows

        def fetchall(self):
            rows = super().fetchall()
            count.add("handed", len(rows))
            return rows

        def __next__(self):
            row = super().__next__()
            count.add("handed")
            return row

    return Cursor


def counted(count: Count) -> None:
    """From here on every connection is counted, whoever opens it."""
    import duckdb

    real_duck, real_lite, Cursor = duckdb.connect, sqlite3.connect, counting_cursor(count)

    def open_duck(*a, **k):
        count.add("opened")
        return duck(real_duck(*a, **k), count)

    def step() -> None:
        count.add("steps", 10)

    def open_lite(database, *a, factory=sqlite3.Connection, **k):
        class Connection(factory):
            def cursor(self, factory=Cursor):
                return super().cursor(factory)

            def execute(self, *a):
                return self.cursor().execute(*a)

            def executemany(self, *a):
                return self.cursor().executemany(*a)

        con = real_lite(database, *a, factory=Connection, **k)
        count.add("opened")
        con.set_trace_callback(count.statement)
        con.set_progress_handler(step, 10)  # what a statement had to do, where the rows it read are not told
        return con

    duckdb.connect, sqlite3.connect = open_duck, open_lite


# ---------- asking the app ----------


class Quick:
    """A coach that answers at once, in the place of Claude's client."""

    def __init__(self, options):
        self.options = options

    async def connect(self) -> None: ...
    async def query(self, prompt, *_: object) -> None: ...
    async def interrupt(self) -> None: ...
    async def disconnect(self) -> None: ...

    async def receive_response(self):
        from claude_agent_sdk import AssistantMessage, ResultMessage, TextBlock
        from claude_agent_sdk.types import StreamEvent

        def said(event: dict) -> StreamEvent:
            return StreamEvent(uuid="u", session_id="s", event=event)

        yield said({"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}})
        for word in WORDS:
            delta = {"type": "text_delta", "text": word}
            yield said({"type": "content_block_delta", "index": 0, "delta": delta})
        yield AssistantMessage(content=[TextBlock(text="".join(WORDS))], model="m")
        yield said({"type": "content_block_stop", "index": 0})
        yield ResultMessage(subtype="success", duration_ms=1, duration_api_ms=1, is_error=False, num_turns=1,
                            session_id="s")  # fmt: skip


async def ask(app, method: str, address: str, body: dict | None = None, heard=lambda chunk: None) -> tuple[int, bytes]:
    """One request, straight to the app, without a network in between."""
    url, sent = urlsplit(address), False
    scope = {
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": method, "scheme": "http",
        "path": unquote(url.path), "raw_path": url.path.encode(), "query_string": url.query.encode(), "root_path": "",
        "headers": [(b"host", b"localhost"), (b"content-type", b"application/json")],
        "client": ("127.0.0.1", 1), "server": ("127.0.0.1", 80),
    }  # fmt: skip
    status, whole = 0, b""

    async def receive() -> dict:
        nonlocal sent
        if sent:
            await asyncio.Event().wait()
        sent = True
        return {"type": "http.request", "body": json.dumps(body).encode() if body is not None else b""}

    async def send(message: dict) -> None:
        nonlocal status, whole
        if message["type"] == "http.response.start":
            status = message["status"]
        elif message["type"] == "http.response.body":
            whole += message.get("body", b"")
            heard(message.get("body", b""))

    await app(scope, receive, send)
    return status, whole


async def addresses(app) -> dict[str, str]:
    """One address for each kind that can be read. The names in them come from the lists that the app itself gives."""

    async def got(path: str) -> object:
        status, body = await ask(app, "GET", path)
        if status != 200:
            raise RuntimeError(f"{path} answers {status}: {body[:200]!r}")
        return json.loads(body)

    async def first(path: str) -> str | None:
        """The name of the first thing in the first list that an answer has."""
        answer = await got(path)
        rows = answer if isinstance(answer, list) else next((v for v in answer.values() if isinstance(v, list)), [])
        return rows[0]["id"] if rows else None

    search = "/api/encyclopedia/search"
    known = {search: f"{search}?q=castle"}
    for template, listed in {
        "/api/games/{game_id}": "/api/games", "/api/puzzle-sets/{set_id}": "/api/puzzle-sets",
        "/api/lessons/{lesson_id}": "/api/lessons", "/api/encyclopedia/{topic}/{name}": known[search],
        "/api/chat/{session_id}": "/api/chats",
    }.items():  # fmt: skip
        if name := await first(listed):
            known[template] = f"{template.split('{')[0]}{name}"
    out = {}
    for template, methods in app.openapi()["paths"].items():
        if "get" in methods and (template in known or "{" not in template):
            out[template] = known.get(template, template)
    return dict(sorted(out.items()))


def the_app():
    from chess_coach import server
    from chess_coach.coach import chat

    chat.sdk.ClaudeSDKClient = Quick
    return server.create_app(probe=False)


async def counts() -> dict:
    count = Count()
    counted(count)
    app = the_app()
    out: dict = {"start": count.take(), "routes": {}}
    async with app.router.lifespan_context(app):
        for name in FIRST_PAGE:
            await ask(app, "GET", f"/api/{name}")
        out["modules"] = len(sys.modules)
        where = await addresses(app)
        for template, address in where.items():
            both = []
            for _ in range(2):  # once as it comes, and once more, when what can be kept is kept
                count.take()
                status, body = await ask(app, "GET", address)
                if status != 200:
                    raise RuntimeError(f"{address} answers {status}: {body[:200]!r}")
                both.append(count.take() | {"bytes": len(body)})
            out["routes"][template] = {"address": address, "first": both[0], "again": both[1]}
        out["chat"] = await chatted(app, count)
    return out


async def chatted(app, count: Count) -> dict:
    """A question to the coach: what was done until its first word, and until the end."""
    begun, first, until = time.perf_counter(), None, None
    count.take()

    def heard(chunk: bytes) -> None:
        nonlocal first, until
        if first is None and b"event: text_delta" in chunk:
            first, until = time.perf_counter() - begun, count.take()

    status, body = await ask(app, "POST", "/api/chat", {"message": QUESTION}, heard)
    if status != 200 or first is None or WORDS[-1].encode() not in body:
        raise RuntimeError(f"The coach did not answer: {status} {body[:500]!r}")
    return {"ms": first * 1000, "first": until, "rest": count.take()}


async def times() -> dict:
    app, out = the_app(), {}
    async with app.router.lifespan_context(app):
        where = await addresses(app)
        for template, address in where.items():
            took = []
            for _ in range(5):
                begun = time.perf_counter()
                await ask(app, "GET", address)
                took.append((time.perf_counter() - begun) * 1000)
            out[template] = sorted(took)[2]
        talks = [(await chatted(app, Count()))["ms"] for _ in range(5)]
    return {"routes": out, "chat": sorted(talks)[2]}


def start(hosted: Path | None) -> dict:
    """What is loaded when the server starts: on a computer, or as `hosting/app.py` starts it."""
    before, begun = set(sys.modules), time.perf_counter()
    if hosted:
        # What the app asks for to be there. Nothing is sent anywhere: a start opens no connection.
        names = ("ALLOWED_EMAIL", "RESEND_API_KEY", "SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_DB_HOST",
                 "SUPABASE_DB_PASSWORD", "OPENROUTER_API_KEY")  # fmt: skip
        os.environ.update(dict.fromkeys(names, "made-up"), SUPABASE_URL="http://127.0.0.1:9")
        runpy.run_path(str(hosted / "hosting" / "app.py"))
    else:
        from chess_coach import server

        server.create_app(probe=False)
    took = (time.perf_counter() - begun) * 1000
    names = sorted(set(sys.modules) - before)
    return {"modules": len(names), "ms": took, "names": names}


def main() -> None:
    out, what = Path(sys.argv[1]), sys.argv[2]
    if what == "counts":
        said = asyncio.run(counts())
    elif what == "times":
        said = asyncio.run(times())
    else:
        said = start(Path(sys.argv[3]) if what == "hosted" else None)
    out.write_text(json.dumps(said), encoding="utf-8")


if __name__ == "__main__":
    main()

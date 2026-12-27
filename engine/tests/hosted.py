"""The hosted copy with people in it: their browsers, their codes, and the games of a player from an account."""

import re
import shutil
import time

from fastapi.testclient import TestClient

from chess_coach import accounts_store, config, players, published, signin, state, work_queue, worker
from tests import saved, world

SITE = "https://chess.example"
OWNER = "owner@example.com"


class Browser(TestClient):
    """One browser with its own cookies. `network` is where it is."""

    def __init__(self, app, network: str = "203.0.113.1"):
        super().__init__(app, base_url=SITE, follow_redirects=False, headers={"x-real-ip": network})
        self.ask: str | None = None

    def wants_code(self, email: str, ask: str | None = None):
        reply = self.post("/api/sign-in/code", json={"email": email, "ask": ask})
        if reply.is_success:
            self.ask = reply.json()["ask"]
        return reply

    def enters(self, code: str, ask: str | None = None):
        return self.post("/api/sign-in", json={"ask": ask or self.ask, "code": code})

    def comes_in(self, resend, email: str) -> "Browser":
        """Sign in with this address, as if the last code to it was long ago."""
        with state.common() as con:
            con.execute("DELETE FROM sign_in_tries WHERE what = 'code'")
        assert self.wants_code(email).status_code == 200
        assert self.enters(code_in(resend.sent[-1])).status_code == 200
        return self

    @property
    def token(self) -> str:
        return self.cookies[signin.COOKIE]

    def account(self) -> accounts_store.Account:
        who = accounts_store.session(self.token)
        assert who is not None
        return who.account


def code_in(email: dict) -> str:
    found = re.search(r"\d{4} \d{4}", email["text"])
    assert found
    return found.group().replace(" ", "")


def later(seconds: float) -> None:
    """As if everything that was counted for a limit, and every code, were so much older."""
    with state.common() as con:
        con.execute("UPDATE sign_in_tries SET at = at - ?", (seconds,))
        con.execute("UPDATE sign_in_codes SET created_at = created_at - ?, expires_at = expires_at - ?", (seconds,) * 2)


def give_games(player: config.Player, word: str, too_late: bool = False) -> None:
    """Put games in the bucket for this player, whose opponents all have this word in their names, as the worker does.
    This copy of the program has none of them yet. With `too_late` the job was ended meanwhile, so the worker could not
    say that they are there."""
    with config.playing_as(player):
        world.build(player.data, opponent=f"{word}_", outcome="L")
        version = published.publish_player()
    if not too_late:
        with state.common() as con:
            con.execute("DELETE FROM shelves WHERE player_id = ?", (player.id,))
            con.execute("INSERT INTO shelves VALUES (?, ?, ?)", (player.id, version, time.time()))
    shutil.rmtree(player.data)
    published.forget()


def jobs_of(player: config.Player) -> list[tuple[str, dict]]:
    """What waits in the queue for this player, the oldest first."""
    return [(job["kind"], job["args"]) for job in reversed(work_queue.active(player.id))]


def the_worker_clears() -> None:
    """The worker takes away whoever is to be taken away, which it does before anything else."""
    with state.common() as con:
        con.execute("UPDATE work SET not_before = 0 WHERE kind = 'remove'")
        waiting = con.execute("SELECT count(*) FROM work WHERE kind = 'remove'").fetchone()[0]
    for _ in range(waiting):
        worker._remove(work_queue.claim("worker"))


def give_work(player: config.Player, word: str) -> dict:
    """Everything a player can have saved."""
    with config.playing_as(player):
        players.have_data()
        return saved.fill(player.id, word)


def tables(schema: str) -> dict[str, list[str]]:
    """Every row of every table of one schema, or nothing when there is none."""
    from chess_coach import postgres

    with postgres.inside(schema) as con:
        names = con.execute("SELECT tablename FROM pg_tables WHERE schemaname = ? ORDER BY 1", (schema,)).fetchall()
        return {name: sorted(str(tuple(r)) for r in con.execute(f"SELECT * FROM {name}")) for (name,) in names}


def schemas() -> set[str]:
    from chess_coach import postgres

    with postgres.inside(postgres.SCHEMA_NAME) as con:
        found = con.execute("SELECT nspname FROM pg_namespace WHERE left(nspname, 11) = ?", (postgres.SCHEMA_NAME,))
        return {name for (name,) in found.fetchall()}

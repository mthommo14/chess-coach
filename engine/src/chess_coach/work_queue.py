"""The queue of the hosted copy: the work of the computer that fetches and analyses everybody's games.

The site puts a job in, and `worker.py` takes them out, one at a time and never two of one player. A job is one row
from beginning to end. A `first` has several parts (`newcomer.PARTS`), and goes back into the line after each, further
behind: so everybody's first game comes before anybody's second part. A `refresh` does the same while its player has
too few games that are analysed.

- A worker holds what it has taken for `LEASE` seconds and renews that while it works. When it dies, somebody else
  gets the same part. Each try has a token of its own, and a try that has lost its token can write nothing any more.
- A part that fails is tried again after a minute and then after five. The third failure ends the job.
- Taking a player away (`remove`) is a job too, because their files are on the worker's disk.

The tables are step 16 of `migrations.py`, in the usual player's schema. Every function that is for the site takes
`con`, the open transaction of `state.common()` for a caller who wants the job kept or undone with their own changes.
"""

import contextlib
import json
import secrets
import time
from collections.abc import Iterator
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from chess_coach import state

REMOVE, FIRST, GAME, REFRESH, LATER = -1, 0, 2, 3, 9  # who goes first: the smallest
# By its part, of a `first`, and of a `refresh` once it goes on. The last holds for any further one.
FIRST_PARTS = (FIRST, 5, 6, 7, 8)
MORE = 2  # the part of a `first` that looks at several games at once (`newcomer.ONE_BY_ONE`)
LEASE = 60.0  # seconds
TRIES = 3
AGAIN_AFTER = (60.0, 300.0)  # seconds, after the first failure and after any other
REST = 600.0  # seconds after a refresh that is done in which there is no other
ASLEEP = 120.0  # seconds without a sign of life from any worker
MOST_NEW = 60  # people who wait for their first game, which is about what one computer does in an evening
MOST_GAMES = 10  # that one player can have waiting
SOON_GAMES = 5  # of one player in a day that go before other people's further parts. Any more go last
DAY = 86_400.0
SEEN = 14 * DAY  # who was here in this time gets their new games at night
NIGHT = range(2, 6)  # the hours of it, where the player lives
KEEP = 30 * DAY  # a job that has ended

WAITS = "Waiting for its turn"
CUT_SHORT = "The computer that looks at games was cut short three times. Start it again."


class JobError(ValueError):
    """A job that cannot be started, in words the player or the coach can read."""


class QueueFullError(JobError):
    """Too many people wait for their first game. `retry_at` is when to try again, in seconds since 1970."""

    def __init__(self, retry_at: float):
        super().__init__("Many people are waiting for their first game just now. Come back tomorrow.")
        self.retry_at = retry_at


class LostError(RuntimeError):
    """This try no longer has the job: it was stopped, or somebody else has it."""


# Whose games may be fetched: an account's player with a name on a site, while nobody has shut the account out.
_ALLOWED = """
SELECT p.id FROM account_players p JOIN accounts a ON a.id = p.account_id
WHERE p.username <> '' AND a.deleted_at IS NULL AND a.stopped_at IS NULL
"""


@contextlib.contextmanager
def _changing(con=None) -> Iterator:
    """The caller's transaction, or one of its own in which nobody else changes the queue."""
    if con is not None:
        yield con
        return
    with state.common() as own:
        own.begin_exclusive()
        yield own


@contextlib.contextmanager
def _reading(con=None) -> Iterator:
    if con is not None:
        yield con
        return
    with state.common() as own:
        yield own


# ---------- the site: putting jobs in ----------


def check_room(con=None) -> None:
    """Raise QueueFullError when so many people wait for their first game that another would wait too long."""
    with _reading(con) as con:
        waiting = con.execute(
            "SELECT count(*) FROM work WHERE kind = 'first' AND part = 0 AND status IN ('queued', 'running')"
        ).fetchone()[0]
    if waiting >= MOST_NEW:
        raise QueueFullError(time.time() + DAY)


def first(player_id: str, con=None) -> dict:
    """A new player's first games. One that failed goes on at the part it was at, and one that is there is returned.
    Raises QueueFullError."""
    with _changing(con) as con:
        found = _newest(con, player_id, "first")
        if found and found["status"] != "failed":
            return _told(con, found)
        if found is None or found["part"] == 0:
            check_room(con)
        if found is None:
            return _add(con, player_id, "first", {}, FIRST)
        con.execute(
            "UPDATE work SET status = 'queued', step = ?, error = NULL, attempts = 0, not_before = ?, updated_at = ? "
            "WHERE id = ?", (WAITS, time.time(), time.time(), found["id"]),
        )  # fmt: skip
        return _told(con, _row(con, found["id"]))


def more_games(player_id: str, con=None) -> dict:
    """The newest games again, now that the player has asked for more of them. It begins behind the parts that somebody
    waits for, so it takes nobody's place. One that failed goes on where it was."""
    with _changing(con) as con:
        found = _newest(con, player_id, "first")
        if found and found["status"] == "failed":
            return first(player_id, con)
        return _add(con, player_id, "first", {}, FIRST_PARTS[MORE], part=MORE)


def refresh(player_id: str, con=None) -> dict:
    """The newest games. One that is just done is returned as it is, unless it was about another kind of game than the
    one that counts by now."""
    rested = time.time() - REST
    with _changing(con) as con:
        found = _newest(con, player_id, "refresh")
        done = found and found["status"] == "done" and found["updated_at"] > rested
        if done and not _of_another_kind(con, found):
            return _told(con, found)
        same = _waiting(con, player_id, "refresh", {})
        old = same and same["status"] == "queued" and same["updated_at"] <= rested
        # Put in for the night, or it fetched them a while ago and waits with further ones, and now somebody is looking.
        if same and same["priority"] > REFRESH and (same["part"] == 0 or old):
            con.execute("UPDATE work SET part = 0, priority = ? WHERE id = ?", (REFRESH, same["id"]))
        return _add(con, player_id, "refresh", {}, REFRESH)


def _of_another_kind(con, refresh) -> bool:
    about = json.loads(refresh["result_json"] or "{}").get("time_class")
    counts = con.execute("SELECT time_class FROM account_players WHERE id = ?", (refresh["player_id"],)).fetchone()
    return bool(about and counts) and about != counts["time_class"]


def older_games(player_id: str, since: str, con=None) -> dict:
    """The games from an earlier day on, YYYY-MM-DD, which the player has as their `since` by now. It takes the place of
    one that still waits for another day, or somebody who changes the day again and again would hold up everybody."""
    args = {"since": since}
    with _changing(con) as con:
        con.execute(
            "DELETE FROM work WHERE player_id = ? AND kind = 'refresh' AND status = 'queued' "
            "AND args_json NOT IN (?, ?)", (player_id, _json({}), _json(args)),
        )  # fmt: skip
        return _add(con, player_id, "refresh", args, REFRESH)


def game(player_id: str, game_id: str, con=None) -> dict:
    """One game that somebody wants to see. Raises JobError when too many of theirs wait already."""
    args = {"game_id": game_id}
    with _changing(con) as con:
        if same := _waiting(con, player_id, "game", args):
            return _told(con, same)
        waiting, today = con.execute(
            "SELECT count(CASE WHEN status IN ('queued', 'running') THEN 1 END), count(*) FROM work "
            "WHERE player_id = ? AND kind = 'game' AND created_at > ?", (player_id, time.time() - DAY),
        ).fetchone()  # fmt: skip
        if waiting >= MOST_GAMES:
            raise JobError(f"{MOST_GAMES} of your games are waiting already. Ask for this one when some are done.")
        return _add(con, player_id, "game", args, GAME if today < SOON_GAMES else LATER)


def stop(player_id: str, con=None) -> None:
    """End everything of one player at once, and forget that it was there. A part that is being worked on is given up
    within seconds and can write nothing any more. What was published stays."""
    with _changing(con) as con:
        con.execute("DELETE FROM work WHERE player_id = ? AND kind <> 'remove'", (player_id,))


def remove(player_id: str, con=None) -> None:
    """End everything of one player, and have the worker delete what it holds of them. Until it has, no other job of
    theirs starts. `published.remove` takes their files off the site."""
    with _changing(con) as con:
        # A worker that does not hear of this has until then to give up. One that does says so (`gave_up`).
        until = con.execute(
            "SELECT max(lease_until) FROM work WHERE player_id = ? AND status = 'running'", (player_id,)
        ).fetchone()[0]
        stop(player_id, con)
        con.execute("DELETE FROM shelves WHERE player_id = ?", (player_id,))
        now = time.time()
        _add(con, player_id, "remove", {}, REMOVE, not_before=min(max(now, until or 0.0), now + LEASE))


# ---------- the site: reading them ----------


def get(player_id: str, job_id: str) -> dict | None:
    with state.common() as con:
        found = _row(con, job_id)
        return _told(con, found) if found and found["player_id"] == player_id and found["kind"] != "remove" else None


def active(player_id: str) -> list[dict]:
    """What waits or is being worked on, the newest first."""
    with state.common() as con:
        found = con.execute(
            "SELECT * FROM work WHERE player_id = ? AND kind <> 'remove' AND status IN ('queued', 'running') "
            "ORDER BY created_at DESC, id DESC", (player_id,),
        ).fetchall()  # fmt: skip
        return [_told(con, row) for row in found]


def has_first(player_id: str) -> bool:
    """Whether the first games of this player are still being looked at, a part at a time."""
    return any(job["kind"] == "first" for job in active(player_id))


def latest(player_id: str, limit: int) -> list[dict]:
    with state.common() as con:
        found = con.execute(
            "SELECT * FROM work WHERE player_id = ? AND kind <> 'remove' ORDER BY created_at DESC, id DESC LIMIT ?",
            (player_id, limit),
        ).fetchall()
        return [_told(con, row) for row in found]


def version(player_id: str) -> str | None:
    """Which version of the player's games there is to show, or None before anything was published."""
    with state.common() as con:
        found = con.execute("SELECT version FROM shelves WHERE player_id = ?", (player_id,)).fetchone()
    return found[0] if found else None


def _told(con, row) -> dict:
    """A job in the shape of `state.get_job`, with its place in the line."""
    going = row["status"] in ("queued", "running")
    return {
        "id": row["id"], "kind": row["kind"], "args": json.loads(row["args_json"]), "status": row["status"],
        "step": row["step"], "done": row["done"], "total": row["total"], "error": row["error"],
        "result": json.loads(row["result_json"]) if row["result_json"] else None,
        "ahead": _ahead(con, row) if row["status"] == "queued" else None, "asleep": going and _asleep(con),
        "created_at": _iso(row["created_at"]), "updated_at": _iso(row["updated_at"]),
    }  # fmt: skip


def _iso(seconds: float) -> str:
    return state.iso(datetime.fromtimestamp(seconds, UTC))


def _ahead(con, row) -> int | None:
    """How many other players come before this job. None when it is next."""
    found = con.execute(
        "SELECT count(DISTINCT player_id) FROM work WHERE player_id <> ? AND kind <> 'remove' AND (status = 'running' "
        f"OR (status = 'queued' AND not_before <= ? AND player_id IN ({_ALLOWED}) "
        "AND (priority, created_at, id) < (?, ?, ?)))",
        (row["player_id"], time.time(), row["priority"], row["created_at"], row["id"]),
    ).fetchone()[0]
    return found or None


def last_seen(con=None) -> float | None:
    """When any worker was last heard of, in seconds since 1970, or None when none ever was."""
    with _reading(con) as con:
        return con.execute("SELECT max(seen_at) FROM workers").fetchone()[0]


def _asleep(con) -> bool:
    seen = last_seen(con)
    return seen is None or seen < time.time() - ASLEEP


def _row(con, job_id: str):
    return con.execute("SELECT * FROM work WHERE id = ?", (job_id,)).fetchone()


def _newest(con, player_id: str, kind: str):
    return con.execute(
        "SELECT * FROM work WHERE player_id = ? AND kind = ? ORDER BY created_at DESC, id DESC LIMIT 1",
        (player_id, kind),
    ).fetchone()


def _waiting(con, player_id: str, kind: str, args: dict):
    return con.execute(
        "SELECT * FROM work WHERE player_id = ? AND kind = ? AND args_json = ? AND status IN ('queued', 'running')",
        (player_id, kind, _json(args)),
    ).fetchone()


def _json(args: dict) -> str:
    return json.dumps(args, sort_keys=True)


def _add(con, player_id: str, kind: str, args: dict, priority: int, not_before: float | None = None,
         part: int = 0) -> dict:  # fmt: skip
    """A new job, or the same one when it waits or runs already."""
    now = time.time()
    con.execute(
        "INSERT INTO work (id, player_id, kind, part, args_json, priority, status, step, not_before, created_at, "
        "updated_at) VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?) ON CONFLICT DO NOTHING",
        (state.new_id("job"), player_id, kind, part, _json(args), priority, WAITS, not_before or now, now, now),
    )
    found = _waiting(con, player_id, kind, args)
    if found is None:  # a worker has finished the same one between the two, so there is room for this one now
        return _add(con, player_id, kind, args, priority, not_before, part)
    return _told(con, found)


# ---------- the worker ----------


def seen(worker: str, build: str) -> None:
    """A sign of life."""
    with state.common() as con:
        con.execute(
            "INSERT INTO workers (name, seen_at, build) VALUES (?, ?, ?) "
            "ON CONFLICT (name) DO UPDATE SET seen_at = excluded.seen_at, build = excluded.build",
            (worker, time.time(), build),
        )


# Of the jobs in `work w`: those that could start now, or once the job named second is given back.
_READY = f"""
w.status = 'queued' AND w.not_before <= ? AND (w.kind = 'remove' OR w.player_id IN ({_ALLOWED}))
AND NOT EXISTS (SELECT 1 FROM work o WHERE o.player_id = w.player_id AND o.id <> w.id AND o.id <> ?
                AND (o.status = 'running' OR (o.kind = 'remove' AND o.status = 'queued')))
"""


def pressing(job: dict) -> bool:
    """Whether somebody waits for a game, who may be the same player, while this is something that nobody waits for. A
    later part of a `first` takes up to twenty minutes, and a new player is to have their first game within one."""
    if job["priority"] <= GAME:
        return False
    with state.common() as con:
        found = con.execute(
            f"SELECT 1 FROM work w WHERE {_READY} AND w.priority <= ? LIMIT 1", (time.time(), job["id"], GAME)
        )
        return bool(found.fetchall())


def claim(worker: str) -> dict | None:
    """Take the next job, or None when there is nothing to do. It has its `player_id`, `part` and `token`, and the
    `result` of what was done of it before."""
    with state.common() as con:
        if not con.execute("SELECT 1 FROM work WHERE status IN ('queued', 'running') LIMIT 1").fetchall():
            return None
        con.begin_exclusive()
        _bury(con)
        now = time.time()
        found = con.execute(
            f"SELECT w.id FROM work w WHERE {_READY} ORDER BY w.priority, w.created_at, w.id LIMIT 1", (now, "")
        ).fetchone()  # fmt: skip
        if found is None:
            return None
        con.execute(
            "UPDATE work SET status = 'running', attempts = attempts + 1, worker = ?, token = ?, lease_until = ?, "
            "done = 0, total = 0, updated_at = ? WHERE id = ?",
            (worker, secrets.token_hex(16), now + LEASE, now, found["id"]),
        )
        return _taken(_row(con, found["id"]))


def _bury(con) -> None:
    """Give back what a worker held that is dead by now. A third time ends it, except for taking somebody away."""
    now = time.time()
    con.execute(
        "UPDATE work SET status = 'failed', error = ?, token = NULL, updated_at = ? "
        "WHERE status = 'running' AND lease_until < ? AND attempts >= ? AND kind <> 'remove'",
        (CUT_SHORT, now, now, TRIES),
    )
    con.execute(
        "UPDATE work SET status = 'queued', step = ?, token = NULL, updated_at = ? "
        "WHERE status = 'running' AND lease_until < ?", (WAITS, now, now),
    )  # fmt: skip


def _taken(row) -> dict:
    keys = ("id", "player_id", "kind", "part", "priority", "token", "attempts")
    return {key: row[key] for key in keys} | {
        "args": json.loads(row["args_json"]), "result": json.loads(row["result_json"]) if row["result_json"] else None,
    }  # fmt: skip


def held(job_id: str, token: str) -> dict:
    """The job as `claim` gave it. Raises LostError."""
    with state.common() as con:
        found = _row(con, job_id)
    if found is None or found["token"] != token or found["status"] != "running":
        raise LostError(job_id)
    return _taken(found)


def _write(job: dict, **values) -> None:
    """Change the row, if this try still has it. Raises LostError."""
    with state.common() as con:
        _write_in(con, job, values)


def _write_in(con, job: dict, values: dict) -> None:
    values = values | {"updated_at": time.time()}
    if "result" in values:
        values["result_json"] = json.dumps(values.pop("result"))
    done = con.execute(
        f"UPDATE work SET {', '.join(f'{name} = ?' for name in values)} WHERE id = ? AND token = ? "
        "AND status = 'running'", (*values.values(), job["id"], job["token"]),
    )  # fmt: skip
    if done.rowcount != 1:
        raise LostError(job["id"])


def renew(job: dict) -> None:
    """Hold it for another while. Raises LostError."""
    _write(job, lease_until=time.time() + LEASE)


TOLD = {"step", "done", "total", "result"}


def tell(job: dict, **values) -> None:
    """How far it is: `step`, `done`, `total` or `result`. Raises LostError."""
    if unknown := set(values) - TOLD:
        raise ValueError(f"unknown job fields: {', '.join(sorted(unknown))}")
    _write(job, **values)


def show(job: dict, version: str, **values) -> None:
    """The same, and from the same moment on the site shows this version of the player's games. Raises LostError."""
    with state.common() as con:
        _write_in(con, job, values)
        con.execute(
            "INSERT INTO shelves (player_id, version, published_at) VALUES (?, ?, ?) ON CONFLICT (player_id) "
            "DO UPDATE SET version = excluded.version, published_at = excluded.published_at",
            (job["player_id"], version, time.time()),
        )


_LET_GO = {"token": None, "lease_until": None}


def finish(job: dict, step: str) -> None:
    _write(job, status="done", step=step, **_LET_GO)


def next_part(job: dict, step: str) -> None:
    """This part of a `first` or a `refresh` is done, and the next one waits for its turn."""
    part = job["part"] + 1
    _write(job, status="queued", part=part, priority=FIRST_PARTS[min(part, len(FIRST_PARTS) - 1)], step=step,
           attempts=0, not_before=time.time(), done=0, total=0, **_LET_GO)  # fmt: skip


def fail(job: dict, why: str, again: bool = True) -> None:
    """It went wrong, in words for the player. Unless `again` is false it is tried again, three times in all."""
    now = time.time()
    why = why.removesuffix(" Try again in a minute.").removesuffix(" Try again in a minute or two.")
    if job["kind"] == "remove" or (again and job["attempts"] < TRIES):
        wait = AGAIN_AFTER[min(job["attempts"], len(AGAIN_AFTER)) - 1]
        _write(job, status="queued", step=f"{why} It will be tried once more by itself.", not_before=now + wait,
               **_LET_GO)  # fmt: skip
    else:
        _write(job, status="failed", error=why, **_LET_GO)


def give_back(job: dict) -> None:
    """The worker lets go of it before it is done, and that does not count as a try."""
    _write(job, status="queued", step=WAITS, attempts=job["attempts"] - 1, not_before=time.time(), **_LET_GO)


def give_back_all(worker: str) -> None:
    """What this worker held when it died. It must know that it is the only one of that name."""
    with state.common() as con:
        con.execute(
            "UPDATE work SET status = 'queued', step = ?, token = NULL, updated_at = ? "
            "WHERE status = 'running' AND worker = ? AND (attempts < ? OR kind = 'remove')",
            (WAITS, time.time(), worker, TRIES),
        )


def gave_up(player_id: str) -> None:
    """Nothing here works on this player any more, so what they had can be deleted now."""
    with state.common() as con:
        con.execute("UPDATE work SET not_before = ? WHERE player_id = ? AND kind = 'remove' AND status = 'queued'",
                    (time.time(), player_id))  # fmt: skip


def removed(job: dict) -> None:
    """A `remove` is done, and with it goes the last row that has the player."""
    with state.common() as con:
        con.execute("DELETE FROM work WHERE id = ? AND token = ?", (job["id"], job["token"]))


def set_time_class(player_id: str, kind: str, instead_of: str) -> None:
    """The kind of game they play most, unless they have chosen one meanwhile."""
    with state.common() as con:
        con.execute("UPDATE account_players SET time_class = ? WHERE id = ? AND time_class = ?",
                    (kind, player_id, instead_of))  # fmt: skip


def set_since(player_id: str, since: str) -> None:
    """The day from which on their games are here, unless they have chosen an earlier one meanwhile."""
    with state.common() as con:
        con.execute("UPDATE account_players SET since = ? WHERE id = ? AND (since IS NULL OR since > ?)",
                    (since, player_id, since))  # fmt: skip


def nightly() -> int:
    """Put in a refresh for everybody who was here lately and for whom it is night. Returns for how many."""
    now = time.time()
    with state.common() as con:
        con.begin_exclusive()
        found = con.execute(
            "SELECT p.id, p.time_zone FROM account_players p JOIN accounts a ON a.id = p.account_id "
            f"WHERE a.seen_at >= ? AND p.id IN ({_ALLOWED}) AND NOT EXISTS (SELECT 1 FROM work w "
            "WHERE w.player_id = p.id AND (w.status IN ('queued', 'running') "
            "OR (w.kind = 'refresh' AND w.updated_at > ?)))", (now - SEEN, now - len(NIGHT) * 3600.0 - 3600.0),
        ).fetchall()  # fmt: skip
        night = [r["id"] for r in found if datetime.fromtimestamp(now, ZoneInfo(r["time_zone"])).hour in NIGHT]
        for player_id in night:
            _add(con, player_id, "refresh", {}, LATER)
    return len(night)


def tidy() -> None:
    """Forget the jobs that ended long ago, and those of players who are gone."""
    with state.common() as con:
        con.begin_exclusive()
        con.execute("DELETE FROM work WHERE status IN ('done', 'failed') AND updated_at < ?", (time.time() - KEEP,))
        con.execute("DELETE FROM work WHERE kind <> 'remove' AND player_id NOT IN (SELECT id FROM account_players)")
        con.execute("DELETE FROM shelves WHERE player_id NOT IN (SELECT id FROM account_players)")
        con.execute("DELETE FROM workers WHERE seen_at < ?", (time.time() - KEEP,))

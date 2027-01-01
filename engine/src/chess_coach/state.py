"""App state: puzzle sets, attempts, chat sessions, board events, opening lessons and their drills, the coach's
memory, background jobs, practice games against Stockfish and the web app's threads, in SQLite at <data>/state.sqlite.
A hosted copy keeps the same tables in Postgres (CHESS_COACH_STATE=postgres, see `postgres.py`).

It is kept apart from the analytics database so a pipeline rebuild never loses it.
A set stores a JSON snapshot of each puzzle when it is created, so a set still opens even if a later pipeline run
no longer produces one of its puzzles.
"""

import contextlib
import json
import secrets
import sqlite3
import threading
import time
from collections.abc import Collection, Iterator, Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from chess_coach import ceilings, migrations
from chess_coach.ceilings import OverBudgetError
from chess_coach.config import (
    Player,
    data_dir,
    hosted,
    player,
    playing_as,
    shared_dir,
    shared_state,
    state_db,
    time_zone,
)

_CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def iso(when: datetime) -> str:
    return when.strftime("%Y-%m-%dT%H:%M:%SZ")


def now_iso() -> str:
    return iso(datetime.now(UTC))


def new_id(prefix: str) -> str:
    """A ULID-style id: 10 characters of millisecond time then 16 random characters, sortable by creation."""
    t = int(time.time() * 1000)
    head = "".join(_CROCKFORD[(t >> (5 * i)) & 31] for i in reversed(range(10)))
    tail = "".join(secrets.choice(_CROCKFORD) for _ in range(16))
    return f"{prefix}_{head}{tail}"


WAIT_SECONDS = 10  # for another one that writes to the same file
_opening = threading.Lock()
_open = threading.local()  # the connections that are open in this thread, by the file or the schema they are to


class _Connection(sqlite3.Connection):
    def begin_exclusive(self) -> None:
        """Until this transaction ends, no other one gets past the same call."""
        self.execute("BEGIN IMMEDIATE")


@contextlib.contextmanager
def connect() -> Iterator[_Connection]:
    """One transaction on the app state: it is kept when the block ends, and undone when the block fails.

    Inside of such a block another one for the same player is a part of it, and opens nothing. So whoever has many
    things to ask puts one around them all: opening takes longer than most questions, and on a hosted copy each opening
    is four more round trips to the database. But:

    - Nothing may be awaited in it, because it belongs to the thread. Nothing slow belongs in it either, such as DuckDB
      or a download, because a hosted copy has only a few connections for everybody.
    - An inner block that fails is not undone by itself. When the outer one catches the error, what the inner one had
      written until then is kept.
    - For the usual player `common()` is the same state, so it is a part of the outer block as well.
    - `begin_exclusive()` fails in SQLite when the outer block has written something before."""
    if shared_state():
        from chess_coach import postgres

        place, opened = postgres.schema(), postgres.connect
    else:
        place, opened = str(state_db()), _file
    here = _open.__dict__
    if place in here:
        yield here[place]
        return
    with opened() as con:
        here[place] = con
        try:
            yield con
        finally:
            del here[place]


@contextlib.contextmanager
def _file() -> Iterator[_Connection]:
    path = state_db()
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path, timeout=WAIT_SECONDS, factory=_Connection)
    try:
        con.row_factory = sqlite3.Row
        # SQLite does not wait its turn to switch a new file to WAL, so threads that open it together would fail.
        with _opening:
            con.execute("PRAGMA journal_mode=WAL")
            _migrate(con)
        con.execute("PRAGMA foreign_keys=ON")
        with con:
            yield con
    finally:
        con.close()


def _migrate(con: _Connection) -> None:
    """Take the steps this file has not had, each in one transaction."""
    had = _steps_had(con)
    for step in migrations.MIGRATIONS:
        if step.number in had:
            continue
        with con:
            con.begin_exclusive()
            if step.number in _steps_had(con):  # another process took it meanwhile
                continue
            for sql in migrations.statements(migrations.TABLE + step.everywhere):
                con.execute(sql)
            con.execute(migrations.DONE, (step.number, step.name, now_iso()))


def _steps_had(con: _Connection) -> set[int]:
    if con.execute("SELECT 1 FROM sqlite_master WHERE name = 'migrations'").fetchone() is None:
        return set()
    return {r[0] for r in con.execute("SELECT number FROM migrations")}


@contextlib.contextmanager
def common() -> Iterator[_Connection]:
    """The same for what belongs to no player: what the coach costs and who is signed in. It is in the usual state."""
    with playing_as(None), connect() as con:
        yield con


MOST_KEPT_BYTES = 20_000_000  # of one player on the hosted copy, whose database is small and shared by all


class FullError(RuntimeError):
    """The player keeps as much as they can. The words are for them."""

    def __init__(self) -> None:
        super().__init__(
            f"This cannot be kept, because your {MOST_KEPT_BYTES // 1_000_000} MB on this site are full. Delete "
            "conversations you no longer need. That makes room after about ten minutes."
        )


def is_an_accounts() -> bool:
    """Whether the work at hand is for a player who came with an account of their own, and not for one of the owner's.
    These have ceilings on the hosted copy."""
    who = player() if hosted() else None
    return who is not None and who.added_here


@contextlib.contextmanager
def adding() -> Iterator[_Connection]:
    """`connect` for what adds to what the player keeps: it raises FullError when there is no room for more. What makes
    nothing larger uses `connect`, and so does what belongs to an answer that has begun: its question was let in."""
    with connect() as con:
        if is_an_accounts():
            _find_room(con)
        yield con


def _find_room(con) -> None:
    if con.kept_bytes() >= MOST_KEPT_BYTES:
        raise FullError


def init() -> None:
    """Create state.sqlite. Postgres makes its tables on the first connection, so a start does not wait for it."""
    if shared_state():
        return
    with connect():
        pass


# ---------- puzzle sets ----------


def create_set(
    title: str, rationale: str, puzzles: list[dict], session_id: str | None = None, goes_on: dict | None = None
) -> dict:
    """With `goes_on` it has no end: that is what its next puzzles should be like (practice.py)."""
    set_id = new_id("set")
    with adding() as con:
        con.execute(
            "INSERT INTO puzzle_sets (id, title, rationale, created_at, session_id, goes_on) VALUES (?, ?, ?, ?, ?, ?)",
            (set_id, title, rationale, now_iso(), session_id, json.dumps(goes_on) if goes_on is not None else None),
        )
        con.executemany(
            "INSERT INTO puzzle_set_items (set_id, position, puzzle_id, puzzle_json) VALUES (?, ?, ?, ?)",
            [(set_id, i, p["id"], json.dumps(p)) for i, p in enumerate(puzzles)],
        )
    summary = get_set_summary(set_id)
    assert summary is not None
    return summary


def goes_on(set_id: str) -> dict | None:
    """What the next puzzles of a set without an end should be like, or None for a set that ends."""
    with connect() as con:
        row = con.execute("SELECT goes_on FROM puzzle_sets WHERE id = ?", (set_id,)).fetchone()
    return json.loads(row["goes_on"]) if row and row["goes_on"] else None


def add_to_set(set_id: str, position: int, puzzle: dict) -> None:
    """At that place. Two windows that ask at once get the puzzle of the first."""
    with adding() as con:
        con.execute(
            "INSERT INTO puzzle_set_items (set_id, position, puzzle_id, puzzle_json) VALUES (?, ?, ?, ?) "
            "ON CONFLICT (set_id, position) DO NOTHING",
            (set_id, position, puzzle["id"], json.dumps(puzzle)),
        )


_SUMMARY_SQL = """
SELECT s.id, s.title, s.rationale, s.created_at, s.goes_on IS NOT NULL AS endless,
       (SELECT count(*) FROM puzzle_set_items i WHERE i.set_id = s.id) AS count,
       (SELECT count(*) FROM puzzle_set_items i WHERE i.set_id = s.id AND i.puzzle_id LIKE 'mine:%') AS mine,
       (SELECT count(DISTINCT a.puzzle_id) FROM attempts a WHERE a.set_id = s.id) AS attempted,
       (SELECT count(DISTINCT a.puzzle_id) FROM attempts a
         WHERE a.set_id = s.id AND a.first_try = 1 AND a.result = 'solved'
           AND a.id = (SELECT min(b.id) FROM attempts b WHERE b.set_id = s.id AND b.puzzle_id = a.puzzle_id)
       ) AS solved_first_try,
       (SELECT count(DISTINCT a.puzzle_id) FROM attempts a
         WHERE a.set_id = s.id AND a.good = 1
           AND a.id = (SELECT min(b.id) FROM attempts b WHERE b.set_id = s.id AND b.puzzle_id = a.puzzle_id)
       ) AS good,
       (SELECT puzzle_json FROM puzzle_set_items i WHERE i.set_id = s.id ORDER BY position LIMIT 1) AS first_json
FROM puzzle_sets s
"""


def _summary(row: sqlite3.Row) -> dict:
    """A set as the list shows it, with the position it opens on."""
    first = json.loads(row["first_json"]) if row["first_json"] else {}
    keys = ("id", "title", "rationale", "created_at", "count", "mine", "attempted", "solved_first_try", "good")
    opens = {"first_fen": first.get("fen"), "orientation": first.get("orientation")}
    return {k: row[k] for k in keys} | opens | {"endless": bool(row["endless"])}


def list_sets() -> list[dict]:
    with connect() as con:
        rows = con.execute(_SUMMARY_SQL + " ORDER BY s.created_at DESC, s.id DESC").fetchall()
    return [_summary(r) for r in rows]


def get_set_summary(set_id: str) -> dict | None:
    with connect() as con:
        row = con.execute(_SUMMARY_SQL + " WHERE s.id = ?", (set_id,)).fetchone()
    return _summary(row) if row else None


def get_set_items(set_id: str) -> list[dict]:
    """The set's puzzle snapshots in play order."""
    with connect() as con:
        rows = con.execute(
            "SELECT puzzle_json FROM puzzle_set_items WHERE set_id = ? ORDER BY position", (set_id,)
        ).fetchall()
    return [json.loads(r["puzzle_json"]) for r in rows]


# ---------- attempts ----------


def record_attempt(
    puzzle_id: str,
    result: str,
    first_try: bool,
    mistakes: int,
    hints: int,
    ms: int,
    set_id: str | None,
    write_id: str | None = None,
) -> None:
    """`result` is solved, failed, skipped, or good: ended with a good move that is not the answer. One with a
    `write_id` that is here already changes nothing."""
    good = result == "good"
    kept = "skipped" if good else result
    with adding() as con:
        con.execute(
            "INSERT INTO attempts "
            "(set_id, puzzle_id, result, good, first_try, mistakes, hints, ms, created_at, write_id) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (write_id) DO NOTHING",
            (set_id, puzzle_id, kept, int(good), int(first_try), mistakes, hints, ms, now_iso(), write_id),
        )


def add_puzzle_mistake(set_id: str, puzzle_id: str) -> None:
    with adding() as con:
        con.execute(
            "INSERT INTO puzzle_mistakes VALUES (?, ?, 1) "
            "ON CONFLICT(set_id, puzzle_id) DO UPDATE SET mistakes = puzzle_mistakes.mistakes + 1",
            (set_id, puzzle_id),
        )


def puzzle_mistakes(set_id: str, puzzle_id: str) -> int:
    with connect() as con:
        row = con.execute("SELECT mistakes FROM puzzle_mistakes WHERE set_id = ? AND puzzle_id = ?",
                          (set_id, puzzle_id)).fetchone()  # fmt: skip
    return row[0] if row else 0


def attempted_ids() -> set[str]:
    with connect() as con:
        return {r[0] for r in con.execute("SELECT DISTINCT puzzle_id FROM attempts")}


def solved_ids() -> set[str]:
    with connect() as con:
        return {r[0] for r in con.execute("SELECT DISTINCT puzzle_id FROM attempts WHERE result = 'solved'")}


def attempts() -> list[dict]:
    with connect() as con:
        rows = [dict(r) for r in con.execute("SELECT * FROM attempts ORDER BY id")]
    for row in rows:
        if row.pop("good"):
            row["result"] = "good"
    return rows


# ---------- chat sessions ----------


def get_chat_session(session_id: str) -> dict | None:
    """None for one that is deleted, also while it can still be brought back."""
    with connect() as con:
        sql = "SELECT * FROM chat_sessions WHERE session_id = ? AND deleted_at IS NULL"
        row = con.execute(sql, (session_id,)).fetchone()
    return dict(row) if row else None


def save_chat_session(session_id: str, sdk_session_id: str | None) -> None:
    ts = now_iso()
    with connect() as con:
        con.execute(
            "INSERT INTO chat_sessions (session_id, sdk_session_id, created_at, updated_at) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(session_id) DO UPDATE SET "
            "sdk_session_id = coalesce(excluded.sdk_session_id, chat_sessions.sdk_session_id), "
            "updated_at = excluded.updated_at",
            (session_id, sdk_session_id, ts, ts),
        )


def chat_messages(session_id: str) -> list[dict]:
    with connect() as con:
        rows = con.execute("SELECT message_json FROM chat_messages WHERE session_id = ? ORDER BY id", (session_id,))
        return [json.loads(row[0]) for row in rows]


def add_chat_messages(session_id: str, messages: list[dict]) -> None:
    with connect() as con:
        con.executemany(
            "INSERT INTO chat_messages (session_id, message_json) VALUES (?, ?)",
            [(session_id, json.dumps(m, ensure_ascii=False)) for m in messages],
        )


def add_chat_turn(session_id: str, message: str, board: dict | None) -> int:
    """What the player asked, kept before it is answered."""
    with adding() as con:
        # Only one turn runs at a time, so one that still says so was cut off with the program that ran it.
        con.execute(
            "UPDATE chat_history SET status = 'failed' WHERE session_id = ? AND status = 'running'", (session_id,)
        )
        return con.execute(
            "INSERT INTO chat_history (session_id, message, board_json, status, events_json, created_at) "
            "VALUES (?, ?, ?, 'running', '[]', ?) RETURNING id",
            (session_id, message, json.dumps(board) if board else None, now_iso()),
        ).fetchone()[0]


def end_chat_turn(turn_id: int, status: str, events: list[dict]) -> None:
    with connect() as con:
        con.execute(
            "UPDATE chat_history SET status = ?, events_json = ? WHERE id = ?",
            (status, json.dumps(events, ensure_ascii=False), turn_id),
        )


def chat_turns(session_id: str) -> list[dict]:
    """The conversation, oldest first. The last turn may say it is running when the program that ran it is gone."""
    return turns_of([session_id])[session_id]


def turns_of(session_ids: list[str]) -> dict[str, list[dict]]:
    """The same for several conversations."""
    out: dict[str, list[dict]] = {i: [] for i in session_ids}
    with connect() as con:
        sql = f"SELECT * FROM chat_history WHERE session_id IN ({_marks(session_ids)}) ORDER BY id"
        for r in con.execute(sql, session_ids):
            out[r["session_id"]].append({
                "id": r["id"], "message": r["message"],
                "board": json.loads(r["board_json"]) if r["board_json"] else None,
                "status": r["status"], "events": json.loads(r["events_json"]), "created_at": r["created_at"],
                "heard": {"verdict": r["verdict"], "words": r["remark"]} if r["verdict"] else None,
            })  # fmt: skip
    return out


def hear_about_turn(session_id: str, turn_id: int, verdict: str | None, words: str | None) -> bool:
    """Keep what the player says about an answer, or with no verdict take it back. Whether there is such a turn."""
    with connect() as con:
        cur = con.execute(
            "UPDATE chat_history SET verdict = ?, remark = ?, heard_at = ? WHERE id = ? AND session_id = "
            "(SELECT session_id FROM chat_sessions WHERE session_id = ? AND deleted_at IS NULL)",
            (verdict, words if verdict else None, now_iso() if verdict else None, turn_id, session_id),
        )
    return cur.rowcount == 1


def _marks(values: Sequence) -> str:
    """The question marks for `IN (...)`. An empty list finds nothing."""
    return ", ".join("?" * len(values)) or "NULL"


def list_chats(limit: int, before: int | None = None, session_id: str | None = None) -> list[dict]:
    """The conversations in which something was asked, the one used last first. `before` is the `last_turn` of the one
    to go on after."""
    where, params = "", []
    if before is not None:
        where += " AND h.last_turn < ?"
        params.append(before)
    if session_id is not None:
        where += " AND s.session_id = ?"
        params.append(session_id)
    with connect() as con:
        rows = con.execute(
            "SELECT s.session_id, s.name, s.color, s.created_at, h.last_turn FROM chat_sessions s JOIN "
            "(SELECT session_id, max(id) AS last_turn FROM chat_history GROUP BY session_id) h "
            f"ON h.session_id = s.session_id WHERE s.deleted_at IS NULL{where} ORDER BY h.last_turn DESC LIMIT ?",
            (*params, limit),
        ).fetchall()
    return [dict(r) for r in rows]


def change_chat(session_id: str, **changes) -> None:
    """Its `name` or its `color`."""
    if unknown := set(changes) - {"name", "color"}:
        raise ValueError(f"unknown fields of a conversation: {', '.join(sorted(unknown))}")
    with connect() as con:
        for field, value in changes.items():
            sql = f"UPDATE chat_sessions SET {field} = ? WHERE session_id = ? AND deleted_at IS NULL"
            con.execute(sql, (value, session_id))


UNDO = timedelta(minutes=10)  # how long a deleted conversation can be brought back


def too_late() -> str:
    """What was deleted before this cannot be brought back any more."""
    return iso(datetime.now(UTC) - UNDO)


def delete_chat(session_id: str) -> bool:
    """Put it away, until `forget_chats` deletes it for good. Whether there is one."""
    with connect() as con:
        cur = con.execute(
            "UPDATE chat_sessions SET deleted_at = coalesce(deleted_at, ?) WHERE session_id = ?",
            (now_iso(), session_id),
        )
    return cur.rowcount == 1


def restore_chat(session_id: str, since: str) -> None:
    """Bring it back if it was deleted at `since` or later."""
    with connect() as con:
        con.execute(
            "UPDATE chat_sessions SET deleted_at = NULL WHERE session_id = ? AND deleted_at >= ?", (session_id, since)
        )


def forget_chats(before: str) -> list[str]:
    """Delete every word of the conversations that were put away before then. Returns the Claude sessions they went on
    in: Claude Code keeps a file of each on this computer, which `chat.forget_claudes` deletes."""
    with connect() as con:
        found = _forget_chats(con, before)
    if found:
        _forget_report()
    return [r["sdk_session_id"] for r in found if r["sdk_session_id"]]


def _forget_chats(con, before: str) -> list:
    sql = "SELECT session_id, sdk_session_id FROM chat_sessions WHERE deleted_at < ?"
    found = con.execute(sql, (before,)).fetchall()
    gone = [r["session_id"] for r in found]
    for table in ("chat_messages", "chat_history", "turn_traces", "board_events", "chat_sessions") if gone else ():
        con.execute(f"DELETE FROM {table} WHERE session_id IN ({_marks(gone)})", gone)
    # Code from before the traces deletes a conversation without them.
    con.execute(
        "DELETE FROM turn_traces WHERE session_id NOT IN (SELECT session_id FROM chat_sessions) "
        "AND session_id NOT IN (SELECT session_id FROM chat_history)"
    )
    return found


def forget_everybodys_chats(before: str) -> int:
    """The same for every player of the hosted copy, for its worker. Returns how many conversations went. It makes no
    tables and changes none: those of somebody who was not here since the last step get it when they come back."""
    from chess_coach import postgres

    count = 0
    for name in postgres.schemas():
        with contextlib.suppress(*postgres.NO_TABLE), postgres.inside(name) as con:  # they may be going just now
            count += len(_forget_chats(con, before))
    return count


def report_file() -> Path:
    """What `chess-coach heard` writes. It repeats what players said, so it goes when a conversation on this computer
    does. `heard.py` says what that leaves to do by hand."""
    return shared_dir() / "heard.html"


def _forget_report() -> None:
    with contextlib.suppress(OSError):  # there is none, or this is a hosted copy, whose files cannot be changed
        report_file().unlink()


_TITLES = {
    "puzzles": "SELECT id, title FROM puzzle_sets", "lesson": "SELECT id, title FROM lessons",
    "walk": "SELECT id, plan_json FROM walks",
}  # fmt: skip


def titles(wanted: list[tuple[str, str]]) -> dict[tuple[str, str], str]:
    """What the puzzle sets, lessons and lessons on the board with these (kind, id) are called."""
    out = {}
    with connect() as con:
        for kind, sql in _TITLES.items():
            ids = [found for its_kind, found in wanted if its_kind == kind]
            for row in con.execute(f"{sql} WHERE id IN ({_marks(ids)})", ids):
                out[kind, row[0]] = json.loads(row[1])["title"] if kind == "walk" else row[1]
    return out


ONE_PLAYERS_PART = 0.6  # of the day's limit, so that with two players neither can leave the other nothing. The rest is
# also the most that all accounts but the owner's may have together, when the limit is a small one.


def spender() -> str | None:
    """The account that whatever the work at hand uses is counted for, or None when that is the owner. It goes by the
    account and not by the player, so that another player does not start it again."""
    from chess_coach import accounts_store

    who = player()
    if who is None or not is_an_accounts():
        return None
    return accounts_store.account_of(who.id) or who.id  # the account is being deleted: what is under way still counts


def clock() -> ZoneInfo:
    """The time zone in which the player is told when something is back."""
    who = player()
    return who.coaching.time_zone if who is not None and is_an_accounts() else time_zone()


def add_spend(usd: float) -> None:
    who, account = player(), spender()
    with common() as con:
        _add_spend(con, usd, who, account)


def _add_spend(con, usd: float, who: Player | None, account: str | None) -> int:
    sql = "INSERT INTO model_spend (usd, created_at) VALUES (?, ?) RETURNING id"
    spend_id = con.execute(sql, (usd, now_iso())).fetchone()[0]
    if who:
        sql = "INSERT INTO model_spend_by (spend_id, player, account_id) VALUES (?, ?, ?)"
        con.execute(sql, (spend_id, who.id, account))
    return spend_id


def reserve_spend(usd: float, limit: float) -> int:
    """Set `usd` aside for a call about to be made for the chosen player. Raises OverBudgetError when that would take
    the day over `limit`, one of the owner's players over their part of it when there are more of them, or an account
    over what `ceilings.py` lets it have.

    Looking and writing are one step, so calls made at the same moment cannot pass the limit together."""
    from chess_coach import players

    who, account, zone = player(), spender(), clock()  # asked here, because `common` is about nobody
    part = limit * ONE_PLAYERS_PART if len(players.everyone()) > 1 else limit
    with common() as con:
        con.begin_exclusive()
        if account:
            own, everyone = _spent_by_accounts(con, account)
            ceilings.find_money(own, everyone, usd, zone, limit * (1 - ONE_PLAYERS_PART))
        over = ceilings.is_over
        if over(_spent(con), usd, limit) or (not account and over(_spent_by(con, who), usd, part)):
            raise OverBudgetError("The coach has used up today's budget.", ceilings.midnight(), zone)
        return _add_spend(con, usd, who, account)


def _spent_by_accounts(con, account: str) -> tuple[dict[str, float], dict[str, float]]:
    """What each day of the last 30 has cost for this account, and for all that are not the owner's together."""
    rows = con.execute(
        "SELECT substr(s.created_at, 1, 10) AS day, sum(CASE WHEN b.account_id = ? THEN s.usd ELSE 0 END), sum(s.usd) "
        "FROM model_spend s JOIN model_spend_by b ON b.spend_id = s.id "
        "WHERE b.account_id IS NOT NULL AND s.created_at >= ? GROUP BY 1", (account, f"{ceilings.first_day()}"),
    ).fetchall()  # fmt: skip
    return {day: own for day, own, _ in rows}, {day: usd for day, _, usd in rows}


def settle_spend(spend_id: int, usd: float) -> None:
    """Put what the call really cost in place of what was set aside for it."""
    with common() as con:
        con.execute("UPDATE model_spend SET usd = ? WHERE id = ?", (usd, spend_id))


def _spent(con) -> float:
    return con.execute(
        "SELECT coalesce(sum(usd), 0) FROM model_spend WHERE created_at >= ?", (now_iso()[:10],)
    ).fetchone()[0]


def _spent_by(con, who: Player | None) -> float:
    return con.execute(
        "SELECT coalesce(sum(s.usd), 0) FROM model_spend s LEFT JOIN model_spend_by b ON b.spend_id = s.id "
        "WHERE s.created_at >= ? AND coalesce(b.player, '') = ?", (now_iso()[:10], who.id if who else ""),
    ).fetchone()[0]  # fmt: skip


def spent_today() -> float:
    """Dollars spent on paid model calls since midnight UTC, for all players together."""
    with common() as con:
        return _spent(con)


# ---------- Stockfish on the hosted copy (coach/engine.py) ----------


def engine_use(account: str | None) -> tuple[float, float, float]:
    """The seconds Stockfish has searched since midnight UTC: for this account, for all accounts but the owner's, and
    for everyone."""
    with common() as con:
        return tuple(con.execute(
            "SELECT coalesce(sum(CASE WHEN account_id = ? THEN seconds END), 0), "
            "coalesce(sum(CASE WHEN account_id <> '' THEN seconds END), 0), coalesce(sum(seconds), 0) "
            "FROM engine_use WHERE day = ?", (account or "", now_iso()[:10]),
        ).fetchone())  # fmt: skip


def note_engine(account: str | None, seconds: float) -> None:
    """Count a search of that long. None is the owner."""
    with common() as con:
        con.execute(
            "INSERT INTO engine_use (day, account_id, seconds) VALUES (?, ?, ?) ON CONFLICT (day, account_id) "
            "DO UPDATE SET seconds = engine_use.seconds + excluded.seconds", (now_iso()[:10], account or "", seconds),
        )  # fmt: skip
        con.execute("DELETE FROM engine_use WHERE day < ?", (f"{ceilings.first_day()}",))


# ---------- board events ----------


def save_board_event(event: dict, session_id: str | None) -> None:
    with connect() as con:
        con.execute(
            "INSERT INTO board_events (id, session_id, kind, event_json, created_at) VALUES (?, ?, ?, ?, ?)",
            (event["id"], session_id, event["kind"], json.dumps(event), now_iso()),
        )


def get_board_event(event_id: str) -> dict | None:
    with connect() as con:
        row = con.execute("SELECT event_json FROM board_events WHERE id = ?", (event_id,)).fetchone()
    return json.loads(row["event_json"]) if row else None


# ---------- opening lessons ----------


def _lines_json(lesson: dict) -> str:
    return json.dumps([{"id": ln["id"], "name": ln["name"], "moves": ln["moves"]} for ln in lesson["lines"]])


def create_lesson(lesson_id: str, lesson: dict, puzzle_set_id: str | None, session_id: str | None) -> None:
    with adding() as con:
        con.execute(
            "INSERT INTO lessons (id, title, opening_name, eco, side, intro, lines_json, links_json, puzzle_set_id, "
            "session_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (lesson_id, lesson["title"], lesson["opening"]["name"], lesson["opening"]["eco"], lesson["side"],
             lesson["intro"], _lines_json(lesson), json.dumps(lesson["links"]), puzzle_set_id, session_id, now_iso()),
        )  # fmt: skip


def save_lesson_text(lesson_id: str, lesson: dict) -> None:
    """The words of a stored lesson, changed. Its drills and puzzles stay."""
    with connect() as con:
        con.execute(
            "UPDATE lessons SET title = ?, intro = ?, lines_json = ? WHERE id = ?",
            (lesson["title"], lesson["intro"], _lines_json(lesson), lesson_id),
        )


def _drills(con: sqlite3.Connection, lesson_id: str) -> dict[str, dict]:
    """Per line: how many drills he finished and the mistakes in the last one."""
    out: dict[str, dict] = {}
    for r in con.execute(
        "SELECT line_id, mistakes, created_at FROM lesson_drills WHERE lesson_id = ? AND completed = 1 ORDER BY id",
        (lesson_id,),
    ):
        d = out.setdefault(r["line_id"], {"drills": 0, "last_mistakes": None, "last_at": None})
        d["drills"] += 1
        d["last_mistakes"] = r["mistakes"]
        d["last_at"] = r["created_at"]
    return out


def _lesson_summary(row: sqlite3.Row, drills: dict[str, dict]) -> dict:
    from chess_coach import pictures

    lines = json.loads(row["lines_json"])
    line_ids = [ln["id"] for ln in lines]
    return {
        "id": row["id"],
        "title": row["title"],
        "opening": {"name": row["opening_name"], "eco": row["eco"]},
        "side": row["side"],
        "line_count": len(line_ids),
        "drilled_lines": sum(1 for i in line_ids if drills.get(i, {}).get("drills")),
        "puzzle_set_id": row["puzzle_set_id"],
        "board": pictures.of_lesson(row["opening_name"], row["side"], lines),
        "created_at": row["created_at"],
    }


def list_lessons() -> list[dict]:
    with connect() as con:
        rows = con.execute("SELECT * FROM lessons ORDER BY created_at DESC, id DESC").fetchall()
        return [_lesson_summary(r, _drills(con, r["id"])) for r in rows]


def list_lesson_lines() -> list[dict]:
    """Each lesson's id and title with its lines as they are stored."""
    with connect() as con:
        rows = con.execute("SELECT id, title, lines_json FROM lessons ORDER BY created_at, id").fetchall()
    return [{"id": r["id"], "title": r["title"], "lines": json.loads(r["lines_json"])} for r in rows]


def get_lesson_summary(lesson_id: str) -> dict | None:
    with connect() as con:
        row = con.execute("SELECT * FROM lessons WHERE id = ?", (lesson_id,)).fetchone()
        return _lesson_summary(row, _drills(con, lesson_id)) if row else None


def get_lesson(lesson_id: str) -> dict | None:
    """The stored lesson: its summary, intro, lines with their drill counts, and links (no record, which is live)."""
    with connect() as con:
        row = con.execute("SELECT * FROM lessons WHERE id = ?", (lesson_id,)).fetchone()
        if row is None:
            return None
        drills = _drills(con, lesson_id)
    lines = [
        ln | {"drills": drills.get(ln["id"], {}).get("drills", 0),
              "last_mistakes": drills.get(ln["id"], {}).get("last_mistakes")}
        for ln in json.loads(row["lines_json"])
    ]  # fmt: skip
    links = json.loads(row["links_json"])
    return _lesson_summary(row, drills) | {"intro": row["intro"], "lines": lines, "links": links}


def record_drill(lesson_id: str, line_id: str, mistakes: int, completed: bool, write_id: str | None = None) -> None:
    """One with a `write_id` that is here already changes nothing."""
    with adding() as con:
        con.execute(
            "INSERT INTO lesson_drills (lesson_id, line_id, mistakes, completed, created_at, write_id) "
            "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (write_id) DO NOTHING",
            (lesson_id, line_id, mistakes, int(completed), now_iso(), write_id),
        )


def lesson_drills() -> list[dict]:
    with connect() as con:
        return [dict(r) for r in con.execute("SELECT * FROM lesson_drills ORDER BY id")]


# ---------- the coach's memory ----------

MEMORY_KINDS = ("goal", "session", "check", "preference")


def add_memory(kind: str, text: str, evidence: str | None = None) -> dict:
    ts = now_iso()
    memory_id = new_id("mem")
    with adding() as con:
        con.execute(
            "INSERT INTO coach_memory (id, kind, text, evidence, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            (memory_id, kind, text, evidence, ts, ts),
        )
    found = get_memory(memory_id)
    assert found is not None
    return found


def get_memory(memory_id: str) -> dict | None:
    with connect() as con:
        row = con.execute("SELECT * FROM coach_memory WHERE id = ?", (memory_id,)).fetchone()
    return dict(row) if row else None


def list_memory(kind: str | None = None, include_closed: bool = False, limit: int = 50) -> list[dict]:
    """Newest first."""
    where, params = ["1 = 1"], []
    if kind:
        where.append("kind = ?")
        params.append(kind)
    if not include_closed:
        where.append("status = 'open'")
    with connect() as con:
        rows = con.execute(
            f"SELECT * FROM coach_memory WHERE {' AND '.join(where)} ORDER BY created_at DESC, id DESC LIMIT ?",
            (*params, limit),
        ).fetchall()
    return [dict(r) for r in rows]


def update_memory(memory_id: str, text: str | None, status: str | None, outcome: str | None) -> dict | None:
    """Change what is given and leave the rest; None when there is no such memory."""
    with connect() as con:
        con.execute(
            "UPDATE coach_memory SET text = coalesce(?, text), status = coalesce(?, status), "
            "outcome = coalesce(?, outcome), updated_at = ? WHERE id = ?",
            (text, status, outcome, now_iso(), memory_id),
        )
    return get_memory(memory_id)


def delete_memory(memory_id: str) -> bool:
    """For the player, who sees the notes: gone for good."""
    with connect() as con:
        return con.execute("DELETE FROM coach_memory WHERE id = ?", (memory_id,)).rowcount > 0


# ---------- the plan (training_plan.py) ----------


def keep_plan(title: str, days_json: str) -> None:
    """The new plan takes the place of the one there was."""
    ts = now_iso()
    with adding() as con:
        con.execute("UPDATE plans SET ended_at = ? WHERE ended_at IS NULL", (ts,))
        con.execute(
            "INSERT INTO plans (id, title, days_json, created_at) VALUES (?, ?, ?, ?)",
            (new_id("plan"), title, days_json, ts),
        )


def current_plan() -> dict | None:
    with connect() as con:
        row = con.execute(
            "SELECT * FROM plans WHERE ended_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1"
        ).fetchone()
    return dict(row) if row else None


def delete_plan(plan_id: str) -> bool:
    with connect() as con:
        return con.execute("DELETE FROM plans WHERE id = ?", (plan_id,)).rowcount > 0


# ---------- the days the player came ----------


def active_at() -> list[str]:
    """When the player finished a puzzle or a drill, started a practice game or asked the coach something."""
    with connect() as con:
        rows = con.execute(
            "SELECT created_at FROM attempts WHERE result <> 'skipped' OR good = 1 "
            "UNION SELECT created_at FROM lesson_drills WHERE completed = 1 "
            "UNION SELECT created_at FROM simulations UNION SELECT created_at FROM chat_history"
        ).fetchall()
    return [r[0] for r in rows]


# ---------- the player's own settings ----------


def get_setting(key: str) -> str | None:
    return get_settings(key).get(key)


def get_settings(*keys: str) -> dict[str, str]:
    """Those of these settings that the player has, asked for together."""
    with connect() as con:
        rows = con.execute(f"SELECT key, value FROM player_settings WHERE key IN ({_marks(keys)})", keys).fetchall()
    return {r["key"]: r["value"] for r in rows}


def settings(prefix: str) -> dict[str, str]:
    """The settings whose key begins so."""
    with connect() as con:
        rows = con.execute("SELECT key, value FROM player_settings").fetchall()
    return {r["key"]: r["value"] for r in rows if r["key"].startswith(prefix)}


def set_setting(key: str, value: str | None) -> None:
    """Keep a value, or forget it with None."""
    with connect() as con:
        if value is None:
            con.execute("DELETE FROM player_settings WHERE key = ?", (key,))
        else:
            con.execute(
                "INSERT INTO player_settings (key, value, updated_at) VALUES (?, ?, ?) "
                "ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                (key, value, now_iso()),
            )


# ---------- jobs ----------


def _job(row: sqlite3.Row) -> dict:
    job = dict(row)
    job["args"] = json.loads(job.pop("args_json"))
    result = job.pop("result_json")
    job["result"] = json.loads(result) if result else None
    return job


def add_job(kind: str, args: dict) -> tuple[dict, bool]:
    """A new job, or the same one when it is already waiting or running, and whether it is new.

    Looking and adding are one step, so two callers at the same moment get one job."""
    ts = now_iso()
    job_id = new_id("job")
    with connect() as con:
        con.begin_exclusive()
        row = con.execute(
            "SELECT * FROM jobs WHERE kind = ? AND args_json = ? AND status IN ('queued', 'running')",
            (kind, json.dumps(args, sort_keys=True)),
        ).fetchone()
        if row:
            return _job(row), False
        con.execute(
            "INSERT INTO jobs (id, kind, args_json, status, step, created_at, updated_at) "
            "VALUES (?, ?, ?, 'queued', 'Waiting to start', ?, ?)",
            (job_id, kind, json.dumps(args, sort_keys=True), ts, ts),
        )
    found = get_job(job_id)
    assert found is not None
    return found, True


def get_job(job_id: str) -> dict | None:
    with connect() as con:
        row = con.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
    return _job(row) if row else None


def list_jobs(active_only: bool = False, limit: int = 10) -> list[dict]:
    where = "WHERE status IN ('queued', 'running')" if active_only else ""
    with connect() as con:
        rows = con.execute(f"SELECT * FROM jobs {where} ORDER BY created_at DESC, id DESC LIMIT ?", (limit,)).fetchall()
    return [_job(r) for r in rows]


_JOB_FIELDS = {"status", "step", "done", "total", "error", "pid"}


def update_job(job_id: str, result: dict | None = None, **fields) -> None:
    unknown = set(fields) - _JOB_FIELDS
    if unknown:
        raise ValueError(f"unknown job fields: {', '.join(sorted(unknown))}")
    values = dict(fields) | {"updated_at": now_iso()}
    if result is not None:
        values["result_json"] = json.dumps(result)
    with connect() as con:
        con.execute(f"UPDATE jobs SET {', '.join(f'{k} = ?' for k in values)} WHERE id = ?", (*values.values(), job_id))


# ---------- practice games against Stockfish ----------


def _simulation(row: sqlite3.Row) -> dict:
    sim = dict(row)
    sim["moves"] = json.loads(sim.pop("moves_json"))
    return sim


def add_simulation(start_fen: str, color: str, level: int, game_id: str | None, ply: int | None) -> dict:
    ts = now_iso()
    sim_id = new_id("sim")
    with adding() as con:
        con.execute(
            "INSERT INTO simulations (id, game_id, ply, start_fen, color, level, moves_json, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?)",
            (sim_id, game_id, ply, start_fen, color, level, ts, ts),
        )
    found = get_simulation(sim_id)
    assert found is not None
    return found


def get_simulation(sim_id: str) -> dict | None:
    with connect() as con:
        row = con.execute("SELECT * FROM simulations WHERE id = ?", (sim_id,)).fetchone()
    return _simulation(row) if row else None


def save_simulation(sim_id: str, moves: list[str], result: str | None, expected: list[str]) -> bool:
    """Store the moves if the game still stands at `expected`; False when another request changed it first."""
    with connect() as con:
        cur = con.execute(
            "UPDATE simulations SET moves_json = ?, result = ?, updated_at = ? WHERE id = ? AND moves_json = ?",
            (json.dumps(moves), result, now_iso(), sim_id, json.dumps(expected)),
        )
    return cur.rowcount == 1


def list_simulations() -> list[dict]:
    """The oldest first."""
    with connect() as con:
        return [_simulation(r) for r in con.execute("SELECT * FROM simulations ORDER BY updated_at, id")]


def keep_simulation(sim_id: str, start_fen: str, color: str, level: int, moves: list[str], result: str | None) -> None:
    """A game that was played in the browser, or as far as it has come."""
    ts, text = now_iso(), json.dumps(moves)
    with connect() as con:
        if is_an_accounts():
            there = con.execute("SELECT moves_json FROM simulations WHERE id = ?", (sim_id,)).fetchone()
            if there is None or len(text) > len(there[0]):
                _find_room(con)
        con.execute(
            "INSERT INTO simulations (id, start_fen, color, level, moves_json, result, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET level = excluded.level, "
            "moves_json = excluded.moves_json, result = excluded.result, updated_at = excluded.updated_at",
            (sim_id, start_fen, color, level, text, result, ts, ts),
        )


# ---------- lessons on the board ----------


def _walk(row: sqlite3.Row) -> dict:
    walk = dict(row)
    return walk | {"plan": json.loads(walk.pop("plan_json")), "place": json.loads(walk.pop("place_json"))}


def add_walk(session_id: str | None, plan: dict, place: dict) -> str:
    ts, walk_id = now_iso(), new_id("walk")
    with adding() as con:
        con.execute(
            "INSERT INTO walks (id, session_id, plan_json, place_json, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (walk_id, session_id, json.dumps(plan), json.dumps(place), ts, ts),
        )
    return walk_id


def get_walk(walk_id: str) -> dict | None:
    with connect() as con:
        row = con.execute("SELECT * FROM walks WHERE id = ?", (walk_id,)).fetchone()
    return _walk(row) if row else None


def list_walks(limit: int | None = None) -> list[dict]:
    """The last one used first."""
    sql, most = "SELECT * FROM walks ORDER BY updated_at DESC, id DESC", () if limit is None else (limit,)
    with connect() as con:
        rows = con.execute(f"{sql} LIMIT ?" if most else sql, most).fetchall()
    return [_walk(row) for row in rows]


def save_walk_plan(walk_id: str, plan: dict) -> None:
    """The parts worked out later. Its own column, because the player may take a step at the same moment."""
    with connect() as con:
        con.execute("UPDATE walks SET plan_json = ? WHERE id = ?", (json.dumps(plan), walk_id))


def save_walk_place(walk_id: str, place: dict) -> str:
    """Where the player is now. Returns when that was."""
    ts = now_iso()
    with connect() as con:
        con.execute("UPDATE walks SET place_json = ?, updated_at = ? WHERE id = ?", (json.dumps(place), ts, walk_id))
    return ts


# ---------- the threads of the web app (threads_api.py) ----------


def changed_threads(since: int, room: int) -> tuple[list[dict], int]:
    """The threads whose last change has a number after `since`, the lowest first, and the number of the newest change
    of all. No more of them than have `room` characters together, but one at least. The deleted ones are among them also
    from 0 on: a device can have sent a thread before it ever heard of a number."""
    with connect() as con:
        newest = _last_change(con)
        sql = "SELECT rev, coalesce(length(thread_json), 0) FROM threads WHERE rev > ? ORDER BY rev"
        last, used = since, 0
        for rev, size in con.execute(sql, (since,)).fetchall():
            if last > since and used + size > room:
                break
            last, used = rev, used + size
        rows = con.execute("SELECT * FROM threads WHERE rev > ? AND rev <= ? ORDER BY rev", (since, last))
        return [dict(r) for r in rows], newest


def keep_thread(thread_id: str, knew: int, text: str, changed_at: float, most: int) -> tuple[int | None, dict | None]:
    """Keep a thread as the app wrote it, when what is here is still the change that the device `knew`, or nothing.
    Returns the number it has now, or None when there are `most` threads already; and what somebody else has made of it
    since, when that is why nothing was kept."""
    with connect() as con:
        con.begin_exclusive()
        there = con.execute("SELECT * FROM threads WHERE id = ?", (thread_id,)).fetchone()
        if there and there["rev"] != knew:
            return there["rev"], dict(there)
        if there is None or there["thread_json"] is None:
            count = con.execute("SELECT count(*) FROM threads WHERE thread_json IS NOT NULL").fetchone()[0]
            if count >= most:
                return None, None
        if is_an_accounts() and len(text) > len((there and there["thread_json"]) or ""):
            _find_room(con)
        return _write_thread(con, thread_id, text, changed_at), None


def delete_thread(thread_id: str) -> int | None:
    """Every word of it goes, and that it is deleted stays, for the devices that have it. Returns the number of that
    change, or None when there never was such a thread."""
    with connect() as con:
        con.begin_exclusive()
        there = con.execute("SELECT * FROM threads WHERE id = ?", (thread_id,)).fetchone()
        if there is None:
            return None
        return there["rev"] if there["thread_json"] is None else _write_thread(con, thread_id, None, time.time())


def _last_change(con) -> int:
    return con.execute("SELECT coalesce(max(rev), 0) FROM threads").fetchone()[0]


def _write_thread(con, thread_id: str, text: str | None, changed_at: float) -> int:
    rev = _last_change(con) + 1
    con.execute(
        "INSERT INTO threads (id, rev, thread_json, changed_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET "
        "rev = excluded.rev, thread_json = excluded.thread_json, changed_at = excluded.changed_at",
        (thread_id, rev, text, changed_at),
    )
    return rev


# ---------- reset ----------

# Every table a player has, and the order `reset` empties them in: one that points at another comes before it.
STATE_TABLES = ("puzzle_set_items", "puzzle_sets", "attempts", "chat_sessions", "chat_messages", "chat_history",
                "model_spend_by", "model_spend", "board_events", "lesson_drills", "lessons", "coach_memory", "jobs",
                "simulations", "puzzle_mistakes", "player_settings", "walks", "plans", "turn_traces",
                "threads")  # fmt: skip


# What was said, what it cost, moves that `coach/walks.py` tells better, and what only the app can read.
NOT_SHOWN = ("chat_messages", "chat_history", "turn_traces", "model_spend", "model_spend_by", "walks", "threads")
Shown = dict[str, tuple[list[tuple[str, str]], str]]
_TYPES = {"TEXT": "VARCHAR", "INTEGER": "BIGINT", "REAL": "DOUBLE"}


def shown() -> Shown:
    """The state for the coach's SQL tool: each table's columns with DuckDB's types, and its rows as one JSON text."""
    names = [t for t in STATE_TABLES if t not in NOT_SHOWN]
    if shared_state():
        from chess_coach import postgres

        return postgres.tables_as_json(names)
    out: Shown = {}
    with connect() as con:
        for name in names:
            columns = [(r["name"], _TYPES[r["type"]]) for r in con.execute(f"PRAGMA table_info({name})")]
            out[name] = columns, json.dumps([dict(r) for r in con.execute(f"SELECT * FROM {name}")])
    return out


def counts(tables: Collection[str] = STATE_TABLES) -> dict[str, int]:
    """Rows in each of these tables of the app state, asked for together."""
    with connect() as con:
        row = con.execute(f"SELECT {', '.join(f'(SELECT count(*) FROM {t})' for t in tables)}").fetchone()
    return dict(zip(tables, row, strict=True))


class SharedStateError(RuntimeError):
    """Asked to back up or empty the hosted state, which is done in Supabase and not from here."""


def _only_here() -> None:
    if shared_state():
        raise SharedStateError(
            "The app state is in Supabase. Back it up or empty it there; this works on state.sqlite."
        )


def backup(to_dir: Path | None = None) -> Path:
    """A consistent copy of state.sqlite (SQLite's online backup, so it is safe while the API runs)."""
    _only_here()
    folder = to_dir or data_dir() / "backups"
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f"state-{datetime.now(UTC).strftime('%Y%m%d-%H%M%S')}.sqlite"
    with connect() as con:
        dest = sqlite3.connect(target)
        try:
            con.backup(dest)
        finally:
            dest.close()
    return target


def reset() -> dict[str, int]:
    """Delete every row of every table in STATE_TABLES; returns how many rows each had.

    The analytics and the library are untouched. Claude Code keeps its own copy of each conversation under
    ~/.claude/projects/, which nothing reaches once its chat session row is gone.
    """
    _only_here()
    with connect() as con:
        before = {t: con.execute(f"DELETE FROM {t}").rowcount for t in STATE_TABLES}
        con.execute("DELETE FROM sqlite_sequence")  # the ids start at 1 again
    with connect() as con:
        con.isolation_level = None
        con.execute("VACUUM")
    _forget_report()
    return before

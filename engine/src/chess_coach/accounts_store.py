"""The accounts of the hosted copy: who is signed in, which players are theirs, and how all of it goes again.

An account is a proven email address. The one for `ALLOWED_EMAIL` is the owner's, and to it belong the players from
the settings (`main` and CHESS_COACH_MORE_PLAYERS), who are not in these tables. Everyone else has one player here.
The tables are step 15 of `migrations.py`, in the usual player's schema.

Everything that needs to know whose a player is asks here. `signin.Gate` has `acting_as` carry who a request is from,
and `players.find` looks only among the players of that account.
"""

import contextlib
import hashlib
import hmac
import os
import re
import secrets
import shutil
import time
from collections.abc import Iterator
from contextvars import ContextVar
from dataclasses import dataclass

from chess_coach import config, state, work_queue
from chess_coach.config import Coaching, Player

DAY = 86400
DAYS = 30  # that a session lasts from the code, however often it is used
SEEN_EVERY = 3600  # seconds: `seen_at` needs no write at every request
MOST_ACCOUNTS = 250  # besides the owner's: each can have a player, and each player is a schema in a small database
NEW_A_DAY = 30
MOST_LINKED, LINKED_DAYS = 2, 30  # accounts on Chess.com or Lichess, because each takes a computer two hours
LEAVE_BE = 120  # seconds in which whoever began to delete something is left to finish it
GONE = "-"  # stands for every account and player that is gone where what they used is counted. It is nobody's id
_LETTERS = "0123456789abcdefghjkmnpqrstvwxyz"
_PLAYER_ID = re.compile(rf"acct_[{_LETTERS}]{{10}}")


class ClosedError(ValueError):
    """Somebody cannot have an account, or not use the one they have, in words for them."""


class WaitError(ValueError):
    """Something that can be done later, and from when, in words for whoever asked."""

    def __init__(self, message: str, retry_at: float):
        super().__init__(message)
        self.retry_at = retry_at


class AccountConflictError(ValueError):
    """What was asked does not fit what the account has already, in words for whoever asked."""


class NobodySignedInError(RuntimeError):
    """The hosted copy was about to look for a player without knowing who asks."""


# ---------- who may have one ----------


def plain(email: str) -> str:
    return email.strip().lower()


def is_owner(email: str) -> bool:
    return hmac.compare_digest(plain(email).encode(), plain(os.environ["ALLOWED_EMAIL"]).encode())


def sign_up() -> str:
    """`open` when anyone may have an account, and `owner` when only the owner may, which holds unless it is set."""
    said = os.environ.get("CHESS_COACH_SIGN_UP", "").strip().lower() or "owner"
    if said not in ("owner", "open"):
        raise RuntimeError("CHESS_COACH_SIGN_UP has to be `owner` or `open`.")
    return said


def may_have_one(email: str) -> bool:
    return is_owner(email) or sign_up() == "open"


NOT_OPEN = "This site is not open to everyone yet. Only the person who runs it can sign in."


# ---------- who asks ----------


@dataclass(frozen=True)
class Account:
    id: str
    email: str
    owner: bool
    link_asked: bool  # the first visit's question about an account on Chess.com or Lichess is behind them
    players: tuple[Player, ...] = ()  # from these tables: the owner's others come from the settings


@dataclass(frozen=True)
class Session:
    account: Account
    ends: float


_acting: ContextVar[Session | None] = ContextVar("acting", default=None)


@contextlib.contextmanager
def acting_as(who: Session) -> Iterator[None]:
    """Do the block for whoever is signed in like this. Threads and tasks started inside it carry it on."""
    before = _acting.set(who)
    try:
        yield
    finally:
        _acting.reset(before)


def current() -> Session:
    """Who the work at hand is for. The hosted copy never guesses, so without anyone it is an error."""
    who = _acting.get()
    if who is None:
        raise NobodySignedInError("Nothing said who asks. `signin.Gate` does, for each request.")
    return who


# ---------- players ----------


def new_player_id() -> str:
    """The id of a player from these tables. It names their schema and their folders, and is never used twice."""
    return "acct_" + "".join(secrets.choice(_LETTERS) for _ in range(10))


def is_theirs(name: str) -> bool:
    """Whether this can only be the id of a player from these tables. Nobody else may have one like it, neither from the
    settings nor added on the owner's computer, so whatever is kept under it can go when no account has it any more."""
    return _PLAYER_ID.fullmatch(name) is not None


_PLAYERS = """
SELECT p.id, p.username, p.name, p.site, p.since, p.games_asked, p.time_zone, p.time_class
FROM account_players p JOIN accounts a ON a.id = p.account_id
WHERE a.deleted_at IS NULL
"""


def _player(row) -> Player:
    coaching = Coaching.read({"time_zone": row["time_zone"], "time_class": row["time_class"]})
    return Player(row["id"], row["username"], row["name"], config.shared_dir() / "players" / row["id"], coaching,
                  row["site"], added_here=True, since=row["since"], games_asked=row["games_asked"])  # fmt: skip


def players_of(account_id: str) -> list[Player]:
    """The players this account has in these tables: the owner's others come from the settings."""
    with state.common() as con:
        found = con.execute(f"{_PLAYERS} AND p.account_id = ? ORDER BY p.created_at, p.id", (account_id,)).fetchall()
    return [_player(row) for row in found]


def player(player_id: str) -> Player | None:
    """One player from these tables, whoever they belong to. A request has to go by `current` instead."""
    with state.common() as con:
        found = con.execute(f"{_PLAYERS} AND p.id = ?", (player_id,)).fetchone()
    return _player(found) if found else None


def account_of(player_id: str) -> str | None:
    """The id of the account this player belongs to, or None for a player from the settings and for nobody's."""
    with state.common() as con:
        found = con.execute("SELECT account_id FROM account_players WHERE id = ?", (player_id,)).fetchone()
    return found[0] if found else None


def _hold(con, account_id: str) -> None:
    """Until the transaction ends nothing else changes this account, and one that is being deleted is refused. Whoever
    comes this far has answered the question about an account on Chess.com or Lichess."""
    sql = (
        "UPDATE accounts SET link_asked_at = coalesce(link_asked_at, ?) "
        "WHERE id = ? AND deleted_at IS NULL AND stopped_at IS NULL"
    )
    if not con.execute(sql, (time.time(), account_id)).rowcount:
        raise ClosedError("This account is no longer here.")


def link_was_asked(account_id: str) -> None:
    with state.common() as con:
        _hold(con, account_id)


def add_player(account_id: str, new: Player) -> None:
    """Make this the one player of the account, with their first games in the queue when they have a name there."""
    with state.common() as con:
        con.begin_exclusive()
        _hold(con, account_id)
        if con.execute("SELECT 1 FROM account_players WHERE account_id = ?", (account_id,)).fetchone():
            raise AccountConflictError("Your account has a player already.")
        if new.username:
            _count_link(con, account_id)
        con.execute(
            "INSERT INTO account_players (id, account_id, site, username, name, since, games_asked, time_zone, "
            "time_class, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (new.id, account_id, new.site, new.username, new.name, new.since, new.games_asked,
             new.coaching.time_zone.key, new.coaching.time_class, time.time()),
        )  # fmt: skip
        if new.username:
            work_queue.first(new.id, con)


CHANGEABLE = {"name", "time_zone", "time_class", "since", "games_asked"}


def change_player(player_id: str, **changes: str | int | None) -> None:
    """Change what is in CHANGEABLE. With an earlier `since` the older games are in the queue as well, and with more
    `games_asked` those that are missing."""
    if unknown := set(changes) - CHANGEABLE:
        raise ValueError(f"{', '.join(sorted(unknown))} cannot be changed like this.")
    if changes:
        named = ", ".join(f"{key} = ?" for key in changes)
        with state.common() as con:
            sql = f"UPDATE account_players SET {named} WHERE id = ?"
            if not con.execute(sql, (*changes.values(), player_id)).rowcount:
                return
            if changes.get("since"):
                work_queue.older_games(player_id, str(changes["since"]), con)
            if changes.get("games_asked"):
                work_queue.more_games(player_id, con)


# ---------- the account on Chess.com or Lichess ----------


def _link_from(con, account_id: str, now: float) -> float | None:
    sql = "SELECT linked_at FROM account_links WHERE account_id = ? AND linked_at > ? ORDER BY linked_at DESC"
    recent = con.execute(sql, (account_id, now - LINKED_DAYS * DAY)).fetchall()
    return recent[MOST_LINKED - 1][0] + LINKED_DAYS * DAY if len(recent) >= MOST_LINKED else None


def link_from(account_id: str) -> float | None:
    """When an account there can be linked again, or None when one can be now."""
    with state.common() as con:
        return _link_from(con, account_id, time.time())


def _room_to_link(con, account_id: str, now: float) -> None:
    if (free := _link_from(con, account_id, now)) is not None:
        raise WaitError(
            f"You have linked {MOST_LINKED} accounts within {LINKED_DAYS} days, which is the most I can look at. "
            f"You can link another one {after(free - now)}.", free,
        )  # fmt: skip
    work_queue.check_room(con)


def room_to_link(account_id: str) -> None:
    """Raise what linking an account there would, before that site is asked about it."""
    with state.common() as con:
        _room_to_link(con, account_id, time.time())


def _count_link(con, account_id: str) -> None:
    now = time.time()
    _room_to_link(con, account_id, now)
    con.execute("INSERT INTO account_links (account_id, linked_at) VALUES (?, ?)", (account_id, now))


HAS_ONE = "This player has an account already. Unlink it first."


def link(player_id: str, site: str, username: str, since: str | None, games_asked: int | None = None) -> None:
    """Give an account there to a player who has none, and put their first games in the queue."""
    account_id = account_of(player_id)
    if account_id is None:
        raise ClosedError("This account is no longer here.")
    with state.common() as con:
        if con.execute("SELECT 1 FROM account_players WHERE id = ? AND username <> ''", (player_id,)).fetchone():
            raise AccountConflictError(HAS_ONE)
    _finish_unlinking(player_id)  # files of the one before, which may also have come after it was unlinked
    with state.common() as con:
        con.begin_exclusive()
        _hold(con, account_id)
        _count_link(con, account_id)
        sql = (
            "UPDATE account_players SET site = ?, username = ?, since = ?, games_asked = ? "
            "WHERE id = ? AND username = ''"
        )
        if not con.execute(sql, (site, username, since, games_asked, player_id)).rowcount:
            raise AccountConflictError(HAS_ONE)
        work_queue.first(player_id, con)


# ---------- sessions ----------


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


_WHO = """
SELECT s.expires_at, a.id AS account, a.email, a.link_asked_at, a.seen_at,
       p.id, p.site, p.username, p.name, p.since, p.games_asked, p.time_zone, p.time_class
FROM account_sessions s JOIN accounts a ON a.id = s.account_id LEFT JOIN account_players p ON p.account_id = a.id
WHERE s.token_hash = ? AND s.expires_at > ? AND a.stopped_at IS NULL AND a.deleted_at IS NULL
ORDER BY p.created_at, p.id
"""


def session(token: str | None) -> Session | None:
    """Whose cookie this is, with their players, or None when it lets nobody in."""
    if not token:
        return None
    now = time.time()
    with state.common() as con:
        rows = con.execute(_WHO, (_hash(token), now)).fetchall()
        if not rows or not may_have_one(rows[0]["email"]):
            return None
        first = rows[0]
        if first["seen_at"] < now - SEEN_EVERY:
            con.execute("UPDATE accounts SET seen_at = ? WHERE id = ?", (now, first["account"]))
    owner = is_owner(first["email"])
    theirs = tuple(_player(row) for row in rows if row["id"] is not None)
    account = Account(first["account"], first["email"], owner, owner or first["link_asked_at"] is not None, theirs)
    return Session(account, first["expires_at"])


def sign_in(con, email: str, now: float) -> str:
    """A session for whoever has just proved this address, inside the transaction that checked the code. The first one
    makes the account. Raises ClosedError when they cannot have one."""
    if not may_have_one(email):
        raise ClosedError(NOT_OPEN)
    found = con.execute("SELECT id, stopped_at FROM accounts WHERE email = ?", (email,)).fetchone()
    if found and found["stopped_at"] is not None:
        raise ClosedError("This account has been closed by the person who runs this site.")
    if found:
        account_id = found["id"]
        con.execute("UPDATE accounts SET signed_in_at = ?, seen_at = ? WHERE id = ?", (now, now, account_id))
    else:
        if not is_owner(email):
            _room_for_one_more(con, now)
        account_id = state.new_id("acc")
        sql = "INSERT INTO accounts (id, email, created_at, signed_in_at, seen_at) VALUES (?, ?, ?, ?, ?)"
        con.execute(sql, (account_id, email, now, now, now))
    con.execute("DELETE FROM account_sessions WHERE expires_at < ?", (now,))
    token = secrets.token_urlsafe(32)
    sql = "INSERT INTO account_sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
    con.execute(sql, (_hash(token), account_id, now, now + DAYS * DAY))
    return token


def _room_for_one_more(con, now: float) -> None:
    """The new ones of a day are counted apart from the accounts, so that deleting one makes no room for another."""
    owner = plain(os.environ["ALLOWED_EMAIL"])
    if con.execute("SELECT count(*) FROM accounts WHERE email <> ?", (owner,)).fetchone()[0] >= MOST_ACCOUNTS:
        raise ClosedError("This site is full and has no room for new players at the moment.")
    sql = "SELECT count(*) FROM sign_in_tries WHERE what = 'account' AND at > ?"
    if con.execute(sql, (now - DAY,)).fetchone()[0] >= NEW_A_DAY:
        raise ClosedError("This site has no room for more new players today. Try again tomorrow.")
    con.execute("INSERT INTO sign_in_tries (what, who, at) VALUES ('account', 'site', ?)", (now,))


def sign_out(token: str) -> None:
    with state.common() as con:
        con.execute("DELETE FROM account_sessions WHERE token_hash = ?", (_hash(token),))


@dataclass(frozen=True)
class Browser:
    id: str  # the start of the cookie's hash, which lets no one in
    signed_in_at: float
    ends: float


def browsers(account_id: str) -> list[Browser]:
    """Where this account is signed in, the oldest first."""
    sql = (
        "SELECT substr(token_hash, 1, 12), created_at, expires_at FROM account_sessions "
        "WHERE account_id = ? AND expires_at > ? ORDER BY 2, 1"
    )
    with state.common() as con:
        return [Browser(*row) for row in con.execute(sql, (account_id, time.time())).fetchall()]


def sign_out_everywhere(account_id: str, only: str | None = None) -> int:
    """End every session of the account, or the one whose `Browser.id` this is. Returns how many that were."""
    sql, given = "DELETE FROM account_sessions WHERE account_id = ?", (account_id,)
    if only is not None:
        sql, given = f"{sql} AND substr(token_hash, 1, 12) = ?", (account_id, only)
    with state.common() as con:
        return con.execute(sql, given).rowcount


# ---------- for the owner's commands ----------


@dataclass(frozen=True)
class Known:
    id: str
    email: str
    created_at: float
    signed_in_at: float
    seen_at: float
    stopped_at: float | None


_KNOWN = "SELECT id, email, created_at, signed_in_at, seen_at, stopped_at FROM accounts WHERE deleted_at IS NULL"


def everybody() -> list[Known]:
    """Every account, the oldest first."""
    with state.common() as con:
        return [Known(*row) for row in con.execute(f"{_KNOWN} ORDER BY created_at, id").fetchall()]


def named(email: str) -> Known | None:
    with state.common() as con:
        found = con.execute(f"{_KNOWN} AND email = ?", (plain(email),)).fetchone()
    return Known(*found) if found else None


def stop(account_id: str) -> None:
    """Shut it out from the next request on. All that is theirs stays."""
    with state.common() as con:
        con.execute("UPDATE accounts SET stopped_at = coalesce(stopped_at, ?) WHERE id = ?", (time.time(), account_id))
        con.execute("DELETE FROM account_sessions WHERE account_id = ?", (account_id,))


def let_back_in(account_id: str) -> None:
    with state.common() as con:
        con.execute("UPDATE accounts SET stopped_at = NULL WHERE id = ?", (account_id,))


# ---------- going for good ----------
#
# Both are written down in one transaction, after which nobody sees any of it, and then the files and the tables go
# one after the other. Every step can be done again, so what was cut short is finished later by `finish`.
#
# A request or the worker may have been at work for them meanwhile, and can make a schema or store a file again after it
# went. The queue therefore gets a job in the same transaction (`work_queue.remove`), with which the worker clears its
# own folder and all of this once more, when nothing of theirs is being worked on any longer. And `finish` also goes by
# what is there, and not only by what was written down.


def unlink(player_id: str) -> None:
    """Take the account on Chess.com or Lichess from this player, with its games and all that was made from them. The
    kind of game they play most was seen in those too."""
    with state.common() as con:
        con.begin_exclusive()
        sql = (
            "UPDATE account_players SET site = NULL, username = '', since = NULL, games_asked = NULL, "
            "time_class = ?, unlinked_at = ? "
            "WHERE id = ? AND username <> ''"
        )
        if not con.execute(sql, (config.TIME_CLASSES[0], time.time(), player_id)).rowcount:
            raise AccountConflictError("This player has no account to unlink.")
        work_queue.remove(player_id, con)
    _finish_unlinking(player_id)


def _finish_unlinking(player_id: str) -> None:
    with state.common() as con:
        found = con.execute("SELECT username FROM account_players WHERE id = ?", (player_id,)).fetchone()
    if found and found[0]:
        return  # they have linked another one since this was found to do, and that did it
    _delete_published(player_id)
    with state.common() as con:
        con.execute("UPDATE account_players SET unlinked_at = NULL WHERE id = ?", (player_id,))


def delete(account_id: str) -> None:
    """Delete an account with everything that belongs to it. Nobody can use it from the first step on, which also takes
    the address out of it, so that the same address can make a new one."""
    with state.common() as con:
        con.begin_exclusive()
        found = con.execute("SELECT email FROM accounts WHERE id = ? AND deleted_at IS NULL", (account_id,)).fetchone()
        if found is None:
            return
        con.execute("UPDATE accounts SET deleted_at = ?, email = id WHERE id = ?", (time.time(), account_id))
        con.execute("DELETE FROM account_sessions WHERE account_id = ?", (account_id,))
        con.execute("DELETE FROM sign_in_codes WHERE email = ?", (found["email"],))
        for player_id in _ids(con, account_id):
            work_queue.remove(player_id, con)
    _finish_deleting(account_id)
    _clear_away()


def _ids(con, account_id: str) -> list[str]:
    return [r[0] for r in con.execute("SELECT id FROM account_players WHERE account_id = ?", (account_id,)).fetchall()]


def _finish_deleting(account_id: str) -> None:
    with state.common() as con:
        theirs = _ids(con, account_id)
    for player_id in theirs:
        _delete_everything(player_id)
    with state.common() as con:
        for table in ("account_links", "account_players"):
            con.execute(f"DELETE FROM {table} WHERE account_id = ?", (account_id,))
        con.execute("DELETE FROM accounts WHERE id = ?", (account_id,))


def _clear_away() -> None:
    """Whatever is kept for players who are in no account, and games of those who have no name linked."""
    from chess_coach import supabase

    # Looked at before the players are: each is written down before anything is kept for them.
    stored = {name for name in supabase.names("") if is_theirs(name)}
    there = stored | _schemas() | _folders()
    with state.common() as con:
        linked = {row[0]: bool(row[1]) for row in con.execute("SELECT id, username FROM account_players").fetchall()}
        _count_as_gone(con)
    for player_id in sorted(there - set(linked)):
        _delete_everything(player_id)
    for player_id in sorted(stored & {one for one, has_name in linked.items() if not has_name}):
        _finish_unlinking(player_id)


def _count_as_gone(con) -> None:
    """What the accounts that are gone have used still counts, for all accounts together, and as nobody's."""
    of_nobody = "account_id NOT IN (SELECT id FROM accounts) AND account_id NOT IN ('', ?)"
    con.execute(f"UPDATE model_spend_by SET player = ?, account_id = ? WHERE {of_nobody}", (GONE,) * 3)
    used = con.execute(f"DELETE FROM engine_use WHERE {of_nobody} RETURNING day, seconds", (GONE,)).fetchall()
    for day, seconds in used:
        con.execute(
            "INSERT INTO engine_use (day, account_id, seconds) VALUES (?, ?, ?) ON CONFLICT (day, account_id) "
            "DO UPDATE SET seconds = engine_use.seconds + excluded.seconds", (day, GONE, seconds),
        )  # fmt: skip


def _schemas() -> set[str]:
    """The players from these tables who have a schema."""
    if not config.shared_state():
        return set()
    from chess_coach import postgres

    before = f"{postgres.SCHEMA_NAME}_"
    with postgres.inside(postgres.SCHEMA_NAME) as con:
        found = con.execute("SELECT nspname FROM pg_namespace WHERE left(nspname, ?) = ?", (len(before), before))
        return {name.removeprefix(before) for (name,) in found if is_theirs(name.removeprefix(before))}


def _folders() -> set[str]:
    """Those who have files on this computer."""
    folder = config.shared_dir() / "players"
    return {one.name for one in folder.iterdir() if is_theirs(one.name)} if folder.is_dir() else set()


def _delete_everything(player_id: str) -> None:
    _delete_published(player_id)
    delete_state(player_id)
    # What this copy of the program has fetched for them. Another copy has its own, which no request can reach any more,
    # and which goes when Vercel ends it.
    shutil.rmtree(config.shared_dir() / "players" / player_id, ignore_errors=True)


def _delete_published(player_id: str) -> None:
    """Their games: in the bucket, and what this copy of the program has fetched from there."""
    from chess_coach import published

    published.remove(player_id)
    published.put_away(player_id)


def delete_state(player_id: str) -> None:
    """Their schema. In SQLite their state is a file in their folder."""
    assert is_theirs(player_id)
    if config.shared_state():
        from chess_coach import postgres

        with postgres.inside(postgres.SCHEMA_NAME) as con:
            con.execute(f"DROP SCHEMA IF EXISTS {postgres.SCHEMA_NAME}_{player_id} CASCADE")


def finish() -> None:
    """Finish what was cut short, and clear away what came after it. It can be done at any time and as often as anyone
    likes. What somebody began a moment ago is left to them."""
    before = (time.time() - LEAVE_BE,)
    with state.common() as con:
        unlinked = con.execute("SELECT id FROM account_players WHERE unlinked_at <= ?", before).fetchall()
        deleted = con.execute("SELECT id FROM accounts WHERE deleted_at <= ?", before).fetchall()
    for (player_id,) in unlinked:
        _finish_unlinking(player_id)
    for (account_id,) in deleted:
        _finish_deleting(account_id)
    _clear_away()


def after(seconds: float) -> str:
    """How long that is, in words: "in 40 seconds"."""
    for size, unit in ((DAY, "days"), (3600, "hours"), (60, "minutes")):
        if seconds > size:
            return f"in {-int(-seconds // size)} {unit}"  # 61 seconds are 2 minutes
    whole = max(1, -int(-seconds // 1))
    return f"in {whole} second{'' if whole == 1 else 's'}"

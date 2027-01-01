"""What broke, in the browser and on the server, kept so that it can be read later: `chess-coach errors` lists it.

Each has a short code, which the player sees and can send to whoever runs ChessBrain. Kept are the kind of the error,
where in the code it was, the version, the page and the number of the account. What the error said in words is not kept,
because it can repeat what it stumbled over: a question, a position, an address, a key. It stays in the server's log.

They are in the usual player's state, whoever they are about. They are deleted with the account they are from, and
after `DAYS` in any case. Keeping one of the server never fails for whoever asks for it: the log says why it was not
kept. A browser is told, so that it can send it again.
"""

import functools
import logging
import re
import secrets
import time
import traceback
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from chess_coach import accounts_store, build, config, state

log = logging.getLogger("chess_coach.errors")

DAY = 86400
DAYS = 30
MOST_OF_ONE = 20  # different ones in a day of one account, and of all who are not signed in together
MOST = 200  # of everybody in a day
LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"  # none that is easily taken for another
DEEP = 8  # places in the code
CAUSES = 3
BOARD = "board"  # every address of the app that is none of its pages


# ---------- keeping ----------


def _quietly[**P](keeps: Callable[P, str | None]) -> Callable[P, str | None]:
    """An error while an error is kept is nobody's trouble."""

    @functools.wraps(keeps)
    def tries(*args: P.args, **more: P.kwargs) -> str | None:
        try:
            return keeps(*args, **more)
        except Exception as err:
            log.warning("an error could not be kept: %s", type(err).__name__)
            return None

    return tries


@_quietly
def keep(err: BaseException, place: str) -> str | None:
    """Keep what broke on the server, for whoever the work at hand is for. Returns its code, or None when it is not
    kept. Not to be called inside of `state.connect()`."""
    return _write("server", place, build.current(), _whose(), "\n".join(_told(err)))


@_quietly
def keep_of(request: Request, err: Exception) -> str | None:
    """The same for a request that broke. By then it is no longer known who it is for, so its cookie is asked."""
    route = getattr(request.scope.get("route"), "path", "")  # without the ids that were filled in
    place = f"{request.method} /api{route.removeprefix('/api')}" if route else f"{request.method}, before its route"
    return _write("server", place, build.current(), _signed_in(request), "\n".join(_told(err)))


def with_code(said: str, code: str | None) -> str:
    """What the player reads, with the code when there is one."""
    return f"{said} If you report this, send the code {code}." if code else said


def _write(side: str, place: str, version: str, account: str, what: str) -> str | None:
    now = time.time()
    with state.common() as con:
        con.begin_exclusive()
        _let_go(con, now)
        again = con.execute(
            "UPDATE errors SET times = times + 1, at = ? WHERE side = ? AND place = ? AND build = ? AND account_id = ? "
            "AND what = ? RETURNING code", (now, side, place, version, account, what),
        ).fetchone()  # fmt: skip
        if again:
            return again[0]
        sql = "SELECT count(*), coalesce(sum(CASE WHEN account_id = ? THEN 1 END), 0) FROM errors WHERE at > ?"
        all_together, own = con.execute(sql, (account, now - DAY)).fetchone()
        if all_together >= MOST or own >= MOST_OF_ONE:
            return None
        code = "".join(secrets.choice(LETTERS) for _ in range(6))
        con.execute(
            "INSERT INTO errors (code, side, place, build, account_id, what, at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (code, side, place, version, account, what, now),
        )
        return code


def _let_go(con, now: float) -> None:
    con.execute("DELETE FROM errors WHERE at < ?", (now - DAYS * DAY,))


def let_go() -> None:
    """Delete those that are old enough."""
    with state.common() as con:
        _let_go(con, time.time())


def _whose() -> str:
    """The number of the account, or nothing when the work is for nobody's account."""
    if (who := accounts_store.signed_in()) is not None:
        return who.account.id
    player = None if config.hosted() else config.player()  # the worker has no request, but somebody's games
    return (player and accounts_store.is_theirs(player.id) and accounts_store.account_of(player.id)) or ""


def _signed_in(request: Request) -> str:
    if not config.hosted():
        return ""
    from chess_coach import signin

    who = accounts_store.session(request.cookies.get(signin.COOKIE))
    return who.account.id if who else ""


def _told(err: BaseException | None) -> Iterator[str]:
    """The kind of an error and where it was, and then the same of what it came from. Neither its words nor a folder."""
    for _ in range(CAUSES):
        if err is None:
            return
        kind = type(err)
        yield kind.__qualname__ if kind.__module__ == "builtins" else f"{kind.__module__}.{kind.__qualname__}"
        places = [
            (frame.f_globals.get("__name__") or "?", line, frame.f_code.co_name)
            for frame, line in traceback.walk_tb(err.__traceback__)
        ]
        ours = [one for one in places[:-1] if one[0].startswith("chess_coach")]
        for module, line, name in [*ours, *places[-1:]][-DEEP:]:
            yield f"  {module}:{line} {name}"
        err = err.__cause__ or (None if err.__suppress_context__ else err.__context__)


# ---------- from the browser ----------

_KIND = re.compile(r"[A-Za-z]{1,40}")
_PLACE = re.compile(r"[\w.-]{1,100}\.js:\d{1,7}:\d{1,7}", re.ASCII)
_BUILD = re.compile(r"[0-9a-f-]{12,30}")


class ErrorIn(BaseModel):
    """Anybody can send this, so only what looks as it should is kept of it."""

    kind: str = Field(max_length=200)
    page: str = Field("", max_length=200)
    build: str | None = Field(None, max_length=200)
    at: list[Annotated[str, Field(max_length=200)]] = Field([], max_length=50)

    @property
    def what(self) -> str:
        kind = self.kind if _KIND.fullmatch(self.kind) else "Error"
        return "\n".join([kind, *(f"  {one}" for one in self.at if _PLACE.fullmatch(one))][: DEEP + 1])

    @property
    def version(self) -> str:
        """Without one it is a page that broke before it had asked anything, so it has just been loaded."""
        return self.build if self.build and _BUILD.fullmatch(self.build) else build.current()


class NotKeptError(Exception):
    """An error of the browser could not be kept now, whatever room the day still has."""


def _keep_from_browser(body: ErrorIn, request: Request) -> str | None:
    from chess_coach.coach.doing import PAGES

    page = body.page if body.page in PAGES else BOARD
    return _write("browser", page, body.version, _signed_in(request), body.what)


def router() -> APIRouter:
    routes = APIRouter()

    @routes.post("/errors")
    def keep_error(body: ErrorIn, request: Request) -> dict:
        try:
            return {"code": _keep_from_browser(body, request)}
        except Exception as err:
            log.warning("an error could not be kept: %s", type(err).__name__)
            raise NotKeptError("This error could not be kept. Try again soon.") from err

    return routes


# ---------- reading ----------


@dataclass(frozen=True)
class Kept:
    code: str
    side: str
    place: str
    build: str
    account: str
    what: str
    times: int
    at: float


def read(code: str | None = None, days: int | None = None) -> list[Kept]:
    """The newest first: all there are, those of the last `days`, or the one with this code."""
    let_go()
    since = time.time() - days * DAY if days else 0.0
    sql = "SELECT code, side, place, build, account_id, what, times, at FROM errors WHERE at >= ? ORDER BY at DESC"
    with state.common() as con:
        found = [Kept(*row) for row in con.execute(sql, (since,)).fetchall()]
    return [one for one in found if code is None or one.code == code.strip().upper()]


def in_words(one: Kept) -> str:
    when = f"{datetime.fromtimestamp(one.at, config.time_zone()):%d %B %Y, %H:%M}"
    often = f", {one.times} times, last" if one.times > 1 else ","
    where = f"in the browser, page: {one.place}" if one.side == "browser" else f"on the server: {one.place}"
    return "\n".join([
        f"{one.code}  {where}{often} {when}",
        f"        version {one.build}, {f'account {one.account}' if one.account else 'nobody signed in'}",
        *(f"        {line}" for line in one.what.splitlines()),
    ])  # fmt: skip

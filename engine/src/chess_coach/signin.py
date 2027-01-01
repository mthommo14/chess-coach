"""Who may use the hosted copy: anyone who proves an email address with a code, while CHESS_COACH_SIGN_UP is `open`.

- `codes.py` makes the codes and checks them, and `accounts_store.py` keeps the accounts. The browser gets a random
  token in a cookie that scripts cannot read, and nothing else.
- `Gate` stands before the whole app. It refuses everything under `/api` that is not named in `OPEN` without a live
  session, so a route added later is closed without anyone remembering to close it, and it says whose session it is,
  so that `players.Choose` lets a request be about nobody else's games.
"""

import contextlib
import ipaddress
import logging
import os
from typing import Literal

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, StrictBool
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool

from chess_coach import accounts_store, codes, queries
from chess_coach.accounts_store import DAY, DAYS

log = logging.getLogger("chess_coach.signin")

COOKIE = "__Host-chessbrain"  # the prefix makes browsers insist on Secure, Path=/ and this exact host
OPEN = {
    ("GET", "/api/health"),
    ("POST", "/api/sign-in/code"),
    ("POST", "/api/sign-in"),
    ("POST", "/api/errors"),  # the page that signs in can break too
}
NEEDED = (
    "ALLOWED_EMAIL", "RESEND_API_KEY",
    "SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_DB_HOST", "SUPABASE_DB_PASSWORD",
)  # fmt: skip


def check_settings() -> None:
    """A hosted copy that is missing one of these must not start."""
    missing = [k for k in NEEDED if not os.environ.get(k, "").strip()]
    if missing:
        raise RuntimeError(f"The hosted copy needs {', '.join(missing)}.")
    if os.environ.get("CHESS_COACH_STATE") != "postgres":
        raise RuntimeError("The hosted copy needs CHESS_COACH_STATE=postgres: its disk is wiped and never shared.")
    accounts_store.sign_up()


def _network(request: Request) -> str:
    """Where a request comes from. Vercel sets this header itself, whatever the caller sent."""
    given = request.headers.get("x-real-ip") or (request.client.host if request.client else "")
    with contextlib.suppress(ValueError):
        address = ipaddress.ip_address(given)
        if address.version == 6:  # one household holds a whole /64
            given = str(ipaddress.ip_network((address, 64), strict=False))
    return given


# ---------- the routes ----------


class CodeIn(BaseModel):
    email: str = Field(max_length=300)
    ask: str | None = Field(None, max_length=100)


class SignInIn(BaseModel):
    ask: str = Field(max_length=100)
    code: str = Field(max_length=100)


class SignOutIn(BaseModel):
    everywhere: StrictBool = False


class AccountIn(BaseModel):
    link_asked: Literal[True]


def _finish() -> None:
    """What somebody's deletion left behind when it was cut short. Nobody waits for it, and the next sign-in tries it
    again."""
    try:
        accounts_store.finish()
    except Exception:
        log.exception("what was being deleted is not all gone yet")


def _signed_out() -> JSONResponse:
    reply = JSONResponse({"ok": True})
    reply.delete_cookie(COOKIE, path="/", secure=True, httponly=True, samesite="strict")
    return reply


def about(who: accounts_store.Session) -> dict:
    """Who is signed in, as `GET /api/health` says it."""
    return {"email": who.account.email, "owner": who.account.owner, "link_asked": who.account.link_asked}


def _account(link_asked: bool = False) -> dict:
    who = accounts_store.current()
    free = None if who.account.owner else accounts_store.link_from(who.account.id)
    said = about(who) | {
        "session_ends": queries.iso_from_seconds(who.ends), "sessions": len(accounts_store.browsers(who.account.id)),
        "link_from": queries.iso_from_seconds(free) if free else None,
    }  # fmt: skip
    return said | ({"link_asked": True} if link_asked else {})


def router() -> APIRouter:
    r = APIRouter()

    @r.post("/sign-in/code")
    def ask_for_code(body: CodeIn, request: Request) -> dict:
        asked = codes.ask(body.email, body.ask, _network(request))
        return {
            "ask": asked.ask, "sent": asked.sent, "again_at": queries.iso_from_seconds(asked.again_at),
            "expires_at": queries.iso_from_seconds(asked.expires_at),
        }  # fmt: skip

    @r.post("/sign-in")
    def sign_in(body: SignInIn, request: Request) -> JSONResponse:
        token = codes.enter(body.ask, body.code, _network(request))
        if before := request.cookies.get(COOKIE):  # nobody could sign that one out any more
            accounts_store.sign_out(before)
        reply = JSONResponse({"ok": True}, background=BackgroundTask(_finish))
        reply.set_cookie(COOKIE, token, max_age=DAYS * DAY, path="/", secure=True, httponly=True, samesite="strict")
        return reply

    @r.post("/sign-out")
    def sign_out(request: Request, body: SignOutIn | None = None) -> JSONResponse:
        if body and body.everywhere:
            accounts_store.sign_out_everywhere(accounts_store.current().account.id)
        else:
            accounts_store.sign_out(request.cookies[COOKIE])
        return _signed_out()

    @r.get("/account")
    def account() -> dict:
        return _account()

    @r.patch("/account")
    def change_account(body: AccountIn) -> dict:
        accounts_store.link_was_asked(accounts_store.current().account.id)
        return _account(link_asked=body.link_asked)

    @r.delete("/account")
    def delete_account() -> JSONResponse:
        mine = accounts_store.current().account
        if mine.owner:
            raise accounts_store.AccountConflictError("This is the account of whoever runs this site. It stays.")
        try:
            accounts_store.delete(mine.id)
        except Exception:
            if accounts_store.named(mine.email):  # not even the first step was done
                raise
            log.exception("an account that was deleted is not all gone yet")
        return _signed_out()

    return r


# ---------- the gate ----------


class Gate:
    """Stands before the app: nothing under /api is answered without a live session, except what `OPEN` names.

    Everything else the app serves is the built web page, which holds no data."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] == "lifespan":
            await self.app(scope, receive, send)
            return
        if scope["type"] != "http":
            raise RuntimeError("Only HTTP is served here.")
        path = scope["path"]
        if not (path == "/api" or path.startswith("/api/")) or (scope["method"], path) in OPEN:
            await self.app(scope, receive, send)
            return
        found = await self._session(Request(scope))
        if isinstance(found, JSONResponse):
            await found(scope, receive, send)
            return
        with accounts_store.acting_as(found):
            await self.app(scope, receive, send)

    async def _session(self, request: Request) -> accounts_store.Session | JSONResponse:
        from chess_coach import postgres
        from chess_coach.api import error_body

        try:
            found = await run_in_threadpool(accounts_store.session, request.cookies.get(COOKIE))
        except postgres.UnavailableError as err:
            log.warning("the state database did not answer: %s", type(err).__name__)
            return JSONResponse(error_body("unavailable", "The site cannot be reached fully. Try again soon."), 503)
        return found or JSONResponse(error_body("unauthorized", "Sign in to go on."), 401)

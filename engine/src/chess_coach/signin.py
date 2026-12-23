"""Who may use the hosted copy: its owner, who proves they can read the mail of one address, and whoever they invite.

- Supabase makes the code and checks it, and `mail.py` sends it. The answer is used once, here: the browser gets a
  session of our own, a random token in a cookie that scripts cannot read, and never sees a key or a Supabase token.
- The one address is ALLOWED_EMAIL. Any other address gets the same reply after the same time, and no email.
- An invite is a link with a secret in it, made with `chess-coach invite`. Whoever opens it gives an address, which
  nobody checks, and gets the same kind of session. Ending the invite ends those sessions too.
- `Gate` stands before the whole app and refuses everything under `/api` that is not named in `OPEN`, so a route
  added later is closed without anyone remembering to close it.
"""

import asyncio
import contextlib
import hashlib
import hmac
import ipaddress
import logging
import os
import re
import secrets
import time

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool

from chess_coach import mail, state, supabase

log = logging.getLogger("chess_coach.signin")

COOKIE = "__Host-chessbrain"  # the prefix makes browsers insist on Secure, Path=/ and this exact host
DAYS = 30
OPEN = {
    ("GET", "/api/health"),
    ("POST", "/api/sign-in/code"),
    ("POST", "/api/sign-in"),
    ("POST", "/api/join"),
}
NEEDED = (
    "ALLOWED_EMAIL", "RESEND_API_KEY",
    "SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_DB_HOST", "SUPABASE_DB_PASSWORD",
)  # fmt: skip

# How many, in how many seconds: for one network address, which is told, and for the allowed address, which is not.
# At most 20 guesses a day reach Supabase, 7,300 a year. If a code were waiting at every one of them, the chance that a
# stranger guesses one in a year is 1 in 137 with codes of 6 digits, and 1 in 13,700 with 8. One network can use at
# most half of a day's guesses and emails. The price: strangers on two networks who know the address can use up a day,
# and the owner can then not sign in anew until it is over. A browser that is signed in stays so for its 30 days.
HOUR, DAY = 3600, 86400
LIMITS = {"code": ((3, 900), (5, DAY)), "check": ((5, 900), (10, DAY)), "join": ((5, 900), (10, DAY))}
OWNER_LIMITS = {"code": ((5, HOUR), (10, DAY)), "check": ((10, HOUR), (20, DAY))}
CODE_REPLY_SECONDS = 3.0  # every request for a code is answered after exactly this long
WRONG_REPLY_SECONDS = 1.5
EMAIL_GAP_SECONDS = 60  # a new code ends the one before it, so none is made while an email may still be on its way


def check_settings() -> None:
    """A hosted copy that is missing one of these must not start."""
    missing = [k for k in NEEDED if not os.environ.get(k, "").strip()]
    if missing:
        raise RuntimeError(f"The hosted copy needs {', '.join(missing)}.")
    if os.environ.get("CHESS_COACH_STATE") != "postgres":
        raise RuntimeError("The hosted copy needs CHESS_COACH_STATE=postgres: its disk is wiped and never shared.")


def _allowed() -> str:
    return os.environ["ALLOWED_EMAIL"].strip().lower()


def _is_allowed(email: str) -> bool:
    return hmac.compare_digest(email.strip().lower().encode(), _allowed().encode())


def _hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def _who(request: Request) -> str:
    """The network address behind a request, hashed. Vercel sets this header itself, whatever the caller sent."""
    given = request.headers.get("x-real-ip") or (request.client.host if request.client else "")
    with contextlib.suppress(ValueError):
        address = ipaddress.ip_address(given)
        if address.version == 6:  # one household holds a whole /64
            given = str(ipaddress.ip_network((address, 64), strict=False))
    return hmac.new(os.environ["SUPABASE_SECRET_KEY"].encode(), given.encode(), "sha256").hexdigest()


def _over(what: str, who: str, limits: tuple[tuple[int, int], ...]) -> int:
    """Count this try, and return the seconds of the longest limit it breaks, or 0. It is counted first, so tries
    sent together all see each other."""
    now = time.time()
    with state.common() as con:
        con.execute("DELETE FROM sign_in_tries WHERE at < ?", (now - DAY,))
        con.execute("INSERT INTO sign_in_tries (what, who, at) VALUES (?, ?, ?)", (what, who, now))
    with state.common() as con:
        sql = "SELECT count(*) FROM sign_in_tries WHERE what = ? AND who = ? AND at > ?"
        broken = [s for tries, s in limits if con.execute(sql, (what, who, now - s)).fetchone()[0] > tries]
    return max(broken, default=0)


# ---------- the session ----------


def _start_session() -> str:
    token, now = secrets.token_urlsafe(32), time.time()
    with state.common() as con:
        con.execute("DELETE FROM sign_ins WHERE expires_at < ?", (now,))
        con.execute(
            "INSERT INTO sign_ins (token_hash, email_hash, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (_hash(token), _hash(_allowed()), now, now + DAYS * 86400),
        )
    return token


def signed_in(token: str | None) -> bool:
    """Whether the cookie is a live session. Naming another ALLOWED_EMAIL ends the ones given to the old address."""
    if not token:
        return False
    now = time.time()
    with state.common() as con:
        found = con.execute(
            "SELECT 1 FROM sign_ins WHERE token_hash = ? AND email_hash = ? AND expires_at > ? "
            "UNION ALL SELECT 1 FROM guest_sign_ins WHERE token_hash = ? AND expires_at > ?",
            (_hash(token), _hash(_allowed()), now, _hash(token), now),
        ).fetchone()
    return found is not None


def _end_session(token: str) -> None:
    with state.common() as con:
        con.execute("DELETE FROM sign_ins WHERE token_hash = ?", (_hash(token),))
        con.execute("DELETE FROM guest_sign_ins WHERE token_hash = ?", (_hash(token),))


# ---------- invites ----------


def invite() -> tuple[str, str]:
    """A new invite, as (its id, the secret for its link). The secret is not kept, so it can be shown only now."""
    invite_id, secret, now = state.new_id("invite"), secrets.token_urlsafe(32), time.time()
    with state.common() as con:
        con.execute(
            "INSERT INTO invites (id, secret_hash, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (invite_id, _hash(secret), now, now + DAYS * DAY),
        )
    return invite_id, secret


def invites() -> list[dict]:
    """Every invite that has not been ended, oldest first, with the sessions it made that are still open."""
    now = time.time()
    with state.common() as con:
        found = [dict(zip(r.keys(), r, strict=True)) for r in con.execute(
            "SELECT id, created_at, expires_at FROM invites ORDER BY created_at")]  # fmt: skip
        for one in found:
            guests = con.execute(
                "SELECT email FROM guest_sign_ins WHERE invite_id = ? AND expires_at > ? ORDER BY created_at",
                (one["id"], now),
            )
            one["guests"] = [r[0] for r in guests]
    return found


def end_invite(invite_id: str) -> int | None:
    """End an invite and every session it made. Returns how many, or None when there is no such invite."""
    with state.common() as con:
        ended = con.execute("DELETE FROM guest_sign_ins WHERE invite_id = ?", (invite_id,)).rowcount
        found = con.execute("DELETE FROM invites WHERE id = ?", (invite_id,)).rowcount
    return ended if found else None


def _join(secret: str, email: str) -> str | None:
    """A session for a guest, or None when no live invite has this secret."""
    token, now = secrets.token_urlsafe(32), time.time()
    with state.common() as con:
        con.execute("DELETE FROM guest_sign_ins WHERE expires_at < ?", (now,))
        made = con.execute(
            "INSERT INTO guest_sign_ins (token_hash, invite_id, email, created_at, expires_at) "
            "SELECT ?, id, ?, ?, ? FROM invites WHERE secret_hash = ? AND expires_at > ? FOR KEY SHARE",
            (_hash(token), email, now, now + DAYS * DAY, _hash(secret), now),
        ).rowcount
    return token if made else None


# ---------- Supabase Auth ----------


def _note(what: str) -> None:
    with state.common() as con:
        con.execute("INSERT INTO sign_in_tries (what, who, at) VALUES (?, 'owner', ?)", (what, time.time()))


def _last_email() -> tuple[str, float]:
    """What became of the last code (`sent`, `failed` to be sent, or `used`), and how many seconds ago."""
    with state.common() as con:
        sql = "SELECT what, at FROM sign_in_tries WHERE what IN ('sent', 'failed', 'used') ORDER BY at DESC LIMIT 1"
        found = con.execute(sql).fetchone()
    return (found[0], time.time() - found[1]) if found else ("sent", float("inf"))


def _email_a_code() -> None:
    what, ago = _last_email()
    if what == "sent" and ago < EMAIL_GAP_SECONDS:
        return
    if _over("code", "owner", OWNER_LIMITS["code"]):
        log.warning("no sign-in email sent: too many were asked for")
        return
    what = "failed"
    try:
        # The admin call returns the code and sends nothing.
        body = {"type": "magiclink", "email": _allowed()}
        made = supabase.client().post("/auth/v1/admin/generate_link", json=body, timeout=5)
        code = str(made.json().get("email_otp")) if made.is_success else ""
        if not re.fullmatch("[0-9]{6,10}", code):
            log.warning("Supabase made no sign-in code: %s %s", made.status_code, _reason(made))
        elif mail.send_code(_allowed(), code):
            what = "sent"
    except (httpx.HTTPError, ValueError) as err:
        log.warning("Supabase made no sign-in code: %s", type(err).__name__)
    _note(what)


def _email_is_down() -> bool:
    what, ago = _last_email()
    return what == "failed" and ago < HOUR


def _reason(reply: httpx.Response) -> str:
    with contextlib.suppress(ValueError, AttributeError):
        return str(reply.json().get("error_code") or reply.json().get("code"))
    return "without a reason"


def _proven(reply: httpx.Response) -> bool:
    """Whether Supabase's answer signs the allowed address in. Its own session is ended at once: ours replaces it."""
    if not reply.is_success:
        return False
    found = reply.json()
    with contextlib.suppress(httpx.HTTPError, KeyError):
        bearer = {"Authorization": f"Bearer {found['access_token']}"}
        supabase.client().post("/auth/v1/logout", params={"scope": "local"}, headers=bearer)
    return _is_allowed(str((found.get("user") or {}).get("email") or ""))


def _check_code(email: str, code: str) -> bool:
    if not _is_allowed(email) or _over("check", "owner", OWNER_LIMITS["check"]):
        return False
    body = {"type": "email", "email": _allowed(), "token": code}
    return _proven(supabase.client().post("/auth/v1/verify", json=body))


# ---------- the routes ----------


class CodeIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class SignInIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    code: str = Field(pattern=r"^\s*[0-9]{6,10}\s*$")


class JoinIn(BaseModel):
    secret: str = Field(min_length=1, max_length=200)
    email: str = Field(max_length=254, pattern=r"^\s*[^@\s]+@[^@\s]+\s*$")


def router() -> APIRouter:
    from chess_coach.api import ApiError, error_body

    r = APIRouter()

    async def allow(what: str, request: Request) -> None:
        if seconds := await run_in_threadpool(_over, what, _who(request), LIMITS[what]):
            wait = "Wait 15 minutes, then try again" if seconds < DAY else "Try again tomorrow"
            raise ApiError(429, "too_many", f"Too many tries. {wait}.")

    def let_in(token: str) -> JSONResponse:
        reply = JSONResponse({"ok": True})
        reply.set_cookie(COOKIE, token, max_age=DAYS * DAY, path="/", secure=True, httponly=True, samesite="strict")
        return reply

    @r.post("/sign-in/code")
    async def ask_for_code(body: CodeIn, request: Request) -> JSONResponse:
        started = time.monotonic()
        await allow("code", request)
        sending = None
        if _is_allowed(body.email):
            sending = asyncio.create_task(run_in_threadpool(_email_a_code))
        await asyncio.sleep(max(0.0, started + CODE_REPLY_SECONDS - time.monotonic()))
        # A failure is told to everyone who asks after it, so that it does not point at the one address.
        if await run_in_threadpool(_email_is_down):
            text = "The email with the code could not be sent. Try again in a few minutes."
            reply = JSONResponse(error_body("unavailable", text), 503)
        else:
            reply = JSONResponse({"ok": True})
        if sending:  # the reply does not wait for a slow email, and Vercel keeps this server running until it is done
            reply.background = BackgroundTask(asyncio.wait, [sending])
        return reply

    @r.post("/sign-in")
    async def sign_in(body: SignInIn, request: Request) -> JSONResponse:
        started = time.monotonic()
        await allow("check", request)
        try:
            right = await run_in_threadpool(_check_code, body.email, body.code.strip())
        except httpx.HTTPError as err:
            log.warning("Supabase could not check the code: %s", type(err).__name__)
            right = False
        if not right:
            await asyncio.sleep(max(0.0, started + WRONG_REPLY_SECONDS - time.monotonic()))
            raise ApiError(400, "bad_request", "That code did not work. Check it, or ask for a new one.")
        await run_in_threadpool(_note, "used")
        return let_in(await run_in_threadpool(_start_session))

    @r.post("/join")
    async def join(body: JoinIn, request: Request) -> JSONResponse:
        started = time.monotonic()
        await allow("join", request)
        token = await run_in_threadpool(_join, body.secret.strip(), body.email.strip())
        if token is None:
            await asyncio.sleep(max(0.0, started + WRONG_REPLY_SECONDS - time.monotonic()))
            raise ApiError(400, "bad_request", "This link does not work any more. Ask for a new one.")
        return let_in(token)

    @r.post("/sign-out")
    async def sign_out(request: Request) -> JSONResponse:
        await run_in_threadpool(_end_session, request.cookies[COOKIE])
        reply = JSONResponse({"ok": True})
        reply.delete_cookie(COOKIE, path="/", secure=True, httponly=True, samesite="strict")
        return reply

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
        if (path == "/api" or path.startswith("/api/")) and (scope["method"], path) not in OPEN:
            refusal = await self._refusal(Request(scope))
            if refusal is not None:
                await refusal(scope, receive, send)
                return
        await self.app(scope, receive, send)

    async def _refusal(self, request: Request) -> JSONResponse | None:
        from chess_coach import postgres
        from chess_coach.api import error_body

        try:
            if not await run_in_threadpool(signed_in, request.cookies.get(COOKIE)):
                return JSONResponse(error_body("unauthorized", "Sign in to go on."), 401)
        except postgres.UnavailableError as err:
            log.warning("the state database did not answer: %s", type(err).__name__)
            return JSONResponse(error_body("unavailable", "The site cannot be reached fully. Try again soon."), 503)
        return None

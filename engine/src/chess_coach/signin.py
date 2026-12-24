"""Who may use the hosted copy: its owner, who proves they can read the mail of one address, and whoever they invite.

- Supabase makes the code and checks it, and `mail.py` sends it. The answer is used once, here: the browser gets a
  session of our own, a random token in a cookie that scripts cannot read, and never sees a key or a Supabase token.
- The one address is ALLOWED_EMAIL. Any other address gets the same reply after the same time, and no email.
- An invite is a link with a secret in it, made with `chess-coach invite`. It is a guest's only way in, because no code
  is ever sent to them, so it works again in any browser until it is ended or runs out. It belongs to the address it
  was first opened with, which nobody checks. Ending the invite ends the sessions it made too.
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
from dataclasses import dataclass
from typing import Literal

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

# How many, in how many seconds: for one network, which is told, and for the allowed address, which is not. A network's
# tries at a code are counted for each address it names, so that a guest who names their own by mistake uses up none of
# the tries of an owner on the same network, and once more, with room for a whole household, for all of them together.
# At most 20 guesses a day reach Supabase, 7,300 a year. If a code were waiting at every one of them, the chance that a
# stranger guesses one in a year is 1 in 137 with codes of 6 digits, and 1 in 13,700 with 8. One network can use at
# most half of a day's guesses and emails. The price: strangers on two networks who know the address can use up a day,
# and the owner can then not sign in anew until it is over. A browser that is signed in stays so for its 30 days.
HOUR, DAY = 3600, 86400
LIMITS = {"code": ((3, 900), (5, DAY)), "check": ((5, 900), (10, DAY)), "join": ((5, 900), (10, DAY))}
NETWORK_LIMITS = {"code": ((20, 900), (60, DAY)), "check": ((30, 900), (90, DAY))}
ADDRESS_LIMITS = {"code": ((5, HOUR), (10, DAY)), "check": ((10, HOUR), (20, DAY))}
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


def _plain(email: str) -> str:
    return email.strip().lower()


def _allowed() -> str:
    return _plain(os.environ["ALLOWED_EMAIL"])


def _is_allowed(email: str) -> bool:
    return hmac.compare_digest(_plain(email).encode(), _allowed().encode())


def _hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def _who(request: Request, email: str = "") -> str:
    """The network behind a request, and the address it names if any, hashed. Vercel sets this header itself, whatever
    the caller sent."""
    given = request.headers.get("x-real-ip") or (request.client.host if request.client else "")
    with contextlib.suppress(ValueError):
        address = ipaddress.ip_address(given)
        if address.version == 6:  # one household holds a whole /64
            given = str(ipaddress.ip_network((address, 64), strict=False))
    return hmac.new(
        os.environ["SUPABASE_SECRET_KEY"].encode(), f"{given} {_plain(email)}".encode(), "sha256"
    ).hexdigest()


Limits = tuple[tuple[int, int], ...]


def _over(what: str, *counted: tuple[str, Limits]) -> int:
    """Count this try for each of `counted`, who it is and their limits, or return the seconds of the longest limit it
    breaks. Tries that are sent together wait for each other, and one that is refused is written down for nobody, or
    a stranger could fill the database."""
    now = time.time()
    with state.common() as con:
        con.begin_exclusive()
        con.execute("DELETE FROM sign_in_tries WHERE at < ?", (now - DAY,))
        sql = "SELECT count(*) FROM sign_in_tries WHERE what = ? AND who = ? AND at > ?"
        broken = [
            s for who, limits in counted for tries, s in limits
            if con.execute(sql, (what, who, now - s)).fetchone()[0] >= tries
        ]  # fmt: skip
        for who, _ in () if broken else counted:
            con.execute("INSERT INTO sign_in_tries (what, who, at) VALUES (?, ?, ?)", (what, who, now))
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


@dataclass(frozen=True)
class Session:
    id: str  # the start of the cookie's hash, which lets no one in
    created_at: float
    expires_at: float


def sessions() -> list[Session]:
    """Where the owner is signed in, oldest first. Guests are with their invites."""
    with state.common() as con:
        sql = (
            "SELECT substr(token_hash, 1, 12), created_at, expires_at FROM sign_ins WHERE expires_at > ? ORDER BY 2, 1"
        )
        return [Session(*row) for row in con.execute(sql, (time.time(),)).fetchall()]


def end_sessions(session_id: str | None) -> int:
    """Sign out one of the owner's browsers, or with None all of them. Returns how many that were."""
    with state.common() as con:
        if session_id is None:
            return con.execute("DELETE FROM sign_ins").rowcount
        return con.execute("DELETE FROM sign_ins WHERE substr(token_hash, 1, 12) = ?", (session_id,)).rowcount


# ---------- invites ----------

Verdict = Literal["open", "unknown", "revoked", "expired", "used"]
REFUSED: dict[Verdict, str] = {
    "unknown": "This link is not complete or not right. Open it again as you got it, or ask for a new one.",
    "revoked": "This link has been ended. Ask for a new one.",
    "expired": "This link has run out. Ask for a new one.",
    "used": "This link was first opened with another email. Enter that one, or ask for a link of your own.",
}


@dataclass(frozen=True)
class Invite:
    id: str
    created_at: float
    expires_at: float
    used_by: str | None  # the address it was first opened with
    revoked_at: float | None


INVITE = "SELECT id, created_at, expires_at, used_by, revoked_at FROM invites"


def decide(invite: Invite | None, email: str | None, now: float) -> Verdict:
    """What a link is worth now to whoever opens it with this address. The one place that says so.

    Without an address it is about the link alone, which is then never `used`."""
    if invite is None:
        return "unknown"
    if invite.revoked_at is not None:
        return "revoked"
    if now >= invite.expires_at:
        return "expired"
    if email is not None and invite.used_by is not None and invite.used_by != _plain(email):
        return "used"
    return "open"


def invite() -> tuple[str, str]:
    """A new invite, as (its id, the secret for its link). The secret is not kept, so it can be shown only now."""
    invite_id, secret, now = state.new_id("invite"), secrets.token_urlsafe(32), time.time()
    with state.common() as con:
        con.execute(
            "INSERT INTO invites (id, secret_hash, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (invite_id, _hash(secret), now, now + DAYS * DAY),
        )
    return invite_id, secret


def invites() -> list[tuple[Invite, Verdict, int]]:
    """Every invite, oldest first, with what it is worth now and how many browsers it has signed in at the moment."""
    now = time.time()
    with state.common() as con:
        found = [Invite(*row) for row in con.execute(f"{INVITE} ORDER BY created_at, id").fetchall()]
        sql = "SELECT invite_id, count(*) FROM guest_sign_ins WHERE expires_at > ? GROUP BY invite_id"
        browsers = dict(tuple(row) for row in con.execute(sql, (now,)).fetchall())
    return [(one, decide(one, None, now), browsers.get(one.id, 0)) for one in found]


def end_invite(invite_id: str) -> int | None:
    """End an invite and every session it made. Returns how many, or None when there is no such invite."""
    with state.common() as con:
        # This waits for anyone who is just opening the link, so that their session is there to be ended.
        sql = "UPDATE invites SET revoked_at = coalesce(revoked_at, ?) WHERE id = ?"
        if not con.execute(sql, (time.time(), invite_id)).rowcount:
            return None
        return con.execute("DELETE FROM guest_sign_ins WHERE invite_id = ?", (invite_id,)).rowcount


def _join(secret: str, email: str) -> tuple[Verdict, str | None]:
    """A session for a guest when their link is good, and what `decide` said of it."""
    token, now, email = secrets.token_urlsafe(32), time.time(), _plain(email)
    with state.common() as con:
        con.execute("DELETE FROM guest_sign_ins WHERE expires_at < ?", (now,))
        # Locked, so that of two people who open a new link at once only one can be the first.
        row = con.execute(f"{INVITE} WHERE secret_hash = ? FOR UPDATE", (_hash(secret),)).fetchone()
        found = Invite(*row) if row else None
        verdict = decide(found, email, now)
        if verdict != "open":
            return verdict, None
        con.execute("UPDATE invites SET used_by = ? WHERE id = ?", (email, found.id))
        con.execute(
            "INSERT INTO guest_sign_ins (token_hash, invite_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (_hash(token), found.id, now, now + DAYS * DAY),
        )
    return verdict, token


# ---------- Supabase Auth ----------


def _note(what: str) -> None:
    with state.common() as con:
        sql = "INSERT INTO sign_in_tries (what, who, at) VALUES (?, ?, ?)"
        con.execute(sql, (what, _hash(_allowed()), time.time()))


def _last_email() -> tuple[str, float]:
    """What became of the last code for the allowed address (`sent`, `failed` to be sent, or `used`), and how many
    seconds ago."""
    with state.common() as con:
        found = con.execute(
            "SELECT what, at FROM sign_in_tries WHERE who = ? AND what IN ('sent', 'failed', 'used') "
            "ORDER BY at DESC LIMIT 1", (_hash(_allowed()),),
        ).fetchone()  # fmt: skip
    return (found[0], time.time() - found[1]) if found else ("sent", float("inf"))


def _email_a_code() -> None:
    what, ago = _last_email()
    if what == "sent" and ago < EMAIL_GAP_SECONDS:
        return
    if _over("code", (_hash(_allowed()), ADDRESS_LIMITS["code"])):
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
    if not _is_allowed(email) or _over("check", (_hash(_allowed()), ADDRESS_LIMITS["check"])):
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

    def over(what: str, request: Request, email: str) -> int:
        together = [(_who(request), NETWORK_LIMITS[what])] if email else []
        return _over(what, *together, (_who(request, email), LIMITS[what]))

    async def allow(what: str, request: Request, email: str = "") -> None:
        if seconds := await run_in_threadpool(over, what, request, email):
            wait = "Wait 15 minutes, then try again" if seconds < DAY else "Try again tomorrow"
            raise ApiError(429, "too_many", f"Too many tries. {wait}.")

    def let_in(token: str) -> JSONResponse:
        reply = JSONResponse({"ok": True})
        reply.set_cookie(COOKIE, token, max_age=DAYS * DAY, path="/", secure=True, httponly=True, samesite="strict")
        return reply

    @r.post("/sign-in/code")
    async def ask_for_code(body: CodeIn, request: Request) -> JSONResponse:
        started = time.monotonic()
        await allow("code", request, body.email)
        # A failure is told to everyone who asks after it, and never by the request whose own email failed, so that
        # it does not point at the one address. So it is read before this request sends anything.
        down = await run_in_threadpool(_email_is_down)
        sending = None
        if _is_allowed(body.email):
            sending = asyncio.create_task(run_in_threadpool(_email_a_code))
        await asyncio.sleep(max(0.0, started + CODE_REPLY_SECONDS - time.monotonic()))
        if down:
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
        await allow("check", request, body.email)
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
        verdict, token = await run_in_threadpool(_join, body.secret.strip(), body.email)
        if token is None:
            await asyncio.sleep(max(0.0, started + WRONG_REPLY_SECONDS - time.monotonic()))
            raise ApiError(400, "bad_request", REFUSED[verdict])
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

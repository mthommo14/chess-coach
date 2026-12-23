"""Who may use the hosted copy: one person, who proves they can read the mail of one address.

- Supabase sends the email and checks the code. Its answer is used once, here on the server: the browser gets a
  session of our own, a random token in a cookie that scripts cannot read, and never sees a key or a Supabase token.
- The one address is ALLOWED_EMAIL. Any other address gets the same reply after the same time, and no email.
- Supabase's standard email holds a link and no code, so the link works too: it comes back to `/api/sign-in/link`,
  tied by a second short-lived cookie to the browser that asked for it (the PKCE flow).
- `Gate` stands before the whole app and refuses everything under `/api` that is not named in `OPEN`, so a route
  added later is closed without anyone remembering to close it.
"""

import asyncio
import base64
import contextlib
import hashlib
import hmac
import ipaddress
import logging
import os
import secrets
import time
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool

from chess_coach import published, state, supabase

log = logging.getLogger("chess_coach.signin")

COOKIE = "__Host-chessbrain"  # the prefix makes browsers insist on Secure, Path=/ and this exact host
LINK_COOKIE = "__Host-chessbrain-link"
DAYS = 30
LINK_PATH = "/api/sign-in/link"
LINK_SECONDS = 3600  # as long as Supabase's email is good for
OPEN = {
    ("GET", "/api/health"),
    ("POST", "/api/sign-in/code"),
    ("POST", "/api/sign-in"),
    ("GET", LINK_PATH),
}
NEEDED = ("ALLOWED_EMAIL", "SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_DB_HOST", "SUPABASE_DB_PASSWORD")

# How many, in how many seconds: for one network address, which is told, and for the allowed address, which is not.
# At most 20 guesses a day reach Supabase, 7,300 a year. If a code were waiting at every one of them, the chance that a
# stranger guesses one in a year is 1 in 137 with codes of 6 digits, and 1 in 13,700 with 8. One network can use at
# most half of a day's guesses and emails. A link is not guessed: it needs a secret from the browser that asked for it.
# So it has a limit of its own, and still signs the owner in when a stranger has used up the guesses.
HOUR, DAY = 3600, 86400
LIMITS = {"code": ((3, 900), (5, DAY)), "check": ((5, 900), (10, DAY)), "link": ((20, 900),)}
OWNER_LIMITS = {"code": ((5, HOUR), (10, DAY)), "check": ((10, HOUR), (20, DAY))}
CODE_REPLY_SECONDS = 2.0  # every request for a code is answered after exactly this long
WRONG_REPLY_SECONDS = 1.5


def check_settings() -> None:
    """A hosted copy that is missing one of these must not start."""
    missing = [k for k in NEEDED if not os.environ.get(k, "").strip()]
    if missing:
        raise RuntimeError(f"The hosted copy needs {', '.join(missing)}.")
    if not _addresses():
        raise RuntimeError("The hosted copy needs CHESS_COACH_SITE, its own host name, where Vercel does not give it.")
    if os.environ.get("CHESS_COACH_STATE") != "postgres":
        raise RuntimeError("The hosted copy needs CHESS_COACH_STATE=postgres: its disk is wiped and never shared.")


def _addresses() -> list[str]:
    """This site's own host names. Vercel names them: the live one, the branch's and this deployment's."""
    names = os.environ.get("CHESS_COACH_SITE", "").split(",")
    names += [os.environ.get(f"VERCEL_{k}", "") for k in ("PROJECT_PRODUCTION_URL", "BRANCH_URL", "URL")]
    return [n.strip().lower() for n in names if n.strip()]


def _link_target(request: Request) -> str:
    """Where the link in the email leads. The Host header only chooses among our own names, and is never copied."""
    ours, asked = _addresses(), request.headers.get("host", "").lower()
    return f"https://{asked if asked in ours else ours[0]}{LINK_PATH}"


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
    with state.connect() as con:
        con.execute("DELETE FROM sign_in_tries WHERE at < ?", (now - DAY,))
        con.execute("INSERT INTO sign_in_tries (what, who, at) VALUES (?, ?, ?)", (what, who, now))
    with state.connect() as con:
        sql = "SELECT count(*) FROM sign_in_tries WHERE what = ? AND who = ? AND at > ?"
        broken = [s for tries, s in limits if con.execute(sql, (what, who, now - s)).fetchone()[0] > tries]
    return max(broken, default=0)


# ---------- the session ----------


def _start_session() -> str:
    token, now = secrets.token_urlsafe(32), time.time()
    with state.connect() as con:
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
    with state.connect() as con:
        found = con.execute(
            "SELECT 1 FROM sign_ins WHERE token_hash = ? AND email_hash = ? AND expires_at > ?",
            (_hash(token), _hash(_allowed()), time.time()),
        ).fetchone()
    return found is not None


def _end_session(token: str) -> None:
    with state.connect() as con:
        con.execute("DELETE FROM sign_ins WHERE token_hash = ?", (_hash(token),))


def _set_cookie(reply, name: str, value: str, seconds: int, same_site: str) -> None:
    reply.set_cookie(name, value, max_age=seconds, path="/", secure=True, httponly=True, samesite=same_site)


# ---------- Supabase Auth ----------


def _send(email: str, challenge: str, back_to: str) -> None:
    if _over("code", "owner", OWNER_LIMITS["code"]):
        log.warning("no sign-in email sent: too many were asked for")
        return
    reply = supabase.client().post(
        "/auth/v1/otp", params={"redirect_to": back_to},
        json={"email": email, "create_user": True, "code_challenge": challenge, "code_challenge_method": "s256"},
    )  # fmt: skip
    if not reply.is_success:
        log.warning("Supabase did not send the sign-in email: %s %s", reply.status_code, _reason(reply))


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


def _check_link(auth_code: str, verifier: str) -> bool:
    body = {"auth_code": auth_code, "code_verifier": verifier}
    return _proven(supabase.client().post("/auth/v1/token", params={"grant_type": "pkce"}, json=body))


# ---------- the routes ----------


class CodeIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class SignInIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    code: str = Field(pattern=r"^\s*[0-9]{6,10}\s*$")


def router() -> APIRouter:
    from chess_coach.api import ApiError

    r = APIRouter()

    async def allow(what: str, request: Request) -> None:
        if seconds := await run_in_threadpool(_over, what, _who(request), LIMITS[what]):
            wait = "Wait 15 minutes, then try again" if seconds < DAY else "Try again tomorrow"
            link = "" if what == "link" else " The link in an email you already have still works."
            raise ApiError(429, "too_many", f"Too many tries. {wait}.{link}")

    @r.post("/sign-in/code")
    async def ask_for_code(body: CodeIn, request: Request) -> JSONResponse:
        started = time.monotonic()
        await allow("code", request)
        verifier = secrets.token_urlsafe(48)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        sending = None
        if _is_allowed(body.email):
            sending = asyncio.create_task(_try_to_send(challenge, _link_target(request)))
        await asyncio.sleep(max(0.0, started + CODE_REPLY_SECONDS - time.monotonic()))
        reply = JSONResponse({"ok": True})
        if sending:  # the reply does not wait for a slow email, but Vercel may stop this server when the request ends
            reply.background = BackgroundTask(asyncio.wait, [sending])
        _set_cookie(reply, LINK_COOKIE, verifier, LINK_SECONDS, "lax")  # lax: the link arrives from another site
        return reply

    async def _try_to_send(challenge: str, back_to: str) -> None:
        try:
            await run_in_threadpool(_send, _allowed(), challenge, back_to)
        except Exception as err:
            log.warning("the sign-in email could not be asked for: %s", type(err).__name__)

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
        reply = JSONResponse({"ok": True})
        _set_cookie(reply, COOKIE, await run_in_threadpool(_start_session), DAYS * 86400, "strict")
        reply.delete_cookie(LINK_COOKIE, path="/", secure=True, httponly=True, samesite="lax")
        return reply

    @r.get("/sign-in/link")
    async def follow_link(request: Request, code: str = "") -> RedirectResponse:
        """Where the link in the email ends. It answers with a page, because a person is looking at it."""
        await allow("link", request)
        verifier = request.cookies.get(LINK_COOKIE)
        problem = "link"
        if not verifier:
            problem = "browser"
        elif 0 < len(code) <= 200:
            with contextlib.suppress(httpx.HTTPError):
                if await run_in_threadpool(_check_link, code, verifier):
                    problem = ""
        reply = RedirectResponse(f"/?{urlencode({'sign_in': problem})}" if problem else "/", status_code=303)
        if not problem:
            _set_cookie(reply, COOKIE, await run_in_threadpool(_start_session), DAYS * 86400, "strict")
            reply.delete_cookie(LINK_COOKIE, path="/", secure=True, httponly=True, samesite="lax")
        return reply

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
            refusal = await self._refusal(Request(scope), path)
            if refusal is not None:
                await refusal(scope, receive, send)
                return
        await self.app(scope, receive, send)

    async def _refusal(self, request: Request, path: str) -> JSONResponse | None:
        from chess_coach import postgres
        from chess_coach.api import error_body

        try:
            if not await run_in_threadpool(signed_in, request.cookies.get(COOKIE)):
                return JSONResponse(error_body("unauthorized", "Sign in to go on."), 401)
            if path != "/api/sign-out":
                await run_in_threadpool(published.ensure)
        except postgres.UnavailableError as err:
            log.warning("the state database did not answer: %s", type(err).__name__)
            return JSONResponse(error_body("unavailable", "The site cannot be reached fully. Try again soon."), 503)
        except published.NotPublishedError as err:
            log.warning("no data: %s", err)
            return JSONResponse(error_body("unavailable", "Your games could not be loaded. Try again soon."), 503)
        return None

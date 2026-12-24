"""Who may ask the server on the player's own computer, where nobody signs in (docs/api.md, "Who may ask").

It listens on 127.0.0.1 only, and that keeps other computers out but not other websites: the player's own browser
runs their pages and can reach this address. Two things tell them apart, and a page can change neither of them: the
name the browser asked for, which is a website's own when it points that name at this computer, and what the browser
says about the page that asks.

The Expo dev server stands in between for the phone and passes on the name it was asked for itself. That one is held
to the same rule, and may also be an address in numbers, which nobody can point elsewhere, or a name the owner gave
in CHESS_COACH_ALLOWED_HOSTS, for a tunnel.
"""

import ipaddress
import os
import re
from urllib.parse import urlsplit

from starlette.requests import Request
from starlette.responses import JSONResponse

HERE = re.compile(r"(localhost|127\.0\.0\.1)(:\d+)?", re.I)
ALLOWED_VARIABLE = "CHESS_COACH_ALLOWED_HOSTS"  # names with commas between; `.example.com` is every name under it


def _host(origin: str) -> str | None:
    try:
        return urlsplit(origin).netloc.lower() or None
    except ValueError:
        return None


def _name(host: str) -> str | None:
    """The name in a `Host` header, in small letters and without the port, or None when it is more than those two."""
    try:
        parts = urlsplit(f"//{host}")
        whole = parts.netloc == host and parts.username is None and (parts.port or True)
        return parts.hostname if whole else None
    except ValueError:
        return None


def _the_owner_named(name: str) -> bool:
    allowed = [one.strip() for one in os.environ.get(ALLOWED_VARIABLE, "").lower().split(",")]
    return any(name == one or (one.startswith(".") and name.endswith(one)) for one in allowed if one)


def _may_be_in_front(host: str) -> bool:
    """Whether what stands in between may have been asked under this name."""
    if HERE.fullmatch(host):
        return True
    name = _name(host)
    if not name:
        return False
    try:
        ipaddress.ip_address(name)
    except ValueError:
        return _the_owner_named(name)
    return True


def _another_site(request: Request) -> bool:
    """Whether a browser asks for a page that is not the server's own."""
    said = request.headers.get("sec-fetch-site")
    if said is not None:  # "none" is an address the player typed
        return said not in ("same-origin", "none")
    origin = request.headers.get("origin")
    if origin is None:
        return False
    # Browsers leave the first header out over plain http in a home network, where the Expo dev server is in between.
    return _host(origin) not in {(request.headers.get(h) or "").lower() for h in ("host", "x-forwarded-host")}


class OnlyThisComputer:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] == "http" and (why := self._why_not(Request(scope))):
            from chess_coach.api import error_body

            await JSONResponse(error_body("bad_request", why), 403)(scope, receive, send)
            return
        await self.app(scope, receive, send)

    @staticmethod
    def _why_not(request: Request) -> str | None:
        if not HERE.fullmatch(request.headers.get("host", "")):
            return "ChessBrain only answers at localhost and 127.0.0.1 on the computer it runs on."
        asked = request.headers.get("x-forwarded-host")
        if asked is not None and not _may_be_in_front(asked):
            return f"ChessBrain only answers at this computer's address, or at a name that {ALLOWED_VARIABLE} has."
        path = request.scope["path"]
        if (path == "/api" or path.startswith("/api/")) and _another_site(request):
            return "ChessBrain only answers its own page."
        return None

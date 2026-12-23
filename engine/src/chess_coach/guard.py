"""Who may ask the server on the player's own computer, where nobody signs in (docs/api.md, "Who may ask").

It listens on 127.0.0.1 only, and that keeps other computers out but not other websites: the player's own browser
runs their pages and can reach this address. Two things tell them apart, and a page can change neither of them: the
name the browser asked for, which is a website's own when it points that name at this computer, and what the browser
says about the page that asks.
"""

import re
from urllib.parse import urlsplit

from starlette.requests import Request
from starlette.responses import JSONResponse

HERE = re.compile(r"(localhost|127\.0\.0\.1)(:\d+)?", re.I)


def _host(origin: str) -> str | None:
    try:
        return urlsplit(origin).netloc.lower() or None
    except ValueError:
        return None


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
        path = request.scope["path"]
        if (path == "/api" or path.startswith("/api/")) and _another_site(request):
            return "ChessBrain only answers its own page."
        return None

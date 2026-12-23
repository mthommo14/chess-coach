"""Which build of ChessBrain answers: the same short text in the header `X-Chess-Build` and in `GET /api/health`.

A page that was opened before an update goes on asking the server that came after it. By this it can tell, and offer
to load itself again (docs/api.md, "Transport").
"""

import hashlib
import os
from functools import lru_cache
from pathlib import Path

from chess_coach import web

HEADER = "X-Chess-Build"


def _code() -> bytes:
    """The code of this program. On Vercel also which deployment it is, because the page is not in it there."""
    told = hashlib.sha256(os.environ.get("VERCEL_DEPLOYMENT_ID", "").encode())
    folder = Path(__file__).parent
    for file in sorted(folder.rglob("*.py")):
        told.update(file.relative_to(folder).as_posix().encode() + b"\0" + file.read_bytes())
    return told.digest()


SERVER = _code()  # read at the start, because this program goes on as it began when its files change


@lru_cache(maxsize=1)
def _with_page(page: Path, _written: int) -> str:
    """The page names its scripts by what is in them, so it changes when any of them does."""
    return hashlib.sha256(SERVER + page.read_bytes()).hexdigest()[:12]


def current() -> str:
    """Now, because the page can be built again while the server runs."""
    page = web.build_dir() / "index.html"
    try:
        return _with_page(page, page.stat().st_mtime_ns)
    except OSError:  # it is not built, or is being built
        return SERVER.hex()[:12]


class Stamp:
    """Puts it in every answer."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        async def stamped(message) -> None:
            if message["type"] == "http.response.start":
                message = message | {"headers": [*message["headers"], (HEADER.lower().encode(), current().encode())]}
            await send(message)

        await self.app(scope, receive, stamped if scope["type"] == "http" else send)

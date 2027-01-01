"""Which build of ChessBrain answers: the same short text in the header `X-Chess-Build` and in `GET /api/health`.

On the hosted copy it begins with the commit that the copy was made from, which `scripts/deploy.sh` puts beside this
file. So whoever reads it later, in an error that was kept or beside an answer of the coach, can find that version.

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


def _commit() -> str:
    """The start of it, and a dash. Nothing on a computer that runs the repository itself."""
    try:
        return (Path(__file__).parent / "commit.txt").read_text(encoding="utf-8").strip()[:12] + "-"
    except OSError:
        return ""


# Read at the start, because this program goes on as it began when its files change.
SERVER, COMMIT = _code(), _commit()


@lru_cache(maxsize=1)
def _with_page(page: Path, _written: int) -> str:
    """The page names its scripts by what is in them, so it changes when any of them does."""
    return COMMIT + hashlib.sha256(SERVER + page.read_bytes()).hexdigest()[:12]


def current() -> str:
    """Now, because the page can be built again while the server runs."""
    page = web.build_dir() / "index.html"
    try:
        return _with_page(page, page.stat().st_mtime_ns)
    except OSError:  # it is not built, or is being built
        return COMMIT + SERVER.hex()[:12]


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

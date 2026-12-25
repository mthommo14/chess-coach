"""The desktop web app, served from the same address as the API once it has been built (`npm run build:web` in app/),
and the licences of everything in it at /notices.txt."""

import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, PlainTextResponse, Response
from starlette.exceptions import HTTPException
from starlette.routing import Match
from starlette.staticfiles import NotModifiedResponse

from chess_coach import stockfish
from chess_coach.config import ENGINE_ROOT

# The same as hosting/vercel.json. What is under these never changes: its name carries a hash of its contents, or
# the version of Stockfish.
FOREVER = ("_expo/", "assets/", "engine/")
A_WEEK = ("fonts/", "pieces/")
ROOT = ENGINE_ROOT.parent
NOTICES = ("NOTICE.md", "app/THIRD_PARTY_NOTICES.md", "app/public/fonts/commissioner-OFL.txt", "LICENSE")


def build_dir() -> Path:
    env = os.environ.get("CHESS_COACH_WEB_DIR")
    return Path(env).expanduser().resolve() if env else ENGINE_ROOT.parent / "app" / "dist"


def add_notices(app: FastAPI) -> None:
    """What this program is made of and under which licences, in one page of plain text that anyone may read."""

    @app.get("/notices.txt", include_in_schema=False)
    def notices() -> PlainTextResponse:
        # scripts/deploy.sh puts them side by side at the top of what it uploads.
        files = [ROOT / name if (ROOT / name).is_file() else ROOT / Path(name).name for name in NOTICES]
        files += [stockfish.BROUGHT_ALONG / "Copying.txt", stockfish.ENGINE_JS.parents[1] / "Copying.txt"]
        parts = [f"{'=' * 20} {f.name} {'=' * 20}\n\n{f.read_text(encoding='utf-8')}" for f in files if f.is_file()]
        return PlainTextResponse("\n\n".join(parts))


def _files(root: Path) -> dict[str, Path]:
    """Everything there is to serve, by its address."""
    return {file.relative_to(root).as_posix(): file for file in root.rglob("*") if file.is_file()}


def _send(file: Path, rule: str, request: Request) -> Response:
    """The file, or only that it is still the one that the browser has: the page is asked for on every visit."""
    answer = FileResponse(file, headers={"Cache-Control": rule}, stat_result=file.stat())
    known = [tag.strip().removeprefix("W/") for tag in request.headers.get("if-none-match", "").split(",")]
    return NotModifiedResponse(answer.headers) if answer.headers["etag"] in known else answer


def mount(app: FastAPI) -> bool:
    """Serve the built app, with index.html for its own routes. False when there is no build.

    An address is only ever looked up in the list of files, and never on the disk: on Windows one that starts with two
    backslashes is a folder on another computer, which would be asked with the player's own account."""
    root = build_dir()
    if not (root / "index.html").is_file():
        return False
    files = _files(root)

    def find(path: str) -> Path | None:
        nonlocal files
        if path not in files or not files[path].is_file():
            files = _files(root)  # the app may have been built again since
        return files.get(path)

    @app.get("/{path:path}", include_in_schema=False)
    def page(path: str, request: Request) -> Response:
        if path == "api" or path.startswith("api/"):
            other_method = any(route.matches(request.scope)[0] is Match.PARTIAL for route in app.router.routes)
            raise HTTPException(405 if other_method else 404)
        if file := find(path):
            days = 365 if path.startswith(FOREVER) else 7 if path.startswith(A_WEEK) else 0
            rule = f"public, max-age={days * 86400}{', immutable' if days == 365 else ''}" if days else "no-cache"
            return _send(file, rule, request)
        if path.startswith((*FOREVER, *A_WEEK)) or not path.isprintable():
            raise HTTPException(404)  # not the page, which a browser would try to run or draw, or no address at all
        return _send(root / "index.html", "no-cache", request)

    return True

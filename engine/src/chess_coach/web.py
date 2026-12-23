"""The desktop web app, served from the same address as the API once it has been built (`npm run build:web` in app/)."""

import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse
from starlette.exceptions import HTTPException
from starlette.routing import Match

from chess_coach.config import ENGINE_ROOT

# The same as hosting/vercel.json. What is under these never changes: its name carries a hash of its contents, or
# the version of Stockfish.
FOREVER = ("_expo/", "assets/", "engine/")
A_WEEK = ("fonts/", "pieces/")


def build_dir() -> Path:
    env = os.environ.get("CHESS_COACH_WEB_DIR")
    return Path(env).expanduser().resolve() if env else ENGINE_ROOT.parent / "app" / "dist"


def mount(app: FastAPI) -> bool:
    """Serve the built app, with index.html for its own routes. False when there is no build."""
    root = build_dir()
    if not (root / "index.html").is_file():
        return False

    @app.get("/{path:path}", include_in_schema=False)
    def page(path: str, request: Request) -> FileResponse:
        if path == "api" or path.startswith("api/"):
            other_method = any(route.matches(request.scope)[0] is Match.PARTIAL for route in app.router.routes)
            raise HTTPException(405 if other_method else 404)
        if "\0" in path:
            raise HTTPException(404)
        file = (root / path).resolve()
        if path and file.is_file() and file.is_relative_to(root):
            days = 365 if path.startswith(FOREVER) else 7 if path.startswith(A_WEEK) else 0
            rule = f"public, max-age={days * 86400}{', immutable' if days == 365 else ''}" if days else "no-cache"
            return FileResponse(file, headers={"Cache-Control": rule})
        if path.startswith((*FOREVER, *A_WEEK)):
            raise HTTPException(404)  # not the page, which a browser would try to run or draw
        return FileResponse(root / "index.html", headers={"Cache-Control": "no-cache"})

    return True

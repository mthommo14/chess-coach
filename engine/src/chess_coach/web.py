"""The desktop web app, served from the same address as the API once it has been built (`npm run build:web` in app/)."""

import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse
from starlette.exceptions import HTTPException
from starlette.routing import Match

from chess_coach.config import ENGINE_ROOT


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
            # Built files carry a hash of their contents in their name, so they never change.
            hashed = path.startswith(("_expo/", "assets/"))
            return FileResponse(
                file, headers={"Cache-Control": "public, max-age=31536000, immutable"} if hashed else {}
            )
        if path.startswith(("_expo/", "assets/")):
            raise HTTPException(404)
        return FileResponse(root / "index.html", headers={"Cache-Control": "no-cache"})

    return True

"""Whose games a request is about, when more than one player's are here.

The usual player comes from `config.py` as always, and is meant whenever nobody is chosen: by the command line, the MCP
server and every request that names nobody. More players are a setting: CHESS_COACH_MORE_PLAYERS, or
`.local/players.json` at the top of the repository, holds a JSON list such as

    [{"id": "friend", "username": "example_friend", "name": "Sam", "data": ".local/players/friend/data"}]

`data` is their data directory, relative to the repository; without it they have a folder under the usual one. An
entry can also have what `config.Coaching.read` takes, which the usual player has in `.local/player.json`.
`Choose` reads which player a request names and has `config.playing_as` carry it, so everything the request does, in
whatever thread or task, reads and writes that player's games and saved work.
"""

import json
import logging
import os
import re
from pathlib import Path

from starlette.concurrency import run_in_threadpool
from starlette.requests import Request
from starlette.responses import JSONResponse

from chess_coach import config
from chess_coach.config import ENGINE_ROOT, Coaching, Player

log = logging.getLogger("chess_coach.players")

USUAL = "main"
HEADER = "x-chess-player"
_ID = re.compile(r"[a-z][a-z0-9_]{0,30}")  # it becomes part of a folder's and a database schema's name


class PlayersError(RuntimeError):
    """The setting that lists more players is wrong, in words for whoever wrote it."""


def players_file() -> Path:
    return ENGINE_ROOT.parent / ".local" / "players.json"


def more() -> list[Player]:
    """Every player but the usual one."""
    text = os.environ.get("CHESS_COACH_MORE_PLAYERS", "").strip()
    if not text and players_file().exists():
        text = players_file().read_text(encoding="utf-8-sig")
    if not text:
        return []
    try:
        listed = json.loads(text)
        found = [_player(one) for one in listed]
    except (ValueError, TypeError, KeyError, AttributeError) as err:
        raise PlayersError(f"The list of more players cannot be read: {type(err).__name__}.") from err
    ids = [p.id for p in found]
    if len(set(ids)) < len(ids) or not all(_ID.fullmatch(i) and i not in (USUAL, "shared") for i in ids):
        raise PlayersError(
            "Each player needs an id of their own, in small letters, digits and _, but not main or shared."
        )
    return found


def _player(one: dict) -> Player:
    folder = one.get("data")
    data = (ENGINE_ROOT.parent / folder).resolve() if folder else config.shared_dir() / "players" / one["id"]
    name = (one.get("name") or "").strip() or None
    return Player(one["id"], one["username"].strip().lower(), name, data, Coaching.read(one))


def everyone() -> list[Player | None]:
    """All players, the usual one first, as `config.playing_as` takes them."""
    return [None, *more()]


def find(player_id: str | None) -> Player | None:
    """The player with this id. None is the usual one. Raises KeyError for an id nobody has."""
    if not player_id or player_id == USUAL:
        return None
    return {p.id: p for p in more()}[player_id]


def listed() -> list[dict]:
    """The players as the app lists them."""
    out = []
    for player in everyone():
        with config.playing_as(player):
            try:
                name = config.username()
            except config.PlayerNotSetError:  # the app still opens, and says so where it matters
                name = ""
            out.append({
                "id": player.id if player else USUAL, "username": name, "name": config.player_name(),
                "time_zone": config.time_zone().key,
            })  # fmt: skip
    return out


class Choose:
    """Has each request under /api be about the player it names in the `X-Chess-Player` header, or the usual one.

    On the hosted copy it stands behind the sign-in and also has that player's published data here first."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or not scope["path"].startswith("/api/"):
            await self.app(scope, receive, send)
            return
        named = Request(scope).headers.get(HEADER)
        # These are about the browser and not about anybody's games, and some are answered before a sign-in.
        apart = scope["path"] == "/api/health" or scope["path"].startswith(("/api/sign-", "/api/join"))
        try:
            player = None if apart else find(named)
        except KeyError:
            await _refusal(404, "not_found", "There is no such player here.")(scope, receive, send)
            return
        with config.playing_as(player):
            if config.hosted() and not apart:
                from chess_coach import published

                try:
                    await run_in_threadpool(published.ensure)
                except published.NotPublishedError as err:
                    log.warning("no data: %s", err)
                    refusal = _refusal(503, "unavailable", "Your games could not be loaded. Try again soon.")
                    await refusal(scope, receive, send)
                    return
            await self.app(scope, receive, send)


def _refusal(status: int, code: str, message: str) -> JSONResponse:
    from chess_coach.api import error_body

    return JSONResponse(error_body(code, message), status)

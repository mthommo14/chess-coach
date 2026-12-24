"""The API to add, change, remove and bring back players. The shapes are in docs/api.md."""

import contextlib
import time
from typing import Literal

from fastapi import APIRouter
from pydantic import Field

from chess_coach import accounts, config, db, jobs, level, players, queries, state
from chess_coach.desktop import Body

Site = Literal["chess.com", "lichess"]
LevelName = Literal["new", "beginner", "club", "strong", "master"]
SAVED = {"puzzle_sets": "puzzle_sets", "attempts": "attempts", "chats": "chat_sessions", "lessons": "lessons",
         "notes": "coach_memory"}  # fmt: skip
SHOWN_FOR = 600.0  # seconds between "Is this you?" and the answer in which the site is not asked again


class LookUpIn(Body):
    site: Site = "chess.com"
    username: str = Field(min_length=1, max_length=200)


class PlayerIn(Body):
    site: Site | None = None
    username: str | None = Field(None, max_length=200)
    name: str | None = Field(None, max_length=200)
    level: LevelName | None = None
    time_zone: str | None = Field(None, max_length=60)


class PlayerChangeIn(Body):
    site: Site | None = None
    username: str | None = Field(None, min_length=1, max_length=200)
    name: str | None = Field(None, max_length=200)
    level: LevelName | None = None
    time_zone: str = Field("", min_length=1, max_length=60)
    time_class: Literal["rapid", "blitz", "bullet", "daily"] = "rapid"


class RestoreIn(Body):
    id: str = Field(min_length=1, max_length=40)


def details() -> dict:
    """The chosen player with what is here of theirs."""
    games = analysed = 0
    with contextlib.suppress(db.DatabaseMissingError), db.connect() as con:
        games, analysed = con.execute(
            "SELECT count(*), count(*) FILTER (game_id IN (SELECT game_id FROM moves)) FROM games WHERE rules = 'chess'"
        ).fetchone()
    kept = state.counts()
    running = [] if config.hosted() else [j for j in jobs.active() if j["kind"] in ("first", "refresh")]
    return players.card() | {
        "level": level.current().as_dict(), "rating": queries.rating(), "games": games, "analysed_games": analysed,
        "fetched_at": queries.fetched_at(), "saved": {name: kept[table] for name, table in SAVED.items()},
        "job": jobs.shown(running[-1]) if running else None,
    }  # fmt: skip


def _with_first_games(player: config.Player) -> dict:
    with config.playing_as(player):
        jobs.start("first", {})
        return details()


def router() -> APIRouter:
    from chess_coach.api import ApiError

    r = APIRouter()
    shown: dict[tuple[str, str], tuple[float, accounts.Account]] = {}  # who was looked up, and when

    def account(site: str | None, username: str | None) -> accounts.Account | None:
        """Who is meant. "Yes, that is me" comes seconds after a look-up, and Lichess turns away who asks so often."""
        if not site and not username:
            return None
        if not (site and username):
            raise accounts.AccountError("Say both the site and the username.")
        at, found = shown.get((site, accounts.username_from(username)), (0.0, None))
        return found if found and time.monotonic() - at < SHOWN_FOR else accounts.look_up(site, username)

    @r.post("/players/look-up")
    def look_up(body: LookUpIn) -> dict:
        players.only_on_this_computer("Adding a player")
        found = accounts.look_up(body.site, body.username)
        shown[body.site, found.username] = (time.monotonic(), found)
        return {
            "site": found.site, "username": found.username, "name": found.name, "title": found.title,
            "url": found.url, "joined_at": found.joined_at, "last_online_at": found.last_online_at,
            "ratings": found.ratings, "level": found.level(),
            "player_id": players.with_account(found.site, found.username),
        }  # fmt: skip

    @r.post("/players")
    def add(body: PlayerIn) -> dict:
        players.only_on_this_computer("Adding a player")
        who = account(body.site, body.username)
        if who is None and "level" not in body.model_fields_set:
            raise players.PlayerError("Without an account, say how well they play, or null when they have not said.")
        made = players.add(who, body.name, body.level, body.time_zone)
        if made.username:
            return _with_first_games(made)
        with config.playing_as(made):
            return details()

    @r.get("/players/removed")
    def removed() -> dict:
        return {"players": players.removed()}

    @r.post("/players/restore")
    def restore(body: RestoreIn) -> dict:
        try:
            back = players.restore(body.id)
        except KeyError as err:
            raise ApiError(404, "not_found", "There is no removed player with that id.") from err
        with config.playing_as(back):
            return details()

    @r.get("/player")
    def player() -> dict:
        return details()

    @r.patch("/player")
    def change(body: PlayerChangeIn) -> dict:
        given = body.model_dump(include=body.model_fields_set)
        if not given:
            raise ApiError(400, "bad_request", "Say what to change.")
        settings = {key: given[key] for key in ("name", "time_zone", "time_class") if key in given}
        if settings or "site" in given or "username" in given:
            players.only_on_this_computer("Changing this")
        added = account(given.get("site"), given.get("username"))
        changed = players.change(added, **settings)
        with config.playing_as(changed):
            if "level" in given:
                level.say(given["level"])
            if added:
                jobs.start("first", {})
            return details()

    @r.delete("/player")
    def remove() -> dict:
        return players.remove()

    return r

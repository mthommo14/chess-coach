"""The API to add, change, remove and bring back players. The shapes are in docs/api.md."""

import contextlib
import time
from typing import Literal

from fastapi import APIRouter
from pydantic import Field

from chess_coach import accounts, collect, config, db, jobs, level, players, queries, state
from chess_coach.desktop import Body

Site = Literal["chess.com", "lichess"]
LevelName = Literal["new", "beginner", "club", "strong", "master"]
GameCount = Literal[20, 40, 100]  # how many games can be asked for, as `docs/shared.json` has them for the app too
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
    since: str | None = Field(None, max_length=10)
    games_asked: GameCount | None = None


class PlayerChangeIn(Body):
    site: Site | None = None
    username: str | None = Field(None, min_length=1, max_length=200)
    name: str | None = Field(None, max_length=200)
    level: LevelName | None = None
    time_zone: str = Field("", min_length=1, max_length=60)
    time_class: Literal["rapid", "blitz", "bullet", "daily"] = "rapid"
    since: str = Field("", min_length=1, max_length=10)
    games_asked: GameCount = 20


class RestoreIn(Body):
    id: str = Field(min_length=1, max_length=40)


def details(started: dict | None = None) -> dict:
    """The chosen player with what is here of theirs. `started` is the job that this very request is about, which comes
    before any other that goes on."""
    if config.hosted():
        players.have_data()  # who was added or changed by this very request is not who it began with
    games = analysed = of_kind = analysed_of_kind = 0
    with contextlib.suppress(db.DatabaseMissingError), db.connect() as con:
        games, analysed, of_kind, analysed_of_kind = con.execute(
            "SELECT count(*), count(*) FILTER (looked_at), count(*) FILTER (counts), "
            "count(*) FILTER (looked_at AND counts) FROM (SELECT game_id IN (SELECT game_id FROM moves) AS looked_at, "
            "time_class = ? AND regexp_matches(pgn, ?) AS counts FROM games WHERE rules = 'chess')",
            [config.time_class(), collect.HAS_A_MOVE],
        ).fetchone()
    with state.connect():
        kept, said = state.counts(SAVED.values()), level.said()
    running = [started] if started else [j for j in jobs.active() if j["kind"] in ("first", "refresh")]
    return players.card() | {
        "level": level.current(said).as_dict(), "rating": queries.rating(), "games": games, "analysed_games": analysed,
        "games_of_kind": of_kind, "analysed_of_kind": analysed_of_kind,
        "fetched_at": queries.fetched_at(), "saved": {name: kept[table] for name, table in SAVED.items()},
        "job": jobs.shown(running[-1]) if running else None,
    }  # fmt: skip


def _fetch_the_first() -> None:
    """On the hosted copy that is in the queue already, since the moment the account was linked (`accounts_store`)."""
    if not config.hosted():
        jobs.start("first", {})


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
        now = time.monotonic()
        for who in [who for who, (at, _) in list(shown.items()) if now - at >= SHOWN_FOR]:
            shown.pop(who, None)
        _, found = shown.get((site, accounts.username_from(username)), (0.0, None))
        return found or accounts.look_up(site, username)

    @r.post("/players/look-up")
    def look_up(body: LookUpIn) -> dict:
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
        players.may_add(bool(body.site and body.username))
        who = account(body.site, body.username)
        if who is None and "level" not in body.model_fields_set:
            raise players.PlayerError("Without an account, say how well they play, or null when they have not said.")
        made = players.add(who, body.name, body.level, body.time_zone, body.since, body.games_asked)
        with config.playing_as(made):
            if made.username:
                _fetch_the_first()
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
        settings = {
            key: given[key] for key in ("name", "time_zone", "time_class", "since", "games_asked") if key in given
        }
        if settings or "site" in given or "username" in given:
            players.may_change()
        if given.get("site") and given.get("username"):
            players.may_link()
        added = account(given.get("site"), given.get("username"))
        changed = players.change(added, **settings)
        started = None
        with config.playing_as(changed):
            if "level" in given:
                level.say(given["level"])
            if added:
                _fetch_the_first()
            else:
                if "since" in given:
                    started = jobs.bring_older()
                if "games_asked" in given:  # on the hosted copy it is in the queue already, and this gives the same
                    started = jobs.start("first", {})
            return details(started)

    if config.hosted():

        @r.delete("/player/account")
        def unlink() -> dict:
            with config.playing_as(players.unlink()):
                return details()

    @r.delete("/player")
    def remove() -> dict:
        return players.remove()

    return r

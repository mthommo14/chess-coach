"""Who is here, and whose games a request is about.

Players come from three places. The usual one comes from `config.py` as always, and is meant whenever nobody is chosen:
by the command line, the MCP server and every request that names nobody. More are a setting: CHESS_COACH_MORE_PLAYERS,
or `.local/players.json` at the top of the repository, holds a JSON list such as

    [{"id": "friend", "username": "example_friend", "name": "Sam", "data": ".local/players/friend/data"}]

`data` is their data directory, relative to the repository; without it they have a folder under the usual one. An
entry can also have what `config.Coaching.read` takes, which the usual player has in `.local/player.json`.

The rest were added in the app. Each has a folder `players/<id>` in the data directory, with a `player.json` that says
who they are and everything of theirs beside it. Someone is removed by renaming that file, so nothing is erased and they
can be put back.

On the hosted copy a player belongs to an account. Those from the settings are the owner's, and whoever added themselves
is in the database (`accounts_store.py`). There `find` and `listed` look only among the players of the account that
asks, so nothing here can hand out somebody else's.

`Choose` reads which player a request names and has `config.playing_as` carry it, so everything the request does, in
whatever thread or task, reads and writes that player's games and saved work.
"""

import calendar
import contextlib
import json
import logging
import os
import re
import secrets
import threading
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from starlette.concurrency import run_in_threadpool
from starlette.requests import Request
from starlette.responses import JSONResponse

from chess_coach import accounts, accounts_store, config, files, state, words
from chess_coach.config import ENGINE_ROOT, FIRST_DAY, Coaching, Player

log = logging.getLogger("chess_coach.players")

USUAL = "main"
HEADER = "x-chess-player"
MOST = 50  # added in the app: far more than a household, and few enough to read at each request
LONGEST_NAME = 40
_ID = re.compile(r"[a-z][a-z0-9_]{0,30}")  # it becomes part of a folder's and a database schema's name
_LETTERS = "0123456789abcdefghjkmnpqrstvwxyz"
_REMOVED = "player.removed.json"


class PlayersError(RuntimeError):
    """The setting that lists more players is wrong, in words for whoever wrote it."""


class PlayerError(ValueError):
    """Something that cannot be done to a player, in words for the player."""


class PlayerConflictError(PlayerError):
    """What was asked does not fit who is here already."""


class NotHereError(PlayerError):
    """Something that is not done on the hosted copy, or not for this player."""


def players_file() -> Path:
    return ENGINE_ROOT.parent / ".local" / "players.json"


def more() -> list[Player]:
    """The players from the settings, but not the usual one. These are the ones a hosted copy has too."""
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
    taken = (USUAL, "shared")
    if len(set(ids)) < len(ids) or not all(_ID.fullmatch(i) and i not in taken for i in ids):
        raise PlayersError(
            "Each player needs an id of their own, in small letters, digits and _, but not main or shared."
        )
    if any(accounts_store.is_theirs(i) for i in ids):
        raise PlayersError("An id of acct_ and ten letters is for players who have an account on the hosted copy.")
    return found


def _player(one: dict) -> Player:
    folder = one.get("data")
    data = (ENGINE_ROOT.parent / folder).resolve() if folder else _folder(one["id"])
    name = (one.get("name") or "").strip() or None
    return Player(one["id"], one["username"].strip().lower(), name, data, Coaching.read(one))


def _folder(player_id: str) -> Path:
    return config.shared_dir() / "players" / player_id


def added() -> list[Player]:
    """The players who were added in the app on this computer, in the order they came."""
    if config.hosted():
        return []
    found = []
    for path in _folder("").glob("*/player.json"):
        try:
            one = json.loads(path.read_text(encoding="utf-8"))
            if "added_at" not in one:  # what was changed in the app for a player from the settings
                continue
            player = Player(path.parent.name, one["username"], one["name"], path.parent, Coaching.read(one),
                            one["site"], added_here=True, since=one.get("since"),
                            games_asked=one.get("games_asked"))  # fmt: skip
            found.append((one["added_at"], player.id, player))
        except (ValueError, TypeError, KeyError, OSError) as err:  # one bad file must not shut the others out
            log.warning("%s cannot be read: %s", path, type(err).__name__)
    return [player for *_, player in sorted(found, key=lambda f: f[:2])]


def usual_is_here() -> bool:
    with config.playing_as(None):
        try:
            return bool(config.username())
        except config.PlayerNotSetError:
            return False


def everyone() -> list[Player | None]:
    """All players, the usual one first, as `config.playing_as` takes them. On the hosted copy those from the settings,
    who are the owner's: what a request may see is `yours`."""
    return [*([None] if usual_is_here() else []), *more(), *added()]


def yours() -> list[Player | None]:
    """The players whoever asks may see: on the hosted copy those of their account, and everyone on this computer."""
    if not config.hosted():
        return everyone()
    account = accounts_store.current().account
    return [*(everyone() if account.owner else []), *account.players]


def find(player_id: str | None) -> Player | None:
    """The player with this id. None is the usual one. Raises KeyError for an id nobody has, and on the hosted copy also
    for one that belongs to another account."""
    named = player_id or USUAL
    if named != USUAL:
        return {p.id: p for p in yours() if p}[named]
    if config.hosted() and not accounts_store.current().account.owner:
        raise KeyError(named)
    return None


def wanted() -> Player | None:
    """Whom a command is about: the usual player, unless CHESS_COACH_PLAYER says somebody else."""
    try:
        return find(os.environ.get(config.WANTED_VARIABLE, "").strip())
    except KeyError as err:
        raise SystemExit(f"{config.WANTED_VARIABLE} names a player who is not here: {err.args[0]}.") from err


def card() -> dict:
    """The chosen player as the app lists them."""
    chosen = config.player()
    return {
        "id": chosen.id if chosen else USUAL, "site": config.site(), "username": config.username(),
        "name": config.player_name(), "time_zone": config.time_zone().key, "time_class": config.time_class(),
        "since": chosen.since if chosen else None, "games_asked": chosen.games_asked if chosen else None,
        "added_here": bool(chosen and chosen.added_here),
    }  # fmt: skip


def listed() -> list[dict]:
    out = []
    for player in yours():
        with config.playing_as(player):
            out.append(card())
    return out


# ---------- in the app ----------


_changing = threading.Lock()  # so that two presses of a button do not add somebody twice


def only_on_this_computer(what: str) -> None:
    if config.hosted():
        raise NotHereError(f"{what} is done on your own computer, not on this site.")


def _name(text: str | None) -> str | None:
    name = words.one_name(text or "") or None
    if name and len(name) > LONGEST_NAME:
        raise PlayerError(f"A name has at most {LONGEST_NAME} characters.")
    return name


def _time_zone(text: str) -> str:
    try:
        return ZoneInfo(text).key
    except (ZoneInfoNotFoundError, ValueError, OSError) as err:
        raise PlayerError(f"{text} is no time zone. One looks like {config.DEFAULT_TIME_ZONE.key}.") from err


def _since(text: str | None, zone: ZoneInfo) -> str:
    """The day games are brought in from: three months ago unless they say another one."""
    today = datetime.now(zone).date()
    if not text:
        year, month = divmod(today.year * 12 + today.month - 1 - 3, 12)
        return date(year, month + 1, min(today.day, calendar.monthrange(year, month + 1)[1])).isoformat()
    try:
        day = date.fromisoformat(text)
    except ValueError as err:
        raise PlayerError("Write the day like 2026-09-27.") from err
    if day > today:
        raise PlayerError("Games can only be brought in from today or a day before it.")
    if day < FIRST_DAY:
        named = f"{FIRST_DAY.day} {FIRST_DAY:%B %Y}"
        none = f"Neither Chess.com nor Lichess has games from before {named}."
        raise PlayerError(f"{none} Choose that day or a later one.")
    return day.isoformat()


def _first_since(text: str | None, games_asked: int | None, zone: ZoneInfo) -> str | None:
    """The same for a new account. With a number of games it is found out while they are fetched (`reach_back`)."""
    return _since(text, zone) if text or not games_asked else None


def reach_back(since: str) -> None:
    """The chosen player's games are all here from this day on, which was found out while they were fetched."""
    with _changing:
        _write(config.app_file(), config.set_in_app() | {"since": since})


def with_account(site: str, username: str) -> str | None:
    """The id of the player here who has this account. On the hosted copy only a player of whoever asks: two people
    there can have the same one, and are not told of each other."""
    return next((c["id"] for c in listed() if (c["site"], c["username"]) == (site, username)), None)


def _free(account: accounts.Account) -> None:
    if with_account(account.site, account.username):
        raise PlayerConflictError(f"{account.username} on {accounts.NAMES[account.site]} is here already.")


def _write(path: Path, settings: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(settings, indent=1, ensure_ascii=False), encoding="utf-8")
    files.replace(tmp, path)


def _keep_ratings(account: accounts.Account) -> None:
    """Where the download puts them, so that their level is known before their first games are here."""
    from chess_coach import collect

    config.raw_dir().mkdir(parents=True, exist_ok=True)
    collect.save(config.raw_dir() / "stats.json", account.stats)


def may_add(with_one: bool) -> None:
    """Raise what adding somebody would, before Chess.com or Lichess is asked about their account there. That is also
    `NotPublishedError`: whoever is added is read at once, which needs what all players share."""
    if not config.hosted():
        return
    from chess_coach import published

    mine = accounts_store.current().account
    if mine.owner:
        raise PlayerConflictError("Your players are set up on your own computer, and come here from there.")
    if mine.players:
        raise PlayerConflictError("Your account has a player already.")
    if with_one:
        accounts_store.room_to_link(mine.id)
    with contextlib.suppress(published.NothingYetError):
        published.ensure_shared()


def may_link() -> None:
    """The same for giving the chosen player an account there."""
    hosted, chosen = config.hosted(), config.player()
    if config.username():
        other = "Unlink it first." if hosted else "Add a new player for another one."
        raise PlayerConflictError(f"This player has an account already. {other}")
    if hosted and chosen and chosen.added_here:
        accounts_store.room_to_link(accounts_store.current().account.id)


def add(account: accounts.Account | None, name: str | None = None, level: str | None = None,
        time_zone: str | None = None, since: str | None = None,
        games_asked: int | None = None) -> Player:  # fmt: skip
    """Somebody new, with an account to fetch games from, with only a level, or with nothing said yet. Every screen can
    be read for them at once, and is empty until there are games."""
    from chess_coach import db
    from chess_coach import level as levels

    if (since or games_asked) and not account:
        what = "A day to bring games in from" if since else "A number of games"
        raise PlayerError(f"{what} goes with an account on Chess.com or Lichess.")
    may_add(bool(account))
    name = _name(name)
    settings = {
        "added_at": state.now_iso(), "site": account.site if account else None,
        "username": account.username if account else "", "name": name,
    } | ({"time_zone": _time_zone(time_zone)} if time_zone else {})  # fmt: skip
    coaching = Coaching.read(settings)
    if account:
        settings["since"] = _first_since(since, games_asked, coaching.time_zone)
        settings["games_asked"] = games_asked
    # An id is never used twice: the browser keeps things under it.
    here = "p" + "".join(secrets.choice(_LETTERS) for _ in range(10))
    path = _folder(accounts_store.new_player_id() if config.hosted() else here) / "player.json"
    player = Player(path.parent.name, settings["username"], name, path.parent, coaching, settings["site"],
                    added_here=True, since=settings.get("since"), games_asked=games_asked)  # fmt: skip
    if config.hosted():
        accounts_store.add_player(accounts_store.current().account.id, player)
        with config.playing_as(player):  # after that, so that nothing is ever kept for a player who is nobody's
            levels.say(level)
        return player
    with _changing:
        if len(added()) >= MOST:
            raise PlayerConflictError(f"There are {MOST} players here already. Remove one first.")
        if account:
            _free(account)
        with config.playing_as(player):
            db.build()  # with every table, and nothing in them
            levels.say(level)
            if account:
                _keep_ratings(account)
        _write(path, settings)  # last, so that nobody sees half a player
    return player


def change(account: accounts.Account | None = None, **changes) -> Player | None:
    """Change the chosen player's `name`, `time_zone` or `time_class`, give them an account when they had none, bring
    their games in from an earlier day, `since`, or have more of them analysed, `games_asked`. Returns them as they are
    now."""
    chosen = config.player()
    if changes or account:
        may_change()
    with _changing:
        if "name" in changes:
            changes["name"] = _name(changes["name"])
        if "time_zone" in changes:
            changes["time_zone"] = _time_zone(changes["time_zone"])
        zone = ZoneInfo(changes["time_zone"]) if "time_zone" in changes else config.time_zone()
        if account:
            may_link()
            _free(account)
            changes["since"] = _first_since(changes.get("since"), changes.get("games_asked"), zone)
        else:
            if "since" in changes:
                changes["since"] = _earlier(changes["since"], zone)
            if "games_asked" in changes:
                _may_ask_for(changes["games_asked"])
        if config.hosted():
            return _change_in_account(chosen, account, changes)
        if account:
            changes |= {"site": account.site, "username": account.username}
        if changes:
            _write(config.app_file(), config.set_in_app() | changes)
        changed = find(chosen.id) if chosen else None
        if account:
            with config.playing_as(changed):
                _keep_ratings(account)
    return changed


def may_change() -> None:
    """On the hosted copy only a player who came with an account can be changed: the others are published from the
    owner's computer."""
    chosen = config.player()
    if not (chosen and chosen.added_here):
        only_on_this_computer("Changing this")


def _earlier(text: str | None, zone: ZoneInfo) -> str:
    """A day to bring in older games from, for a player whose games are here from a later one on."""
    chosen = config.player()
    if not config.username():
        raise PlayerError("There is no account to bring games in from. Add one first.")
    if chosen is None or not chosen.since:
        raise PlayerError("All the games of this account are brought in already.")
    day = _since(text, zone)
    if not text or day >= chosen.since:
        raise PlayerError(f"The games from {chosen.since} on are brought in already. Choose an earlier day.")
    return day


def _may_ask_for(count: int) -> None:
    """Raise when the chosen player cannot have so many games analysed: it can only become more, and not before those
    they asked for first are ready."""
    from chess_coach import jobs, newcomer

    chosen = config.player()
    if chosen is None or not chosen.added_here or not chosen.username:
        raise PlayerError("There is no account to read more games from.")
    if count <= (already := newcomer.asked()):
        raise PlayerError(f"You have asked for {already} games already. Choose more than that.")
    if any(job["kind"] == "first" for job in jobs.active()):
        raise PlayerConflictError("I am still reading your games. Ask for more when they are ready.")


def _change_in_account(chosen: Player | None, account: accounts.Account | None, changes: dict) -> Player | None:
    """The same in the database. What the account was before is of no use after it."""
    if chosen is None or not (account or changes):
        return chosen
    if account:
        since, asked = changes.pop("since"), changes.pop("games_asked", None)
        accounts_store.link(chosen.id, account.site, account.username, since, asked)
    accounts_store.change_player(chosen.id, **changes)
    return _as_now(chosen)


def _as_now(chosen: Player) -> Player:
    now = accounts_store.player(chosen.id)
    if now is None:  # the account was deleted in another browser meanwhile
        raise accounts_store.ClosedError("This account is no longer here.")
    return now


def unlink() -> Player:
    """Take the account on Chess.com or Lichess from the chosen player for good, with its games. Only on the hosted
    copy: on this computer a player is removed and added again."""
    may_change()
    chosen = config.player()
    assert chosen is not None  # or `may_change` had refused
    try:
        accounts_store.unlink(chosen.id)
    except accounts_store.AccountConflictError:
        raise
    except Exception:
        if _as_now(chosen).username:  # not even the first step was done
            raise
        log.exception("the games of an account that was unlinked are not all gone yet")  # `finish` sees to them
    return _as_now(chosen)


def remove() -> dict:
    """Take the chosen player off the list and stop their jobs. All that is theirs stays in their folder."""
    from chess_coach import jobs

    chosen = config.player()
    if config.hosted() and chosen and chosen.added_here:
        raise NotHereError("On this site a player goes together with the account. Delete that in the settings.")
    only_on_this_computer("Removing a player")
    if chosen is None or not chosen.added_here:
        raise PlayerConflictError("This player is set up in a file on this computer and can only be removed there.")
    jobs.stop_all()
    os.replace(chosen.data / "player.json", chosen.data / _REMOVED)
    os.utime(chosen.data / _REMOVED)  # `removed` goes by it
    return {"id": chosen.id, "backup": str(chosen.data)}


def removed() -> list[dict]:
    """Who was removed and can still be brought back, the last one first."""
    if config.hosted():
        return []
    found = []
    for path in _folder("").glob(f"*/{_REMOVED}"):
        try:
            one = json.loads(path.read_text(encoding="utf-8"))
            who = {"id": path.parent.name, "name": one["name"], "username": one["username"], "site": one["site"]}
            found.append((path.stat().st_mtime_ns, who))
        except (ValueError, TypeError, KeyError, OSError) as err:
            log.warning("%s cannot be read: %s", path, type(err).__name__)
    return [who for _, who in sorted(found, key=lambda f: f[0], reverse=True)]


def restore(player_id: str) -> Player:
    only_on_this_computer("Bringing a player back")
    put_away = _folder(player_id) / _REMOVED
    if not _ID.fullmatch(player_id) or not put_away.exists():
        raise KeyError(player_id)
    one = json.loads(put_away.read_text(encoding="utf-8"))
    if one["username"] and with_account(one["site"], one["username"]):
        raise PlayerConflictError(f"{one['username']} is here again already.")
    os.replace(put_away, put_away.with_name("player.json"))
    found = find(player_id)
    assert found is not None
    return found


# ---------- requests ----------


_ABOUT_NOBODY = {
    "/api/health", "/api/steps", "/api/account", "/api/players", "/api/sign-in", "/api/sign-in/code", "/api/sign-out",
}  # fmt: skip


def _about_nobody(path: str) -> bool:
    """These are about the browser, the account, who is here or Stockfish, and some are answered before a sign-in."""
    return path in _ABOUT_NOBODY or path.startswith("/api/players/")


def have_data() -> None:
    """Have the chosen player's published data here, on the hosted copy. One of an account who has no games yet can be
    read all the same, and everything about them is empty. Raises `NotPublishedError`."""
    from chess_coach import published

    chosen = config.player()
    try:
        published.ensure()
    except published.NothingYetError:
        if not (chosen and chosen.added_here):
            raise


NOT_YOURS = "There is no such player here."  # word for word the same whether nobody has the id or somebody else


class Choose:
    """Has each request under /api be about the player it names in the `X-Chess-Player` header, or the usual one.

    On the hosted copy it stands behind the sign-in, lets through only a player of the account that is signed in, and
    has that player's published data here first."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or not scope["path"].startswith("/api/"):
            await self.app(scope, receive, send)
            return
        hosted = config.hosted()
        if _about_nobody(scope["path"]):
            # With nobody chosen, the hosted copy fails rather than read anybody's data for one of these.
            with contextlib.nullcontext() if hosted else config.playing_as(None):
                await self.app(scope, receive, send)
            return
        try:
            player = find(Request(scope).headers.get(HEADER))
        except KeyError:
            await _refusal(404, "not_found", NOT_YOURS)(scope, receive, send)
            return
        if player is None and not usual_is_here():
            refusal = _refusal(404, "not_found", "Nobody is set up here yet. Say who is playing first.")
            await refusal(scope, receive, send)
            return
        with config.playing_as(player):
            if hosted:
                from chess_coach import published

                try:
                    await run_in_threadpool(have_data)
                except published.NotPublishedError as err:
                    log.warning("no data: %s", err)
                    refusal = _refusal(503, "unavailable", "Your games could not be loaded. Try again soon.")
                    await refusal(scope, receive, send)
                    return
            await self.app(scope, receive, send)


def _refusal(status: int, code: str, message: str) -> JSONResponse:
    from chess_coach.api import error_body

    return JSONResponse(error_body(code, message), status)

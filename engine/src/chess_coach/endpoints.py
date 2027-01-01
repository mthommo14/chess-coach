"""The public interfaces of Chess.com and Lichess: their addresses, and the one way in which anything is asked of them.

Read-only, no account, public data only. Both ask for one request at a time and for a pause after a 429, so a request
holds a lock that every process on this computer shares. Work in the background keeps it through the pause. Somebody
who is waiting is told at once, and until the pause is over so is everybody else, without the site being asked.
Docs: https://www.chess.com/news/view/published-data-api and https://lichess.org/api
"""

import contextlib
import json
import time
import urllib.error
import urllib.request
from collections.abc import Iterator, Sequence
from pathlib import Path
from urllib.parse import urlencode, urlsplit

from chess_coach import lock
from chess_coach.config import shared_dir, user_agent, username

BASE = "https://api.chess.com/pub"
LICHESS = "https://lichess.org"
TIMEOUT = 30.0
PAUSES = (60.0, 120.0)  # after a 429, for work in the background: Lichess asks for a whole minute
WAIT_FOR_TURN = 900.0  # behind another process that is pausing
AT_ONCE = 20.0  # the longest wait for a turn when somebody is looking at the screen


class SiteError(RuntimeError):
    """A site did not give what was asked, in words that are safe to show to the player."""


class NotThereError(SiteError):
    """The site has nothing at that address."""


class SlowDownError(SiteError):
    """The site gets too many requests from here."""


def profile(user: str | None = None) -> str:
    return f"{BASE}/player/{user or username()}"


def stats(user: str | None = None) -> str:
    return f"{BASE}/player/{user or username()}/stats"


def archives(user: str | None = None) -> str:
    """List of monthly archive URLs, oldest first."""
    return f"{BASE}/player/{user or username()}/games/archives"


def month(year: int, mon: int, user: str | None = None) -> str:
    """All games in one monthly archive."""
    return f"{BASE}/player/{user or username()}/games/{year}/{mon:02d}"


def lichess_profile(user: str | None = None) -> str:
    return f"{LICHESS}/api/user/{user or username()}"


def lichess_games(most: int, since_ms: int | None = None, user: str | None = None,
                  until_ms: int | None = None) -> str:  # fmt: skip
    """A player's finished games, newest first, as one JSON object a line. The times are those at which they began."""
    asked = {"max": most, "pgnInJson": "true", "clocks": "true", "opening": "true"}
    if since_ms is not None:
        asked["since"] = since_ms
    if until_ms is not None:
        asked["until"] = until_ms
    return f"{LICHESS}/api/games/user/{user or username()}?{urlencode(asked)}"


def lichess_game(game_id: str) -> str:
    return f"{LICHESS}/game/export/{game_id}?{urlencode({'pgnInJson': 'true', 'clocks': 'true', 'opening': 'true'})}"


def name_of(url: str) -> str:
    return "Lichess" if urlsplit(url).netloc == urlsplit(LICHESS).netloc else "Chess.com"


def get(url: str, at_once: bool = False) -> dict:
    """The JSON at this address. With `at_once` somebody is waiting for it, so a 429 is told and not sat out."""
    return json.loads(_read(url, "application/json", at_once)[0])


def get_if_new(url: str, tag: str | None) -> tuple[dict | None, str | None]:
    """The same with the tag that the site gives this version of it. None when it is still the version of `tag`."""
    body, now = _read(url, "application/json", False, tag)
    return (None, tag) if body is None else (json.loads(body), now)


def get_lines(url: str, at_once: bool = False) -> list[dict]:
    """The same for an address that answers with one JSON object a line."""
    return [json.loads(line) for line in _read(url, "application/x-ndjson", at_once)[0].splitlines() if line.strip()]


def _read(url: str, accept: str, at_once: bool, tag: str | None = None) -> tuple[bytes | None, str | None]:
    """What is there and its tag. Nothing when it has not changed since that `tag`."""
    site = name_of(url)
    pauses: Sequence[float] = () if at_once else PAUSES
    with _turn(site, AT_ONCE if at_once else WAIT_FOR_TURN):
        if left := _quiet_left(site):
            if at_once:
                raise _slow_down(site)
            time.sleep(left)
        for pause in (*pauses, None):
            headers = {"User-Agent": user_agent(), "Accept": accept} | ({"If-None-Match": tag} if tag else {})
            request = urllib.request.Request(url, headers=headers)
            try:
                with urllib.request.urlopen(request, timeout=TIMEOUT) as answer:
                    return answer.read(), answer.headers.get("ETag")
            except urllib.error.HTTPError as err:
                if err.code == 304:
                    return None, tag
                if err.code in (404, 410):
                    raise NotThereError(f"{site} has nothing by that name.") from err
                if err.code != 429:
                    raise SiteError(f"{site} could not answer just now. Try again in a minute.") from err
                if pause is None:
                    _quiet_file(site).write_text(str(time.time() + PAUSES[0]), encoding="utf-8")
                    raise _slow_down(site) from err
                time.sleep(pause)
            except OSError as err:  # no network, no answer in time
                raise SiteError(f"{site} could not be reached. Try again in a minute.") from err
    raise AssertionError("the last round answers or raises")


def _quiet_file(site: str) -> Path:
    """Until when the site is left alone. Read and written by whoever has the turn."""
    return shared_dir() / "requests" / f"{site.lower()}.quiet"


def _quiet_left(site: str) -> float:
    try:
        left = float(_quiet_file(site).read_text(encoding="utf-8")) - time.time()
    except (OSError, ValueError):
        return 0.0
    return min(max(left, 0.0), PAUSES[0])  # also when the computer's clock was put back


@contextlib.contextmanager
def _turn(site: str, wait_seconds: float) -> Iterator[None]:
    try:
        with lock.request_to(site, wait_seconds):
            yield
    except lock.BusyError as err:
        raise _slow_down(site) from err


def _slow_down(site: str) -> SlowDownError:
    return SlowDownError(f"{site} is getting too many requests from here. Try again in a minute or two.")

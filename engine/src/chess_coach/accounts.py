"""Whether somebody has an account on Chess.com or Lichess, and what it shows to everyone."""

import re
from dataclasses import dataclass
from datetime import UTC, datetime

from chess_coach import endpoints, lichess
from chess_coach.config import CHESS_COM, LICHESS, TIME_CLASSES

NAMES = {CHESS_COM: "Chess.com", LICHESS: "Lichess"}
_ADDRESS = re.compile(r"^(?:https?://)?(?:www\.)?(?:chess\.com/member|lichess\.org/@)/([^/?#]+)", re.I)
_USERNAME = re.compile(r"[a-z0-9][a-z0-9_-]{1,29}")  # it becomes part of an address and of a folder's name


class AccountError(ValueError):
    """An account that cannot be used, in words for the player."""


class NoAccountError(AccountError):
    """The site has nobody by that name."""

    def __init__(self, site: str, name: str):
        super().__init__(f"There is no player called {name} on {NAMES[site]}. Check the spelling.")


@dataclass(frozen=True)
class Account:
    site: str
    username: str
    name: str | None
    title: str | None
    url: str
    joined_at: str
    last_online_at: str | None
    stats: dict  # the ratings as `stats.json` keeps them

    @property
    def ratings(self) -> dict[str, int | None]:
        return {
            kind: ((self.stats.get(f"chess_{kind}") or {}).get("last") or {}).get("rating") for kind in TIME_CLASSES
        }

    def level(self) -> str | None:
        """The level these ratings give, from the slowest kind of game they have one in."""
        from chess_coach import level

        rating = next((self.ratings[kind] for kind in TIME_CLASSES if self.ratings[kind]), None)
        return level.of_rating(level.on_one_scale(rating, self.site)) if rating else None


def username_from(text: str) -> str:
    """The bare username, in small letters, from what somebody typed or pasted."""
    text = text.strip()
    found = _ADDRESS.match(text)
    name = (found.group(1) if found else text.removeprefix("@")).lower()
    if not _USERNAME.fullmatch(name):
        raise AccountError("That cannot be a username. It has 2 to 30 letters, digits, - and _ only.")
    return name


def look_up(site: str, text: str) -> Account:
    """Ask the site. Raises AccountError, or what `endpoints` raises when the site does not answer."""
    name = username_from(text)
    try:
        return _on_lichess(name) if site == LICHESS else _on_chess_com(name)
    except endpoints.NotThereError as err:
        raise NoAccountError(site, name) from err


def _iso(seconds: float | None) -> str | None:
    return datetime.fromtimestamp(seconds, UTC).strftime("%Y-%m-%dT%H:%M:%SZ") if seconds else None


def _on_chess_com(name: str) -> Account:
    found = endpoints.get(endpoints.profile(name), at_once=True)
    if str(found.get("status", "")).startswith("closed"):
        raise AccountError(f"The account {name} on Chess.com is closed.")
    stats = endpoints.get(endpoints.stats(name), at_once=True)
    return Account(
        CHESS_COM, found["username"], found.get("name"), found.get("title"), found["url"], _iso(found["joined"]),
        _iso(found.get("last_online")), stats,
    )  # fmt: skip


def _on_lichess(name: str) -> Account:
    found = endpoints.get(endpoints.lichess_profile(name), at_once=True)
    if found.get("disabled"):
        raise AccountError(f"The account {name} on Lichess is closed.")
    return Account(
        LICHESS, found["id"], (found.get("profile") or {}).get("realName"), found.get("title"), found["url"],
        _iso(found["createdAt"] / 1000), _iso(found.get("seenAt", 0) / 1000), lichess.stats(found),
    )  # fmt: skip

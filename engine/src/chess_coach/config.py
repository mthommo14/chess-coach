"""Locations and shared constants.

Every file the backend reads or writes lives under one data directory: `engine/data/` by default,
overridable with the environment variable CHESS_COACH_DATA_DIR. Nothing else may assume a location.
"""

import contextlib
import json
import os
import re
from collections.abc import Iterator
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

if TYPE_CHECKING:
    from chess_coach.level import Level

ENGINE_ROOT = Path(__file__).resolve().parents[2]  # the engine/ folder: code, package.json, node_modules
CONTACT = "CHESS_COACH_CONTACT"
_CONTACT = re.compile(r"[!-~]+@[!-~]+|https?://[!-~]+")  # what a header can carry. The deploy script sends "none"

DEFAULT_TIME_ZONE = ZoneInfo("Australia/Perth")
CHESS_COM, LICHESS = "chess.com", "lichess"  # where a player's games come from
TIME_CLASSES = ("rapid", "blitz", "bullet", "daily")
STUDY = "study"  # the `rules` of a game that others played, pasted for a review: it counts for nothing of the player's


class PlayerNotSetError(RuntimeError):
    """Nobody is configured as the usual player."""


class NobodyChosenError(RuntimeError):
    """The hosted copy was about to read or write a player's data without anyone having said whose."""


@dataclass(frozen=True)
class Coaching:
    """What the coaching of one player goes by. All of it can be left out."""

    start: datetime | None = None  # when it began: the games of the 30 days before it are their benchmark
    focus: str | None = None  # what they agreed to work on
    time_zone: ZoneInfo = DEFAULT_TIME_ZONE  # the days and times they are shown
    time_class: str = TIME_CLASSES[0]  # the kind of game their numbers are about

    @classmethod
    def read(cls, given: dict) -> "Coaching":
        """From the settings `coaching_start`, `coaching_focus`, `time_zone` and `time_class`. Raises ValueError for a
        wrong one."""
        name = str(given.get("time_zone") or "").strip() or DEFAULT_TIME_ZONE.key
        try:
            zone = ZoneInfo(name)
        except (ZoneInfoNotFoundError, ValueError, OSError) as err:
            raise ValueError(f"{name} is no time zone. Write one such as {DEFAULT_TIME_ZONE.key}.") from err
        text = str(given.get("coaching_start") or "").strip()
        try:
            start = datetime.fromisoformat(text) if text else None
        except ValueError as err:
            raise ValueError("coaching_start must be a date and time such as 2026-11-01T11:45.") from err
        if start:
            start = (start if start.tzinfo else start.replace(tzinfo=zone)).astimezone(UTC)
        kind = str(given.get("time_class") or "").strip() or TIME_CLASSES[0]
        if kind not in TIME_CLASSES:
            raise ValueError(f"time_class must be one of {', '.join(TIME_CLASSES)}.")
        return cls(start, str(given.get("coaching_focus") or "").strip() or None, zone, kind)

    def settings(self) -> dict:
        """The same as `read` takes, for the published manifest."""
        return {
            "coaching_start": self.start.isoformat() if self.start else None,
            "coaching_focus": self.focus,
            "time_zone": self.time_zone.key,
            "time_class": self.time_class,
        }


@dataclass(frozen=True)
class Player:
    """Someone whose games are here besides the usual player's (see `players.py`)."""

    id: str
    username: str  # empty for someone who plays without an account
    name: str | None
    data: Path
    coaching: Coaching = Coaching()
    site: str | None = CHESS_COM  # None goes with an empty username
    added_here: bool = False  # in the app, and not in a settings file. On the hosted copy: with an account
    since: str | None = None  # the day their games are brought in from, YYYY-MM-DD in their time zone


WANTED_VARIABLE = "CHESS_COACH_PLAYER"  # the id of whom a command is about (`players.wanted`)
_UNDECIDED = object()
_playing: ContextVar[Player | object | None] = ContextVar("playing", default=_UNDECIDED)
_all_along: Player | None = None  # whom this whole process is about, when it is a command or a job for one player


def player() -> Player | None:
    """The player the work at hand is about, or None for the usual one.

    On this computer that is also who is meant when nobody was chosen. The hosted copy never guesses: there it is an
    error, so that a way in which forgets to choose cannot show one player's data to another."""
    who = _playing.get()
    if who is _UNDECIDED:
        if hosted():
            raise NobodyChosenError("Nothing said whose data this is about. `players.Choose` does, for each request.")
        return _all_along
    return who


def play_all_along(who: Player | None) -> None:
    """Have everything in this process be about this player, in every thread, unless `playing_as` says otherwise."""
    global _all_along
    _all_along = who


@contextlib.contextmanager
def playing_as(who: Player | None) -> Iterator[None]:
    """Do the block for this player. Threads and tasks started inside it carry the choice on."""
    before = _playing.set(who)
    try:
        yield
    finally:
        _playing.reset(before)


def player_file() -> Path:
    """Local, git-ignored settings of the player: `username`, `name` and what `Coaching.read` takes."""
    return ENGINE_ROOT.parent / ".local" / "player.json"


def app_file() -> Path:
    """What was set for the chosen player in the app, in their own data directory. For one who was added there it is
    all that is known of them; for one from a settings file it is what was changed since, and used instead."""
    return data_dir() / "player.json"


def set_in_app() -> dict:
    if hosted():
        return {}
    try:
        return json.loads(app_file().read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def _player_setting(variable: str, key: str) -> str:
    return os.environ.get(variable, "").strip() or str(_from_file().get(key) or "").strip()


def _from_file() -> dict:
    """What the file says, unless the environment names somebody else than it is about."""
    if not player_file().exists():
        return {}
    found = json.loads(player_file().read_text(encoding="utf-8-sig"))
    named = os.environ.get("CHESS_COACH_USERNAME", "").strip().lower()
    return {} if named and named != str(found.get("username") or named).strip().lower() else found


def username() -> str:
    """The player's username on `site()`, in lower case as the public APIs take it, or "" without an account."""
    if chosen := player():
        return chosen.username
    value = _player_setting("CHESS_COACH_USERNAME", "username").lower()
    if not value:
        raise PlayerNotSetError(
            "No Chess.com username is set. Set CHESS_COACH_USERNAME, or create .local/player.json at the top of the "
            'repository with {"username": "your_chess_com_username", "name": "what the coach calls you"}.'
        )
    return value


def player_name() -> str | None:
    """What the coach calls the player, or None to use no name."""
    changed = set_in_app()
    if "name" in changed:
        return changed["name"]
    if chosen := player():
        return chosen.name
    return _player_setting("CHESS_COACH_PLAYER_NAME", "name") or None


def site() -> str | None:
    """Where the player's games are fetched from: CHESS_COM, LICHESS, or None for a player without an account."""
    chosen = player()
    return chosen.site if chosen else CHESS_COM


def time_class() -> str:
    """The kind of game the player's numbers are about: what they play most, and rapid for the usual player."""
    return coaching().time_class


def level() -> "Level":
    """How well the player plays, from what they said or their rating. Everything that has to suit them asks this."""
    from chess_coach import level

    return level.current()


def coaching() -> Coaching:
    """What the player's coaching goes by. The hosted copy has the owner's from what was published."""
    found, changed = _coaching(), set_in_app()
    named = {key: changed[key] for key in ("time_zone", "time_class") if changed.get(key)}
    return Coaching.read(found.settings() | named) if named else found


def _coaching() -> Coaching:
    chosen = player()
    if hosted() and not (chosen and chosen.added_here):  # who came with an account has them in the database
        from chess_coach import published

        return published.coaching()
    if chosen:
        return chosen.coaching
    return Coaching.read({key: _player_setting(variable, key) for key, variable in COACHING_VARIABLES.items()})


COACHING_VARIABLES = {
    "coaching_start": "CHESS_COACH_COACHING_START",
    "coaching_focus": "CHESS_COACH_COACHING_FOCUS",
    "time_zone": "CHESS_COACH_TIME_ZONE",
    "time_class": "CHESS_COACH_TIME_CLASS",
}


def time_zone() -> ZoneInfo:
    return coaching().time_zone


def data_dir() -> Path:
    """The player's data directory: their games, their analysis and their saved work."""
    chosen = player()
    return chosen.data if chosen else shared_dir()


def shared_dir() -> Path:
    """The usual player's data directory, which also holds what is the same for everyone: the opening book, the
    Lichess library and DuckDB's extensions. Read from the environment on every call so tests can point it elsewhere."""
    env = os.environ.get("CHESS_COACH_DATA_DIR")
    return Path(env).expanduser().resolve() if env else ENGINE_ROOT / "data"


def offline() -> bool:
    """Whether to work only from the games already on disk (CHESS_COACH_OFFLINE=1), as the evals do."""
    return os.environ.get("CHESS_COACH_OFFLINE") == "1"


def hosted() -> bool:
    """Whether this is the copy on the internet (CHESS_COACH_HOSTED=1): it asks for a sign-in, reads published data
    and leaves fetching and analysing games to another computer."""
    return os.environ.get("CHESS_COACH_HOSTED") == "1"


def shared_state() -> bool:
    """Whether the app state is in Postgres (CHESS_COACH_STATE=postgres) and not in state.sqlite."""
    return os.environ.get("CHESS_COACH_STATE") == "postgres"


def user_agent() -> str:
    """What this program calls itself when it asks Chess.com, Lichess or anybody else for something, so that they know
    who it is and can write to whoever runs it before they shut it out."""
    about = []
    if not (hosted() or shared_state()):  # not the site, and not the worker that asks for it
        about.append("personal use")
    if hosted() and (host := os.environ.get("VERCEL_PROJECT_PRODUCTION_URL", "").strip()):  # Vercel sets it itself
        about.append(f"https://{host}")
    if _CONTACT.fullmatch(contact := os.environ.get(CONTACT, "").strip()):
        about.append(contact)
    return f"ChessBrain ({'; '.join(about)})" if about else "ChessBrain"


def raw_dir() -> Path:
    """What Chess.com sent about this player. Each username has a folder in `raw`, so a change of username never mixes
    two players' games. Files straight in `raw` are from before that, and stay in use for the player they are about."""
    top = data_dir() / "raw"
    try:
        about = json.loads((top / "profile.json").read_text(encoding="utf-8"))["username"].lower()
    except (OSError, ValueError, KeyError):
        about = None
    return top if about == username() else top / username()


def parquet_dir() -> Path:
    return data_dir() / "parquet"


def games_parquet() -> Path:
    return parquet_dir() / "games.parquet"


def moves_parquet() -> Path:
    return parquet_dir() / "moves.parquet"


def coach_db() -> Path:
    """Analytics database, rebuilt by the pipeline from the parquet files."""
    return data_dir() / "coach.duckdb"


def state_db() -> Path:
    """App state owned by the API (puzzle sets, attempts, chat sessions); never touched by a rebuild."""
    return data_dir() / "state.sqlite"


def lichess_dir() -> Path:
    return shared_dir() / "lichess"


def library_db() -> Path:
    """The imported Lichess puzzle library, kept apart so rebuilding coach.duckdb never repeats the import."""
    return lichess_dir() / "library.duckdb"

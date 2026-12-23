"""Locations and shared constants.

Every file the backend reads or writes lives under one data directory: `engine/data/` by default,
overridable with the environment variable CHESS_COACH_DATA_DIR. Nothing else may assume a location.
"""

import contextlib
import json
import os
from collections.abc import Iterator
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

ENGINE_ROOT = Path(__file__).resolve().parents[2]  # the engine/ folder: code, package.json, node_modules
USER_AGENT = "chess-coach (personal use)"

DEFAULT_TIME_ZONE = ZoneInfo("Australia/Perth")


class PlayerNotSetError(RuntimeError):
    """No Chess.com username is configured."""


class NobodyChosenError(RuntimeError):
    """The hosted copy was about to read or write a player's data without anyone having said whose."""


@dataclass(frozen=True)
class Coaching:
    """What the coaching of one player goes by. All of it can be left out."""

    start: datetime | None = None  # when it began: the games of the 30 days before it are their benchmark
    focus: str | None = None  # what they agreed to work on
    time_zone: ZoneInfo = DEFAULT_TIME_ZONE  # the days and times they are shown

    @classmethod
    def read(cls, given: dict) -> "Coaching":
        """From the settings `coaching_start`, `coaching_focus` and `time_zone`. Raises ValueError for a wrong one."""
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
        return cls(start, str(given.get("coaching_focus") or "").strip() or None, zone)

    def settings(self) -> dict:
        """The same as `read` takes, for the published manifest."""
        return {
            "coaching_start": self.start.isoformat() if self.start else None,
            "coaching_focus": self.focus,
            "time_zone": self.time_zone.key,
        }


@dataclass(frozen=True)
class Player:
    """Someone whose games are here besides the usual player's (see `players.py`)."""

    id: str
    username: str
    name: str | None
    data: Path
    coaching: Coaching = Coaching()


_UNDECIDED = object()
_playing: ContextVar[Player | object | None] = ContextVar("playing", default=_UNDECIDED)


def player() -> Player | None:
    """The player the work at hand is about, or None for the usual one.

    On this computer that is also who is meant when nobody was chosen. The hosted copy never guesses: there it is an
    error, so that a way in which forgets to choose cannot show one player's data to another."""
    who = _playing.get()
    if who is _UNDECIDED:
        if hosted():
            raise NobodyChosenError("Nothing said whose data this is about. `players.Choose` does, for each request.")
        return None
    return who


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
    """The player's Chess.com username, in lower case as the public API writes it in URLs."""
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
    if chosen := player():
        return chosen.name
    return _player_setting("CHESS_COACH_PLAYER_NAME", "name") or None


def coaching() -> Coaching:
    """What the player's coaching goes by. The hosted copy has it from what was published."""
    chosen = player()
    if hosted():
        from chess_coach import published

        return published.coaching()
    if chosen:
        return chosen.coaching
    return Coaching.read({key: _player_setting(variable, key) for key, variable in COACHING_VARIABLES.items()})


COACHING_VARIABLES = {
    "coaching_start": "CHESS_COACH_COACHING_START",
    "coaching_focus": "CHESS_COACH_COACHING_FOCUS",
    "time_zone": "CHESS_COACH_TIME_ZONE",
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
    and cannot fetch or analyse games."""
    return os.environ.get("CHESS_COACH_HOSTED") == "1"


def shared_state() -> bool:
    """Whether the app state is in Postgres (CHESS_COACH_STATE=postgres) and not in state.sqlite."""
    return os.environ.get("CHESS_COACH_STATE") == "postgres"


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

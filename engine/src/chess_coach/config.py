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
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ENGINE_ROOT = Path(__file__).resolve().parents[2]  # the engine/ folder: code, package.json, node_modules
PERTH = ZoneInfo("Australia/Perth")
USER_AGENT = "chess-coach (personal use)"

# Coaching benchmark: the rapid games that ended in the 30 days up to 2026-11-01 11:45 AWST.
BENCH_END = datetime(2026, 11, 1, 3, 45, tzinfo=UTC)
BENCH_START = BENCH_END - timedelta(days=30)
COACHING_FOCUS = (
    "A per-move check (what did their move change, what checks and captures do I have, is my destination square safe), "
    "reaching move 20 with 6:00 or more on the clock, and simplifying when winning."
)


class PlayerNotSetError(RuntimeError):
    """No Chess.com username is configured."""


@dataclass(frozen=True)
class Player:
    """Someone whose games are here besides the usual player's (see `players.py`)."""

    id: str
    username: str
    name: str | None
    data: Path


_playing: ContextVar[Player | None] = ContextVar("playing", default=None)


def player() -> Player | None:
    """The player the work at hand is about, or None for the usual one."""
    return _playing.get()


@contextlib.contextmanager
def playing_as(who: Player | None) -> Iterator[None]:
    """Do the block for this player. Threads and tasks started inside it carry the choice on."""
    before = _playing.set(who)
    try:
        yield
    finally:
        _playing.reset(before)


def player_file() -> Path:
    """Local, git-ignored player settings: {"username": "...", "name": "..."}."""
    return ENGINE_ROOT.parent / ".local" / "player.json"


def _player_setting(variable: str, key: str) -> str:
    value = os.environ.get(variable, "").strip()
    if not value and player_file().exists():
        value = str(json.loads(player_file().read_text(encoding="utf-8-sig")).get(key) or "").strip()
    return value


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

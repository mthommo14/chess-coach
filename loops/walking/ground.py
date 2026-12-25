"""The ground a walk or a proof stands on: a server of one checkout over the made-up player's data, with nothing on it
that costs money or uses the Claude plan, and as good as new before each walk.
"""

import contextlib
import json
import os
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.request
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

from loops import places, stand

PLAYWRIGHT = "playwright==1.57.0"
# AI games stay off, and Claude's login is not found where the server looks, so the coach says that it is away.
QUIET = {"CHESS_COACH_AI_GAMES": "0"}


@dataclass
class Ground:
    url: str
    data: Path
    read: int = 0

    def fresh(self) -> None:
        """What was saved goes, so that a walk begins like the first one."""
        with (
            contextlib.closing(sqlite3.connect(places.HOME / "world" / "state.sqlite")) as clean,
            contextlib.closing(sqlite3.connect(self.data / "state.sqlite", timeout=20)) as used,
        ):
            clean.backup(used)
        self.said()

    def said(self) -> str:
        """What the server wrote into its log since the last time somebody asked."""
        text = (self.data / "server.log").read_text(encoding="utf-8", errors="replace")
        new, self.read = text[self.read :], len(text)
        return new


def _warm(url: str) -> None:
    """The first answers of a server take seconds, and it says only after a while that the coach is not signed in. A
    walk should not depend on that."""
    until = time.monotonic() + 60
    for path in ("path", "games?limit=50", "brilliant", "encyclopedia", "health"):
        with contextlib.suppress(OSError, ValueError), urllib.request.urlopen(f"{url}/api/{path}", timeout=60) as got:
            told = json.load(got)
    while told.get("claude") in (None, "unknown", "checking") and time.monotonic() < until:
        time.sleep(1)
        with contextlib.suppress(OSError, ValueError), urllib.request.urlopen(f"{url}/api/health", timeout=60) as got:
            told = json.load(got)


def _free() -> int:
    """A port that nobody has, from ten that are kept for measures, or from `LOOPS_PORTS` on."""
    first = int(os.environ.get("LOOPS_PORTS", 8190))
    for port in range(first, first + 10):
        with contextlib.suppress(OSError), socket.socket() as it:
            it.bind(("127.0.0.1", port))
            return port
    raise RuntimeError(f"All ports from {first} to {first + 9} are taken.")


@contextlib.contextmanager
def standing_on(checkout: Path, port: int = 0, **env: str) -> Iterator[Ground]:
    """`port` 0 is any free one."""
    folder = places.HOME / "tmp"
    folder.mkdir(parents=True, exist_ok=True)
    data = stand.world(Path(tempfile.mkdtemp(prefix="walk-", dir=folder)))
    nobody = data / "no-login"
    nobody.mkdir(exist_ok=True)
    try:
        stand.built(checkout)  # before the lock, for it can take minutes
        with contextlib.ExitStack() as stack:
            with places.locked("ports", patience=200):  # so that two measures never choose the same one
                told = {"CLAUDE_CONFIG_DIR": str(nobody)} | QUIET | env
                url = stack.enter_context(stand.serving(checkout, port or _free(), data, **told))
            _warm(url)
            yield Ground(url, data)
    finally:
        shutil.rmtree(data, ignore_errors=True)


def command(module: str, *args: str) -> list[str]:
    """A module of the loops with Playwright beside the engine's packages. Nothing is installed into them."""
    uv = shutil.which("uv") or "uv"
    engine = str(places.BASE / "engine")
    return [uv, "run", "--no-sync", "--project", engine, "--with", PLAYWRIGHT, "python", "-m", module, *args]


def run(module: str, *args: str, heavy: bool = True, **how) -> subprocess.CompletedProcess:
    """Runs it at full speed, beside at most one other heavy thing."""
    before = places.heavy() if heavy else []
    env = places.environment(places.BASE)
    return subprocess.run([*before, *command(module, *args)], cwd=places.BASE, env=env, check=False, **how)


if __name__ == "__main__":  # python -m loops.walking.ground <module> [args ...]
    sys.exit(run(sys.argv[1], *sys.argv[2:]).returncode)

"""Serves a checkout for a measure or a round: its own build of the app, over a fresh copy of the made-up player's data,
with all that is written in it made by the engine of this checkout.

    python -m loops.stand <checkout> <port> [--data FOLDER]     serves until it is stopped

Never the data of a real player, never port 8000, and no key goes in, so no coach answers unless the measure brings one.
"""

import argparse
import contextlib
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from collections.abc import Iterator
from pathlib import Path

from loops import places

SERVE = "import sys, uvicorn; uvicorn.run('chess_coach.server:create_app', factory=True, host='127.0.0.1', port=int(sys.argv[1]), log_level='warning')"  # noqa: E501
WRITE = "from chess_coach import state; from evals import world; world.pipeline(); state.init()"
PLAYER = {"CHESS_COACH_USERNAME": "example_player", "CHESS_COACH_PLAYER_NAME": "Alex", "CHESS_COACH_MORE_PLAYERS": "[]"}
KEPT = 24 * 3600  # seconds after which data that nobody asked for goes: it can be made again


def built(folder: Path) -> Path:
    """The web app of this checkout, built once for each state of its source and kept for the next one who asks."""
    if places.git("status", "--porcelain", "--", "app", at=folder):
        key = "open-" + folder.name  # files that are not committed: built again each time
    else:
        key = places.git("rev-parse", "HEAD:app", at=folder)[:16]
    out = places.HOME / "builds" / key
    with places.locked(f"build-{key}"):
        if (out / "index.html").exists() and not key.startswith("open-"):
            return out
        shutil.rmtree(out, ignore_errors=True)
        log = places.HOME / "builds" / f"{key}.log"
        log.parent.mkdir(parents=True, exist_ok=True)
        with log.open("w", encoding="utf-8") as f:
            done = subprocess.run([*places.heavy(), "node", "dev/build-web.js", str(out)], cwd=folder / "app", stdout=f,
                                  stderr=subprocess.STDOUT, check=False)  # fmt: skip
        if done.returncode or not (out / "index.html").exists():
            raise RuntimeError(f"The web app of {folder} did not build. See {log}.")
    return out


def _games() -> Path:
    """The made-up player's games and what Stockfish found in them, the same for every checkout. `evals.world` made them
    once, with the pipeline that every player has."""
    template = places.HOME / "world"
    with places.locked("world"):
        if not (template / "coach.duckdb").exists():
            made = places.MAIN / ".scratch_evals" / "world"
            if not (made / "coach.duckdb").exists():
                raise RuntimeError(f"{made} is missing. Run `uv run python -m evals.run --first 1` once.")
            shutil.copytree(made, template, ignore=shutil.ignore_patterns("*.lock"))
    return template


def _state(folder: Path) -> str:
    """Another word for every other state of what writes the data: the engine of this checkout, the steps, the games."""
    source, said = folder / "engine" / "src", hashlib.sha256()
    for file in sorted(f for f in source.rglob("*") if f.is_file() and "__pycache__" not in f.parts):
        said.update(file.relative_to(source).as_posix().encode() + b"\0" + file.read_bytes() + b"\0")
    said.update((places.BASE / "engine" / "evals" / "world.py").read_bytes())
    said.update(str((_games() / "coach.duckdb").stat().st_mtime_ns).encode())
    return said.hexdigest()[:16]


def player(folder: Path) -> Path:
    """The made-up player as this checkout knows them. What the app says of a puzzle, a mistake or a game is worked out
    once and stored, so words of an older version would stand there after any mend. Kept for each state of the engine:
    a measure takes a copy (`world`) and never writes here."""
    top, key = places.HOME / "players", _state(folder)
    out = top / key
    with places.locked(f"player-{key}"):
        if not out.exists():
            _write_anew(folder, out)
        os.utime(out)
    for old in top.iterdir():
        with contextlib.suppress(OSError):
            if time.time() - old.stat().st_mtime > KEPT:
                shutil.rmtree(old) if old.is_dir() else old.unlink()
    return out


def _write_anew(folder: Path, out: Path) -> None:
    """Seconds, because what Stockfish said is kept with the games. It does not wait for a heavy slot: whoever has one
    may be waiting for this."""
    from chess_coach import fullspeed

    half = out.with_name(f"{out.name}.{os.getpid()}.half")
    shutil.rmtree(half, ignore_errors=True)
    shutil.copytree(_games(), half)
    paths = [folder / "engine" / "src", places.BASE / "engine", places.BASE]  # its engine, and the steps of `loops`
    env = places.environment(folder, PYTHONPATH=os.pathsep.join(map(str, paths)), CHESS_COACH_DATA_DIR=str(half),
                             **PLAYER)  # fmt: skip
    log = out.with_name(f"{out.name}.log")
    with log.open("w", encoding="utf-8") as f:
        step = subprocess.Popen([places.python(folder), "-c", WRITE], cwd=folder / "engine", env=env, stdout=f,
                                stderr=subprocess.STDOUT, creationflags=places.QUIET)  # fmt: skip
        fullspeed.ask(step.pid)
        failed = step.wait()
    if failed or not (half / "coach.duckdb").exists():
        shutil.rmtree(half, ignore_errors=True)
        said = log.read_text(encoding="utf-8", errors="replace")[-1500:]
        raise RuntimeError(f"The engine of {folder} could not write the made-up player's data. See {log}:\n{said}")
    for left in reversed(range(20)):
        try:
            half.replace(out)
            return
        except PermissionError:  # Windows may hold a file of it for a moment longer
            if not left:
                raise
            time.sleep(0.5)


def world(to: Path, folder: Path) -> Path:
    """A copy of the made-up player's data, written by this checkout, for one measure to use and change."""
    shutil.copytree(player(folder), to, dirs_exist_ok=True)
    return to


def _answers(url: str) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=2) as got:
            return got.status == 200
    except (urllib.error.URLError, OSError):
        return False


@contextlib.contextmanager
def serving(folder: Path, port: int, data: Path | None = None, code: str = SERVE, **env: str) -> Iterator[str]:
    """The address of a server of this checkout, and its end when the block ends. `code` is what its Python runs."""
    if port == 8000:
        raise ValueError("Port 8000 is the player's own.")
    url = f"http://127.0.0.1:{port}"
    if _answers(url):
        raise RuntimeError(f"Something is on port {port} already.")
    web = built(folder)
    own = Path(tempfile.mkdtemp(prefix="stand-", dir=_temp())) if data is None else data
    if data is None:
        world(own, folder)
    told = places.environment(folder, CHESS_COACH_DATA_DIR=str(own), CHESS_COACH_WEB_DIR=str(web), **PLAYER, **env)
    log = (own / "server.log").open("w", encoding="utf-8")
    server = subprocess.Popen([places.python(folder), "-c", code, str(port)], cwd=folder / "engine", env=told,
                              stdout=log, stderr=subprocess.STDOUT, creationflags=places.QUIET)  # fmt: skip
    try:
        from chess_coach import fullspeed

        fullspeed.ask(server.pid)  # it has no window, and Windows would leave it on the slow cores
        until = time.time() + 90
        while not _answers(url):
            if server.poll() is not None or time.time() > until:
                log.flush()
                raise RuntimeError(
                    "The server did not start:\n" + (own / "server.log").read_text(encoding="utf-8")[-1500:]
                )
            time.sleep(0.3)
        yield url
    finally:
        _stop(server)
        log.close()
        if data is None:
            shutil.rmtree(own, ignore_errors=True)


def _temp() -> Path:
    folder = places.HOME / "tmp"
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def _stop(server: subprocess.Popen) -> None:
    """The server and what it started, such as Stockfish: only this one, by its number."""
    if sys.platform == "win32":
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(server.pid)], capture_output=True, check=False,
                       creationflags=places.QUIET)  # fmt: skip
    else:
        server.terminate()
    with contextlib.suppress(subprocess.TimeoutExpired):
        server.wait(15)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("checkout", type=Path)
    ap.add_argument("port", type=int)
    ap.add_argument("--data", type=Path, help="a folder of data to use and change, in place of a fresh copy")
    args = ap.parse_args()
    with serving(args.checkout.resolve(), args.port, args.data) as url:
        print(f"Serving {args.checkout} at {url}", flush=True)
        with contextlib.suppress(KeyboardInterrupt):
            while True:
                time.sleep(3600)


if __name__ == "__main__":
    main()

"""Where everything of the loops is, and the few things that every part does with git and folders.

The code that judges always runs from `BASE`, the checkout of the branch `loops`. A round works in a checkout of its
own under `ROUNDS`. What is private or can be made again stays in `HOME`, which git ignores.
"""

import contextlib
import os
import shutil
import subprocess
import sys
import time
from collections.abc import Iterator
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
QUIET = 0x08000000 if os.name == "nt" else 0  # no window for a program that is started


def git(*args: str, at: Path = BASE, fails: bool = False) -> str | None:
    """What git says. With `fails`, None in place of an error when git says no."""
    got = subprocess.run(["git", *args], cwd=at, capture_output=True, encoding="utf-8", errors="replace", check=False,
                         creationflags=QUIET)  # fmt: skip
    if got.returncode:
        if fails:
            return None
        raise RuntimeError(f"git {' '.join(args)}: {got.stderr.strip()}")
    return got.stdout.strip()


MAIN = Path(git("rev-parse", "--path-format=absolute", "--git-common-dir")).parent  # the checkout everything is in
HOME = Path(os.environ.get("CHESSBRAIN_LOOPS_HOME") or MAIN / ".scratch_loops")
ROUNDS, STATE, PAUSE = HOME / "rounds", HOME / "state", HOME / "PAUSE"
LINKS = ("app/node_modules", "engine/node_modules", "engine/.venv")  # one copy of the packages for all checkouts


def write(path: Path, text: str) -> None:
    """The whole file or nothing, also when the program is stopped in the middle."""
    path.parent.mkdir(parents=True, exist_ok=True)
    half = path.with_name(f"{path.name}.{os.getpid()}.half")
    half.write_text(text, encoding="utf-8", newline="\n")
    half.replace(path)


@contextlib.contextmanager
def locked(what: str, patience: float = 900) -> Iterator[None]:
    """One at a time. A lock whose program is gone is taken over."""
    lock, until = STATE / f"{what}.lock", time.time() + patience
    lock.parent.mkdir(parents=True, exist_ok=True)
    while True:
        try:
            with lock.open("x") as f:
                f.write(str(os.getpid()))
            break
        except FileExistsError:
            with contextlib.suppress(OSError):
                if time.time() - lock.stat().st_mtime > patience:
                    lock.unlink()
                    continue
            if time.time() > until:
                raise TimeoutError(f"Somebody has held {lock} for too long.") from None
            time.sleep(1)
    try:
        yield
    finally:
        lock.unlink(missing_ok=True)


# ---------- checkouts ----------


def link(folder: Path) -> None:
    """The installed packages of the main checkout, by a link, so that a round starts in a second. No loop may add a
    package, and `unlink` takes the links out before anything is deleted."""
    for name in LINKS:
        here = folder / name
        if here.exists():
            continue
        if os.name == "nt":
            subprocess.run(["cmd", "/c", "mklink", "/J", str(here), str(MAIN / name)], capture_output=True, check=True)
        else:
            here.symlink_to(MAIN / name, target_is_directory=True)


def unlink(folder: Path) -> None:
    for name in LINKS:
        here = folder / name
        if here.is_symlink():
            here.unlink()
        elif here.exists() and here.is_junction():
            here.rmdir()  # only the link: what it points to stays
        if here.exists():
            raise RuntimeError(f"{here} is not a link. Nothing is deleted.")


def checkout(folder: Path, branch: str, commit: str) -> None:
    folder.parent.mkdir(parents=True, exist_ok=True)
    git("worktree", "add", "-q", "-b", branch, str(folder), commit)
    link(folder)


def remove(folder: Path, branch: str) -> None:
    """The checkout goes, and so does its branch: what it brought is on `loops`, or its patch is in `dropped`."""
    if folder.exists():
        unlink(folder)
        git("worktree", "remove", "--force", str(folder), fails=True)
        for _ in range(10):  # Windows may hold a file for a moment longer
            if not folder.exists():
                break
            shutil.rmtree(folder, ignore_errors=True)
            time.sleep(1)
        git("worktree", "prune")
    git("branch", "-D", branch, fails=True)


def commit(names: list[str], message: str) -> None:
    git("add", "--", *names)
    if git("diff", "--cached", "--name-only"):
        git("commit", "-q", "-m", message)


# ---------- programs ----------


def python(folder: Path) -> str:
    return str(folder / "engine" / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python"))


def environment(folder: Path, **more: str) -> dict[str, str]:
    """For a program that runs the code of this checkout: its engine is found before the installed one, nothing goes
    out to Chess.com, no key of this computer is handed on, and `uv` leaves the shared packages alone."""
    keys = ("OPENROUTER", "SUPABASE", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "RESEND")
    env = {k: v for k, v in os.environ.items() if not any(key in k.upper() for key in keys)}
    paths = [folder / "engine" / "src", folder / "engine", folder]
    return env | {"PYTHONPATH": os.pathsep.join(map(str, paths)), "PYTHONUTF8": "1", "CHESS_COACH_OFFLINE": "1",
                  "UV_NO_SYNC": "1"} | more  # fmt: skip


def heavy() -> list[str]:
    """What stands before a heavy command: at most two of them run at once on this computer, at full speed."""
    return [sys.executable, str(BASE / "loops" / "heavy.py")]


def private(folder: Path, since: str) -> list[str]:
    """Names, keys and positions from somebody's own games in what a round adds. The words to look for are private
    themselves, so the script that knows them is not in git; without it, nobody has looked, and that is a no."""
    script = HOME / "private.py"
    if not script.exists():
        return [f"{script} is missing, so nobody looked for private words."]
    got = subprocess.run([python(BASE), str(script), since, git("rev-parse", "HEAD", at=folder)], capture_output=True,
                         encoding="utf-8", errors="replace", check=False, creationflags=QUIET)  # fmt: skip
    if got.returncode == 0:
        return []
    return [f"Something private may be in it: {line}" for line in got.stdout.splitlines()[-8:]] or [got.stderr[-400:]]

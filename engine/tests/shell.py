"""Running the scripts in scripts/ from a test, with stand-ins for the programs they would start or send to."""

import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from chess_coach import config

SCRIPTS = config.ENGINE_ROOT.parent / "scripts"
# What a script reads as a setting: none of this computer's may reach a run in a test.
_SETTINGS = ("CHESS_COACH_", "SUPABASE_", "OPENROUTER_", "RESEND_", "ALLOWED_EMAIL", "VERCEL_", "EXPO_")


def bash() -> str:
    """The shell the scripts are written for. On Windows that is Git Bash: a plain `bash` there can be the one of WSL,
    which runs on another system and sees none of this."""
    if os.name != "nt":
        return shutil.which("bash") or pytest.skip("bash was not found, and the scripts need it.")
    git = shutil.which("git")
    for top in Path(git).parents[1:3] if git else ():
        if (top / "bin" / "bash.exe").is_file():
            return str(top / "bin" / "bash.exe")
    pytest.skip("Git Bash was not found, and the scripts need it on Windows.")


def stand_in(folder: Path, name: str, does: str) -> None:
    """A program of this name, which a script run by `run` finds before the real one."""
    folder.mkdir(parents=True, exist_ok=True)
    file = folder / name
    file.write_text(f"#!/usr/bin/env bash\n{does}\n", encoding="utf-8", newline="\n")
    file.chmod(0o755)


def stand_in_for_uv(folder: Path) -> None:
    """`uv run --frozen python` with this checkout's packages and code. The real one could install others into the
    environment that these tests run from, and that may be shared with a checkout that is in use."""
    stand_in(folder, "uv", f'shift 3\nexec "{Path(sys.executable).as_posix()}" "$@"')


def environment(**more: str) -> dict[str, str]:
    """This computer's environment without its settings, and with these."""
    return {name: value for name, value in os.environ.items() if not name.upper().startswith(_SETTINGS)} | more


def run(script: Path, *options: str, first: Path, **settings: str) -> subprocess.CompletedProcess:
    """Run a script with the programs in `first` found before all others."""
    found_first = 'PATH="$(cd "$1" && pwd):$PATH" exec bash "${@:2}"'
    return subprocess.run(
        [bash(), "-c", found_first, "run", first.as_posix(), script.as_posix(), *options],
        capture_output=True, encoding="utf-8", errors="replace", env=environment(**settings), timeout=300, check=False,
    )  # fmt: skip

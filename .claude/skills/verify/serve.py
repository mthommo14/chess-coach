"""Serve the app as it is in this checkout, over a copy of the player's data, on a port of its own.

    uv run --no-sync --project engine python .claude/skills/verify/serve.py [--port 8031] [--empty] [--web FOLDER]

The player's own app is on port 8000 over engine/data. This never touches either: what is pressed here changes the
copy in .scratch_verify/data, made again at each start. A player of .local/players.json whose data has a folder of its
own is copied there too. --empty starts with no data and nobody set up, as a new player's first visit, whoever this
computer's settings name.
The web app is built when its source is newer than the last build, and not for a change of its tests.
--web serves a build you have instead.
--no-sync leaves the packages alone, which another agent may be using. It serves until it is stopped.
"""

import argparse
import json
import os
import re
import shutil
import socket
import subprocess
import sys
from pathlib import Path

import uvicorn

from chess_coach import fullspeed

ROOT = Path(__file__).resolve().parents[3]
ENGINE, APP, OWN = ROOT / "engine", ROOT / "app", ROOT / ".scratch_verify"
TEST = re.compile(r"\.test\.tsx?$").search
# Not needed to look at the app: what fetching and analysing games leaves behind.
LEFT_OUT = shutil.ignore_patterns("coach_workdir", "job_logs", "raw", "*.lock", "lichess")


def copy_data(empty: bool) -> Path:
    """A copy of the player's data. The 1 GB puzzle library is hard links: nothing writes to it, and deleting a link
    leaves the original."""
    data, theirs = OWN / "data", ENGINE / "data"
    if data.exists():
        shutil.rmtree(data)
    if empty or not theirs.exists():
        data.mkdir(parents=True)
        return data
    try:
        shutil.copytree(theirs, data, ignore=LEFT_OUT)
    except (shutil.Error, PermissionError) as error:
        sys.exit(
            f"The player's app is using its data just now, so it cannot be copied. Try again, or use --empty.\n{error}"
        )
    for file in (theirs / "lichess").rglob("*"):
        if file.is_file():
            link = data / file.relative_to(theirs)
            link.parent.mkdir(parents=True, exist_ok=True)
            os.link(file, link)
    return data


def listed(data: Path) -> str:
    """The players of .local/players.json, as CHESS_COACH_MORE_PLAYERS takes them, each with their data in the copy.

    One whose `data` names a folder of their own has it copied to `players/<id>` in the copy, which is where a listed
    player's data is when no folder is named. Otherwise the server would read and write the real one."""
    text = os.environ.get("CHESS_COACH_MORE_PLAYERS", "").strip()
    file = ROOT / ".local" / "players.json"
    if not text and file.exists():
        text = file.read_text(encoding="utf-8-sig")
    players = json.loads(text or "[]")
    for one in players:
        theirs = one.pop("data", None)
        folder = (data / "players" / str(one.get("id"))).resolve()
        if theirs and (ROOT / theirs).is_dir() and folder.is_relative_to(data.resolve()):
            shutil.copytree(ROOT / theirs, folder, ignore=LEFT_OUT, dirs_exist_ok=True)
    return json.dumps(players)


def settle(empty: bool, web: Path) -> None:
    """Have the server read and write the copy alone, whatever this computer's settings say. With `empty` nobody is
    set up either, as on a new installation."""
    data = copy_data(empty)
    # Read when chess_coach is imported, so set first.
    os.environ |= {
        "CHESS_COACH_DATA_DIR": str(data),
        "CHESS_COACH_WEB_DIR": str(web),
        "CHESS_COACH_MORE_PLAYERS": "[]" if empty else listed(data),
    }
    if empty:
        from chess_coach import config

        for name in ("CHESS_COACH_USERNAME", "CHESS_COACH_PLAYER_NAME", *config.COACHING_VARIABLES.values()):
            os.environ.pop(name, None)
        config.player_file = lambda: data / "no-player.json"


def build() -> Path:
    """The web app built from this checkout's source, kept until the source changes."""
    built = OWN / "dist"
    page = built / "index.html"
    files = [APP / "package.json", *(f for d in ("src", "public", "assets", "dev") for f in (APP / d).rglob("*"))]
    sources = [f for f in files if f.is_file() and not TEST(f.name)]
    if not page.exists() or max(f.stat().st_mtime for f in sources) > page.stat().st_mtime:
        print("Building the web app. This takes a few minutes.", flush=True)
        npm = shutil.which("npm") or sys.exit("Node.js was not found.")
        done = subprocess.run([npm, "run", "build:web", "--", str(built)], cwd=APP, check=False)
        if done.returncode:
            sys.exit("The web build failed; its last lines are above.")
    return built


def main() -> None:
    fullspeed.ask()  # before the packages load
    parser = argparse.ArgumentParser(description="Serve this checkout over a copy of the data.")
    parser.add_argument("--port", type=int, default=8031)
    parser.add_argument("--empty", action="store_true", help="no data and nobody set up: a new player's first visit")
    parser.add_argument("--web", type=Path, help="serve this build instead of building")
    args = parser.parse_args()
    with socket.socket() as probe:
        if probe.connect_ex(("127.0.0.1", args.port)) == 0:
            sys.exit(f"Port {args.port} is taken. Give another with --port, never 8000.")
    settle(args.empty, args.web.resolve() if args.web else build())
    print(f"Serving at http://127.0.0.1:{args.port}", flush=True)
    uvicorn.run("chess_coach.server:create_app", factory=True, host="127.0.0.1", port=args.port, log_level="warning")


if __name__ == "__main__":
    main()

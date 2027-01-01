"""The scripts in scripts/ and the verify skill's server, run as their owner runs them.

Nothing here reaches port 8000, Vercel or this computer's settings: a script runs in a tree of its own, with stand-ins
found first for what it would start or send to.
"""

import importlib.util
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import duckdb
import pytest
import uvicorn

from chess_coach import config, mail, players, server, state
from tests import shell

ROOT = config.ENGINE_ROOT.parent

# ---------- starting ----------


@pytest.fixture
def backend(data_dir, monkeypatch):
    """The real server on a port of its own, on a new installation: nobody set up and no games. With a token it is
    the one that is started for the phone."""
    monkeypatch.delenv("CHESS_COACH_USERNAME")
    monkeypatch.setattr(config, "player_file", lambda: data_dir / "no-player.json")
    monkeypatch.setenv("CHESS_COACH_WEB_DIR", str(data_dir / "no-page"))
    running = []

    def start(token: str | None = None) -> int:
        monkeypatch.setenv("CHESS_COACH_TOKEN", token or "")
        app = server.create_app(probe=False)
        app.state.chat.status = "ready"
        listening = socket.socket()
        listening.bind(("127.0.0.1", 0))
        one = uvicorn.Server(uvicorn.Config(app, log_level="warning"))
        thread = threading.Thread(target=one.run, kwargs={"sockets": [listening]}, daemon=True)
        thread.start()
        running.append((one, thread))
        deadline = time.monotonic() + 120
        while not one.started:
            assert thread.is_alive() and time.monotonic() < deadline, "the server did not start"
            time.sleep(0.05)
        return listening.getsockname()[1]

    yield start
    for one, thread in running:
        one.should_exit = True
        thread.join(60)


@pytest.fixture
def installed(tmp_path):
    """The scripts in a tree of their own with the page built, so that a run leaves nothing in this one."""
    tree = tmp_path / "tree"
    shutil.copytree(shell.SCRIPTS, tree / "scripts")
    (tree / "engine" / "node_modules" / "stockfish").mkdir(parents=True)
    for folder in ("src", "public", "assets", "dev", "dist"):
        (tree / "app" / folder).mkdir(parents=True)
    (tree / "app" / "package.json").write_text("{}")
    page = tree / "app" / "dist" / "index.html"
    page.write_text("the page")
    later = time.time() + 60
    os.utime(page, (later, later))
    (tmp_path / "games").mkdir()
    return tree


def start_sh(tree: Path, port: int, running: bool) -> tuple[subprocess.CompletedProcess, Path]:
    """Run start.sh against the server on `port`. Returns what it said, and the file that says what it started."""
    first, started = tree.parent / "first", tree.parent / "started"
    # The real curl, asking the test's server. Nothing answers until the script has started one.
    shell.stand_in(first, "curl", '[ -f "$STARTED" ] || exit 7\nPATH="${PATH#*:}"\nexec curl "${@//:8000/:$TEST_PORT}"')
    waits = 'for _ in $(seq 150); do [ ! -f "$STARTED.stop" ] || exit 0; sleep 0.2; done'
    shell.stand_in(first, "uv", f'echo "$*" >"$STARTED"\n{waits}')
    if running:
        started.write_text("")
    try:
        done = shell.run(
            tree / "scripts" / "start.sh", first=first, TEST_PORT=str(port), STARTED=started.as_posix(),
            CHESS_COACH_DATA_DIR=(tree.parent / "games").as_posix(),
        )  # fmt: skip
    finally:
        started.with_name("started.stop").write_text("")
    return done, started


def test_start_sh_starts_before_there_are_games_or_a_player(installed, backend):
    """The first visit asks who is playing, so the server has to be up before anybody is."""
    done, started = start_sh(installed, backend(), running=False)
    assert done.returncode == 0, done.stderr
    assert "Chess Coach is running: http://localhost:8000" in done.stdout
    assert started.read_text().strip() == "run chess-coach serve"


@pytest.mark.parametrize(
    ("token", "code", "says"),
    [("secret", 1, "already running for the phone"), (None, 0, "already running: http://localhost:8000")],
)
def test_start_sh_tells_a_backend_for_the_phone_from_one_for_a_browser(installed, backend, token, code, says):
    """Also with nobody set up, when an address about a player answers that there is nobody before it asks for the
    token."""
    done, started = start_sh(installed, backend(token), running=True)
    assert (done.returncode, started.read_text()) == (code, ""), done.stderr
    assert says in done.stdout + done.stderr


# What start.ps1 asks the backend goes to the test's server.
ELSEWHERE = r"""
function Invoke-WebRequest { param([string]$Uri, [switch]$UseBasicParsing, [int]$TimeoutSec)
    $there = $Uri.Replace(':8000', ":$env:TEST_PORT")
    Microsoft.PowerShell.Utility\Invoke-WebRequest -Uri $there -UseBasicParsing -TimeoutSec $TimeoutSec }
function Invoke-RestMethod { param([string]$Uri, [int]$TimeoutSec)
    $there = $Uri.Replace(':8000', ":$env:TEST_PORT")
    Microsoft.PowerShell.Utility\Invoke-RestMethod -Uri $there -TimeoutSec $TimeoutSec }
"""


@pytest.mark.skipif(os.name != "nt", reason="start.ps1 is for Windows.")
@pytest.mark.parametrize(
    ("token", "code", "says"),
    [("secret", 1, "already running for the phone"), (None, 0, "Open in a browser on this PC:  http://localhost:8000")],
)
def test_start_ps1_goes_on_without_games_and_knows_whom_the_backend_is_for(installed, backend, token, code, says):
    command = f"{ELSEWHERE}\n& '{installed / 'scripts' / 'start.ps1'}' -Browser\nexit $LASTEXITCODE"
    done = subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
        capture_output=True, encoding="utf-8", errors="replace", timeout=300, check=False,
        env=shell.environment(TEST_PORT=str(backend(token)), CHESS_COACH_DATA_DIR=str(installed.parent / "games")),
    )  # fmt: skip
    assert done.returncode == code, done.stdout + done.stderr
    assert says in done.stdout


# Nothing answers until the script has started something, and whoever really has port 8000 here is left out of it. The
# process is started as ever, and what is on its command line, which everybody here can read, is written down.
NOT_YET = r"""
function Get-NetTCPConnection {}
function Test-Started { if (-not (Test-Path $env:STARTED)) { throw 'Nothing answers yet.' } }
function Invoke-CimMethod { param($ClassName, $MethodName, $Arguments)
    [IO.File]::WriteAllText("$env:STARTED.line", $Arguments.CommandLine)
    CimCmdlets\Invoke-CimMethod -ClassName $ClassName -MethodName $MethodName -Arguments $Arguments }
"""

# What the script starts in place of `uv run chess-coach serve`. It writes down what it was given.
BACKEND = """
import json, os, sys, time
from pathlib import Path
started = Path(__file__).with_name("started")
given = {name: value for name, value in os.environ.items() if name.startswith(("CHESS_COACH_", "OPENROUTER_"))}
started.with_name("given").write_text(json.dumps([sys.argv[1:], given]))
started.with_name("given").rename(started)
for _ in range(600):
    if started.with_name("started.stop").exists():
        break
    time.sleep(0.2)
"""


@pytest.mark.skipif(os.name != "nt", reason="start.ps1 is for Windows.")
def test_start_ps1_hands_over_the_settings_of_its_window(installed, backend):
    """The backend is started outside of the window, where nothing that was set there is known."""
    settings = {
        "CHESS_COACH_USERNAME": "example_player",
        "CHESS_COACH_PLAYER_NAME": 'Zo\u00eb "Z"; 100%',
        "CHESS_COACH_MORE_PLAYERS": '[{"id": "friend", "username": "example_friend"}]',
        "CHESS_COACH_AI_GAMES": "0",
        "CHESS_COACH_PROVIDER": "openrouter",
        "CHESS_COACH_DATA_DIR": str(installed.parent / "games"),
        "OPENROUTER_API_KEY": "a=secret",
    }
    first, started = installed.parent / "first", installed.parent / "first" / "started"
    first.mkdir()
    (first / "backend.py").write_text(BACKEND)
    (first / "uv.cmd").write_text(f'@"{sys.executable}" "%~dp0backend.py" %*\n')
    asks = ELSEWHERE.replace("$there = ", "Test-Started; $there = ")
    command = f"{NOT_YET}{asks}\n& '{installed / 'scripts' / 'start.ps1'}' -Browser\nexit $LASTEXITCODE"
    here = shell.environment(TEST_PORT=str(backend()), STARTED=str(started), CHESS_COACH_TOKEN="a phone's", **settings)
    try:
        done = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
            capture_output=True, encoding="utf-8", errors="replace", timeout=300, check=False,
            env=here | {"PATH": f"{first}{os.pathsep}{here['PATH']}"},
        )  # fmt: skip
    finally:
        (first / "started.stop").write_text("")
    assert done.returncode == 0, done.stdout + done.stderr
    asked, given = json.loads(started.read_text())
    assert asked == ["run", "chess-coach", "serve"]
    # By their names only: this computer can have a key of its own, which belongs in no report of a test.
    assert [name for name, value in settings.items() if given.get(name) != value] == []
    assert "CHESS_COACH_TOKEN" not in given, "the page in a browser has none"
    kept = [file for file in installed.rglob("*") if file.suffix in (".log", ".once", ".json")]
    said = [done.stdout, done.stderr, *(file.read_text(encoding="utf-8") for file in (Path(f"{started}.line"), *kept))]
    assert not any("a=secret" in one for one in said)


# ---------- the worker ----------

# What the script starts in place of `chess-coach worker`: it fails the first time, and then was told to stop.
WORKER = """
import json, os, sys
from pathlib import Path
told = Path("told.jsonl")
names = ("SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_DB_HOST", "SUPABASE_DB_PASSWORD", "OPENROUTER_API_KEY",
         "CHESS_COACH_WORKER_ALIVE_URL", "CHESS_COACH_DATA_DIR")
with told.open("a") as out:
    out.write(json.dumps([sys.argv[1:], *map(os.environ.get, names)]) + "\\n")
print("said by the worker")
sys.exit(len(told.read_text().splitlines()) == 1)
"""


@pytest.mark.skipif(os.name != "nt", reason="The scheduled task is for Windows.")
def test_the_worker_starts_again_after_an_error_and_gets_only_its_own_settings(installed):
    engine, folder = installed / "engine", installed.parent / "a folder"
    subprocess.run([sys.executable, "-m", "venv", "--without-pip", engine / ".venv"], check=True, timeout=300)
    (engine / "chess_coach").mkdir()
    (engine / "chess_coach" / "cli.py").write_text(WORKER)
    folder.mkdir()
    settings = installed.parent / "settings"
    settings.write_text(
        "SUPABASE_URL='https://project.supabase.example'\nSUPABASE_SECRET_KEY=\"a=secret\"\n"
        "SUPABASE_DB_HOST=from-the-file\nSUPABASE_DB_PASSWORD=\nOPENROUTER_API_KEY=not-for-the-worker\n"
        "CHESS_COACH_WORKER_ALIVE_URL=https://watcher.example/a\n"
    )
    script, log = installed / "scripts" / "lib" / "run-worker.ps1", folder / "worker.log"
    command = f"function Start-Sleep {{}}\n& '{script}' -DataDir '{folder}' -Settings '{settings}' -Log '{log}'"
    done = subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
        capture_output=True, encoding="utf-8", errors="replace", timeout=300, check=False,
        env=shell.environment(SUPABASE_DB_HOST="from-the-computer", SUPABASE_DB_PASSWORD="from-the-computer"),
    )  # fmt: skip
    assert done.returncode == 0, done.stdout + done.stderr
    once = [["worker"], "https://project.supabase.example", "a=secret", "from-the-file", "from-the-computer", None,
            "https://watcher.example/a", str(folder)]  # fmt: skip
    assert [json.loads(line) for line in (engine / "told.jsonl").read_text().splitlines()] == [once, once]
    said = log.read_text(encoding="utf-8")
    assert said.count("said by the worker") == 2 and "starts again in a minute" in said and "secret" not in said
    assert said.rstrip().endswith("stopped")


# ---------- deploying ----------

SITE = (
    "hosting/app.py", "hosting/trim.py", "hosting/pyproject.toml", "hosting/uv.lock", "hosting/vercel.json",
    "engine/src/chess_coach/server.py", "third_party/lichess-puzzler-tagger/tagger.py", "ai-games/one.json",
    "LICENSE", "NOTICE.md", "app/THIRD_PARTY_NOTICES.md", "app/public/fonts/commissioner-OFL.txt",
)  # fmt: skip
NOT_COMMITTED = (
    "engine/node_modules/stockfish/bin/stockfish-19-lite-single.js",
    "engine/node_modules/stockfish/bin/stockfish-19-lite-single.wasm",
    "engine/node_modules/stockfish/Copying.txt",
    "app/node_modules/expo/package.json",
)
SETTINGS = dict.fromkeys((
    "SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_DB_HOST", "SUPABASE_DB_PASSWORD", "OPENROUTER_API_KEY",
    "RESEND_API_KEY", "ALLOWED_EMAIL", "CHESS_COACH_USERNAME", "CHESS_COACH_PLAYER_NAME", "CHESS_COACH_VERCEL_SCOPE",
), "example")  # fmt: skip
SETTINGS |= {"CHESS_COACH_SIGN_UP": "owner", "CHESS_COACH_MAIL_FROM": mail.SENDER, mail.ANSWERS: "none"}
OPEN = {
    "CHESS_COACH_SIGN_UP": "open", "CHESS_COACH_MAIL_FROM": "Chess <code@chess.example>",
    mail.ANSWERS: "help@chess.example",
}  # fmt: skip


class Site:
    """A throw-away repository that holds what deploy.sh sends, with an origin beside it and a Vercel that only
    writes down what it is told."""

    def __init__(self, top: Path):
        self.tree, self.first, self.sent_to = top / "tree", top / "first", top / "sent"
        for name in (*SITE, *NOT_COMMITTED):
            (self.tree / name).parent.mkdir(parents=True, exist_ok=True)
            (self.tree / name).write_text(name)
        (self.tree / "scripts").mkdir()
        shutil.copy(shell.SCRIPTS / "deploy.sh", self.tree / "scripts")
        (self.tree / ".gitignore").write_text(".scratch_*/\n.env\n.local/\nnode_modules/\n")
        self.settings: dict[str, str] = {}
        self.write(**SETTINGS)
        self.git("init", "-q", "-b", "main")
        self.git("init", "-q", "--bare", str(top / "origin.git"))
        self.git("remote", "add", "origin", (top / "origin.git").as_posix())
        self.commit("the site")
        self.git("push", "-q", "origin", "main")
        says = '{ printf "%s" "$*"; [ "$1 $2" != "env add" ] || printf " <%s>" "$(cat)"; echo; } >>"$SENT"'
        builds = '[ "$1" != build ] || mkdir -p .vercel/output/functions/api.func .vercel/output/static'
        shell.stand_in(self.first, "vercel", f"{says}\n{builds}")
        page = """echo '<html lang="en"></html>' >"$out/index.html\""""
        folder = '[ "$1 $2 $3" = "run build:web --" ] || exit 1\nout="$4"'
        shell.stand_in(self.first, "npm", f'{folder}\nmkdir -p "$out"\n{page}')
        shell.stand_in(self.first, "python3", f'exec "{Path(sys.executable).as_posix()}" "$@"')
        # `uv run --frozen python`, with this checkout's packages and code
        shell.stand_in(self.first, "uv", f'shift 3\nexec "{Path(sys.executable).as_posix()}" "$@"')

    def write(self, **settings: str | None) -> None:
        """Put these in .env, or take out those that are None."""
        self.settings = {name: value for name, value in (self.settings | settings).items() if value is not None}
        (self.tree / ".env").write_text("".join(f'{name}="{value}"\n' for name, value in self.settings.items()))

    def git(self, *words: str) -> str:
        env = shell.environment(
            GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1", GIT_AUTHOR_NAME="Alex", GIT_COMMITTER_NAME="Alex",
            GIT_AUTHOR_EMAIL="alex@example.com", GIT_COMMITTER_EMAIL="alex@example.com",
        )  # fmt: skip
        done = subprocess.run(["git", "-c", "core.autocrlf=false", *words], cwd=self.tree, env=env,
                              capture_output=True, text=True, check=True)  # fmt: skip
        return done.stdout.strip()

    def commit(self, message: str) -> None:
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)

    def deploy(self, *options: str, **settings: str) -> subprocess.CompletedProcess:
        script = self.tree / "scripts" / "deploy.sh"
        return shell.run(script, *options, first=self.first, SENT=self.sent_to.as_posix(),
                         PYTHONPATH=str(ROOT / "engine" / "src"), **settings)  # fmt: skip

    def sent(self) -> list[str]:
        """What Vercel was told, a line for each time, with what a setting was given after it."""
        return self.sent_to.read_text().splitlines() if self.sent_to.exists() else []

    def setting(self, name: str) -> str | None:
        told = [line for line in self.sent() if line.startswith(f"env add {name} ")]
        return told[-1].partition(" <")[2].removesuffix(">") if told else None

    def deployed(self) -> list[str]:
        return [line for line in self.sent() if line.startswith("deploy ")]


@pytest.fixture
def site(tmp_path) -> Site:
    return Site(tmp_path)


def test_a_player_taken_off_the_list_is_taken_off_the_site(site, monkeypatch):
    """Vercel keeps a setting that is not sent again, and the site went on showing the player who was removed."""
    listed = [{"id": "friend", "username": "example_friend", "name": "Sam", "data": ".local/players/friend/data"}]
    (site.tree / ".local").mkdir()
    (site.tree / ".local" / "players.json").write_text(json.dumps(listed))
    done = site.deploy("--settings-only")
    assert done.returncode == 0, done.stderr
    assert json.loads(site.setting("CHESS_COACH_MORE_PLAYERS")) == [
        {"id": "friend", "username": "example_friend", "name": "Sam"}
    ]

    (site.tree / ".local" / "players.json").write_text("[]")
    done = site.deploy("--settings-only")
    assert done.returncode == 0, done.stderr
    monkeypatch.setenv("CHESS_COACH_MORE_PLAYERS", site.setting("CHESS_COACH_MORE_PLAYERS"))
    assert players.more() == [], "the site reads what was sent as nobody"
    assert site.deployed() == []


def test_the_list_is_sent_as_empty_when_there_never_was_one(site):
    done = site.deploy("--settings-only")
    assert done.returncode == 0, done.stderr
    assert site.setting("CHESS_COACH_MORE_PLAYERS") == "[]"


def test_the_key_in_the_file_is_sent_also_when_this_computer_has_another(site):
    """A key that is set for the whole computer went to the site in place of the one in .env."""
    done = site.deploy("--settings-only", OPENROUTER_API_KEY="of-the-computer", CHESS_COACH_SIGN_UP="open",
                       CHESS_COACH_VERCEL_SCOPE="another-team")  # fmt: skip
    assert done.returncode == 0, done.stderr
    assert (site.setting("OPENROUTER_API_KEY"), site.setting("CHESS_COACH_SIGN_UP")) == ("example", "owner")
    assert all("--scope example" in line for line in site.sent())


def test_a_key_that_only_this_computer_has_is_refused_until_it_is_asked_for(site):
    site.write(OPENROUTER_API_KEY=None, CHESS_COACH_JEV="")
    here = {"OPENROUTER_API_KEY": "of-the-computer", "CHESS_COACH_JEV": "1", "CHESS_COACH_VERCEL_PROJECT": "another"}
    done = site.deploy("--settings-only", **here)
    assert done.returncode != 0 and site.sent() == []
    assert all(f"{name} is set on this computer and not in .env" in done.stderr for name in here)

    asked = [word for name in here for word in ("--from-computer", name)]
    assert site.deploy("--settings-only", *asked[:2], **here).returncode != 0 and site.sent() == [], "one is not all"
    again = site.deploy("--settings-only", *asked, **here)
    assert again.returncode == 0, again.stderr
    assert (site.setting("OPENROUTER_API_KEY"), site.setting("CHESS_COACH_JEV")) == ("of-the-computer", "1")
    told = [line.strip() for line in again.stdout.splitlines()]
    assert "OPENROUTER_API_KEY, as it is set on this computer and not from .env" in told and "RESEND_API_KEY" in told
    said = done.stdout + done.stderr + again.stdout + again.stderr
    assert "of-the-computer" not in said, "a setting is named, and its value never shown"


def test_everything_that_is_missing_is_named_before_anything_is_sent(site):
    """Without the line about signing up, a release closed the site for everyone but its owner."""
    missing = ("SUPABASE_DB_HOST", "RESEND_API_KEY", "CHESS_COACH_PLAYER_NAME", *OPEN, "CHESS_COACH_VERCEL_SCOPE")
    site.write(**dict.fromkeys(missing))
    for options in (("--settings",), ("--settings-only",), ("--production", "--settings")):
        done = site.deploy(*options)
        assert done.returncode != 0 and site.sent() == []
        named = [line.split()[0] for line in done.stderr.splitlines() if line.startswith("  ")]
        assert sorted(named) == sorted(missing)
    assert not (site.tree / ".scratch_deploy").exists(), "it says so before it puts the site together"


def test_what_may_be_left_out_is_named_too(site):
    done = site.deploy("--settings-only")
    assert done.returncode == 0, done.stderr
    before, _, _ = done.stdout.partition("Putting the site together")
    for name, comes_of_it in {
        "CHESS_COACH_JEV": "turned off", "CHESS_COACH_MEANING": "turned off",
        "CHESS_COACH_DAILY_USD": "keeps what it has", "CHESS_COACH_BUCKET": "keeps what it has",
    }.items():  # fmt: skip
        assert [comes_of_it in line for line in before.splitlines() if line.startswith(f"{name} ")] == [True]
    assert (site.setting("CHESS_COACH_JEV"), site.setting("CHESS_COACH_MEANING")) == ("0", "0")
    assert "CHESS_COACH_VERCEL_REGION" not in done.stdout, "nothing is deployed, so it does not matter here"


def test_a_region_that_is_left_out_is_named_when_something_is_deployed(site):
    """Far from its database every request is slower, and nothing said why."""
    done = site.deploy()
    assert done.returncode == 0, done.stderr
    before, _, _ = done.stdout.partition("Putting the site together")
    assert "CHESS_COACH_VERCEL_REGION is not set" in before
    site.write(CHESS_COACH_VERCEL_REGION="syd1")
    done = site.deploy()
    assert done.returncode == 0, done.stderr
    assert "CHESS_COACH_VERCEL_REGION" not in done.stdout
    assert ["--regions syd1" in told for told in site.deployed()] == [False, True]


def test_a_line_that_the_owner_is_told_to_write_is_read_the_same_by_uv(site):
    """`uv` reads .env for every command of the hosted copy, and leaves out all that is below a line it cannot read."""
    uv = os.environ.get("UV") or shutil.which("uv") or pytest.skip("uv was not found.")
    site.write(CHESS_COACH_MAIL_FROM=None)
    [sender] = re.findall("CHESS_COACH_MAIL_FROM=.*", site.deploy("--settings-only").stderr)
    guide = (ROOT / "docs" / "operations.md").read_text(encoding="utf-8")
    folder, key = re.findall("^ *(CHESS_COACH_BACKUP_(?:DIR|KEY)=.*)", guide, re.MULTILINE)
    # The owner's own folder can end in a slash, and is written with those of the guide.
    folder = re.sub(r"([/\\])(\w+)'$", r"\1\2\1'", folder)
    # deploy.sh sends no folder, so a setting that it does send is written in the same way.
    bucket = folder.replace("CHESS_COACH_BACKUP_DIR", "CHESS_COACH_BUCKET")
    env = site.tree / ".env"
    env.write_text("\n".join([env.read_text(), sender, folder, key, bucket, ""]))

    windows = "D:/backups/chess/"
    meant = {"CHESS_COACH_MAIL_FROM": mail.SENDER, "CHESS_COACH_BACKUP_DIR": windows,
             "CHESS_COACH_BACKUP_KEY": "<the key>", "CHESS_COACH_BUCKET": windows}  # fmt: skip
    says = "import json, os, sys; print(json.dumps({name: os.environ.get(name) for name in sys.argv[1:]}))"
    read = subprocess.run(
        [uv, "run", "--no-project", "--offline", "--python", sys.executable, "--env-file", ".env",
         "python", "-c", says, *meant],
        cwd=site.tree, env=shell.environment(), capture_output=True, encoding="utf-8", timeout=300, check=False,
    )  # fmt: skip
    assert read.returncode == 0, read.stderr
    assert json.loads(read.stdout) == meant, read.stderr
    done = site.deploy("--settings-only")
    assert done.returncode == 0, done.stderr
    assert (site.setting("CHESS_COACH_MAIL_FROM"), site.setting("CHESS_COACH_BUCKET")) == (mail.SENDER, windows)


def test_a_file_with_the_line_ends_of_windows_is_read_the_same(site):
    """Each setting was sent with a character at its end that nobody sees."""
    env = site.tree / ".env"
    env.write_bytes(env.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))
    done = site.deploy("--settings-only")
    assert done.returncode == 0, done.stderr
    assert site.setting("SUPABASE_URL") == "example" and b"\r" not in site.sent_to.read_bytes().replace(b"\r\n", b"")


def test_the_live_site_is_only_replaced_from_a_commit_that_others_can_read(site):
    """Its notice links to the commit it was made from, as the licence asks."""
    (site.tree / "LICENSE").write_text("changed and not committed")
    done = site.deploy("--production")
    assert done.returncode == 1 and "not committed" in done.stderr, done.stdout + done.stderr
    assert site.sent() == []

    site.commit("a change that stays here")
    done = site.deploy("--production")
    assert done.returncode == 1 and "not on origin" in done.stderr, done.stdout + done.stderr
    assert site.sent() == []

    site.git("push", "-q", "origin", "main")
    done = site.deploy("--production")
    assert done.returncode == 0, done.stderr
    [told] = site.deployed()
    assert "--environment production" in told
    origin = site.git("remote", "get-url", "origin").removesuffix(".git")
    says = (site.tree / ".scratch_deploy" / "NOTICE.md").read_text().splitlines()[0]
    assert says == f"The source code of this copy: {origin}/tree/{site.git('rev-parse', 'HEAD')}"


@pytest.mark.parametrize("options", [(), ("--production", "--dry-run")])
def test_a_preview_and_a_trial_only_warn(site, options):
    (site.tree / "LICENSE").write_text("changed and not committed")
    done = site.deploy(*options)
    assert done.returncode == 0, done.stderr
    assert "not committed" in done.stderr
    assert bool(site.deployed()) is ("--dry-run" not in options)


def test_only_what_is_named_is_laid_out_and_nothing_is_sent(site):
    (site.tree / "engine" / "src" / "chess_coach" / "__pycache__").mkdir()
    (site.tree / "engine" / "src" / "chess_coach" / "__pycache__" / "server.pyc").write_text("compiled")
    staged = site.tree.parent / "staged"
    done = site.deploy("--stage", staged.as_posix())
    assert done.returncode == 0, done.stderr
    assert site.sent() == []
    found = {file.relative_to(staged).as_posix() for file in staged.rglob("*") if file.is_file()}
    assert found == {
        "app.py", "trim.py", "pyproject.toml", "uv.lock", "vercel.json", ".vercelignore",
        "engine/src/chess_coach/server.py", "third_party/lichess-puzzler-tagger/tagger.py", "ai-games/one.json",
        "stockfish/stockfish-19-lite-single.js", "stockfish/stockfish-19-lite-single.wasm", "stockfish/Copying.txt",
        "LICENSE", "NOTICE.md", "THIRD_PARTY_NOTICES.md", "commissioner-OFL.txt", "empty.duckdb",
    }  # fmt: skip
    assert (staged / "app.py").read_text() == "hosting/app.py"
    with duckdb.connect(str(staged / "empty.duckdb"), read_only=True) as con:
        assert con.execute("SELECT count(*) FROM games").fetchone() == (0,)
        assert con.execute("SELECT count(*) FROM puzzles").fetchone() == (0,)


def test_who_may_sign_up_and_who_the_email_is_from_are_sent_as_the_file_says(site):
    assert site.deploy("--settings-only").returncode == 0
    sent = [site.setting(name) for name in OPEN]
    assert sent == ["owner", mail.SENDER, "none"]
    site.write(**OPEN)
    assert site.deploy("--settings-only").returncode == 0
    assert {name: site.setting(name) for name in OPEN} == OPEN
    site.write(CHESS_COACH_SIGN_UP="everyone")
    done = site.deploy("--settings-only")
    assert done.returncode != 0 and "owner or open" in done.stderr


def test_the_limit_for_the_day_and_the_bucket_are_sent_when_they_are_set(site):
    """A limit that was only in .env did not hold for the site, and nothing said so."""
    assert site.deploy("--settings-only").returncode == 0
    assert site.setting("CHESS_COACH_DAILY_USD") is site.setting("CHESS_COACH_BUCKET") is None
    site.write(CHESS_COACH_DAILY_USD="0.50", CHESS_COACH_BUCKET="another")
    done = site.deploy("--settings-only")
    assert done.returncode == 0, done.stderr
    assert (site.setting("CHESS_COACH_DAILY_USD"), site.setting("CHESS_COACH_BUCKET")) == ("0.50", "another")
    assert "CHESS_COACH_DAILY_USD" in done.stdout and "0.50" not in done.stdout
    site.write(CHESS_COACH_DAILY_USD="2 dollars")
    done = site.deploy("--settings-only")
    assert done.returncode != 0 and "a number of dollars" in done.stderr
    assert site.setting("CHESS_COACH_DAILY_USD") == "0.50"


@pytest.mark.parametrize(
    ("unfit", "says"),
    [({"CHESS_COACH_MAIL_FROM": mail.SENDER}, "reaches only"), ({mail.ANSWERS: "none"}, "privacy page")],
)
def test_a_site_is_not_opened_whose_codes_reach_nobody_or_whose_owner_cannot_be_written_to(site, unfit, says):
    """Whoever asked for a code would wait for an email that never comes."""
    site.write(**OPEN | unfit)
    done = site.deploy("--settings-only")
    assert done.returncode != 0 and says in done.stderr
    assert site.sent() == [], "and nothing was sent"


# ---------- the verify skill's server ----------


@pytest.fixture
def verify(tmp_path, monkeypatch):
    """The skill's serve.py, in a checkout of its own that has data and settings to keep away from."""
    spec = importlib.util.spec_from_file_location("verify_serve", ROOT / ".claude" / "skills" / "verify" / "serve.py")
    serve = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(serve)
    root = tmp_path / "checkout"
    monkeypatch.setattr(serve, "ROOT", root)
    monkeypatch.setattr(serve, "ENGINE", root / "engine")
    monkeypatch.setattr(serve, "OWN", root / ".scratch_verify")
    (root / "engine" / "data").mkdir(parents=True)
    (root / "engine" / "data" / "player.json").write_text('{"name": "Alex"}')
    monkeypatch.setattr(os, "environ", dict(os.environ))  # whatever it sets ends with the test
    monkeypatch.setattr(config, "player_file", config.player_file)  # and whatever it replaces
    return serve


def test_the_verify_server_keeps_a_listed_player_in_its_copy(verify):
    """One whose data has a folder of its own, outside engine/data: pressing things as them changed the real one."""
    theirs = verify.ROOT / ".local" / "players" / "friend" / "data"
    theirs.mkdir(parents=True)
    (theirs / "player.json").write_text('{"name": "Sam"}')
    listed = [{"id": "friend", "username": "example_friend", "name": "Sam", "data": str(theirs)}]
    os.environ["CHESS_COACH_MORE_PLAYERS"] = json.dumps(listed)

    verify.settle(empty=False, web=verify.ROOT / "web")

    copy = verify.OWN / "data"
    [friend] = players.more()
    assert friend.data.is_relative_to(copy) and config.shared_dir() == copy.resolve()
    with config.playing_as(friend):
        assert config.player_name() == "Sam"
        state.init()
        state.record_attempt("a-puzzle", "failed", False, 1, 0, 1000, None)
    assert (friend.data / "state.sqlite").exists()
    assert [file.name for file in theirs.iterdir()] == ["player.json"]


def test_the_empty_verify_server_has_nobody(verify, tmp_path):
    """Also on a computer whose settings name a player: a first visit is shown only when nobody is here."""
    named = tmp_path / "player.json"
    named.write_text('{"username": "example_player", "name": "Alex"}')
    config.player_file = lambda: named
    os.environ["CHESS_COACH_MORE_PLAYERS"] = '[{"id": "friend", "username": "example_friend"}]'
    assert players.usual_is_here() and players.more()

    verify.settle(empty=True, web=verify.ROOT / "web")

    assert not players.usual_is_here() and players.everyone() == []
    assert list((verify.OWN / "data").iterdir()) == []

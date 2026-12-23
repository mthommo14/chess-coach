"""Long work in the background: fetching and analysing games, with a status anyone can read.

A job is a row in state.sqlite and a separate process (`chess-coach job <id>`), so a tool call returns at once and the
work carries on when the app, the chat or the MCP client goes away. One player's jobs run one at a time under their
pipeline lock. Those of different players run side by side, so that nobody waits for somebody else's hundred games.

No job asks Claude for anything: cluster titles written by a model stay a separate, explicit step (`label`).
"""

import contextlib
import os
import signal
import subprocess
import sys
import urllib.error
from datetime import UTC, datetime, timedelta

from chess_coach import accounts, config, endpoints, state
from chess_coach.config import ENGINE_ROOT, data_dir, hosted
from chess_coach.lazy import pl

MAX_DAYS = 365
REFRESH_DAYS = 7  # how far back a refresh looks unless told otherwise
TIME_CLASSES = (*config.TIME_CLASSES, "all")
STALE = timedelta(minutes=2)  # a queued job whose process never reported in
WAIT_FOR_LOCK = 6 * 3600.0


class JobError(ValueError):
    """A job that cannot be started, in words the player or the coach can read."""


class NoJobsHereError(JobError):
    """The hosted copy has no computer of its own to do long work on."""


class UnknownJobError(JobError):
    """No job has that id."""


# ---------- starting and reading ----------


def start(kind: str, args: dict) -> dict:
    """Queue a job and start its process, or return the same job when it is already waiting or running."""
    if hosted():
        raise NoJobsHereError(
            "New games are fetched and analysed on your own computer, not on this site. "
            "They appear here after they are published from there."
        )
    if kind in ("refresh", "first") and not config.username():
        raise JobError("There is no account to fetch games from. Add one, or paste a game.")
    if kind == "first":
        args = {}
    elif kind == "refresh":
        days = int(args.get("days") or REFRESH_DAYS)
        if not 1 <= days <= MAX_DAYS:
            raise JobError(f"Choose 1 to {MAX_DAYS} days.")
        time_class = args.get("time_class") or config.time_class()
        if time_class not in TIME_CLASSES:
            raise JobError(f"Choose one of {', '.join(TIME_CLASSES)}.")
        args = {"days": days, "time_class": time_class}
    elif kind == "game":
        args = {"game_id": str(args["game_id"])}
    else:
        raise JobError(f"There is no job called {kind}.")
    for job in active():
        if job["kind"] == kind and job["args"] == args:
            return job
    job, added = state.add_job(kind, args)
    if added:
        _spawn(job["id"])
    return job


def _spawn(job_id: str) -> None:
    logs = data_dir() / "job_logs"
    logs.mkdir(parents=True, exist_ok=True)
    if sys.platform == "win32":  # below normal, with all it starts: the player may be using the machine
        detach = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.BELOW_NORMAL_PRIORITY_CLASS}
    else:  # `run` does the same there
        detach = {"start_new_session": True}
    with (logs / f"{job_id}.log").open("wb") as log:
        # stdin and stdout are never inherited: under the MCP server they carry the protocol.
        proc = subprocess.Popen(
            [sys.executable, "-m", "chess_coach.cli", "job", job_id],
            cwd=ENGINE_ROOT, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
            env=_environment(), **detach,
        )  # fmt: skip
    state.update_job(job_id, pid=proc.pid)


def _environment() -> dict[str, str]:
    """The job's own process knows no request, so it is told whose games it is about."""
    chosen = config.player()
    return os.environ | {config.WANTED_VARIABLE: chosen.id if chosen else ""}


def _alive(pid: int | None, job_id: str) -> bool:
    if pid is None:
        return False
    if sys.platform == "win32":
        return job_id in _command_line(pid)
    try:
        done, _ = os.waitpid(pid, os.WNOHANG)  # reap it when it is our own child, or it looks alive for ever
        if done == pid:
            return False
    except ChildProcessError:
        pass
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return False  # another user's process: the number has been given out again
    # So can our own user's: the job's id is on its command line.
    found = subprocess.run(["ps", "-ww", "-o", "args=", "-p", str(pid)], capture_output=True, text=True, check=False)
    return found.returncode != 0 or job_id in found.stdout


def _command_line(pid: int) -> str:
    """What this process was started with on Windows, or nothing when there is none or it cannot be asked."""
    import ctypes
    from ctypes import wintypes

    kernel, ntdll = ctypes.WinDLL("kernel32"), ctypes.WinDLL("ntdll")
    kernel.OpenProcess.restype = wintypes.HANDLE
    handle = wintypes.HANDLE(kernel.OpenProcess(0x1000, False, pid))  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return ""
    try:
        found = ctypes.create_string_buffer(70_000)  # a UNICODE_STRING and then its text, of 64 KB at most
        size = wintypes.ULONG()
        # 60 is ProcessCommandLineInformation. The text has two bytes a letter, behind a header of two pointers.
        if ntdll.NtQueryInformationProcess(handle, 60, found, len(found), ctypes.byref(size)) != 0:
            return ""
        return found.raw[2 * ctypes.sizeof(ctypes.c_void_p) : size.value].decode("utf-16-le", "replace")
    finally:
        kernel.CloseHandle(handle)


def _checked(job: dict) -> dict:
    """The job, marked failed when its process is gone (a restart, or it was killed)."""
    if job["status"] not in ("queued", "running"):
        return job
    if job["pid"] is None:
        updated = datetime.strptime(job["updated_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)
        gone = datetime.now(UTC) - updated > STALE
    else:
        gone = not _alive(job["pid"], job["id"])
    if not gone:
        return job
    latest = state.get_job(job["id"])  # it may have finished between the two looks
    assert latest is not None
    if latest["status"] in ("queued", "running"):
        state.update_job(job["id"], status="failed", error="The job stopped before it finished. Start it again.")
        latest = state.get_job(job["id"])
        assert latest is not None
    return latest


def get(job_id: str) -> dict:
    job = state.get_job(job_id)
    if job is None:
        raise UnknownJobError(f"There is no job {job_id}.")
    return _checked(job)


def active() -> list[dict]:
    return [j for j in map(_checked, state.list_jobs(active_only=True)) if j["status"] in ("queued", "running")]


def shown(job: dict) -> dict:
    """A job as the API tells it: without its result, which can be a whole review."""
    keys = ("id", "kind", "status", "step", "done", "total", "error", "created_at", "updated_at")
    return {k: job[k] for k in keys} | {
        "game_id": job["args"].get("game_id"), "ready": (job["result"] or {}).get("ready"),
    }  # fmt: skip


def stop_all() -> None:
    """End the chosen player's jobs with every process they started. What was finished is kept."""
    for job in active():
        if job["pid"] is not None and _alive(job["pid"], job["id"]):  # and is not another process by now
            _end(job["pid"])
        state.update_job(job["id"], status="failed", error="It was stopped.")


def _end(pid: int) -> None:
    if sys.platform == "win32":
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(pid)], capture_output=True, check=False)
        return
    with contextlib.suppress(ProcessLookupError):  # it finished in the meantime
        os.killpg(pid, signal.SIGTERM)  # a job leads a group of its own


# ---------- the process ----------


def run(job_id: str) -> None:
    """The body of a job's process."""
    from chess_coach import lock

    job = state.get_job(job_id)
    if job is None:
        raise SystemExit(f"There is no job {job_id}.")
    if hasattr(os, "nice"):
        os.nice(10)  # the player may be using the machine
    try:
        state.update_job(job_id, pid=os.getpid(), step="Waiting for another refresh to finish")
        with lock.pipeline(wait_seconds=WAIT_FOR_LOCK):
            state.update_job(job_id, status="running", step=_fetching())
            if job["kind"] == "first":
                from chess_coach import newcomer

                result = newcomer.run(job_id)
            else:
                result = _refresh(job_id, job["args"]) if job["kind"] == "refresh" else _game(job_id, job["args"])
        state.update_job(job_id, result=result, status="done", step=result.get("note") or "Finished")
    except BaseException as err:
        state.update_job(job_id, status="failed", error=_plain(err))
        raise


def _fetching() -> str:
    site = config.site()
    return f"Fetching your games from {accounts.NAMES[site]}" if site else "Reading your games"


def _plain(err: BaseException) -> str:
    from chess_coach.review import UnknownGameError
    from chess_coach.stockfish import EngineFailedError

    if isinstance(err, UnknownGameError | JobError | EngineFailedError | endpoints.SiteError):
        return str(err)
    if isinstance(err, urllib.error.URLError | ConnectionError | TimeoutError):
        return "Chess.com could not be reached. Try again in a minute."
    if isinstance(err, OSError):
        return "A file could not be read or written on this computer. The details are in the job log."
    return f"It stopped with an error ({type(err).__name__}). The details are in the job log."


def _after_analysis(job_id: str) -> None:
    """Labels first, so a review can be read while the puzzles are still being checked."""
    name_mistakes(job_id)
    check_puzzles(job_id)


def show_games() -> None:
    """Have the games and their openings on the screens."""
    from chess_coach import db, openings

    try:
        openings.refresh()
    except OSError as err:  # the opening book could not be downloaded: everything else still works without it
        print(f"The opening book is missing for now: {err}")
        db.build()


def name_mistakes(job_id: str) -> None:
    from chess_coach import classify, cluster, events

    state.update_job(job_id, step="Working out what went wrong", done=0, total=0)
    show_games()
    events.run()
    classify.run()
    cluster.run()


def check_puzzles(job_id: str, workers: int | None = None) -> None:
    from chess_coach import puzzles

    step = "Checking new puzzles from your games"
    state.update_job(job_id, step=step)
    puzzles.run(workers=workers, on_progress=progress(job_id, step))


def progress(job_id: str, step: str):
    def report(done: int, total: int) -> None:
        state.update_job(job_id, step=step, done=done, total=total)

    return report


def _refresh(job_id: str, args: dict) -> dict:
    from chess_coach import analyse, collect

    days, time_class = args["days"], args.get("time_class") or config.time_class()
    collect.run()
    step = "Analysing your new games" if time_class == "all" else f"Analysing your new {time_class} games"
    state.update_job(job_id, step=step)
    new = analyse.run(days=days, time_class=time_class, on_progress=progress(job_id, step))
    _after_analysis(job_id)
    none = analyse.none_played(days, time_class=time_class)
    return {"new_games": new} | ({"note": none} if none else {})


def _find(game_id: str) -> dict:
    """The game, which is fetched only when it is not here yet."""
    from chess_coach import analyse, collect
    from chess_coach.review import UnknownGameError

    config.parquet_dir().mkdir(parents=True, exist_ok=True)
    found = analyse.build_games().filter(pl.col("game_id") == game_id).to_dicts()
    if not found and config.username():
        collect.run()
        found = analyse.build_games().filter(pl.col("game_id") == game_id).to_dicts()
    if not found:
        raise UnknownGameError(
            f"Game {game_id} is not among your games. A new game can take a few minutes to appear, and somebody "
            "else's can be pasted as a PGN."
        )
    if found[0]["rules"] not in ("chess", analyse.STUDY):
        raise UnknownGameError("Only standard chess can be reviewed, and that game is a variant.")
    return found[0]


def _game(job_id: str, args: dict) -> dict:
    """A quick review within a minute or so, stored on the job, then the full analysis."""
    from chess_coach import analyse, quick, review, stockfish

    game_id = args["game_id"]
    game = _find(game_id)
    state.update_job(job_id, step="Taking a first quick look")
    engine = stockfish.Engine()
    try:
        first = review.quick_review(game, quick.analyse_game(engine, game))
    finally:
        engine.quit()
    state.update_job(job_id, result={"game_id": game_id, "quick_review": first}, step="Analysing it in full")
    new = analyse.run(game_ids=[game_id], workers=1, on_move=progress(job_id, "Analysing it in full"))
    _after_analysis(job_id)
    return {"game_id": game_id, "new_games": new}

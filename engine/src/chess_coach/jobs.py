"""Long work in the background: fetching and analysing games, with a status anyone can read.

A job is a row in state.sqlite and a separate process (`chess-coach job <id>`), so a tool call returns at once and the
work carries on when the app, the chat or the MCP client goes away. Jobs run one at a time under the pipeline lock.

No job asks Claude for anything: cluster titles written by a model stay a separate, explicit step (`label`).
"""

import os
import subprocess
import sys
import urllib.error
from datetime import UTC, datetime, timedelta

from chess_coach import config, state
from chess_coach.config import ENGINE_ROOT, data_dir, games_parquet, hosted
from chess_coach.lazy import pl

MAX_DAYS = 365
REFRESH_DAYS = 7  # how far back a refresh looks unless told otherwise
TIME_CLASSES = ("rapid", "blitz", "bullet", "daily", "all")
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
    if kind == "refresh":
        days = int(args.get("days") or REFRESH_DAYS)
        if not 1 <= days <= MAX_DAYS:
            raise JobError(f"Choose 1 to {MAX_DAYS} days.")
        time_class = args.get("time_class") or "rapid"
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
    detach = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if os.name == "nt" else {"start_new_session": True}
    with (logs / f"{job_id}.log").open("wb") as log:
        # stdin and stdout are never inherited: under the MCP server they carry the protocol.
        proc = subprocess.Popen(
            [sys.executable, "-m", "chess_coach.cli", "job", job_id],
            cwd=ENGINE_ROOT, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
            env=_environment(), **detach,
        )  # fmt: skip
    state.update_job(job_id, pid=proc.pid)


def _environment() -> dict[str, str]:
    """The job's own process knows no request, so it is told in the settings whose games it is about."""
    chosen = config.player()
    if chosen is None:
        return dict(os.environ)
    return os.environ | {
        "CHESS_COACH_USERNAME": chosen.username,
        "CHESS_COACH_PLAYER_NAME": chosen.name or chosen.username,
        "CHESS_COACH_DATA_DIR": str(chosen.data),
        **{config.COACHING_VARIABLES[key]: value or "" for key, value in chosen.coaching.settings().items()},
    }


def _alive(pid: int | None, job_id: str) -> bool:
    if pid is None:
        return False
    if os.name == "nt":
        out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True, check=False)
        return str(pid) in out.stdout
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
            state.update_job(job_id, status="running", step="Fetching your games from Chess.com")
            result = _refresh(job_id, job["args"]) if job["kind"] == "refresh" else _game(job_id, job["args"])
        state.update_job(job_id, result=result, status="done", step=result.get("note") or "Finished")
    except BaseException as err:
        state.update_job(job_id, status="failed", error=_plain(err))
        raise


def _plain(err: BaseException) -> str:
    from chess_coach.review import UnknownGameError
    from chess_coach.stockfish import EngineFailedError

    if isinstance(err, UnknownGameError | JobError | EngineFailedError):
        return str(err)
    if isinstance(err, urllib.error.URLError | ConnectionError | TimeoutError):
        return "Chess.com could not be reached. Try again in a minute."
    if isinstance(err, OSError):
        return "A file could not be read or written on this computer. The details are in the job log."
    return f"It stopped with an error ({type(err).__name__}). The details are in the job log."


def _after_analysis(job_id: str) -> None:
    """Labels first, so a review can be read while the puzzles are still being checked."""
    from chess_coach import classify, cluster, events, openings, puzzles

    state.update_job(job_id, step="Working out what went wrong", done=0, total=0)
    try:
        openings.refresh()
    except OSError as err:  # the opening book could not be downloaded: everything else still works without it
        print(f"The opening book is missing for now: {err}")
    events.run()
    classify.run()
    cluster.run()
    step = "Checking new puzzles from your games"
    state.update_job(job_id, step=step)
    puzzles.run(on_progress=_progress(job_id, step))


def _progress(job_id: str, step: str):
    def report(done: int, total: int) -> None:
        state.update_job(job_id, step=step, done=done, total=total)

    return report


def _refresh(job_id: str, args: dict) -> dict:
    from chess_coach import analyse, collect

    days, time_class = args["days"], args.get("time_class", "rapid")
    collect.run()
    step = "Analysing your new games" if time_class == "all" else f"Analysing your new {time_class} games"
    state.update_job(job_id, step=step)
    new = analyse.run(days=days, time_class=time_class, on_progress=_progress(job_id, step))
    _after_analysis(job_id)
    none = analyse.none_played(days, time_class=time_class)
    return {"new_games": new} | ({"note": none} if none else {})


def _find(game_id: str) -> dict:
    from chess_coach.review import UnknownGameError

    found = pl.read_parquet(games_parquet()).filter(pl.col("game_id") == game_id).to_dicts()
    if not found:
        raise UnknownGameError(
            f"Game {game_id} is not among your games on Chess.com. Only your own games can be reviewed, and a new "
            "game can take a few minutes to appear."
        )
    if found[0]["rules"] != "chess":
        raise UnknownGameError("Only standard chess can be reviewed, and that game is a variant.")
    return found[0]


def _game(job_id: str, args: dict) -> dict:
    """A quick review within a minute or so, stored on the job, then the full analysis."""
    from chess_coach import analyse, collect, quick, review, stockfish

    game_id = args["game_id"]
    collect.run()
    analyse.build_games()
    game = _find(game_id)
    state.update_job(job_id, step="Taking a first quick look")
    engine = stockfish.Engine()
    try:
        first = review.quick_review(game, quick.analyse_game(engine, game))
    finally:
        engine.quit()
    state.update_job(job_id, result={"game_id": game_id, "quick_review": first}, step="Analysing it in full")
    new = analyse.run(game_ids=[game_id], workers=1, on_move=_progress(job_id, "Analysing it in full"))
    _after_analysis(job_id)
    return {"game_id": game_id, "new_games": new}

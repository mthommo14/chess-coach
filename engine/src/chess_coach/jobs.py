"""Long work in the background: fetching and analysing games, with a status anyone can read.

A job is a row in state.sqlite and a separate process (`chess-coach job <id>`), so a tool call returns at once and the
work carries on when the app, the chat or the MCP client goes away. One player's jobs change their tables one at a
time, under their pipeline lock. Those of different players run side by side, so that nobody waits for somebody else's
hundred games.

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
        args = _about(str(args["game_id"]))
    else:
        raise JobError(f"There is no job called {kind}.")
    for job in active():
        if job["kind"] == kind and job["args"] == args:
            return job
        if job["kind"] == kind == "game" and job["args"]["game_id"] == args["game_id"]:
            _stop(job)  # it goes by what was said before. What Stockfish found is kept
    job, added = state.add_job(kind, args)
    if added:
        _spawn(job["id"])
    return job


def _about(game_id: str) -> dict:
    """What a job on this game goes by. Of a pasted game that is also whose it is said to be, which can change."""
    from chess_coach import pasted

    kept = pasted.find(game_id)
    return {"game_id": game_id} | ({"side": kept["my_color"], "rules": kept["rules"]} if kept else {})


def _spawn(job_id: str) -> None:
    logs = data_dir() / "job_logs"
    logs.mkdir(parents=True, exist_ok=True)
    if sys.platform == "win32":  # with all it starts
        quiet = 0 if _is_waited_for(state.get_job(job_id)) else subprocess.BELOW_NORMAL_PRIORITY_CLASS
        detach = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP | quiet}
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


def _is_waited_for(job: dict) -> bool:
    """One game takes seconds and somebody looks on, so it gets its share of a busy machine. The others take minutes
    while the player may be doing something else with it, so they only get what is left."""
    return job["kind"] == "game"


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
        _stop(job)


def _stop(job: dict) -> None:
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
    job = state.get_job(job_id)
    if job is None:
        raise SystemExit(f"There is no job {job_id}.")
    if hasattr(os, "nice") and not _is_waited_for(job):
        os.nice(10)
    try:
        state.update_job(job_id, pid=os.getpid(), step="Waiting for Stockfish to be free")
        if job["kind"] == "game":
            state.update_job(job_id, status="running", step="Reading the game")
            result = _game(job_id, job["args"])
        else:
            with _alone():
                state.update_job(job_id, status="running", step=_fetching())
                if job["kind"] == "first":
                    from chess_coach import newcomer

                    result = newcomer.run(job_id)
                else:
                    result = _refresh(job_id, job["args"])
        state.update_job(job_id, result=result, status="done", step=result.get("note") or "Finished")
    except BaseException as err:
        state.update_job(job_id, status="failed", error=_plain(err))
        raise


def _alone():
    """Held while the player's tables change."""
    from chess_coach import lock

    return lock.pipeline(wait_seconds=WAIT_FOR_LOCK)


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
    from chess_coach import analyse, collect, pasted
    from chess_coach.review import UnknownGameError

    def among(games: "pl.DataFrame") -> dict | None:
        return next(iter(games.filter(pl.col("game_id") == game_id).to_dicts()), None)

    path = config.games_parquet()
    found = pasted.find(game_id) or (among(pl.read_parquet(path)) if path.exists() else None)
    if not found and config.username():
        with _alone():
            config.parquet_dir().mkdir(parents=True, exist_ok=True)
            collect.run()
            found = among(analyse.build_games())
    if not found:
        raise UnknownGameError(
            f"Game {game_id} is not among your games. A new game can take a few minutes to appear, and an older one or "
            "somebody else's can be pasted as a PGN."
        )
    if found["rules"] not in ("chess", analyse.STUDY):
        raise UnknownGameError("Only standard chess can be reviewed, and that game is a variant.")
    return found


def _game(job_id: str, args: dict) -> dict:
    """One game. Somebody waits for it, so it is looked at while another job goes on, its review can be read as it
    grows, and only then does it wait for its turn to be put among the others."""
    from chess_coach import brilliant_games, classify, db, one_game, openings

    game_id = args["game_id"]
    game = _find(game_id)
    step = "Stockfish is looking at the moves"
    state.update_job(job_id, step=step)
    rows = one_game.stored(game)
    new = not rows
    if new:
        shown: list[int] | None = None

        def tell(so_far: list[dict], settled: int) -> None:
            nonlocal shown
            moments = [ply for ply in classify.key_moments(so_far) if ply <= settled]
            whole = settled == len(so_far)
            if moments != shown or whole:
                shown = moments
                _show(job_id, game, so_far, None if whole else settled)

        rows = one_game.look(game, _workers(), tell, progress(job_id, step))
        if not rows:
            raise JobError("There are no moves in that game.")
        _show(job_id, game, rows, None)
    # Another job can have the tables for minutes. The new step tells the app that the whole review can be read.
    state.update_job(job_id, step="Adding it to the other games", done=0, total=0)
    with _alone():
        one_game.add(game, rows)
        result = {"game_id": game_id, "new_games": int(new), "ready": 1}
        state.update_job(job_id, result=result, step="Looking for brilliant moves", done=0, total=0)
        if not openings.book_parquet().exists():
            show_games()
        if game["rules"] == config.STUDY:  # it makes no puzzles, and changes nothing about the player's mistakes
            brilliant_games.run(_workers())
            db.build()
        else:
            from chess_coach import cluster  # only now: loading it takes seconds

            state.update_job(job_id, step="Working out what went wrong")
            cluster.run()
            check_puzzles(job_id)
    return result


def _show(job_id: str, game: dict, rows: list[dict], settled: int | None) -> None:
    """Have the review read as far as it is (`review.review`). `settled` is left out when no move is in doubt."""
    from chess_coach import review

    found = {"game_id": game["game_id"], "quick_review": review.quick_review(game, rows), "rows": rows}
    state.update_job(job_id, result=found | ({} if settled is None else {"settled": settled}))


def _workers() -> int:
    """All cores but one, and no more than there is memory for: each Stockfish takes 128 MB and more."""
    return min(8, max(1, (os.cpu_count() or 2) - 1))

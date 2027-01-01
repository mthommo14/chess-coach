"""Long work in the background: fetching and analysing games, with a status anyone can read.

A job is a row in state.sqlite and a separate process (`chess-coach job <id>`), so a tool call returns at once and the
work carries on when the app, the chat or the MCP client goes away. One player's jobs change their tables one at a
time, under their pipeline lock. Those of different players run side by side, so that nobody waits for somebody else's
hundred games.

On the hosted copy a job is a row in the queue that all players share (`work_queue.py`), and the owner's computer does
it (`worker.py`). What is done is the same, so it is here: a `Doing` says where it is told.

No job asks Claude for anything: cluster titles written by a model stay a separate, explicit step (`label`).
"""

import contextlib
import logging
import os
import signal
import subprocess
import sys
import urllib.error
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import partial

from chess_coach import accounts, config, endpoints, fullspeed, state, work_queue
from chess_coach.config import ENGINE_ROOT, data_dir, hosted
from chess_coach.lazy import pl
from chess_coach.work_queue import JobError

log = logging.getLogger("chess_coach.jobs")

MAX_DAYS = 365
REFRESH_DAYS = 7  # how far back a refresh looks unless told otherwise
TIME_CLASSES = (*config.TIME_CLASSES, "all")
LABELS = "labels"  # the job that gives the moves of analysed games their labels. It follows the others by itself
LABELLED_AFTER_A_REFRESH = 10  # games at the least, so that those from before there were labels get theirs as well
STALE = timedelta(minutes=2)  # a queued job whose process never reported in
WAIT_FOR_LOCK = 6 * 3600.0
LABELLING = "Labelling the moves of your games"


class NoJobsHereError(JobError):
    """The games of the hosted copy's owner are fetched and analysed on their own computer, and published from there."""


class UnknownJobError(JobError):
    """No job has that id."""


# ---------- starting and reading ----------


def start(kind: str, args: dict) -> dict:
    """Queue a job and start its process, or return the same job when it is already waiting or running."""
    here = _of_the_site()
    # On this computer a game can also be one that was pasted. On the site none can be, and nobody takes the job.
    if (here or kind in ("refresh", "first")) and not config.username():
        raise JobError(f"There is no account to fetch games from. Add one{' first' if here else ', or paste a game'}.")
    if here:
        return _on_the_site(here, kind, args)
    if kind == "first":
        args = {}
    elif kind == "refresh":
        days = int(args.get("days") or REFRESH_DAYS)
        if not 1 <= days <= MAX_DAYS:
            raise JobError(f"Choose 1 to {MAX_DAYS} days.")
        time_class = args.get("time_class") or config.time_class()
        if time_class not in TIME_CLASSES:
            raise JobError(f"Choose one of {', '.join(TIME_CLASSES)}.")
        since = {"since": args["since"]} if args.get("since") else {}
        args = {"days": days, "time_class": time_class} | since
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


def bring_older() -> dict:
    """Fetch the games from an earlier day on, once the player has that day as their `since`. On the hosted copy that is
    in the queue already, since the moment the day was changed (`accounts_store`), and this gives the same job."""
    chosen = config.player()
    return start("refresh", {"since": chosen.since if chosen else None})


def label_after(kind: str, result: dict) -> None:
    """Have the moves labelled of what a job has analysed. It is there before that job is done, so that whoever hears
    that it is done finds this one, and it searches nothing until then (`labelled_games`)."""
    from chess_coach import labelled_games

    if not config.moves_parquet().exists() or not labelled_games.unlabelled():
        return
    games = 1 if kind == "game" else None if kind == "first" else max(LABELLED_AFTER_A_REFRESH, result["new_games"])
    for job in state.list_jobs(active_only=True):
        if job["kind"] == LABELS:  # its games are for the new one as well. What Stockfish found is kept
            _stop(job)
            others = job["args"]["games"]
            games = None if games is None or others is None else games + others
    job, added = state.add_job(LABELS, {"games": games, "game_id": result.get("game_id")})
    if added:
        _spawn(job["id"])


@contextlib.contextmanager
def labels_can_wait() -> Iterator[None]:
    """For putting in the labels at the end of a job that somebody waited for. What goes wrong with that is in the log,
    and the job itself is done all the same: nobody waits for labels, and the next job puts them in again."""
    try:
        yield
    except Exception:
        log.exception("the labels of the moves are left to the next job")


def _of_the_site() -> str | None:
    """The chosen player's id when the queue of the hosted copy has their jobs, and None on this computer."""
    if not hosted():
        return None
    chosen = config.player()
    if chosen is None or not chosen.added_here:
        raise NoJobsHereError(
            "New games are fetched and analysed on your own computer, not on this site. "
            "They appear here after they are published from there."
        )
    return chosen.id


def _on_the_site(player_id: str, kind: str, args: dict) -> dict:
    if kind == "first":
        return work_queue.first(player_id)
    if kind == "game":
        return work_queue.game(player_id, str(args["game_id"]))
    if kind == "refresh":
        since = args.get("since")
        return work_queue.older_games(player_id, since) if since else work_queue.refresh(player_id)
    raise JobError(f"There is no job called {kind}.")


def _about(game_id: str) -> dict:
    """What a job on this game goes by. Of a pasted game that is also whose it is said to be, which can change."""
    from chess_coach import pasted

    kept = pasted.find(game_id)
    return {"game_id": game_id} | ({"side": kept["my_color"], "rules": kept["rules"]} if kept else {})


def python() -> tuple[str, dict[str, str]]:
    """What starts Python, and what it has to be told. On Windows the one of a virtual environment only starts the real
    one, which then nobody has asked to run at full speed. `multiprocessing` goes past it in the same way."""
    real = getattr(sys, "_base_executable", None)
    if sys.platform == "win32" and real and real != sys.executable:
        return real, {"__PYVENV_LAUNCHER__": sys.executable}
    return sys.executable, {}


def _spawn(job_id: str) -> None:
    logs = data_dir() / "job_logs"
    logs.mkdir(parents=True, exist_ok=True)
    if sys.platform == "win32":  # with all it starts
        quiet = 0 if _is_waited_for(state.get_job(job_id)) else subprocess.BELOW_NORMAL_PRIORITY_CLASS
        detach = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP | quiet}
    else:  # `run` does the same there
        detach = {"start_new_session": True}
    program, told = python()
    with (logs / f"{job_id}.log").open("wb") as log:
        # stdin and stdout are never inherited: under the MCP server they carry the protocol.
        proc = subprocess.Popen(
            [program, "-m", "chess_coach.cli", "job", job_id],
            cwd=ENGINE_ROOT, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
            env=_environment() | told, **detach,
        )  # fmt: skip
    fullspeed.ask(proc.pid)  # it asks for itself too, but until then its start can take half a minute
    state.update_job(job_id, pid=proc.pid)


def _is_waited_for(job: dict) -> bool:
    """Somebody looks on while one game is analysed, and a new player while their first ones are, so those get their
    share of a busy machine. A refresh takes minutes while the player may be doing something else, so it only gets what
    is left."""
    return job["kind"] in ("game", "first")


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


def _in_the_queue() -> str | None:
    """`_of_the_site`, for reading: a player whose games are published by hand has no jobs there."""
    chosen = config.player() if hosted() else None
    return chosen.id if chosen and chosen.added_here else None


def get(job_id: str) -> dict:
    here = _in_the_queue()
    job = work_queue.get(here, job_id) if here else state.get_job(job_id)
    if job is None:
        raise UnknownJobError(f"There is no job {job_id}.")
    return job if here else _checked(job)


def active(*, behind: bool = False) -> list[dict]:
    """What waits or goes on, the newest first. With `behind` also the labelling, which nobody asked for and nobody
    waits for: the games can be looked at and added to meanwhile."""
    if here := _in_the_queue():
        found = work_queue.active(here)
    else:
        found = [j for j in map(_checked, state.list_jobs(active_only=True)) if j["status"] in ("queued", "running")]
    return [job for job in found if behind or job["kind"] != LABELS]


def latest(limit: int) -> list[dict]:
    """The newest jobs, also those that have ended, without the labelling."""
    if here := _in_the_queue():
        return work_queue.latest(here, limit)
    return [_checked(j) for j in state.list_jobs(limit=limit, but=LABELS)]


def found_so_far(game_id: str) -> dict | None:
    """What a job has found about this game that is not in the database yet."""
    here = _in_the_queue()
    for job in work_queue.active(here) if here else state.list_jobs(active_only=True):
        if job["kind"] == "game" and job["args"]["game_id"] == game_id and "quick_review" in (job["result"] or {}):
            return job["result"]
    return None


def shown(job: dict) -> dict:
    """A job as the API tells it: without its result, which can be a whole review."""
    keys = ("id", "kind", "status", "step", "done", "total", "error", "created_at", "updated_at")
    return {k: job[k] for k in keys} | {
        "game_id": job["args"].get("game_id"), "ready": (job["result"] or {}).get("ready"),
        "ahead": job.get("ahead"), "asleep": job.get("asleep", False),
    }  # fmt: skip


def stop_all() -> None:
    """End the chosen player's jobs with every process they started. What was finished is kept."""
    if here := _in_the_queue():
        work_queue.stop(here)
        return
    for job in active(behind=True):
        _stop(job)


def _stop(job: dict) -> None:
    if job["pid"] is not None and _alive(job["pid"], job["id"]):  # and is not another process by now
        end(job["pid"])
    state.update_job(job["id"], status="failed", error="It was stopped.")


def end(pid: int) -> None:
    """End a process and all that it started."""
    if sys.platform == "win32":
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(pid)], capture_output=True, check=False)
        return
    with contextlib.suppress(ProcessLookupError):  # it finished in the meantime
        os.killpg(pid, signal.SIGTERM)  # a job leads a group of its own


# ---------- the process ----------


@dataclass(frozen=True)
class Doing:
    """How the work on a job tells how far it is."""

    tell: Callable[..., None]  # any of `step`, `done`, `total` and `result`
    show: Callable[..., None]  # the same, once the player's screens can be read again
    all_cores: bool = False  # also for what nobody waits for

    def progress(self, step: str) -> Callable[[int, int], None]:
        return lambda done, total: self.tell(step=step, done=done, total=total)


def run(job_id: str) -> None:
    """The body of a job's process."""
    job = state.get_job(job_id)
    if job is None:
        raise SystemExit(f"There is no job {job_id}.")
    if hasattr(os, "nice") and not _is_waited_for(job):
        os.nice(10)
    tell = partial(_tell_here, job_id)
    try:
        state.update_job(job_id, pid=os.getpid(), step="Waiting for Stockfish to be free")
        if job["kind"] == LABELS:
            state.update_job(job_id, status="running", step=LABELLING)
            result = _label(tell, job["args"])
        elif job["kind"] == "game":
            state.update_job(job_id, status="running", step="Reading the game")
            result = look_at(Doing(tell, tell), job["args"])
        else:
            with alone():
                state.update_job(job_id, status="running", step=fetching())
                if job["kind"] == "first":
                    from chess_coach import newcomer

                    result = newcomer.run(Doing(tell, tell))
                else:
                    result = _refresh(Doing(tell, tell), job["args"])
        if job["kind"] != LABELS:
            with labels_can_wait():
                label_after(job["kind"], result)
        state.update_job(job_id, result=result, status="done", step=result.get("note") or "Finished")
    except BaseException as err:
        state.update_job(job_id, status="failed", error=_plain(err))
        raise


def _tell_here(job_id: str, **values) -> None:
    state.update_job(job_id, **values)


@contextlib.contextmanager
def alone() -> Iterator[None]:
    """Held while the player's tables change. Nothing is added to tables that an older version of the program made
    before they are made again, so that a game that comes in is never on another scale than those beside it."""
    from chess_coach import db, lock

    with lock.pipeline(wait_seconds=WAIT_FOR_LOCK):
        db.bring_up()
        yield


def fetching() -> str:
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


def _after_analysis(doing: Doing) -> None:
    """Labels first, so a review can be read while the puzzles are still being checked."""
    name_mistakes(doing)
    check_puzzles(doing)


def show_games() -> None:
    """Have the games and their openings on the screens."""
    from chess_coach import db, openings

    try:
        openings.refresh()
    except OSError as err:  # the opening book could not be downloaded: everything else still works without it
        print(f"The opening book is missing for now: {err}")
        db.build()


def name_mistakes(doing: Doing) -> None:
    from chess_coach import classify, cluster, events

    doing.tell(step="Working out what went wrong", done=0, total=0)
    show_games()
    events.run()
    classify.run()
    cluster.run()


def check_puzzles(doing: Doing, workers: int | None = None) -> None:
    from chess_coach import puzzles

    step = "Checking new puzzles from your games"
    doing.tell(step=step)
    puzzles.run(workers=workers, on_progress=doing.progress(step))


def _refresh(doing: Doing, args: dict) -> dict:
    from chess_coach import analyse, collect

    days, time_class = args["days"], args.get("time_class") or config.time_class()
    collect.run()
    step = "Analysing your new games" if time_class == "all" else f"Analysing your new {time_class} games"
    doing.tell(step=step)
    new = analyse.run(days=days, time_class=time_class, on_progress=doing.progress(step))
    _after_analysis(doing)
    none = analyse.none_played(days, time_class=time_class)
    return {"new_games": new} | ({"note": none} if none else {})


def _label(tell: Callable[..., None], args: dict) -> dict:
    """A review shows its labels as soon as its game has them: `ready` counts those games."""
    from chess_coach import labelled_games, lock

    def told() -> None:
        labelled_games.into_the_database()
        tell(result={"ready": labelled_games.count()})

    with contextlib.suppress(lock.BusyError):  # somebody has typed the command, and that does the same
        labelled_games.behind(args["games"], args["game_id"], told)
    told()
    return {"ready": labelled_games.count()}


def _find(game_id: str) -> dict:
    """The game, which is fetched only when it is not here yet."""
    from chess_coach import analyse, pasted
    from chess_coach.review import UnknownGameError

    def among(games: "pl.DataFrame") -> dict | None:
        return next(iter(games.filter(pl.col("game_id") == game_id).to_dicts()), None)

    path = config.games_parquet()
    found = pasted.find(game_id) or (among(pl.read_parquet(path)) if path.exists() else None)
    if not found and config.username():
        with alone():
            found = among(analyse.fetch_games())
    if not found:
        raise UnknownGameError(
            f"Game {game_id} is not among your games. A new game can take a few minutes to appear, and an older one or "
            "somebody else's can be pasted as a PGN."
        )
    if found["rules"] not in ("chess", analyse.STUDY):
        raise UnknownGameError("Only standard chess can be reviewed, and that game is a variant.")
    return found


def look_at(doing: Doing, args: dict) -> dict:
    """One game. Somebody waits for it, so it is looked at while another job goes on, its review can be read as it
    grows, and only then does it wait for its turn to be put among the others."""
    from chess_coach import brilliant_games, classify, db, one_game, openings

    game_id = args["game_id"]
    game = _find(game_id)
    step = "Stockfish is looking at the moves"
    doing.tell(step=step)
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
                _show(doing, game, so_far, None if whole else settled)

        rows = one_game.look(game, workers(), tell, doing.progress(step))
        if not rows:
            raise JobError("There are no moves in that game.")
        _show(doing, game, rows, None)
    # Another job can have the tables for minutes. The new step tells the app that the whole review can be read.
    doing.tell(step="Adding it to the other games", done=0, total=0)
    with alone():
        one_game.add(game, rows)
        result = {"game_id": game_id, "new_games": int(new), "ready": 1}
        doing.show(result=result, step="Looking for brilliant moves", done=0, total=0)
        if not openings.book_parquet().exists():
            show_games()
        if game["rules"] == config.STUDY:  # it makes no puzzles, and changes nothing about the player's mistakes
            brilliant_games.run(workers())
            db.build()
        else:
            from chess_coach import cluster  # only now: loading it takes seconds

            doing.tell(step="Working out what went wrong")
            cluster.run()
            check_puzzles(doing)
    return result


def _show(doing: Doing, game: dict, rows: list[dict], settled: int | None) -> None:
    """Have the review read as far as it is (`review.review`). `settled` is left out when no move is in doubt."""
    from chess_coach import review

    found = {"game_id": game["game_id"], "quick_review": review.quick_review(game, rows), "rows": rows}
    doing.tell(result=found | ({} if settled is None else {"settled": settled}))


def workers() -> int:
    """All cores but one, and no more than there is memory for: each Stockfish takes 128 MB and more."""
    return min(8, max(1, (os.cpu_count() or 2) - 1))

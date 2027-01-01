"""`chess-coach worker`: the computer that fetches and analyses everybody's games for the hosted copy.

It takes jobs out of the queue (`work_queue.py`), one at a time, and does each in a process of its own (`do`), so that
what goes wrong with one player's games ends there. The process that stays holds the job in the queue meanwhile, and
ends the other when it was stopped or when somebody waits for a game. What a job has found so far is on the disk,
so whoever does it next carries on from there.

- Its files are in a folder of their own, never in that of the player whose computer it is. Everything of a player is in
  `players/<id>` in it, so that taking them away is one folder. The log of the worker itself has only ids.
- After each part the player's files go to their shelf in the bucket (`published.publish_player`), and the queue says
  which version that is.
- One worker for each folder. There can be more of them, on other computers: the queue gives nobody the same job.
"""

import contextlib
import logging
import os
import shutil
import signal
import subprocess
import sys
import threading
import time
import uuid
from collections.abc import Callable, Iterator
from functools import partial
from pathlib import Path

import httpx

from chess_coach import (
    accounts_store,
    build,
    config,
    endpoints,
    fullspeed,
    jobs,
    lock,
    newcomer,
    postgres,
    published,
    stockfish,
    supabase,
    work_queue,
)
from chess_coach.review import UnknownGameError

log = logging.getLogger("chess_coach.worker")

FOLDER = config.ENGINE_ROOT / "data-site"
PROGRAM = "chess_coach.cli"
TOKEN = "CHESS_COACH_WORK_TOKEN"  # by which the process of a job shows that the job is still its own
LOOK = 3.0  # seconds between two questions whether there is something to do
SIGN = 30.0  # and between two signs of life
HOLD = 10.0  # and between two times that a job is held for another minute
NIGHT = 600.0  # and between two looks for whom it is night
TIDY = 3600.0  # and between two times that what is left of people who are gone is cleared away
LONGEST = 2 * 3600.0  # that one part may take. Sixteen games take twenty minutes
TELL = 2.0  # seconds between two reports of how far it is
NEW_GAMES = 3  # that a refresh analyses before anything else
IN_ONE_TURN = 10  # of the others that it analyses while there are too few to see a pattern
LABELLED_IN_ONE_TURN = 5  # games. They take some minutes, and are on the site together
LOG_BYTES = 1_000_000

STOPPED = "The computer that looks at games stopped with an error."
TOO_LONG = "It took too long."
AWAY = "The site's storage could not be reached."
NO_ENGINE = "Stockfish gave no answer."


# ---------- the process that stays ----------


def settle_in() -> Path:
    """Have this process, and what it starts, work for the site and in a folder of its own."""
    folder = Path(os.environ.get("CHESS_COACH_DATA_DIR") or FOLDER).expanduser().resolve()
    if folder == config.ENGINE_ROOT / "data" or (folder / "coach.duckdb").exists():
        raise SystemExit(f"{folder} has a player's own games. Give the worker a folder of its own.")
    os.environ["CHESS_COACH_DATA_DIR"] = str(folder)
    os.environ["CHESS_COACH_STATE"] = "postgres"
    for name in ("CHESS_COACH_HOSTED", config.WANTED_VARIABLE):  # this is where the work is done, and for whoever comes
        os.environ.pop(name, None)
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def stop_file() -> Path:
    return config.shared_dir() / "worker.stop"


def _name() -> str:
    """What this folder's worker is called in the queue. It says nothing about the computer."""
    path = config.shared_dir() / "worker.id"
    if not path.exists():
        path.write_text(f"worker_{uuid.uuid4().hex[:12]}", encoding="utf-8")
    return path.read_text(encoding="utf-8").strip()


def run() -> None:
    """Work until somebody says stop."""
    folder = settle_in()
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        with lock.worker(0):
            supabase.make_private_bucket()
            stop_file().unlink(missing_ok=True)
            print(f"Working for the site, in {folder}.", flush=True)
            Worker().run()
    except KeyboardInterrupt:
        print("Stopped.")
    except lock.BusyError as err:
        raise SystemExit(str(err)) from err
    except (supabase.StorageError, httpx.HTTPError) as err:
        raise SystemExit(f"The site's storage could not be reached: {err or type(err).__name__}") from err


def stop(wait_seconds: float = 60.0) -> bool:
    """Have this folder's worker give back what it has and end. Returns whether there was one."""
    settle_in()
    with contextlib.suppress(lock.BusyError), lock.worker(0):
        return False
    stop_file().touch()
    try:
        with lock.worker(wait_seconds):
            stop_file().unlink(missing_ok=True)
    except lock.BusyError as err:
        raise SystemExit("The worker has not ended yet. Look at its log.") from err
    return True


class _Going:
    """A job and the process that does it."""

    def __init__(self, job: dict, process: subprocess.Popen):
        self.job, self.process = job, process
        self.began = self.held = time.monotonic()

    def end(self) -> None:
        if self.process.poll() is None:
            jobs.end(self.process.pid)
        self.process.wait()
        if self.process.stdin:
            self.process.stdin.close()


class Worker:
    def __init__(self) -> None:
        self.name = _name()
        self.going: _Going | None = None
        self._settled = False
        self._last: dict[str, float] = {}
        self._away = False

    def run(self) -> None:
        try:
            while not stop_file().exists():
                self.look()
                self._wait()
        finally:
            self._let_go()

    def look(self) -> None:
        """One look at everything. The database can be away for a while, and then it is asked again."""
        try:
            self._look()
            if self._away:
                log.warning("the database is back")
            self._away = False
        except postgres.UnavailableError as err:
            if not self._away:
                log.warning("the database cannot be reached: %s", type(err).__name__)
            self._away = True
            if self.going and time.monotonic() - self.going.held > work_queue.LEASE:
                self.going.end()  # somebody else may have the job by now

    def _look(self) -> None:
        if not self._settled:
            work_queue.give_back_all(self.name)
            self._settled = True
        if self._is_time("sign", SIGN):
            work_queue.seen(self.name, build.current())
        if self.going:
            self._look_after(self.going)
        if self.going:
            return
        if self._is_time("night", NIGHT) and (count := work_queue.nightly()):
            log.info("%d players get their new games tonight", count)
        if self._is_time("tidy", TIDY):
            _tidy()
        if job := work_queue.claim(self.name):
            log.info("%s of %s, part %d, try %d", job["kind"], job["player_id"], job["part"], job["attempts"])
            if job["kind"] == "remove":
                _remove(job)
            else:
                self.going = _Going(job, _start(job))

    def _is_time(self, what: str, every: float) -> bool:
        """Whether it was that long ago, or never. From now on it was just now."""
        now = time.monotonic()
        if what in self._last and now - self._last[what] < every:
            return False
        self._last[what] = now
        return True

    def _look_after(self, going: _Going) -> None:
        job, code = going.job, going.process.poll()
        try:
            if code is not None:
                work_queue.fail(job, STOPPED)  # unless the process has said how it went, as it should
                log.warning("the process of %s ended with %s and said nothing", job["player_id"], code)
            elif time.monotonic() - going.began > LONGEST:
                going.end()
                work_queue.fail(job, TOO_LONG)
                log.warning("%s of %s took too long", job["kind"], job["player_id"])
            elif work_queue.pressing(job):
                going.end()
                work_queue.give_back(job)
                log.info("%s of %s waits for something that comes first", job["kind"], job["player_id"])
            else:
                if time.monotonic() - going.held > HOLD:
                    work_queue.renew(job)
                    going.held = time.monotonic()
                return
        except work_queue.LostError:  # it has ended well, or it was stopped
            going.end()
            work_queue.gave_up(job["player_id"])
        log.info("%s of %s: %.0f s", job["kind"], job["player_id"], time.monotonic() - going.began)
        going.end()
        self.going = None

    def _wait(self) -> None:
        if self.going is None:
            time.sleep(LOOK)
            return
        with contextlib.suppress(subprocess.TimeoutExpired):  # the next job need not wait when this one is done
            self.going.process.wait(LOOK)

    def _let_go(self) -> None:
        going, self.going = self.going, None
        if going is None:
            return
        going.end()
        with contextlib.suppress(work_queue.LostError, postgres.UnavailableError):
            work_queue.give_back(going.job)


def folder_of(player_id: str) -> Path:
    return config.shared_dir() / "players" / player_id


def _start(job: dict) -> subprocess.Popen:
    """The process of a job. What it prints can name people, so it goes to a file among those of the player."""
    path = folder_of(job["player_id"]) / "work.log"
    path.parent.mkdir(parents=True, exist_ok=True)
    fresh = not path.exists() or path.stat().st_size > LOG_BYTES
    if sys.platform == "win32":  # at the usual priority: below it a search takes more than twice as long
        apart = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW}
    else:
        apart = {"start_new_session": True}
    python, told = jobs.python()
    with path.open("wb" if fresh else "ab") as out:
        process = subprocess.Popen(
            [python, "-m", PROGRAM, "worker", "--job", job["id"]],
            cwd=config.ENGINE_ROOT, stdin=subprocess.PIPE, stdout=out, stderr=subprocess.STDOUT,
            env=os.environ | {TOKEN: job["token"]} | told, **apart,
        )  # fmt: skip
    fullspeed.ask(process.pid)  # it asks for itself too, but until then its start would take half a minute
    return process


def _tidy() -> None:
    """Between two jobs, so that nothing is taken from under one."""
    work_queue.tidy()
    try:
        accounts_store.finish()
    except (OSError, supabase.StorageError, httpx.HTTPError) as err:
        log.warning("what is left of people who are gone is not cleared away yet: %s", type(err).__name__)


def _remove(job: dict) -> None:
    """Delete what is here of a player, and once more what the site has deleted: a part that was going on when they were
    taken away may have put something in the bucket since, or made their tables again. The tables of somebody who has
    only unlinked a name are what they keep."""
    path = folder_of(job["player_id"])
    try:
        if path.exists():
            shutil.rmtree(path)
        published.remove(job["player_id"])
        if accounts_store.player(job["player_id"]) is None:
            accounts_store.delete_state(job["player_id"])
    except (OSError, supabase.StorageError, httpx.HTTPError) as err:
        log.warning("%s is not taken away yet: %s", job["player_id"], type(err).__name__)
        with contextlib.suppress(work_queue.LostError):
            work_queue.fail(job, "Not taken away yet.")
        return
    work_queue.removed(job)


# ---------- the process of one job ----------


def do(job_id: str) -> None:
    """All that this process is for."""
    settle_in()
    _end_with_the_worker()
    try:
        job = work_queue.held(job_id, os.environ.pop(TOKEN))
    except work_queue.LostError:
        return
    work_on(job)


def work_on(job: dict) -> None:
    """Do it, and say in the queue how it went, whatever that is."""
    try:
        _choose(job)
        with _Telling(job) as telling:
            after = _BODIES[job["kind"]](job, telling)
        after()
    except work_queue.LostError:
        print("The job was stopped, or somebody else has it.")
    except Exception as err:
        log.exception("it failed")
        why, again = _why(err)
        with contextlib.suppress(work_queue.LostError):
            work_queue.fail(job, why, again)


def _end_with_the_worker() -> None:
    """See to it that this process is gone when the worker is. The worker holds the other end of the standard input for
    as long as it lives, and the engines end when this process does.

    The input itself is put out of the way first: on Windows a library that is loaded, or a process that is started,
    looks at it, and that would wait for as long as somebody reads from it."""
    line, nothing = os.dup(0), os.open(os.devnull, os.O_RDONLY)
    os.dup2(nothing, 0)
    os.close(nothing)

    def wait() -> None:
        while os.read(line, 1):
            pass
        os._exit(1)

    threading.Thread(target=wait, name="the worker", daemon=True).start()


def _choose(job: dict) -> None:
    who = accounts_store.player(job["player_id"])
    if who is None:
        raise work_queue.LostError(job["id"])
    config.play_all_along(who)


def _why(err: Exception) -> tuple[str, bool]:
    """What went wrong in words for the player, and whether it can go better in a minute."""
    if isinstance(err, UnknownGameError | jobs.JobError | endpoints.NotThereError):
        return str(err), False
    if isinstance(err, endpoints.SiteError):
        return str(err), True
    if isinstance(err, stockfish.EngineFailedError):
        return NO_ENGINE, True
    if isinstance(err, supabase.StorageError | httpx.HTTPError | postgres.UnavailableError):
        return AWAY, True
    return STOPPED, True


class _Telling:
    """Says in the queue how far a job is, at most every other second, so that the work never waits for the database.
    When the job was stopped, this ends the process."""

    def __init__(self, job: dict):
        self.job = job
        self._news: dict = {}
        self._lock = threading.Lock()
        self._over = threading.Event()
        self._thread = threading.Thread(target=self._keep_telling, name="telling", daemon=True)

    def __enter__(self) -> "_Telling":
        self._thread.start()
        return self

    def __exit__(self, *_: object) -> None:
        self._over.set()
        self._thread.join()

    def tell(self, **values) -> None:
        with self._lock:
            self._news |= values

    def show(self, **values) -> None:
        """Put the player's files where the site has them, and say so together with this."""
        work_queue.held(self.job["id"], self.job["token"])  # or somebody else has put newer ones there
        version = _patiently(published.publish_player)
        with self._lock:
            work_queue.show(self.job, version, **self._news | values)
            self._news = {}
        published.keep_version(version)

    def _keep_telling(self) -> None:
        while not self._over.wait(TELL):
            with self._lock:
                if not self._news:
                    continue
                try:
                    work_queue.tell(self.job, **self._news)
                    self._news = {}
                except work_queue.LostError:
                    print("The job was stopped, or somebody else has it.", flush=True)
                    os._exit(0)
                except postgres.UnavailableError:  # it is told the next time
                    pass


def _patiently[T](send: Callable[[], T]) -> T:
    """Once more after a moment, because one answer that was lost is no reason to do the whole part again."""
    for pause in (2.0, 5.0):
        try:
            return send()
        except (supabase.StorageError, httpx.HTTPError):
            time.sleep(pause)
    return send()


After = Callable[[], None]  # what the queue is told once the work is done


@contextlib.contextmanager
def _with_their_tables(job: dict) -> Iterator[None]:
    """Alone with the player's tables. They are fetched when this disk has none of them, or those of another version
    than the site: the worker of another computer has found more since."""
    with jobs.alone():
        version = work_queue.version(job["player_id"])
        if version != published.version_here() or (version and not config.games_parquet().exists()):
            published.bring_back(version)
        yield


def _doing(telling: _Telling) -> jobs.Doing:
    return jobs.Doing(telling.tell, telling.show, all_cores=True)


def _first(job: dict, telling: _Telling) -> After:
    with _with_their_tables(job):
        found = newcomer.part(job["part"], _doing(telling), partial(_set_kind, job))
        telling.show(result={"ready": found["ready"]})
    if not found["more"]:
        return partial(_finish, job, found.get("note") or "Finished")
    ready = found["ready"]
    return partial(work_queue.next_part, job, f"{ready} of {found['of']} games {_are(ready)} ready.")


def _set_kind(job: dict, kind: str) -> None:
    work_queue.set_time_class(job["player_id"], kind, instead_of=config.TIME_CLASSES[0])
    _choose(job)


def _refresh(job: dict, telling: _Telling) -> After:
    """The new games, and an analysis of the newest of them. While too few are analysed to see a pattern, the newest of
    the others follow, some in each turn, for as long as that adds any. The rest is analysed when somebody opens it.

    The job's `result` has what is known of it so far, for its next turn, for another try, and for `work_queue.refresh`
    also when it fails. Its `ready` is how many are analysed, once the site has what the first turn found."""
    from chess_coach import analyse
    from chess_coach.classify import MIN_GAMES

    doing = _doing(telling)
    with _with_their_tables(job):
        found = {"games_before": _games_here(), "new_games": 0, "analysed": False} | (job["result"] or {})
        found["time_class"] = config.time_class()
        if job["part"] == 0:
            found["ready"] = None
        work_queue.tell(job, result=found)
        if job["part"] == 0 or not analyse.fetched_whole():
            doing.tell(step=jobs.fetching())
            analyse.fetch_games()
            newcomer.settle_kind(partial(_set_kind, job))
        kind = config.time_class()
        games = newcomer.games_to_look_at().filter(time_class=kind)["game_id"].to_list()
        wanted, others = min(MIN_GAMES, len(games)), _waiting_of(games)
        ready_before = len(games) - len(others)
        if job["part"] == 0:
            step, todo = f"Analysing your new {kind} games", _waiting_of(games[:NEW_GAMES])
        else:
            most = max(0, min(IN_ONE_TURN, wanted - ready_before))
            step, todo = f"Analysing more of your {kind} games", others[:most]
        found |= {"time_class": kind, "new_games": max(0, _games_here() - found["games_before"]),
                  "analysed": found["analysed"] or bool(todo)}  # fmt: skip
        work_queue.tell(job, result=found)
        if todo:
            doing.tell(step=step, done=0, total=len(todo))
            analyse.run(game_ids=todo, workers=jobs.workers(), on_progress=doing.progress(step))
        ready = found["ready"] = len(games) - len(_waiting_of(games))
        if todo or newcomer.cut_short():
            jobs.name_mistakes(doing)
            doing.show(result=found)
            jobs.check_puzzles(doing, jobs.workers())
        elif found["new_games"] or not config.coach_db().exists():
            jobs.show_games()
        doing.show(result=found)  # also with nothing new, for the time at which it was looked
    goes_on = ready < wanted and (job["part"] == 0 or ready > ready_before)
    if goes_on and not work_queue.has_first(job["player_id"]):
        return partial(work_queue.next_part, job, f"{ready} of {wanted} games {_are(ready)} ready.")
    return partial(_finish, job, _at_its_end(found, ready))


def _waiting_of(games: list[str]) -> list[str]:
    """Those of these games that are not analysed."""
    done = set(newcomer.analysed())
    return [game_id for game_id in games if game_id not in done]


def _are(count: int) -> str:
    return "is" if count == 1 else "are"


def _at_its_end(found: dict, ready: int) -> str:
    if new := found["new_games"]:
        return f"{new} more game{'' if new == 1 else 's'} came in."
    if found["analysed"]:
        return f"There are no new games, but {ready} of your {found['time_class']} games {_are(ready)} ready now."
    return "There are no new games."


def _games_here() -> int:
    from chess_coach.lazy import pl

    path = config.games_parquet()
    return pl.read_parquet(path, columns=["game_id"]).height if path.exists() else 0


def _game(job: dict, telling: _Telling) -> After:
    with _with_their_tables(job):
        pass
    doing = _doing(telling)
    result = jobs.look_at(doing, job["args"])
    doing.show(result=result)
    return partial(_finish, job, "Finished")


def _finish(job: dict, step: str) -> None:
    """It is done, and the moves of its games have yet to be labelled. That is in the line first, so that whoever hears
    that this one is done finds it there."""
    from chess_coach import labelled_games

    with jobs.labels_can_wait():
        if config.moves_parquet().exists() and labelled_games.unlabelled():
            work_queue.labels(job["player_id"], job["args"].get("game_id"))
    work_queue.finish(job, step)


def _labels(job: dict, telling: _Telling) -> After:
    """The labels of some games, or of the one that this is about. Its `ready` is how many the site has of them. They go
    there also when this try has made none: the one before may have been cut short with its labels on this disk only."""
    from chess_coach import labelled_games

    with _with_their_tables(job):
        pass
    game_id = job["args"].get("game_id")
    telling.tell(step=jobs.LABELLING)
    labelled_games.behind(1 if game_id else LABELLED_IN_ONE_TURN, game_id, lambda: None, make_room=False)
    more = labelled_games.into_the_database()
    telling.show(result={"ready": labelled_games.count()})
    if more and not game_id and labelled_games.unlabelled():
        return partial(work_queue.next_part, job, work_queue.WAITS)
    return partial(work_queue.finish, job, "Finished")


_BODIES: dict[str, Callable[[dict, _Telling], After]] = {
    "first": _first, "refresh": _refresh, "game": _game, "labels": _labels,
}  # fmt: skip

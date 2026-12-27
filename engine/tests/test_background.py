"""Background jobs, the pipeline lock and the fast first look at a game."""

import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from functools import partial

import pytest

from chess_coach import analyse, jobs, lock, quick, state, triage
from tests import games


def test_only_one_pipeline_at_a_time(data_dir):
    with lock.pipeline(), pytest.raises(lock.PipelineBusyError), lock.pipeline():
        pass
    with lock.pipeline():  # free again
        pass


def test_a_pipeline_step_says_so_when_another_is_running(data_dir, capsys):
    from chess_coach import cli

    with lock.pipeline(), pytest.raises(SystemExit) as stopped:
        cli.main(["build-db"])
    assert "already being refreshed" in str(stopped.value)


def _doing(job: dict) -> jobs.Doing:
    tell = partial(jobs._tell_here, job["id"])
    return jobs.Doing(tell, tell)


@pytest.fixture
def no_process(monkeypatch):
    spawned = []
    monkeypatch.setattr(jobs, "_spawn", spawned.append)
    return spawned


def test_asking_twice_starts_one_job(data_dir, no_process):
    first = jobs.start("refresh", {"days": 7})
    assert jobs.start("refresh", {})["id"] == first["id"]
    assert jobs.start("refresh", {"days": 14})["id"] != first["id"]
    assert len(no_process) == 2 and len(jobs.active()) == 2


def test_bad_jobs_are_refused(data_dir, no_process):
    for kind, args in (("refresh", {"days": 4000}), ("refresh", {"time_class": "slow"}), ("format-disk", {})):
        with pytest.raises(jobs.JobError):
            jobs.start(kind, args)
    with pytest.raises(jobs.JobError):
        jobs.get("job_none")


def test_a_job_whose_process_died_is_not_running_for_ever(data_dir):
    job, _ = state.add_job("refresh", {"days": 7})
    gone = subprocess.Popen([sys.executable, "-c", ""])
    gone.wait()
    state.update_job(job["id"], status="running", pid=gone.pid)
    found = jobs.get(job["id"])
    assert found["status"] == "failed" and "Start it again" in found["error"]
    assert jobs.active() == []


def test_a_job_whose_number_went_to_another_program_is_not_running(data_dir):
    job, _ = state.add_job("refresh", {"days": 7})
    state.update_job(job["id"], status="running", pid=os.getpid())  # alive, but not that job
    assert jobs.get(job["id"])["status"] == "failed"


def test_many_askers_at_once_get_one_job(data_dir, monkeypatch):
    spawned = []
    monkeypatch.setattr(jobs, "_spawn", spawned.append)
    with ThreadPoolExecutor(8) as pool:
        found = list(pool.map(lambda _: jobs.start("refresh", {"days": 7})["id"], range(8)))
    assert len(set(found)) == 1 and spawned == [found[0]]


def test_a_job_records_what_it_did(data_dir, monkeypatch):
    job, _ = state.add_job("refresh", {"days": 3})
    monkeypatch.setattr(jobs, "_refresh", lambda doing, args: {"new_games": args["days"]})
    jobs.run(job["id"])
    done = jobs.get(job["id"])
    assert done["status"] == "done" and done["result"] == {"new_games": 3}


def test_a_failed_job_says_why_in_plain_words(data_dir, monkeypatch):
    job, _ = state.add_job("game", {"game_id": "5"})

    def fail(doing, args):
        raise jobs.JobError("That game is a variant.")

    monkeypatch.setattr(jobs, "look_at", fail)
    with pytest.raises(jobs.JobError):
        jobs.run(job["id"])
    assert jobs.get(job["id"])["error"] == "That game is a variant."


def test_the_quick_look_searches_only_what_the_triage_flags():
    g = games.game()
    seen = []

    def evaluate(board, depth):
        ply = board.ply()
        seen.append((depth, ply))
        return games.EVALS[ply], None, []

    rows = quick.look(g, evaluate, triage.flagged)
    deep = [ply for depth, ply in seen if depth == quick.DEEP_DEPTH]
    assert deep == quick.positions_of(triage.flagged(rows)) and 0 < len(deep) < len(games.EVALS)
    assert rows[6]["depth"] == quick.DEEP_DEPTH and rows[0]["depth"] == quick.SCAN_DEPTH
    assert 6 in triage.flagged(rows)


def test_waiting_for_a_job_ends_when_there_is_news(data_dir, monkeypatch):
    from chess_coach.coach import tools

    job, _ = state.add_job("game", {"game_id": "5"})
    monkeypatch.setattr(jobs, "_alive", lambda *_: True)
    state.update_job(job["id"], status="running", pid=os.getpid())
    naps = []

    def nap(seconds):
        naps.append(seconds)
        if len(naps) == 3:
            state.update_job(job["id"], status="failed", error="That game is a variant.")

    monkeypatch.setattr(tools.time, "sleep", nap)
    found = tools.job_status({"job_id": job["id"], "wait": True})
    assert len(naps) == 3 and found["jobs"][0]["status"] == "failed"
    monkeypatch.setattr(tools, "JOB_WAIT_SECONDS", 0)
    state.update_job(job["id"], status="running", error=None)
    assert "wait true" in tools.job_status({"job_id": job["id"], "wait": True})["jobs"][0]["next"]
    assert len(naps) == 3


def test_nobody_waits_minutes_for_new_games(data_dir, monkeypatch):
    """Asked for the last ten games, the coach once said nothing for five minutes while they were analysed."""
    from chess_coach.coach import tools

    job, _ = state.add_job("refresh", {"days": 7})
    monkeypatch.setattr(jobs, "_alive", lambda *_: True)
    state.update_job(job["id"], status="running", pid=os.getpid())
    monkeypatch.setattr(tools.time, "sleep", lambda seconds: pytest.fail("it waited"))
    for args in ({"job_id": job["id"], "wait": True}, {"wait": True}):
        assert tools.job_status(args)["jobs"][0]["next"] == tools.NOT_WAITED_FOR
    assert tools._job_text(jobs.get(job["id"]))["next"] == tools.NOT_WAITED_FOR


def test_the_coach_is_not_told_of_a_job_that_died(built):
    from chess_coach import review

    job, _ = state.add_job("refresh", {"days": 7})
    state.update_job(job["id"], status="running", pid=2**22 + 1)
    assert review.freshness()["running_jobs"] == []


def test_a_job_fetches_the_opening_book_and_does_without_it_when_it_cannot(data_dir, monkeypatch):
    from chess_coach import classify, cluster, events, openings, puzzles

    ran = []

    def no_network(force=False):
        raise OSError("no network")

    monkeypatch.setattr(openings, "download", no_network)
    for step in (events, classify, cluster, puzzles):
        monkeypatch.setattr(step, "run", lambda name=step.__name__, **_: ran.append(name))
    job, _ = state.add_job("refresh", {"days": 7})
    jobs._after_analysis(_doing(job))
    assert len(ran) == 4


def test_a_game_says_how_many_moves_are_done(monkeypatch):
    g, told = games.game(), []
    monkeypatch.setattr(analyse, "evaluate", lambda engine, board, depth: (games.EVALS[board.ply()], None, []))
    analyse.analyse_game(None, g, 18, lambda done, total: told.append((done, total)))
    assert told == [(n, 14) for n in range(1, 15)]


def test_a_first_look_is_answered_at_once():
    """Waiting for the full analysis kept a player waiting four minutes for one reply."""
    from chess_coach.coach import tools

    job = {"id": "j", "kind": "game", "status": "running", "step": "Analysing it in full", "error": None, "total": 0,
           "done": 0, "result": {"game_id": "1", "quick_review": {"moves": [], "opponent": "opp1"}}}  # fmt: skip
    text = tools._job_text(job)
    assert text["result"]["first_look"]["opponent"] == "opp1"
    assert "now" in text["next"] and "wait true" not in text["next"]


def test_checking_puzzles_counts_as_it_goes(data_dir, monkeypatch):
    """This step can take longer than the analysis, and it used to show nothing at all."""
    from chess_coach import puzzles

    for module in ("openings", "events", "classify", "cluster"):
        monkeypatch.setattr(f"chess_coach.{module}.{'refresh' if module == 'openings' else 'run'}", lambda: None)
    monkeypatch.setattr(puzzles, "run", lambda workers, on_progress: on_progress(3, 9))
    job, _ = state.add_job("refresh", {"days": 7})
    jobs._after_analysis(_doing(job))
    now = state.get_job(job["id"])
    assert (now["step"], now["done"], now["total"]) == ("Checking new puzzles from your games", 3, 9)

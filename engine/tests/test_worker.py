"""The computer that does the work of the queue: everybody in turn, what happens when it is killed, and that what it
puts out for one player is nobody else's business."""

import contextlib
import json
import shutil
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace

import pytest

from chess_coach import (  # fmt: skip
    accounts_store,
    analyse,
    classify,
    collect,
    config,
    db,
    endpoints,
    jobs,
    lock,
    newcomer,
    openings,
    postgres,
    published,
    puzzles,
    queries,
    state,
    stockfish,
    worker,
)
from chess_coach import work_queue as q
from tests import queue_world as world
from tests import worker_child
from tests.sites_fake import chess_com_game, lichess_game
from tests.test_one_rule import make_older, reports, stored

pytestmark = pytest.mark.usefixtures("shared")


@pytest.fixture
def folder(tmp_path, monkeypatch, shared, supabase):
    """The worker's folder, and nothing of the network or of Stockfish."""
    monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(tmp_path / "site"))
    monkeypatch.setattr(analyse, "evaluate", worker_child.evaluate)
    monkeypatch.setattr(puzzles, "run", lambda workers, on_progress: None)
    monkeypatch.setattr(newcomer, "PARTS", (1, 2, 3))
    monkeypatch.setattr(openings, "download", lambda force=False: (_ for _ in ()).throw(OSError("no network")))
    monkeypatch.setattr(worker, "_patiently", lambda send: send())
    yield worker.settle_in()
    config.play_all_along(None)


@pytest.fixture
def fetched(folder, sites):
    """Everybody has twelve games on Chess.com."""

    def have(*names: str) -> None:
        for name in names:
            sites.chess_com[name] = worker_child.games_of(name.title())

    have("example_friend")
    return have


class Here:
    """A job's work in this process, done by the time somebody asks."""

    pid = None
    stdin = None

    def __init__(self, job: dict):
        worker.work_on(q.held(job["id"], job["token"]))
        config.play_all_along(None)

    def poll(self) -> int:
        return 0

    def wait(self, timeout: float | None = None) -> int:
        return 0


@pytest.fixture
def no_model(monkeypatch):
    """Whatever could ask Claude or OpenRouter cannot even be loaded: it costs money, and nobody here has agreed to
    their games being sent there."""
    for name in ("claude_agent_sdk", "chess_coach.label", *(f"chess_coach.coach.{part}" for part in ASKS_A_MODEL)):
        monkeypatch.setitem(sys.modules, name, None)
        package, _, module = name.rpartition(".")
        if package in sys.modules:
            monkeypatch.delattr(sys.modules[package], module, raising=False)


ASKS_A_MODEL = ("chat", "openrouter", "paid", "jev")


@pytest.fixture
def one(folder, no_model, monkeypatch):
    """The worker, with each job done in this process. None of what they do may ask a model."""
    monkeypatch.setattr(worker, "_start", Here)
    return worker.Worker()


def work(one: worker.Worker, most: int = 200) -> None:
    """Until there is nothing left to do just now."""
    for _ in range(most):
        one.look()
        if not one.going and not world.rows("SELECT 1 FROM work WHERE status = 'running' OR (status = 'queued' AND "
                                            "not_before <= ?)", time.time()):  # fmt: skip
            return
    pytest.fail("it never came to an end")


def as_the_site(player_id: str):
    return config.playing_as(accounts_store.player(player_id))


# ---------- everybody's games ----------


def test_twenty_people_at_once(one, fetched, supabase, monkeypatch):
    """Everybody has their first game before anybody has a second, and each has only their own."""
    everyone = [world.add(f"acct_0000000p{n:02}", f"friend{n:02}") for n in range(20)]
    fetched(*(f"friend{n:02}" for n in range(20)))
    monkeypatch.setattr(newcomer, "PARTS", (1, 1))
    supabase.buckets["chess-coach"] = False
    supabase.objects |= {"main/manifest.json": b"the owner's", "shared/manifest.json": b"everybody's"}
    for player_id in everyone:
        q.first(player_id)
    order, ready = [], []

    def start(job):
        done = Here(job)
        order.append((job["player_id"], job["part"]))
        ready.append(q.latest(job["player_id"], 1)[0]["result"]["ready"])
        return done

    monkeypatch.setattr(worker, "_start", start)
    while len(order) < 22:
        one.look()
    assert order == [(p, 0) for p in everyone] + [("acct_0000000p00", 1), ("acct_0000000p01", 1)]
    assert ready == [1] * 20 + [2] * 2
    assert supabase.objects["main/manifest.json"] == b"the owner's"
    assert supabase.objects["shared/manifest.json"] == b"everybody's"
    assert {name.split("/")[0] for name in supabase.objects} == {"main", "shared", *everyone}
    for player_id in everyone:
        with as_the_site(player_id), db.connect() as con:
            assert con.execute("SELECT count(*), count(DISTINCT my_color) FROM games").fetchone() == (12, 1)


def test_a_first_job_from_part_to_part(one, fetched, sites):
    world.add("acct_00000000p1", since="2026-01-01")
    sites.chess_com["example_friend"] += [chess_com_game(7, "Example_Friend", "opp", 1_750_000_000)]
    job = q.first("acct_00000000p1")
    steps = []
    for _ in range(9):
        one.look()
        now = q.get("acct_00000000p1", job["id"])
        steps.append((now["status"], now["step"], now["result"]))
        if now["status"] == "done":
            break
    assert [s for i, s in enumerate(steps) if s not in steps[:i]] == [
        ("queued", "1 of 6 games is ready.", {"ready": 1}), ("queued", "3 of 6 games are ready.", {"ready": 3}),
        ("done", "Finished", {"ready": 6}),
    ]  # fmt: skip
    with as_the_site("acct_00000000p1"), db.connect() as con:
        assert con.execute("SELECT count(*) FROM games").fetchone()[0] == 12  # and not the one of the year before
    assert [path.name for path in (config.shared_dir() / "players").iterdir()] == ["acct_00000000p1"]


def test_the_kind_they_play_most_is_theirs_unless_they_chose_one(one, fetched, sites):
    sites.chess_com["example_friend"] = [
        chess_com_game(100 + i, "Example_Friend", "opp", worker_child.NOW - i * 3600, "blitz", worker_child.MOVES)
        for i in range(4)
    ]
    world.add("acct_00000000p1")
    world.add("acct_00000000p2", time_class="bullet")
    q.first("acct_00000000p1")
    q.first("acct_00000000p2")
    work(one)
    assert world.rows("SELECT id, time_class FROM account_players ORDER BY id") == [
        ("acct_00000000p1", "blitz"),
        ("acct_00000000p2", "bullet"),
    ]
    assert q.latest("acct_00000000p1", 1)[0]["result"] == {"ready": 4}
    done = q.latest("acct_00000000p2", 1)[0]
    assert (done["status"], done["result"], done["step"]) == (
        "done", {"ready": 0}, "There are no bullet games on this account yet.")  # fmt: skip


def test_an_account_without_games(one, fetched, sites):
    sites.chess_com["example_friend"] = []
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    work(one)
    done = q.latest("acct_00000000p1", 1)[0]
    assert (done["status"], done["result"]) == ("done", {"ready": 0}) and "no games on this account" in done["step"]
    with as_the_site("acct_00000000p1"), db.connect() as con:  # and their screens can be read
        assert con.execute("SELECT count(*) FROM games").fetchone()[0] == 0


def test_an_account_that_was_empty_gets_the_kind_that_is_played_there_later(one, fetched, sites):
    """Their first job found no games to go by, and it does not run again."""
    sites.chess_com["example_friend"] = []
    world.add("acct_00000000p1")
    world.add("acct_00000000p2", time_class="bullet")
    q.first("acct_00000000p1")
    q.first("acct_00000000p2")
    work(one)
    sites.chess_com["example_friend"] = [
        chess_com_game(100 + i, "Example_Friend", "opp", worker_child.NOW - i * 3600, "blitz", worker_child.MOVES)
        for i in range(4)
    ]
    q.refresh("acct_00000000p1")
    q.refresh("acct_00000000p2")
    work(one)
    assert world.rows("SELECT id, time_class FROM account_players ORDER BY id") == [
        ("acct_00000000p1", "blitz"),
        ("acct_00000000p2", "bullet"),  # which they chose
    ]
    assert [q.latest(p, 1)[0]["step"] for p in ("acct_00000000p1", "acct_00000000p2")] == ["4 more games came in."] * 2
    assert (looked_at("acct_00000000p1"), looked_at("acct_00000000p2")) == (["100", "101", "102", "103"], [])


def looked_at(player_id: str) -> list[str]:
    with as_the_site(player_id), db.connect() as con:
        return [r[0] for r in con.execute("SELECT DISTINCT game_id FROM moves ORDER BY 1").fetchall()]


def turns(one, player_id: str, most: int = 9) -> list[str]:
    """What the newest job says after each look of the worker, until it has ended."""
    said = []
    for _ in range(most):
        one.look()
        job = q.latest(player_id, 1)[0]
        said += [job["step"]] if job["step"] not in said else []
        if job["status"] in ("done", "failed"):
            return said
    pytest.fail(f"it never came to an end: {said}")


def more_games(first: int, count: int, kind: str = "rapid", moves: str = worker_child.MOVES) -> list[dict]:
    """Newer than those of `games_of`."""
    return [
        chess_com_game(first + i, "Example_Friend", "opp", worker_child.NOW + (i + 1) * 3600, kind, moves)
        for i in range(count)
    ]


def test_a_refresh_looks_at_the_newest_three_once_there_are_enough(one, fetched, sites, monkeypatch):
    monkeypatch.setattr(newcomer, "PARTS", (1, 2, 17))
    sites.chess_com["example_friend"] = worker_child.games_of("Example_Friend", 25)
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    work(one)
    before = q.version("acct_00000000p1")
    q.refresh("acct_00000000p1")
    assert turns(one, "acct_00000000p1") == ["There are no new games."]
    sites.chess_com["example_friend"] += more_games(200, 5)
    world.change("UPDATE work SET updated_at = 1 WHERE kind = 'refresh'")
    q.refresh("acct_00000000p1")
    assert turns(one, "acct_00000000p1") == ["5 more games came in."]
    done = q.latest("acct_00000000p1", 1)[0]
    assert (done["kind"], done["result"]["new_games"], done["error"]) == ("refresh", 5, None)
    assert q.version("acct_00000000p1") != before
    with as_the_site("acct_00000000p1"), db.connect() as con:
        assert con.execute("SELECT count(*) FROM games").fetchone()[0] == 30
    assert looked_at("acct_00000000p1") == [str(n) for n in range(100, 120)] + ["202", "203", "204"]


@pytest.fixture
def three_of_many(one, fetched, sites, monkeypatch):
    """Somebody with 25 games, of which their first job has looked at the newest three."""
    monkeypatch.setattr(newcomer, "PARTS", (1, 2))
    sites.chess_com["example_friend"] = worker_child.games_of("Example_Friend", 25)
    q.first(world.add("acct_00000000p1"))
    work(one)
    assert looked_at("acct_00000000p1") == ["100", "101", "102"]
    return "acct_00000000p1"


def test_a_refresh_goes_on_in_turns_until_there_are_enough_to_see_a_pattern(one, three_of_many, sites):
    q.refresh(three_of_many)
    one.look()
    asked = len(sites.asked)
    assert turns(one, three_of_many) == [
        "13 of 20 games are ready.",
        "There are no new games, but 20 of your rapid games are ready now.",
    ]
    assert looked_at(three_of_many) == [str(n) for n in range(100, 120)]
    assert len(sites.asked) == asked, "they were fetched in the first turn"


def test_a_refresh_with_nothing_new_brings_older_tables_along(one, fetched, monkeypatch):
    """They were made and put out before a game's accuracy was counted as it is now, and nothing is classified again."""
    monkeypatch.setattr(newcomer, "PARTS", (1, 2, 9))  # all twelve
    q.first(world.add("acct_00000000p1"))
    work(one)
    with as_the_site("acct_00000000p1"):
        right = reports()
        make_older()
        published.keep_version(version := published.publish_player())
        world.change("UPDATE shelves SET version = ?", version)
        assert stored() != right
    monkeypatch.setattr(classify, "run", lambda: pytest.fail("there is nothing to classify"))
    q.refresh("acct_00000000p1")
    assert turns(one, "acct_00000000p1") == ["There are no new games."]
    with as_the_site("acct_00000000p1"):
        assert reports() == right and stored() == right
        assert published.version_here() == q.version("acct_00000000p1")


def test_a_refresh_says_how_many_are_ready_once_the_site_has_them(one, three_of_many, sites, on_the_site):
    """From its first turn on, together with the games that came in, and also when none of those counts."""
    sites.chess_com["example_friend"] += more_games(200, 2, "blitz")
    q.refresh(three_of_many)
    told = []
    while q.active(three_of_many):
        one.look()
        here = on_the_site(three_of_many)
        told.append((jobs.shown(q.latest(three_of_many, 1)[0])["ready"], len(here.looked_at), len(here.games)))
    assert told == [(3, 3, 27), (13, 13, 27), (20, 20, 27)]


def test_nothing_is_said_to_be_ready_before_the_site_has_it(one, three_of_many, sites, monkeypatch):
    sites.chess_com["example_friend"] += more_games(200, 2)
    q.refresh(three_of_many)
    ready, publish = [], published.publish_player

    def noted():
        ready.append(jobs.shown(q.latest(three_of_many, 1)[0])["ready"])
        return publish()

    monkeypatch.setattr(published, "publish_player", noted)
    one.look()
    assert ready[0] is None and jobs.shown(q.latest(three_of_many, 1)[0])["ready"] == 5


def test_a_refresh_that_fetches_once_more_counts_anew(one, three_of_many, sites, monkeypatch):
    q.refresh(three_of_many)
    one.look()
    world.change("UPDATE work SET updated_at = 1 WHERE kind = 'refresh'")
    q.refresh(three_of_many)
    ready, run = [], collect.run
    monkeypatch.setattr(
        collect, "run", lambda **how: ready.append(jobs.shown(q.latest(three_of_many, 1)[0])["ready"]) or run(**how)
    )
    one.look()
    assert ready == [None] and jobs.shown(q.latest(three_of_many, 1)[0])["ready"] == 3


def test_older_games_are_looked_at_too_while_there_are_few(one, fetched, sites, monkeypatch):
    monkeypatch.setattr(newcomer, "PARTS", (1, 2))
    older = worker_child.NOW - 200 * 86_400
    sites.chess_com["example_friend"] = worker_child.games_of("Example_Friend", 3) + [
        chess_com_game(300 + i, "Example_Friend", "opp", older - i * 3600, moves=worker_child.MOVES) for i in range(4)
    ]
    q.first(world.add("acct_00000000p1", since="2026-10-01"))
    work(one)
    assert looked_at("acct_00000000p1") == ["100", "101", "102"]
    world.change("UPDATE account_players SET since = '2026-01-01'")
    q.older_games("acct_00000000p1", "2026-01-01")
    assert turns(one, "acct_00000000p1") == ["3 of 7 games are ready.", "4 more games came in."]
    assert looked_at("acct_00000000p1") == ["100", "101", "102", "300", "301", "302", "303"]


def test_the_further_games_are_left_to_a_first_job_that_is_not_finished(one, fetched):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    one.look()
    q.refresh("acct_00000000p1")
    assert turns(one, "acct_00000000p1") == ["There are no new games, but 3 of your rapid games are ready now."]
    [first] = q.active("acct_00000000p1")
    assert (first["kind"], first["status"]) == ("first", "queued")


def test_another_kind_of_game_is_looked_at_as_soon_as_it_counts(one, three_of_many, sites):
    sites.chess_com["example_friend"] += more_games(200, 5, "blitz")
    q.refresh(three_of_many)
    work(one)
    world.change("UPDATE account_players SET time_class = 'blitz'")
    q.refresh(three_of_many)
    assert turns(one, three_of_many)[-1] == "There are no new games, but 5 of your blitz games are ready now."
    assert looked_at(three_of_many)[-5:] == ["200", "201", "202", "203", "204"]


def test_a_game_that_cannot_be_looked_at_keeps_nobody_busy_for_ever(one, fetched, sites):
    sites.chess_com["example_friend"] = worker_child.games_of("Example_Friend", 6)
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    work(one)
    sites.chess_com["example_friend"] += more_games(200, 1, moves="1. Zz9")
    q.refresh("acct_00000000p1")
    assert turns(one, "acct_00000000p1") == ["6 of 7 games are ready.", "1 more game came in."]
    assert looked_at("acct_00000000p1") == ["100", "101", "102", "103", "104", "105"]


def test_a_refresh_that_was_tried_again_still_says_how_many_came_in(one, fetched, sites, monkeypatch):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    work(one)
    sites.chess_com["example_friend"] += more_games(200, 5)
    q.refresh("acct_00000000p1")
    with monkeypatch.context() as patch:
        patch.setattr(analyse, "run", lambda **_: (_ for _ in ()).throw(ZeroDivisionError))
        one.look()
    assert q.active("acct_00000000p1")[0]["status"] == "queued"
    world.change("UPDATE work SET not_before = 0")
    assert turns(one, "acct_00000000p1")[-1] == "5 more games came in."


def test_one_game_that_somebody_asks_for(one, fetched):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    work(one)
    q.game("acct_00000000p1", "110")
    q.game("acct_00000000p1", "999")
    work(one)
    by_game = {job["args"].get("game_id"): job for job in q.latest("acct_00000000p1", 3)}
    assert (by_game["110"]["status"], by_game["110"]["result"]["ready"]) == ("done", 1)
    assert by_game["999"]["status"] == "failed" and "not among your games" in by_game["999"]["error"]
    with as_the_site("acct_00000000p1"), db.connect() as con:
        assert con.execute("SELECT count(*) FROM moves WHERE game_id = '110'").fetchone()[0] == 12


# ---------- the site ----------


def test_the_site_shows_a_part_at_the_next_request(one, fetched, supabase, tmp_path, monkeypatch):
    supabase.objects["shared/manifest.json"] = json.dumps({"files": {}, "library": None}).encode()
    world.add("acct_00000000p1", time_class="blitz")
    world.change("UPDATE account_players SET time_class = 'rapid'")
    q.first("acct_00000000p1")
    seen, asked = [], []
    download = published.supabase.download
    monkeypatch.setattr(published.supabase, "download", lambda name, **how: asked.append(name) or download(name, **how))
    while q.active("acct_00000000p1"):
        one.look()
        with pytest.MonkeyPatch.context() as site:
            site.setenv("CHESS_COACH_DATA_DIR", str(tmp_path / "hosted"))
            site.setenv("CHESS_COACH_HOSTED", "1")
            with as_the_site("acct_00000000p1"):
                asked.clear()
                published.ensure()
                with db.connect() as con:
                    seen.append(con.execute("SELECT count(DISTINCT game_id) FROM moves").fetchone()[0])
                assert config.time_class() == "rapid"
                assert jobs.get(q.latest("acct_00000000p1", 1)[0]["id"])["result"]["ready"] == seen[-1]
                asked.clear()
                published.ensure()
                assert asked == []  # nothing is asked of the storage while there is nothing new
                with pytest.raises(jobs.UnknownJobError):
                    jobs.get("job_other")
    assert sorted(set(seen)) == [1, 3, 6]


def test_the_site_goes_on_with_what_it_has(folder, supabase, monkeypatch):
    shelf = published._Shelf("acct_00000000p1")
    looks = []

    def update(timeout):
        looks.append(timeout)
        if supabase.away:
            raise published.NotPublishedError("away")
        shelf.manifest = {}

    monkeypatch.setattr(shelf, "_update", update)
    shelf.ensure_version("v1")
    shelf.ensure_version("v1")
    assert len(looks) == 1
    supabase.away = True
    shelf.ensure_version("v2")
    shelf.ensure_version("v2")  # and does not ask at every request
    assert len(looks) == 2 and shelf.heard == "v1"
    with pytest.raises(published.NotPublishedError):  # what is here was of a name that is linked no more
        shelf.ensure_version(None)
    assert shelf.manifest is None


def test_removing_somebody_leaves_nothing_anywhere(one, fetched, supabase):
    fetched("other_friend")
    for player_id, name in (("acct_00000000p1", "example_friend"), ("acct_00000000p2", "other_friend")):
        world.add(player_id, name)
        q.first(player_id)
    work(one)
    theirs = {name: body for name, body in supabase.objects.items() if name.startswith("acct_00000000p2/")}
    q.remove("acct_00000000p1")
    published.remove("acct_00000000p1")
    supabase.objects["acct_00000000p1/late"] = b"from a part that was going on"
    work(one)
    assert {
        name: body for name, body in supabase.objects.items() if not name.startswith("acct_00000000p2/")
    } == {} and theirs
    assert [path.name for path in (config.shared_dir() / "players").iterdir()] == ["acct_00000000p2"]
    left = [path for path in config.shared_dir().rglob("*") if path.is_file() and b"example_friend" in _bytes(path)]
    assert left == [] and world.rows("SELECT count(*) FROM work WHERE player_id = 'acct_00000000p1'") == [(0,)]


def _schemas() -> set[str]:
    return {name for (name,) in world.rows("SELECT nspname FROM pg_namespace WHERE left(nspname, 12) = 'chess_coach_'")}


def test_what_somebody_saved_goes_with_the_account_and_not_with_the_name(one, fetched):
    """The tables of whoever is gone also when a part that was going on has made them again."""
    stays, goes = "acct_00000000p1", "acct_00000000p2"
    for player_id in (stays, goes):
        world.add(player_id)
        with as_the_site(player_id):
            state.add_memory("goal", "win")
        q.remove(player_id)
    world.change("UPDATE account_players SET username = '' WHERE id = ?", stays)
    world.change("UPDATE accounts SET deleted_at = 1 WHERE id = ?", f"account_{goes}")
    work(one)
    assert _schemas() == {f"chess_coach_{stays}"}


def test_what_is_left_of_people_who_are_gone_goes_within_the_hour(one, fetched, supabase, monkeypatch):
    """From the worker's folder, the bucket and the database, between two jobs and never under one."""
    here, gone = world.add("acct_00000000p1"), "acct_00000000p9"
    q.first(here)
    work(one)
    kept = dict(supabase.objects)
    with config.playing_as(config.Player(gone, "", None, worker.folder_of(gone), added_here=True)):
        state.add_memory("goal", "win")
    supabase.objects |= {f"{gone}/manifest.json": b"{}", "main/manifest.json": b"the owner's"}
    for name in (gone, "friend"):
        worker.folder_of(name).mkdir(parents=True)
    one.look()
    assert worker.folder_of(gone).exists(), "it was looked at a moment ago"

    one._last.clear()
    going = worker._Going({"player_id": here, "priority": 0} | {"id": "job", "token": "t"}, SimpleNamespace(
        pid=None, stdin=None, poll=lambda: None, wait=lambda timeout=None: 0))  # fmt: skip
    one.going = going
    one.look()
    assert one.going is going and worker.folder_of(gone).exists(), "a job is going on"
    one.going = None
    supabase.away = True
    one.look()
    assert worker.folder_of(gone).exists() and one.look() is None, "storage that is away ends nothing"
    supabase.away = False
    one._last.clear()
    one.look()
    assert sorted(path.name for path in (config.shared_dir() / "players").iterdir()) == [here, "friend"]
    assert supabase.objects == kept | {"main/manifest.json": b"the owner's"} and _schemas() <= {f"chess_coach_{here}"}
    assert q.version(here)


def _bytes(path) -> bytes:
    try:
        return path.read_bytes().lower()
    except PermissionError:  # the lock of the site's requests
        return b""


def test_the_files_go_after_the_manifest_and_never_the_owners(folder, supabase, monkeypatch):
    supabase.objects |= {f"acct_00000000p1/{name}": b"x" for name in ("coach.1.gz", "manifest.json", "stats.1.gz")}
    gone = []
    delete = published.supabase.delete
    monkeypatch.setattr(published.supabase, "delete", lambda names: gone.append(names) or delete(names))
    published.remove("acct_00000000p1")
    published.remove("acct_00000000p1")
    assert (
        gone[:2] == [["acct_00000000p1/manifest.json"], ["acct_00000000p1/coach.1.gz", "acct_00000000p1/stats.1.gz"]]
        and supabase.objects == {}
    )
    monkeypatch.setenv("CHESS_COACH_MORE_PLAYERS", '[{"id": "friend", "username": "example_friend"}]')
    for player_id in ("main", "shared", "friend"):
        with pytest.raises(ValueError, match="not an account's"):
            published.remove(player_id)


# ---------- what goes wrong ----------


def test_a_worker_with_an_empty_disk_goes_on_from_the_shelf(one, fetched, monkeypatch):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    one.look()
    worker.folder_of("acct_00000000p1").rename(config.shared_dir() / "lost")
    looked = []
    look = newcomer._look
    monkeypatch.setattr(newcomer, "_look", lambda game, *rest: looked.append(game["game_id"]) or look(game, *rest))
    work(one)
    assert q.latest("acct_00000000p1", 1)[0]["result"] == {"ready": 6} and looked == ["101", "102"]


@pytest.fixture
def on_the_site(supabase, tmp_path):
    """What a server of the site that has just started finds of a player: the games, those that were looked at, their
    rating and when they were fetched."""
    supabase.objects["shared/manifest.json"] = json.dumps({"files": {}, "library": None}).encode()

    def look(player_id: str) -> SimpleNamespace:
        published.forget()
        with pytest.MonkeyPatch.context() as site, tempfile.TemporaryDirectory(dir=tmp_path) as fresh:
            site.setenv("CHESS_COACH_DATA_DIR", fresh)
            site.setenv("CHESS_COACH_HOSTED", "1")
            with as_the_site(player_id):
                published.ensure()
                with db.connect() as con:
                    games = {r[0] for r in con.execute("SELECT game_id FROM games").fetchall()}
                    looked = {r[0] for r in con.execute("SELECT DISTINCT game_id FROM moves").fetchall()}
                return SimpleNamespace(
                    games=games, looked_at=looked, rating=queries.rating(), fetched_at=queries.fetched_at()
                )

    return look


@pytest.fixture
def elsewhere(tmp_path, monkeypatch):
    """Do the block as the worker of another computer, with a folder of its own."""

    @contextlib.contextmanager
    def there():
        with monkeypatch.context() as other:
            other.setenv("CHESS_COACH_DATA_DIR", str(tmp_path / "other"))
            worker.settle_in()
            yield

    return there


SIX = {"100", "101", "102", "103", "104", "105"}


def test_two_computers_in_turn_lose_nothing_that_the_other_found(one, fetched, on_the_site, elsewhere):
    q.first(world.add("acct_00000000p1"))
    work(one)
    with elsewhere():
        q.game("acct_00000000p1", "110")
        work(one)
    assert on_the_site("acct_00000000p1").looked_at == SIX | {"110"}
    q.game("acct_00000000p1", "111")
    work(one)
    assert on_the_site("acct_00000000p1").looked_at == SIX | {"110", "111"}


def test_games_that_another_computer_fetched_stay(one, fetched, sites, on_the_site, elsewhere):
    """Also in a part that fetches nothing by itself, on a computer whose games from the site are older."""
    q.first(world.add("acct_00000000p1"))
    one.look()
    sites.chess_com["example_friend"] += more_games(200, 1)
    with elsewhere():
        q.refresh("acct_00000000p1")
        one.look()
    assert "200" in on_the_site("acct_00000000p1").looked_at
    work(one)
    found = on_the_site("acct_00000000p1")
    assert len(found.games) == 13 and "200" in found.looked_at


@pytest.mark.parametrize("says_which", [True, False])
def test_an_old_folder_is_not_put_out_again(one, fetched, on_the_site, tmp_path, says_which):
    q.first(world.add("acct_00000000p1"))
    one.look()
    theirs = worker.folder_of("acct_00000000p1")
    shutil.copytree(theirs, tmp_path / "old")
    work(one)
    shutil.rmtree(theirs)
    shutil.copytree(tmp_path / "old", theirs)
    if not says_which:  # it is from before a worker wrote down which version its tables are
        (theirs / "shelf.version").unlink(missing_ok=True)
    q.game("acct_00000000p1", "110")
    work(one)
    assert on_the_site("acct_00000000p1").looked_at == SIX | {"110"}


def test_nothing_of_an_account_that_another_computer_took_away_comes_back(one, fetched, sites, on_the_site, elsewhere):
    q.first(world.add("acct_00000000p1"))
    work(one)
    with elsewhere():
        q.remove("acct_00000000p1")
        work(one)
    sites.chess_com["other_friend"] = [
        chess_com_game(300 + i, "Other_Friend", "opp", worker_child.NOW - i * 3600, moves=worker_child.MOVES)
        for i in range(2)
    ]
    world.change("UPDATE account_players SET username = 'other_friend'")
    q.first("acct_00000000p1")
    work(one)
    found = on_the_site("acct_00000000p1")
    assert found.games == found.looked_at == {"300", "301"}


def test_one_game_on_an_empty_disk_changes_neither_the_rating_nor_when_they_were_fetched(one, fetched, on_the_site):
    q.first(world.add("acct_00000000p1"))
    work(one)
    before = on_the_site("acct_00000000p1")
    assert before.rating["value"] == 1134 and before.fetched_at
    shutil.rmtree(worker.folder_of("acct_00000000p1"))
    q.game("acct_00000000p1", "110")
    work(one)
    after = on_the_site("acct_00000000p1")
    assert after.looked_at == before.looked_at | {"110"}
    assert (after.rating, after.fetched_at) == (before.rating, before.fetched_at)


@pytest.fixture(params=["chess.com", "lichess"])
def over_months(request, one, sites):
    """Somebody with 25 games in five months."""
    ended = [worker_child.NOW - i * 6 * 86_400 for i in range(25)]
    if request.param == "lichess":
        found = [lichess_game(f"{100 + i:08}", "Example_Friend", "opp", at) for i, at in enumerate(ended)]
        sites.lichess["example_friend"] = found
    else:
        found = [chess_com_game(100 + i, "Example_Friend", "opp", at) for i, at in enumerate(ended)]
        sites.chess_com["example_friend"] = found
    return world.add("acct_00000000p1", site=request.param, since="2026-01-01")


def stopping(monkeypatch, months: int):
    """In the block a fetch stops once it has kept the games of so many months."""
    save, kept = collect.save, []

    def until_then(path, data):
        if path.parent.name == "games":
            if len(kept) == months:
                raise OSError("the computer was switched off")
            kept.append(path)
        save(path, data)

    @contextlib.contextmanager
    def block():
        with monkeypatch.context() as patch:
            patch.setattr(collect, "save", until_then)
            yield

    return block()


def games_after_each_look(one, player_id: str, on_the_site) -> list[set[str]]:
    """Which games the site has, from now until nothing of this player waits any more."""
    seen = [on_the_site(player_id).games]
    for _ in range(9):
        if not q.active(player_id):
            return seen
        world.change("UPDATE work SET not_before = 0")
        one.look()
        seen.append(on_the_site(player_id).games)
    pytest.fail("it never came to an end")


@pytest.mark.parametrize("months", [0, 1])
@pytest.mark.parametrize("kind", ["first", "refresh"])
def test_a_later_fetch_that_was_cut_short_takes_no_game_off_the_site(
    one, over_months, on_the_site, monkeypatch, kind, months
):
    monkeypatch.setattr(newcomer, "PARTS", (1, 1, 2, 2) if kind == "first" else (1, 1))
    q.first(over_months)
    if kind == "refresh":
        work(one)
        q.refresh(over_months)
    one.look()
    everything = on_the_site(over_months).games
    assert len(everything) == 25 and q.active(over_months)[0]["kind"] == kind
    shutil.rmtree(worker.folder_of(over_months))
    with stopping(monkeypatch, months):
        one.look()
    assert q.active(over_months)[0]["step"].startswith(worker.STOPPED)
    seen = games_after_each_look(one, over_months, on_the_site)
    assert [len(games) for games in seen] == [25] * len(seen) and seen[-1] == everything
    done = q.latest(over_months, 1)[0]
    assert (done["kind"], done["status"], len(looked_at(over_months))) == (kind, "done", 6 if kind == "first" else 20)


@pytest.mark.parametrize("over_months", ["lichess"], indirect=True)
def test_the_quick_first_part_takes_no_game_off_the_site(one, over_months, on_the_site, monkeypatch):
    """It is tried again on an empty disk, after a refresh has brought in all the games."""
    monkeypatch.setattr(collect, "ENOUGH", 3)
    q.first(over_months)
    with monkeypatch.context() as patch:
        patch.setattr(newcomer, "_look", lambda *_: (_ for _ in ()).throw(ZeroDivisionError))
        one.look()
    q.refresh(over_months)
    one.look()
    assert q.latest(over_months, 1)[0]["status"] == "done" and q.active(over_months)[0]["kind"] == "first"
    shutil.rmtree(worker.folder_of(over_months))
    assert {len(games) for games in games_after_each_look(one, over_months, on_the_site)} == {25}


@pytest.mark.parametrize("over_months", ["lichess"], indirect=True)
def test_the_first_part_waits_only_for_the_newest_games_of_lichess(one, over_months, on_the_site, monkeypatch):
    monkeypatch.setattr(collect, "ENOUGH", 3)
    q.first(over_months)
    one.look()
    assert [len(games) for games in games_after_each_look(one, over_months, on_the_site)] == [3, 25, 25]


# ---------- as many games as they asked for ----------


@pytest.fixture(params=["chess.com", "lichess"])
def playing(request, one, sites, monkeypatch):
    """Gives `example_friend` games on a site, each so many days before the last, with the kind it is, and a player who
    asks for so many of them. The first fetch brings only the newest few."""
    monkeypatch.setattr(collect, "ENOUGH", 5)
    monkeypatch.setattr(collect, "MOST_MONTHS", 1)

    def have(*games: tuple[int, str], asked: int | None, since: str | None = None) -> str:
        ended = [(n, worker_child.NOW - days * 86_400, kind) for n, (days, kind) in enumerate(games)]
        if request.param == "lichess":
            sites.lichess["example_friend"] = [
                lichess_game(f"{100 + n:08}", "Example_Friend", "opp", at, speed=kind) for n, at, kind in ended
            ]
        else:
            sites.chess_com["example_friend"] = [
                chess_com_game(100 + n, "Example_Friend", "opp", at, kind, worker_child.MOVES) for n, at, kind in ended
            ]
        return world.add("acct_00000000p1", site=request.param, since=since, games_asked=asked)

    return have


def numbers(player_id: str) -> list[int]:
    """Which of those games are analysed: 0 is the newest."""
    return [int(game_id) - 100 for game_id in looked_at(player_id)]


def since_of(player_id: str) -> str:
    return world.rows("SELECT since FROM account_players WHERE id = ?", player_id)[0][0]


@pytest.mark.parametrize(("asked", "parts"), [
    (None, [1, 3, 6]), (5, [1, 3, 5]), (11, [1, 3, 6, 9, 11]),
])  # fmt: skip
def test_as_many_of_the_newest_games_as_they_asked_for_in_parts(one, fetched, sites, monkeypatch, asked, parts):
    monkeypatch.setattr(newcomer, "PARTS", (1, 2, 3))
    sites.chess_com["example_friend"] = worker_child.games_of("Example_Friend", 14)
    q.first(world.add("acct_00000000p1", games_asked=asked))
    ready = []
    while q.active("acct_00000000p1"):
        one.look()
        ready.append(q.latest("acct_00000000p1", 1)[0]["result"]["ready"])
    assert ready == parts
    assert numbers("acct_00000000p1") == list(range(parts[-1]))


BREAK = [(n * 2, "rapid") for n in range(4)] + [(400 + n * 20, "blitz" if n % 3 == 0 else "rapid") for n in range(16)]
RAPID = [n for n, (_, kind) in enumerate(BREAK) if kind == "rapid"]


def test_games_from_before_a_long_break_count_too(one, playing):
    """Of the kind they play most, also when others come between, and no more are fetched than that takes."""
    who = playing(*BREAK, asked=8)
    q.first(who)
    work(one)
    assert numbers(who) == RAPID[:8]
    with as_the_site(who), db.connect() as con:
        oldest, here = con.execute("SELECT min(end_time), count(*) FROM games").fetchone()
    assert RAPID[7] < here < len(BREAK) - 5
    assert since_of(who) <= f"{oldest:%Y-%m-%d}" < "2026-01-01"


def test_the_first_game_does_not_wait_for_those_from_long_ago(one, playing, sites):
    who = playing(*BREAK, asked=8)
    q.first(who)
    one.look()
    first = q.latest(who, 1)[0]
    assert (first["status"], first["result"], numbers(who)) == ("queued", {"ready": 1}, [0])
    assert not any("until" in url or "2024" in url for url in map(str, sites.asked))


def test_an_account_with_fewer_games_than_they_asked_for(one, playing):
    who = playing(*((n * 40, "rapid") for n in range(6)), asked=8)
    q.first(who)
    work(one)
    done = q.latest(who, 1)[0]
    assert (done["status"], done["error"], done["result"]) == ("done", None, {"ready": 6})
    assert numbers(who) == list(range(6))
    assert since_of(who) == config.FIRST_DAY.isoformat()  # which says that there is nothing older


@pytest.fixture
def after_variants(playing, sites):
    """The same as `playing`, with a variant for so many of the newest games."""

    def have(*games: tuple[int, str], variants: int, asked: int | None) -> str:
        who = playing(*games, asked=asked)
        for game in sites.chess_com.get("example_friend", [])[:variants]:
            game["rules"] = "crazyhouse"
        for game in sites.lichess.get("example_friend", [])[:variants]:
            game["variant"] = "crazyhouse"
        return who

    return have


@pytest.mark.parametrize("chosen", ["rapid", "bullet"])
def test_older_games_are_looked_at_when_the_newest_are_all_variants(one, after_variants, on_the_site, chosen):
    """Also for somebody who has said which kind counts. The others get the kind that they play most."""
    usual = [(300 + n * 20, "bullet" if n % 4 == 3 else "blitz") for n in range(20)]
    who = after_variants(*((n * 20, "rapid") for n in range(12)), *usual, variants=12, asked=4)
    world.change("UPDATE account_players SET time_class = ?", chosen)
    q.first(who)
    one.look()
    kind = "blitz" if chosen == "rapid" else chosen
    theirs = [12 + n for n, (_, played) in enumerate(usual) if played == kind]
    first = q.latest(who, 1)[0]
    assert (first["status"], first["result"], numbers(who)) == ("queued", {"ready": 1}, theirs[:1])
    work(one)
    done = q.latest(who, 1)[0]
    assert (done["status"], done["result"], numbers(who)) == ("done", {"ready": 4}, theirs[:4])
    assert world.rows("SELECT time_class FROM account_players") == [(kind,)]
    assert len(on_the_site(who).games) < 32, "no more are fetched than that takes"


@pytest.mark.parametrize(("most", "here", "since"), [(5000, [40], "2007-01-01"), (15, range(15, 20), "2026-")])
def test_an_account_with_nothing_but_variants_is_told_so_at_once(
    one, after_variants, sites, monkeypatch, most, here, since
):
    """Everything is looked through once, and no more than the most that anybody gets."""
    monkeypatch.setattr(collect, "MOST", most)
    who = after_variants(*((n * 20, "blitz") for n in range(40)), variants=40, asked=20)
    q.first(who)
    one.look()
    done = q.latest(who, 1)[0]
    assert (done["status"], done["error"], done["result"]) == ("done", None, {"ready": 0})
    assert "standard chess" in done["step"] and "variants" in done["step"]
    with as_the_site(who), db.connect() as con:
        assert con.execute("SELECT count(*) FROM games").fetchone()[0] in here
    assert since_of(who).startswith(since)
    assert len(sites.asked) < 40
    asked = len(sites.asked)
    work(one)
    assert len(sites.asked) == asked and not q.active(who)


def test_an_account_without_games_is_told_so_whatever_number_was_asked_for(one, playing):
    who = playing(asked=20)
    q.first(who)
    one.look()
    done = q.latest(who, 1)[0]
    assert (done["status"], done["result"]) == ("done", {"ready": 0}) and "no games on this account" in done["step"]


def test_another_computer_goes_on_with_the_same_number(one, playing, on_the_site):
    who = playing(*BREAK, asked=8)
    q.first(who)
    for _ in range(3):
        one.look()
    before = on_the_site(who)
    assert 1 < len(before.looked_at) < 8
    shutil.rmtree(worker.folder_of(who))
    work(worker.Worker())
    after = on_the_site(who)
    assert numbers(who) == RAPID[:8] and before.games <= after.games


@pytest.mark.parametrize("since", [None, "2026-11-01"])
def test_more_games_later_are_only_the_missing_ones(one, playing, monkeypatch, since):
    """Also for somebody who chose a day when they came, and has fewer games since then."""
    who = playing(*((n * 40, "rapid") for n in range(20)), asked=None if since else 5, since=since)
    q.first(who)
    work(one)
    before = numbers(who)
    assert len(before) < 6
    looked = []
    run = analyse.run
    monkeypatch.setattr(analyse, "run", lambda **how: looked.extend(how["game_ids"]) or run(**how))
    accounts_store.change_player(who, games_asked=11)
    work(one)
    assert numbers(who) == list(range(11))
    assert sorted(int(game_id) - 100 for game_id in looked) == list(range(len(before), 11))
    assert q.latest(who, 1)[0]["result"] == {"ready": 11}
    assert since_of(who) < "2026-01-01"


def test_older_games_are_on_the_screens_also_when_none_is_of_the_kind_that_counts(
    one, playing, on_the_site, monkeypatch
):
    """Also when the work stopped after they were fetched and before they were shown: the next try shows them."""
    who = playing(*((n * 40, "rapid") for n in range(20)), asked=5)
    q.first(who)
    work(one)
    assert len(on_the_site(who).games) < 20
    world.change("UPDATE account_players SET time_class = 'bullet'")
    accounts_store.change_player(who, games_asked=11)
    with monkeypatch.context() as patch:
        patch.setattr(jobs, "show_games", lambda: (_ for _ in ()).throw(ZeroDivisionError))
        one.look()
    assert q.active(who)[0]["status"] == "queued" and len(on_the_site(who).games) < 20
    world.change("UPDATE work SET not_before = 0")
    work(one)
    done = q.latest(who, 1)[0]
    assert (done["status"], done["result"], done["step"]) == (
        "done", {"ready": 0}, "There are no bullet games on this account yet.")  # fmt: skip
    assert since_of(who) == config.FIRST_DAY.isoformat()
    assert len(on_the_site(who).games) == 20


def test_whoever_asks_for_more_waits_behind_a_new_player(one, fetched, monkeypatch):
    fetched("friend_two")
    old, new = world.add("acct_00000000p1", games_asked=3), world.add("acct_00000000p2", "friend_two")
    q.first(old)
    work(one)
    accounts_store.change_player(old, games_asked=6)
    q.first(new)
    order = []
    monkeypatch.setattr(worker, "_start", lambda job: order.append(job["player_id"]) or Here(job))
    work(one)
    assert order[0] == new and old in order


def test_what_was_found_in_a_part_that_was_cut_short_is_not_looked_for_again(one, fetched, monkeypatch):
    q.first(world.add("acct_00000000p1"))
    one.look()
    one.look()
    searched = []
    evaluate = analyse.evaluate
    monkeypatch.setattr(analyse, "evaluate", lambda *of: searched.append(of) or evaluate(*of))
    with monkeypatch.context() as patch:
        patch.setattr(jobs, "name_mistakes", lambda _: (_ for _ in ()).throw(ZeroDivisionError))
        one.look()
    assert searched and q.active("acct_00000000p1")[0]["result"] == {"ready": 3}
    searched.clear()
    world.change("UPDATE work SET not_before = 0")
    work(one)
    assert searched == [] and q.latest("acct_00000000p1", 1)[0]["result"] == {"ready": 6}


@pytest.mark.parametrize(("breaks", "told", "again"), [
    (lambda: endpoints.SiteError("Chess.com could not answer just now. Try again in a minute."),
     "Chess.com could not answer just now.", True),
    (lambda: endpoints.NotThereError("Chess.com has nothing by that name."), "nothing by that name", False),
    (lambda: stockfish.EngineFailedError("Stockfish was not found on this computer.", "Run `npm ci`."),
     "Stockfish gave no answer.", True),
    (lambda: ZeroDivisionError("C:/a/path"), "stopped with an error", True),
])  # fmt: skip
def test_what_went_wrong_is_told_in_words(one, fetched, monkeypatch, breaks, told, again):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")

    def fail(**_):
        raise breaks()

    monkeypatch.setattr(collect, "run", fail)
    one.look()
    job = q.latest("acct_00000000p1", 1)[0]
    assert told in (job["step"] if again else job["error"]) and "path" not in job["step"]
    assert job["status"] == ("queued" if again else "failed")


def test_a_database_that_is_away_ends_nothing(one, monkeypatch):
    def away(*_):
        raise postgres.UnavailableError("away")

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(q, "seen", away)
        one.look()
        one.look()
    one.look()
    assert world.rows("SELECT count(*) FROM workers") == [(0,)]  # it was only just asked for
    one._last.clear()
    one.look()
    assert world.rows("SELECT count(*) FROM workers") == [(1,)]


def test_the_owners_folder_is_refused(tmp_path, monkeypatch):
    monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(config.ENGINE_ROOT / "data"))
    with pytest.raises(SystemExit, match="folder of its own"):
        worker.settle_in()
    (tmp_path / "coach.duckdb").touch()
    monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(tmp_path))
    with pytest.raises(SystemExit, match="folder of its own"):
        worker.settle_in()


# ---------- with processes of their own ----------


@pytest.fixture
def processes(folder, tmp_path, monkeypatch, supabase, request):
    """The real processes, with stand-ins in them. Returns where each says that it begins to look at a game. They
    stay at the first look, or after as many as the parameter says, until the file `hold` is taken away. So a test finds
    them in the middle of their work, however slow the computer is."""
    (tmp_path / "bucket").mkdir()
    noted = tmp_path / "noted.txt"
    noted.touch()
    (tmp_path / "hold").touch()
    supabase.objects = worker_child.OnDisk(tmp_path / "bucket")
    told = {"bucket": str(tmp_path / "bucket"), "noted": str(noted), "names": ["example_friend", "other_friend"],
            "parts": [1, 2], "hold": str(tmp_path / "hold"), "let_through": getattr(request, "param", 0)}  # fmt: skip
    monkeypatch.setenv("CHESS_COACH_TEST_CHILD", json.dumps(told))
    monkeypatch.setattr(worker, "PROGRAM", "tests.worker_child")
    monkeypatch.setattr(worker, "LOOK", 0.1)
    return noted


def until(what, seconds: float = 300.0):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if found := what():
            return found
        time.sleep(0.05)
    pytest.fail("it did not happen")


def alive(pid: int) -> bool:
    return jobs._alive(pid, "tests.worker_child")


def test_a_worker_that_is_killed_and_the_next_one(processes, monkeypatch):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    first = worker.Worker()
    first.look()
    going = first.going
    until(lambda: processes.read_text())
    token = going.job["token"]
    going.process.stdin.close()  # which is what happens when the worker is killed
    assert going.process.wait(300) == 1
    processes.with_name("hold").unlink()
    # Another one, on this computer, begins by giving back what the one before it had.
    second = worker.Worker()
    second.look()
    assert second.going.job["token"] != token and second.going.job["part"] == 0
    until(lambda: second.look() or not q.active("acct_00000000p1"))
    done = q.latest("acct_00000000p1", 1)[0]
    assert (done["status"], done["result"], done["error"]) == ("done", {"ready": 3}, None)
    with as_the_site("acct_00000000p1"), db.connect() as con:
        assert con.execute("SELECT count(*), count(DISTINCT game_id) FROM moves").fetchone() == (36, 3)
    with pytest.raises(q.LostError):
        q.renew(going.job)
    first.going = None


def test_what_is_stopped_ends_within_seconds_and_puts_nothing_out(processes, supabase):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    one = worker.Worker()
    one.look()
    pid = one.going.process.pid
    until(lambda: processes.read_text())
    q.remove("acct_00000000p1")
    one.going.held -= worker.HOLD
    until(lambda: one.look() or not one.going)
    until(lambda: one.look() or not world.rows("SELECT 1 FROM work"))
    assert not alive(pid) and not worker.folder_of("acct_00000000p1").exists() and len(supabase.objects) == 0


@pytest.mark.parametrize("processes", [2], indirect=True)  # the two looks at the first part's one game
def test_a_later_part_steps_aside_for_somebody_who_has_no_game_yet(processes):
    world.add("acct_00000000p1")
    world.add("acct_00000000p2", "other_friend")
    q.first("acct_00000000p1")
    one = worker.Worker()
    until(lambda: one.look() or (one.going and one.going.job["part"] == 1))
    process = one.going.process
    q.first("acct_00000000p2")
    until(lambda: one.look() or (one.going and one.going.job["player_id"] == "acct_00000000p2"))
    assert process.poll() is not None
    waiting = q.active("acct_00000000p1")[0]
    assert (waiting["status"], waiting["ahead"], waiting["result"]) == ("queued", 1, {"ready": 1})
    processes.with_name("hold").unlink()
    until(lambda: one.look() or not (q.active("acct_00000000p1") or q.active("acct_00000000p2")))
    assert [q.latest(p, 1)[0]["result"] for p in ("acct_00000000p1", "acct_00000000p2")] == [{"ready": 3}, {"ready": 3}]


def test_starting_and_stopping_the_command(processes, folder, monkeypatch):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    log = folder / "worker.log"
    with log.open("wb") as out:
        running = subprocess.Popen([sys.executable, "-m", worker.PROGRAM, "worker"], cwd=config.ENGINE_ROOT, stdout=out,
                                   stderr=subprocess.STDOUT)  # fmt: skip
    try:
        until(lambda: processes.read_text() or running.poll() is not None)
        assert running.poll() is None, log.read_text()
        with pytest.raises(SystemExit, match="running in this folder already"):
            worker.run()
        assert worker.stop()
        assert running.wait(300) == 0, log.read_text()
    finally:
        running.kill()
    assert not worker.stop() and not worker.stop_file().exists()
    job = q.active("acct_00000000p1")[0]
    assert (job["status"], job["step"], job["asleep"]) == ("queued", q.WAITS, False)
    assert world.rows("SELECT attempts FROM work") == [(0,)]
    assert "example_friend" not in log.read_text()
    with lock.worker(0):
        pass

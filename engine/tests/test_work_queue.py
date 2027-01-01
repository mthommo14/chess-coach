"""The queue of the hosted copy, in both databases: who is next, what happens to work that is cut short, and what the
site can stop."""

import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from chess_coach import accounts_store, api, config, db, jobs, state
from chess_coach import work_queue as q
from chess_coach.coach import prompts
from tests import queue_world as world

NOW = 1_797_000_000.0


@pytest.fixture(params=["sqlite", "postgres"])
def tables(request, data_dir):
    if request.param == "postgres":
        request.getfixturevalue("shared")
    else:
        world.make_tables()


@pytest.fixture
def clock(tables, monkeypatch):
    now = SimpleNamespace(at=NOW)
    monkeypatch.setattr(q, "time", SimpleNamespace(time=lambda: now.at))
    return now


def people(count: int) -> list[str]:
    return [world.add(f"acct_0000000p{n:02}", f"friend{n:02}") for n in range(count)]


# ---------- in turn ----------


def test_twenty_people_and_eight_workers(tables, monkeypatch):
    """Each part is done once and in order, never two at once for a player, and everybody's first game comes first."""
    # SQLite lets eight writers in as luck has it, so on a busy computer one of them can wait for longer than usual.
    monkeypatch.setattr(state, "WAIT_SECONDS", 60)
    everyone = people(20)
    for player_id in everyone:
        q.first(player_id)
    taken, running, together = [], set(), []
    noting = threading.Lock()

    def work(name: str) -> None:
        while job := q.claim(name):
            with noting:
                together.append(job["player_id"] in running)
                running.add(job["player_id"])
                taken.append((job["player_id"], job["part"]))
            q.renew(job)
            q.tell(job, step="Looking", done=1, total=2)
            with noting:
                running.remove(job["player_id"])
            if job["part"] < 3:
                q.next_part(job, f"{job['part']} of 4 parts")
            else:
                q.finish(job, "All there")

    with ThreadPoolExecutor(8) as pool:
        for done in [pool.submit(work, f"w{n}") for n in range(8)]:
            done.result()
    while job := q.claim("w0"):  # a worker goes when there is nothing just then, also while others have the last ones
        taken.append((job["player_id"], job["part"]))
        q.next_part(job, "") if job["part"] < 3 else q.finish(job, "All there")
    assert sorted(taken) == [(player_id, part) for player_id in everyone for part in range(4)]
    assert not any(together)
    for player_id in everyone:
        assert [part for who, part in taken if who == player_id] == [0, 1, 2, 3]
    assert {part for _, part in taken[:20]} == {0}
    assert {q.latest(player_id, 1)[0]["status"] for player_id in everyone} == {"done"}


def test_the_order_of_different_work(clock):
    for n, player_id in enumerate(people(4)):
        clock.at += 1
        [q.first, q.refresh, lambda p: q.game(p, "g1"), q.first][n](player_id)
    order = []
    while job := q.claim("w"):
        clock.at += 1
        order.append((job["player_id"], job["kind"], job["part"]))
        if job["kind"] == "first" and job["part"] == 0:
            q.next_part(job, "1 of 4 games is ready.")
        else:
            q.finish(job, "Finished")
    assert [(player_id[-3:], kind, part) for player_id, kind, part in order] == [
        ("p00", "first", 0), ("p03", "first", 0), ("p02", "game", 0), ("p01", "refresh", 0), ("p00", "first", 1),
        ("p03", "first", 1),
    ]  # fmt: skip


def test_labels_come_after_everything_else_and_make_room_for_it(clock):
    one, other = people(2)
    q.labels(one)
    clock.at += 1
    q.labels(one, "g1")
    job = q.claim("w")
    assert (job["kind"], job["args"]) == ("labels", {"game_id": "g1"})  # somebody has asked for that game
    q.finish(job, "Finished")
    job = q.claim("w")
    assert (job["kind"], job["args"]) == ("labels", {}) and not q.pressing(job)
    clock.at += 1
    # Nobody waits behind labels, so nobody is told of them.
    assert q.refresh(other)["ahead"] is None and q.latest(one, 5) == []
    assert [found["kind"] for found in q.active(one)] == ["labels"]
    assert q.pressing(job)
    q.give_back(job)
    asked = q.claim("w")
    assert (asked["player_id"], asked["kind"]) == (other, "refresh") and q.claim("w")["kind"] == "labels"


def test_labels_that_go_on_stay_last(clock):
    one, other = people(2)
    q.labels(one)
    q.next_part(q.claim("w"), q.WAITS)
    clock.at += 1
    job = q.first(other)
    for _ in range(9):
        q.next_part(q.claim("w"), "Some are ready.")
    assert q.get(other, job["id"])["status"] == "queued"
    assert q.claim("w")["kind"] == "first"
    assert [found["kind"] for found in q.active(one)] == ["labels"]


def test_the_same_twice_is_one_job(tables):
    world.add("acct_00000000p1")
    with ThreadPoolExecutor(8) as pool:
        found = list(pool.map(lambda _: q.first("acct_00000000p1")["id"], range(16)))
    assert len(set(found)) == 1 and len(q.active("acct_00000000p1")) == 1
    assert (
        q.game("acct_00000000p1", "g1")["id"]
        == q.game("acct_00000000p1", "g1")["id"]
        != q.game("acct_00000000p1", "g2")["id"]
    )


def test_a_job_that_ends_just_as_it_is_asked_for_again_is_put_in_anew(tables):
    """In Postgres the worker does not wait for whoever puts a job in, so it can finish the same one in between."""
    world.add("acct_00000000p1")
    first = q.older_games("acct_00000000p1", "2026-01-01")
    q.claim("w")

    class Between:
        """The site's transaction, in which the worker's last word comes after the job was found to be there."""

        def __init__(self, con):
            self.con = con

        def execute(self, sql, values=()):
            done = self.con.execute(sql, values)
            if sql.startswith("INSERT INTO work"):
                self.con.execute("UPDATE work SET status = 'done' WHERE status = 'running'")
            return done

    with state.common() as con:
        con.begin_exclusive()
        again = q.older_games("acct_00000000p1", "2026-01-01", Between(con))
    assert again["id"] != first["id"] and again["status"] == "queued"
    assert [job["id"] for job in q.active("acct_00000000p1")] == [again["id"]]


def test_how_many_are_before_somebody(clock):
    for player_id in people(3):
        clock.at += 1
        q.first(player_id)
    assert [q.active(p)[0]["ahead"] for p in ("acct_0000000p00", "acct_0000000p01", "acct_0000000p02")] == [None, 1, 2]
    job = q.claim("w")
    assert job["player_id"] == "acct_0000000p00"
    assert [q.active(p)[0]["ahead"] for p in ("acct_0000000p00", "acct_0000000p01", "acct_0000000p02")] == [
        None,
        1,
        2,
    ]  # the one it works on counts
    q.next_part(job, "1 of 40 games is ready.")
    assert [q.active(p)[0]["ahead"] for p in ("acct_0000000p00", "acct_0000000p01", "acct_0000000p02")] == [2, None, 1]


def test_only_players_of_accounts_that_are_let_in(tables):
    for player_id in people(4):
        q.first(player_id)
    q.first("main")  # which the site never asks for
    world.change("UPDATE accounts SET stopped_at = 1 WHERE id = 'account_acct_0000000p00'")
    world.change("UPDATE accounts SET deleted_at = 1 WHERE id = 'account_acct_0000000p01'")
    world.change("UPDATE account_players SET username = '' WHERE id = 'acct_0000000p02'")
    assert q.claim("w")["player_id"] == "acct_0000000p03" and q.claim("w") is None


# ---------- cut short ----------


def test_a_dead_workers_part_goes_to_the_next_and_the_dead_one_can_write_nothing(clock):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    dead = q.claim("one")
    assert q.claim("two") is None
    clock.at += q.LEASE - 1
    q.renew(dead)
    clock.at += q.LEASE - 1
    assert q.claim("two") is None  # it was heard of
    clock.at += 2
    alive = q.claim("two")
    assert (alive["id"], alive["part"], alive["attempts"]) == (dead["id"], 0, 2)
    for write in (q.renew, lambda j: q.tell(j, done=5), lambda j: q.show(j, "v1", result={"ready": 9}),
                  lambda j: q.finish(j, "x"), lambda j: q.next_part(j, "x"), lambda j: q.fail(j, "x"), q.give_back,
                  lambda j: q.held(j["id"], j["token"])):  # fmt: skip
        with pytest.raises(q.LostError):
            write(dead)
    assert q.version("acct_00000000p1") is None  # nor say that something is published
    q.show(alive, "v2", result={"ready": 1})
    assert q.version("acct_00000000p1") == "v2" and q.active("acct_00000000p1")[0]["result"] == {"ready": 1}


def test_the_third_time_it_is_cut_short_it_ends(clock):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    for _ in range(3):
        assert q.claim("w")
        clock.at += q.LEASE + 1
    assert q.claim("w") is None
    job = q.latest("acct_00000000p1", 1)[0]
    assert job["status"] == "failed" and "three times" in job["error"]
    again = q.first("acct_00000000p1")
    assert (again["id"], again["status"], again["error"]) == (job["id"], "queued", None)
    assert q.claim("w")["attempts"] == 1


def test_a_failure_waits_a_minute_and_then_five_and_then_it_ends(clock):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    for wait in q.AGAIN_AFTER:
        q.fail(q.claim("w"), "Chess.com could not be reached. Try again in a minute.")
        told = q.active("acct_00000000p1")[0]
        assert told["step"] == "Chess.com could not be reached. It will be tried once more by itself."
        clock.at += wait - 1
        assert q.claim("w") is None
        clock.at += 1
    q.fail(q.claim("w"), "Chess.com could not be reached.")
    ended = q.latest("acct_00000000p1", 1)[0]
    assert (ended["status"], ended["error"]) == ("failed", "Chess.com could not be reached.")


def test_what_will_not_get_better_is_not_tried_again_and_a_first_goes_on_at_its_part(clock):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    q.next_part(q.claim("w"), "1 of 40 games is ready.")
    q.fail(q.claim("w"), "That account is closed.", again=False)
    assert q.latest("acct_00000000p1", 1)[0]["status"] == "failed"
    q.first("acct_00000000p1")
    assert q.claim("w")["part"] == 1


def test_a_worker_that_is_told_to_stop_gives_back_what_it_has(clock):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    for _ in range(5):  # which costs none of the three tries
        q.give_back(q.claim("w"))
    q.claim("w")
    q.give_back_all("another")
    assert q.claim("w") is None
    q.give_back_all("w")
    assert q.claim("w")["attempts"] == 2


# ---------- stopping and removing ----------


def test_stopping_ends_everything_at_once(tables):
    for player_id in people(2):
        q.first(player_id)
        q.game(player_id, "g1")
    going = q.claim("w")
    q.stop("acct_0000000p00")
    assert q.active("acct_0000000p00") == [] and len(q.active("acct_0000000p01")) == 2
    with pytest.raises(q.LostError):
        q.renew(going)


def test_somebody_who_is_removed_leaves_nothing(clock):
    people(2)
    q.first("acct_0000000p00")
    going = q.claim("w")
    q.show(going, "v1")
    q.remove("acct_0000000p00")
    q.remove("acct_0000000p00")
    assert q.active("acct_0000000p00") == [] == q.latest("acct_0000000p00", 5) and q.version("acct_0000000p00") is None
    with pytest.raises(q.LostError):
        q.show(going, "v2")
    q.first("acct_0000000p00")  # they linked another name at once
    assert q.claim("w") is None  # the worker may still be at it
    q.gave_up("acct_0000000p00")
    taking = q.claim("w")
    assert taking["kind"] == "remove" and q.claim("w") is None
    q.fail(taking, "The storage is away.")
    clock.at += q.AGAIN_AFTER[0]
    q.removed(q.claim("w"))
    assert q.claim("w")["kind"] == "first"
    assert world.rows("SELECT count(*) FROM work WHERE kind = 'remove'") == [(0,)]


def test_a_removal_waits_no_longer_than_the_lease_of_a_dead_worker(clock):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    q.claim("w")
    clock.at += 10
    q.remove("acct_00000000p1")
    assert q.claim("w") is None
    clock.at += q.LEASE - 10
    assert q.claim("w")["kind"] == "remove"


def test_what_the_site_does_is_undone_with_its_own_change(tables):
    world.add("acct_00000000p1")
    with pytest.raises(RuntimeError), state.common() as con:
        con.begin_exclusive()
        q.first("acct_00000000p1", con)
        q.remove("acct_00000000p1", con)
        raise RuntimeError
    assert q.active("acct_00000000p1") == [] and world.rows("SELECT count(*) FROM work") == [(0,)]


# ---------- limits ----------


def test_only_so_many_wait_for_their_first_game(clock, monkeypatch):
    monkeypatch.setattr(q, "MOST_NEW", 2)
    people(3)
    q.first("acct_0000000p00")
    q.first("acct_0000000p01")
    q.first("acct_0000000p01")  # who is in it stays in it
    with pytest.raises(q.QueueFullError, match="Come back tomorrow") as full:
        q.first("acct_0000000p02")
    assert full.value.retry_at == NOW + q.DAY and q.active("acct_0000000p02") == []
    q.next_part(q.claim("w"), "")
    q.first("acct_0000000p02")


def test_a_refresh_rests_ten_minutes(clock):
    world.add("acct_00000000p1")
    done = q.refresh("acct_00000000p1")
    q.finish(q.claim("w"), "Finished")
    clock.at += q.REST - 1
    assert q.refresh("acct_00000000p1")["id"] == done["id"] and q.active("acct_00000000p1") == []
    assert q.older_games("acct_00000000p1", "2026-01-01")["args"] == {"since": "2026-01-01"}  # which is something else
    clock.at += 2
    assert q.refresh("acct_00000000p1")["id"] != done["id"]


def test_a_refresh_that_failed_does_not_rest(clock):
    world.add("acct_00000000p1")
    failed = q.refresh("acct_00000000p1")
    q.fail(q.claim("w"), "Chess.com does not answer.", again=False)
    again = q.refresh("acct_00000000p1")
    assert again["id"] != failed["id"] and again["status"] == "queued"
    assert q.refresh("acct_00000000p1")["id"] == again["id"] == q.claim("w")["id"]


def test_a_refresh_does_not_rest_when_another_kind_of_game_counts_by_now(clock):
    world.add("acct_00000000p1")
    q.refresh("acct_00000000p1")
    job = q.claim("w")
    q.tell(job, result={"time_class": "rapid"})
    q.finish(job, "It has ended.")
    assert q.refresh("acct_00000000p1")["id"] == job["id"]
    world.change("UPDATE account_players SET time_class = 'blitz'")
    assert q.refresh("acct_00000000p1")["id"] != job["id"]
    again = q.claim("w")
    q.tell(again, result={"time_class": "blitz"})
    q.finish(again, "It has ended.")
    assert q.refresh("acct_00000000p1")["id"] == again["id"]


def test_the_further_turns_of_a_refresh_wait_as_those_of_a_first_do(clock):
    long, new, asks, comes = people(4)
    q.refresh(long)
    q.next_part(q.claim("w"), "3 of 20 games are ready.")
    clock.at += 1
    q.refresh(new)
    q.game(asks, "g1")
    q.first(comes)
    order = []
    while job := q.claim("w"):
        order.append((job["player_id"], job["kind"], job["part"]))
        q.finish(job, "")
    assert order == [(comes, "first", 0), (asks, "game", 0), (new, "refresh", 0), (long, "refresh", 1)]


def test_somebody_who_asks_again_gets_their_new_games_before_the_further_ones(clock):
    """Such a turn can be hours away, while the computer is off."""
    world.add("acct_00000000p1")
    asked = q.refresh("acct_00000000p1")
    q.next_part(q.claim("w"), "3 of 20 games are ready.")
    clock.at += q.REST - 1
    assert q.refresh("acct_00000000p1")["id"] == asked["id"]
    assert world.rows("SELECT part FROM work") == [(1,)]
    clock.at += 1
    assert q.refresh("acct_00000000p1")["id"] == asked["id"]
    again = q.claim("w")
    assert (again["part"], again["priority"]) == (0, q.REFRESH)
    q.next_part(again, "3 of 20 games are ready.")
    q.claim("w")
    clock.at += q.REST
    q.refresh("acct_00000000p1")
    assert world.rows("SELECT part, status FROM work") == [(1, "running")]  # nothing is taken from under the worker


def test_a_players_games_wait_behind_others_when_there_are_many(clock):
    people(2)
    for n in range(q.MOST_GAMES):
        q.game("acct_0000000p00", f"g{n}")
        clock.at += 1
    with pytest.raises(q.JobError, match="waiting already"):
        q.game("acct_0000000p00", "one more")
    q.refresh("acct_0000000p01")
    order = []
    while job := q.claim("w"):
        order.append(job["player_id"])
        q.finish(job, "")
    assert order == ["acct_0000000p00"] * q.SOON_GAMES + ["acct_0000000p01"] + ["acct_0000000p00"] * (
        q.MOST_GAMES - q.SOON_GAMES
    )


def test_only_the_earliest_day_waits_when_somebody_goes_back_day_by_day(clock):
    """Each change of the day asks for all games since then, so those before it have nothing left to bring in."""
    back, other = people(2)
    q.refresh(back)
    q.older_games(back, "2026-02-01")
    q.finish(q.claim("w"), "Finished")
    begun = q.claim("w")
    for day in range(20, 0, -1):
        clock.at += 1
        accounts_store.change_player(back, since=f"2026-01-{day:02}")
    waiting = [job for job in q.active(back) if job["status"] == "queued"]
    assert [job["args"] for job in waiting] == [{"since": "2026-01-01"}]
    assert q.older_games(back, "2026-01-01")["id"] == waiting[0]["id"]
    q.renew(begun)  # what is being worked on stays
    q.finish(begun, "Finished")
    clock.at += 1
    q.refresh(other)
    turns = []
    for _ in range(2):
        job = q.claim("w")
        turns.append(job["player_id"])
        q.finish(job, "Finished")
    assert turns == [back, other]


def test_going_back_leaves_the_newest_games_in_the_line(clock):
    world.add("acct_00000000p1")
    q.refresh("acct_00000000p1")
    q.game("acct_00000000p1", "g1")
    q.older_games("acct_00000000p1", "2026-01-02")
    q.older_games("acct_00000000p1", "2026-01-01")
    assert sorted((job["kind"], str(job["args"])) for job in q.active("acct_00000000p1")) == [
        ("game", "{'game_id': 'g1'}"), ("refresh", "{'since': '2026-01-01'}"), ("refresh", "{}"),
    ]  # fmt: skip


def test_the_api_says_how_it_is(data_dir, monkeypatch):
    def refuse(err):
        monkeypatch.setattr(jobs, "start", lambda *_: (_ for _ in ()).throw(err))
        reply = client.post("/api/jobs", json={"kind": "first"})
        return reply.status_code, reply.json()["error"]["code"], reply.json()["error"]["message"]

    db.build()
    with TestClient(api.create_app()) as client:
        full = refuse(q.QueueFullError(NOW))
        assert full[:2] == (429, "too_many") and "Come back tomorrow" in full[2]
        assert refuse(q.JobError("10 of your games are waiting already."))[:2] == (400, "bad_request")


def test_the_coach_of_an_account_knows_that_its_games_are_fetched(data_dir, monkeypatch):
    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    monkeypatch.setattr(prompts, "_always", lambda *_: "")
    who = config.Player("acct_00000000p1", "example_friend", "Sam", data_dir, added_here=True)
    with config.playing_as(who):
        assert "put the work in its line" in prompts.app_prompt()
    with config.playing_as(None):
        assert "do not work here" in prompts.app_prompt()


# ---------- by itself ----------


def test_new_games_at_night_for_who_was_here_lately(clock):
    clock.at = datetime(2026, 12, 27, 19, 0, tzinfo=UTC).timestamp()  # three in the morning in Perth
    world.add("acct_00000000p1", seen_at=clock.at - 13 * q.DAY)
    world.add("acct_00000000p2", seen_at=clock.at - 15 * q.DAY)
    world.add("acct_00000000p3", seen_at=clock.at, time_zone="Europe/London")
    world.add("acct_00000000p4", "", seen_at=clock.at)
    assert (q.nightly(), q.nightly()) == (1, 0)
    q.first("acct_00000000p3")
    job = q.claim("w")
    assert job["player_id"] == "acct_00000000p3"
    q.finish(job, "")
    night = q.claim("w")
    assert (night["player_id"], night["kind"]) == ("acct_00000000p1", "refresh")
    q.finish(night, "")
    clock.at += 3600
    assert q.nightly() == 0  # once a night
    clock.at += 7 * 3600
    assert q.nightly() == 1  # it is night in London


def test_somebody_who_opens_the_page_at_night_does_not_wait_behind_the_others(clock):
    clock.at = datetime(2026, 12, 27, 19, 0, tzinfo=UTC).timestamp()
    people(3)
    world.change("UPDATE accounts SET seen_at = ?", clock.at)
    assert q.nightly() == 3
    clock.at += 1
    assert q.refresh("acct_0000000p02")["status"] == "queued"
    assert q.claim("w")["player_id"] == "acct_0000000p02"


def test_silence_is_told(clock):
    world.add("acct_00000000p1")
    q.first("acct_00000000p1")
    assert q.active("acct_00000000p1")[0]["asleep"]  # there was never a worker
    q.seen("w", "b1")
    assert not q.active("acct_00000000p1")[0]["asleep"]
    clock.at += q.ASLEEP + 1
    assert q.active("acct_00000000p1")[0]["asleep"]
    q.seen("w", "b2")
    job = q.claim("w")
    clock.at += q.ASLEEP + 1
    assert q.active("acct_00000000p1")[0]["asleep"]  # also in the middle of something
    q.seen("w", "b2")
    q.finish(q.claim("w") or job, "")
    clock.at += q.ASLEEP + 1
    assert not q.latest("acct_00000000p1", 1)[0]["asleep"]


def test_old_jobs_and_those_of_people_who_are_gone_are_forgotten(clock):
    people(2)
    q.first("acct_0000000p00")
    q.show(job := q.claim("w"), "v1")
    q.finish(job, "")
    q.first("acct_0000000p01")
    q.tidy()
    assert q.latest("acct_0000000p00", 1) and q.latest("acct_0000000p01", 1)
    world.change("DELETE FROM account_players WHERE id = 'acct_0000000p01'")
    clock.at += q.KEEP + 1
    q.tidy()
    assert (
        not q.latest("acct_0000000p00", 1)
        and not q.latest("acct_0000000p01", 1)
        and q.version("acct_0000000p00") == "v1"
    )

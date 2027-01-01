"""What the account of the hosted copy can do with its one player, and how all of it goes again for good."""

import contextlib
import shutil
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from chess_coach import accounts_store, cli, config, migrations, players, published, state, work_queue
from chess_coach import supabase as supabase_calls
from tests.hosted import (  # fmt: skip
    OWNER,
    Browser,
    code_in,
    give_games,
    give_work,
    jobs_of,
    later,
    schemas,
    tables,
    the_worker_clears,
)
from tests.test_apart import OWN

ALEX, SAM = "alex@example.com", "sam@example.com"
LINK = {"site": "chess.com", "username": "example_alex"}


@pytest.fixture
def alex(site, resend, sites) -> Browser:
    sites.chess_com = {"example_alex": [], "example_other": []}
    return Browser(site.app).comes_in(resend, ALEX)


def add(browser, status: int = 200, **body) -> dict:
    reply = browser.post("/api/players", json={"level": None} | body)
    assert reply.status_code == status, reply.text
    if status == 200:
        browser.headers[players.HEADER] = reply.json()["id"]
    return reply.json()


def theirs(browser) -> config.Player:
    [found] = browser.account().players
    return found


def told(reply, status: int, code: str) -> dict:
    assert (reply.status_code, reply.json()["error"]["code"]) == (status, code), reply.text
    return reply.json()["error"]


# ---------- the one player ----------


def test_a_first_visit_with_a_name_on_chess_com(alex):
    made = add(alex, **LINK, time_zone="Europe/London")
    today = datetime.now(UTC).date()
    since = datetime.fromisoformat(made["since"]).date()
    assert timedelta(days=88) < today - since < timedelta(days=94)
    assert (made["username"], made["added_here"], made["time_zone"]) == ("example_alex", True, "Europe/London")
    assert (made["games"], made["fetched_at"]) == (0, None) and jobs_of(theirs(alex)) == [("first", {})]
    assert (made["job"]["kind"], made["job"]["status"], made["job"]["asleep"]) == ("first", "queued", True)
    said = alex.get("/api/health").json()
    assert said["account"]["link_asked"] is True and [one["id"] for one in said["players"]] == [made["id"]]
    assert said["players"][0]["since"] == made["since"]
    assert alex.get("/api/player").json() == made


def test_a_first_visit_without_one(alex):
    made = add(alex, name="Alex", level="club")
    assert (made["site"], made["username"], made["since"], made["job"]) == (None, "", None, None)
    assert made["level"]["name"] == "club" and jobs_of(theirs(alex)) == []
    assert alex.get("/api/account").json()["link_asked"] is True
    told(alex.post("/api/players", json={"level": None}), 409, "conflict")


def test_everything_can_be_read_before_there_are_games(alex, supabase):
    for body in ({"level": "new"}, LINK):
        if body == LINK:
            assert alex.patch("/api/player", json=LINK).status_code == 200
        else:
            add(alex, **body)
        for path, needed in OWN.items():
            if not needed:
                reply = alex.get(path)
                assert reply.status_code == 200, (path, reply.text)
        assert alex.get("/api/games").json()["games"] == []


def test_the_first_games_are_there_with_the_next_request(alex):
    add(alex, **LINK)
    assert alex.get("/api/games").json()["games"] == []
    give_games_but_keep_the_server(theirs(alex), "wombat")
    assert alex.get("/api/games").json()["games"][0]["opponent"].startswith("wombat")
    assert alex.get("/api/player").json()["games"] == 2


def give_games_but_keep_the_server(player: config.Player, word: str) -> None:
    """As the computer that analyses them does it, which has a disk of its own."""
    shelves = dict(published._shelves)
    kept = player.data.with_name("kept")
    if player.data.exists():
        shutil.copytree(player.data, kept)
    give_games(player, word)
    if kept.exists():
        kept.rename(player.data)
    published._shelves.update(shelves)


def test_storage_that_is_away_is_not_taken_for_no_games(alex, supabase):
    add(alex, **LINK)
    give_games(theirs(alex), "wombat")
    supabase.away = True
    told(alex.get("/api/games"), 503, "unavailable")
    supabase.away = False
    assert alex.get("/api/games").status_code == 200


@pytest.mark.parametrize("body", [LINK, {"level": "new"}])
def test_nobody_is_added_while_storage_is_away(alex, supabase, sites, body):
    """Or the page would say that it failed, and then that there is a player already."""
    published.forget()  # a server that has just started
    supabase.away = True
    error = told(alex.post("/api/players", json={"level": None} | body), 503, "unavailable")
    assert error["message"] == "The games on this site cannot be reached. Try again soon."
    assert alex.account().players == () and sites.asked == []
    supabase.away = False
    add(alex, **body)


def test_an_account_is_not_linked_while_the_files_of_the_one_before_cannot_go(alex, supabase):
    add(alex, level="new")
    supabase.away = True
    told(alex.patch("/api/player", json=LINK), 503, "unavailable")
    assert theirs(alex).username == "" and jobs_of(theirs(alex)) == []
    supabase.away = False
    assert alex.patch("/api/player", json=LINK).json()["username"] == "example_alex"


def test_two_people_can_have_the_same_name_there_and_are_not_told(alex, site, resend):
    add(alex, **LINK)
    sam = Browser(site.app).comes_in(resend, SAM)
    assert sam.post("/api/players/look-up", json=LINK).json()["player_id"] is None
    assert add(sam, **LINK)["username"] == "example_alex"
    assert alex.post("/api/players/look-up", json=LINK).json()["player_id"] == theirs(alex).id


def test_a_second_player_and_one_for_the_owner_are_refused_before_the_site_is_asked(alex, site, resend, sites):
    add(alex, level="new")
    told(alex.post("/api/players", json=LINK), 409, "conflict")
    owner = Browser(site.app).comes_in(resend, OWNER)
    told(owner.post("/api/players", json=LINK), 409, "conflict")
    assert sites.asked == []


def test_two_first_visits_at_once_make_one_player(alex):
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(4) as pool:
        got = [r.status_code for r in pool.map(lambda _: alex.post("/api/players", json={"level": "new"}), range(4))]
    assert sorted(got) == [200, 409, 409, 409]
    assert len(alex.account().players) == 1
    assert {name for name in schemas() if name != "chess_coach"} == {f"chess_coach_{theirs(alex).id}"}


def test_what_can_be_changed(alex):
    add(alex, **LINK, since="2026-10-01")
    body = {"name": "Alex", "time_zone": "Europe/London", "time_class": "blitz", "level": "club"}
    changed = alex.patch("/api/player", json=body).json()
    assert {key: changed[key] for key in body if key != "level"} == {k: v for k, v in body.items() if k != "level"}
    assert changed["level"]["name"] == "club" and alex.get("/api/player").json() == changed
    told(alex.patch("/api/player", json=LINK), 409, "conflict")
    for wrong in ({"since": "2026-11-01"}, {"since": "2026-10-01"}, {"since": "yesterday"}, {"time_zone": "Mars"}):
        told(alex.patch("/api/player", json=wrong), 400, "bad_request")
    assert jobs_of(theirs(alex)) == [("first", {})]
    assert alex.patch("/api/player", json={"since": "2026-01-01"}).json()["since"] == "2026-01-01"
    assert jobs_of(theirs(alex)) == [("first", {}), ("refresh", {"since": "2026-01-01"})]
    told(alex.delete("/api/player"), 503, "unavailable")


def test_the_answer_to_older_games_has_the_job_that_brings_them_in(alex):
    """The page follows it, and says when they are here. Everything else that goes on can end long before it."""
    first = add(alex, **LINK, since="2026-10-01")["job"]
    look = alex.post("/api/jobs", json={"kind": "refresh"}).json()
    older = alex.patch("/api/player", json={"since": "2026-01-01"}).json()["job"]
    assert older["id"] not in (first["id"], look["id"])
    assert work_queue.get(theirs(alex).id, older["id"])["args"] == {"since": "2026-01-01"}
    assert jobs_of(theirs(alex)) == [("first", {}), ("refresh", {}), ("refresh", {"since": "2026-01-01"})]
    assert alex.get("/api/player").json()["job"]["id"] == first["id"]
    assert alex.patch("/api/player", json={"name": "Alex"}).json()["job"]["id"] == first["id"]


def test_how_many_games_they_ask_for(alex):
    """The day their games go back to is found out while they are fetched."""
    told(alex.post("/api/players", json=LINK | {"games_asked": 30}), 400, "bad_request")
    told(alex.post("/api/players", json={"level": None, "games_asked": 20}), 400, "bad_request")
    made = add(alex, **LINK, games_asked=20)
    assert (made["games_asked"], made["since"], made["job"]["kind"]) == (20, None, "first")
    assert theirs(alex).games_asked == 20 and jobs_of(theirs(alex)) == [("first", {})]


def finished(player_id: str) -> None:
    """Their first games are ready."""
    with state.common() as con:
        con.execute("UPDATE work SET status = 'done', part = 3 WHERE player_id = ?", (player_id,))


def test_more_games_later(alex):
    add(alex, **LINK, games_asked=20)
    told(alex.patch("/api/player", json={"games_asked": 40}), 409, "conflict")  # those are still being read
    finished(theirs(alex).id)
    for fewer in (20, 30, 1000):
        told(alex.patch("/api/player", json={"games_asked": fewer}), 400, "bad_request")
    more = alex.patch("/api/player", json={"games_asked": 100}).json()
    assert (more["games_asked"], more["job"]["kind"], more["job"]["status"]) == (100, "first", "queued")
    assert alex.get("/api/player").json()["job"]["id"] == more["job"]["id"]
    told(alex.patch("/api/player", json={"games_asked": 100}), 400, "bad_request")
    assert jobs_of(theirs(alex)) == [("first", {})]


def test_who_was_never_asked_can_ask_for_more(alex):
    made = add(alex, **LINK)
    assert made["games_asked"] is None and made["since"]
    finished(theirs(alex).id)
    for no_more in (20, 40):  # they have the newest 40
        refused = told(alex.patch("/api/player", json={"games_asked": no_more}), 400, "bad_request")
        assert refused["message"] == "You have asked for 40 games already. Choose more than that."
    assert theirs(alex).games_asked is None and jobs_of(theirs(alex)) == []
    more = alex.patch("/api/player", json={"games_asked": 100}).json()
    assert (more["games_asked"], more["since"]) == (100, made["since"])


def test_the_number_goes_with_the_account_it_was_asked_for(alex):
    add(alex, **LINK, games_asked=20)
    assert alex.delete("/api/player/account").json()["games_asked"] is None
    told(alex.patch("/api/player", json={"games_asked": 40}), 400, "bad_request")
    other = alex.patch("/api/player", json={"site": "chess.com", "username": "example_other", "games_asked": 40}).json()
    assert (other["games_asked"], other["since"]) == (40, None)


def test_without_an_account_there_no_work_is_put_in_the_line(alex):
    """The computer fetches games by the name there, so it would never take it."""
    add(alex, level="new")
    for body in ({"kind": "game", "game": "143211223344"}, {"kind": "refresh"}, {"kind": "first"}):
        error = told(alex.post("/api/jobs", json=body), 400, "bad_request")
        assert error["message"] == "There is no account to fetch games from. Add one first."
    assert jobs_of(theirs(alex)) == []


def test_a_day_that_has_not_come_is_no_day_to_bring_games_in_from(alex, sites):
    tomorrow = (datetime.now(UTC) + timedelta(days=2)).date().isoformat()
    told(alex.post("/api/players", json=LINK | {"since": tomorrow}), 400, "bad_request")
    told(alex.post("/api/players", json={"level": None, "since": "2026-01-01"}), 400, "bad_request")
    told(alex.post("/api/players", json=LINK | {"since": "0024-09-27"}), 400, "bad_request")
    assert alex.account().players == ()


def test_the_owners_players_are_changed_on_the_owners_computer(friend, site, resend):
    site.comes_in(resend, OWNER)
    for who in ("main", "friend"):
        here = {players.HEADER: who}
        assert site.patch("/api/player", headers=here, json={"level": "master"}).json()["level"]["name"] == "master"
        for body in ({"name": "Lee"}, {"since": "2020-01-01"}, LINK):
            told(site.patch("/api/player", headers=here, json=body), 503, "unavailable")
        told(site.delete("/api/player/account", headers=here), 503, "unavailable")
        told(site.delete("/api/player", headers=here), 503, "unavailable")


# ---------- how often a name can be linked ----------


def test_two_names_in_thirty_days_and_when_the_next_one_can_come(alex, sites):
    add(alex, **LINK)
    assert alex.get("/api/account").json()["link_from"] is None
    for _ in range(2):
        assert alex.delete("/api/player/account").json()["username"] == ""
        told(alex.delete("/api/player/account"), 409, "conflict")
        reply = alex.patch("/api/player", json=LINK)
        if reply.status_code != 200:
            break
    error = told(reply, 429, "too_many")
    assert "in 30 days" in error["message"] and error["retry_at"] == alex.get("/api/account").json()["link_from"]
    assert timedelta(days=29) < datetime.fromisoformat(error["retry_at"]) - datetime.now(UTC) <= timedelta(days=30)
    sites.asked.clear()
    assert alex.patch("/api/player", json=LINK).status_code == 429 and sites.asked == []
    with state.common() as con:
        con.execute("UPDATE account_links SET linked_at = linked_at - ?", (30 * 86400,))
    assert alex.patch("/api/player", json=LINK).json()["username"] == "example_alex"


def test_when_many_wait_for_a_first_game_the_next_one_comes_back_tomorrow(alex, monkeypatch):
    monkeypatch.setattr(work_queue, "MOST_NEW", 2)
    for n in range(2):
        work_queue.first(f"acct_000000000{n}")
    error = told(alex.post("/api/players", json=LINK), 429, "too_many")
    assert "tomorrow" in error["message"] and "retry_at" in error and alex.account().players == ()
    add(alex, level="new")  # without games to look at there is nothing to wait for


def test_a_name_and_its_first_games_come_together_or_not_at_all(alex, monkeypatch):
    def full(*_):
        raise work_queue.QueueFullError(1.0)

    with monkeypatch.context() as then:
        then.setattr(work_queue, "first", full)
        told(alex.post("/api/players", json=LINK), 429, "too_many")
    assert alex.account().players == () and alex.get("/api/account").json()["link_asked"] is False
    add(alex, level="new")
    with monkeypatch.context() as then:
        then.setattr(work_queue, "first", full)
        told(alex.patch("/api/player", json=LINK), 429, "too_many")
    assert theirs(alex).username == "" and tables("chess_coach")["account_links"] == []
    assert alex.patch("/api/player", json=LINK).json()["job"]["kind"] == "first"


# ---------- another copy of the program ----------


@contextlib.contextmanager
def another_server(folder: Path, monkeypatch):
    """The same site as another copy of it, with its own disk and what that one remembers of the bucket."""
    before = dict(published._shelves)
    published._shelves.clear()
    published._shelves.update(_remembered.get(folder, {}))
    with monkeypatch.context() as there:
        there.setenv("CHESS_COACH_DATA_DIR", str(folder))
        yield
    _remembered[folder] = dict(published._shelves)
    published._shelves.clear()
    published._shelves.update(before)


_remembered: dict[Path, dict] = {}


# ---------- unlinking ----------


@pytest.fixture
def full(alex) -> dict:
    """Alex with games in the bucket and everything saved. Returns the ids."""
    add(alex, **LINK, name="Alex")
    give_games(theirs(alex), "wombat")
    ids = give_work(theirs(alex), "quoll")
    assert alex.get("/api/games").json()["games"]
    return ids


def test_unlinking_takes_the_games_and_leaves_the_saved_work(alex, full, supabase):
    player = theirs(alex)
    said = alex.delete("/api/player/account").json()
    assert (said["id"], said["site"], said["username"], said["since"]) == (player.id, None, "", None)
    assert (said["games"], said["fetched_at"], said["rating"]) == (0, None, None) and said["saved"]["chats"] == 1
    assert [name for name in supabase.objects if name.startswith(player.id)] == []
    assert alex.get("/api/games").json()["games"] == [] and alex.get("/api/games/1").status_code == 404
    assert "quoll" in alex.get("/api/puzzle-sets").text and "quoll" in alex.get("/api/notes").text
    assert "wombat" not in "".join(alex.get(path).text for path, needed in OWN.items() if not needed)
    assert work_queue.active(player.id) == [] and tables("chess_coach")["shelves"] == []
    assert not list(player.data.rglob("stats.json"))
    the_worker_clears()
    assert tables("chess_coach")["work"] == [] and "quoll" in alex.get("/api/puzzle-sets").text


def test_the_next_name_waits_until_the_worker_has_cleared_the_one_before(alex, full):
    """Or the games of both could come to lie in one folder."""
    assert alex.patch("/api/player", json={"time_class": "blitz"}).status_code == 200
    assert alex.delete("/api/player/account").json()["time_class"] == "rapid"
    made = alex.patch("/api/player", json=LINK | {"username": "example_other"}).json()
    assert (made["job"]["kind"], made["job"]["status"]) == ("first", "queued")
    with state.common() as con:
        con.execute("UPDATE work SET not_before = 0")
    taken = work_queue.claim("worker")
    assert taken["kind"] == "remove" and work_queue.claim("another") is None
    work_queue.removed(taken)
    assert work_queue.claim("worker")["kind"] == "first"


def test_unlinking_reaches_a_server_that_has_the_games(alex, full, tmp_path_factory, monkeypatch):
    other = tmp_path_factory.mktemp("other")
    with another_server(other, monkeypatch):
        assert alex.get("/api/games").json()["games"][0]["opponent"].startswith("wombat")
        assert "wombat" in alex.get("/api/games/1").text and alex.get("/api/player").json()["rating"]
    assert alex.delete("/api/player/account").status_code == 200
    with another_server(other, monkeypatch):
        assert alex.get("/api/games").json()["games"] == [] and alex.get("/api/games/1").status_code == 404
        said = alex.get("/api/player").json()
        assert (said["games"], said["rating"], said["fetched_at"]) == (0, None, None)
        assert not [file for file in (other / "players").rglob("*") if b"wombat" in _bytes(file)]
    # The same name linked again has none of the old games either, there or here, until the new ones are published.
    assert alex.patch("/api/player", json=LINK).status_code == 200
    assert alex.get("/api/games").json()["games"] == []
    with another_server(other, monkeypatch):
        assert alex.get("/api/games").json()["games"] == []


def test_games_that_are_taken_out_of_the_bucket_are_gone_at_the_next_look(alex, full, supabase, monkeypatch):
    """The manifest is gone and the account is as it was, as when only half of an unlinking has been done."""
    for name in [name for name in supabase.objects if name.startswith(theirs(alex).id)]:
        del supabase.objects[name]
    assert alex.get("/api/games").json()["games"], "within the minute what is here still counts"
    monkeypatch.setattr(published, "CHECK_SECONDS", 0)
    supabase.away = True
    assert alex.get("/api/games").json()["games"], "storage that does not answer says nothing about them"
    supabase.away = False
    assert alex.get("/api/games").json()["games"] == [] and alex.get("/api/games/1").status_code == 404


def test_an_unlinking_while_storage_is_away_is_done_and_its_files_go_later(alex, full, supabase):
    player = theirs(alex)
    supabase.away = True
    said = alex.delete("/api/player/account")
    assert (said.status_code, said.json()["username"], said.json()["games"]) == (200, "", 0), said.text
    told(alex.delete("/api/player/account"), 409, "conflict")
    assert alex.get("/api/games").json()["games"] == []
    supabase.away = False
    assert [name for name in supabase.objects if name.startswith(player.id)], "it is not all gone yet"
    the_worker_clears()
    assert [name for name in supabase.objects if name.startswith(player.id)] == []


def test_an_unlinking_that_did_not_begin_is_an_error(alex, full, monkeypatch):
    def fails(*_):
        raise OSError("the server stopped")

    alex._transport.raise_server_exceptions = False
    monkeypatch.setattr(work_queue, "remove", fails)
    told(alex.delete("/api/player/account"), 500, "internal")
    assert theirs(alex).username == "example_alex" and alex.get("/api/games").json()["games"]


def _bytes(file: Path) -> bytes:
    return file.read_bytes() if file.is_file() else b""


# ---------- deleting ----------


def _left(player_id: str, bucket: dict, data: Path) -> list[str]:
    """Wherever something of Alex's still is."""
    words = (ALEX, player_id, "wombat", "quoll", "example_alex")
    out = [f"schema {name}" for name in schemas() if player_id in name]
    out += [
        f"{schema}.{table}: {row}" for schema in schemas() for table, rows in tables(schema).items() for row in rows
        if any(word in row.lower() for word in words)
    ]  # fmt: skip
    out += [name for name in bucket if player_id in name]
    out += [str(f) for f in data.rglob("*") if player_id in str(f) or any(w.encode() in _bytes(f) for w in words)]
    return out


def test_deleting_an_account_leaves_nothing_of_it(alex, full, site, resend, supabase, data_dir):
    player, token = theirs(alex), alex.token
    with config.playing_as(player):
        state.add_spend(0.25)
    phone = Browser(site.app).comes_in(resend, ALEX)
    waiting = Browser(site.app)
    later(61)
    waiting.wants_code(ALEX)
    assert len(_left(player.id, supabase.objects, data_dir)) > 20
    reply = alex.delete("/api/account")
    assert reply.status_code == 200 and "Max-Age=0" in reply.headers["set-cookie"]
    assert not any(ALEX in left or "wombat" in left for left in _left(player.id, supabase.objects, data_dir))
    from chess_coach import postgres

    postgres._ready.clear()
    with config.playing_as(player):
        state.add_memory("goal", "win")  # as a part that was going on could, which makes the tables again
    the_worker_clears()
    assert _left(player.id, supabase.objects, data_dir) == []
    for browser in (alex, phone):
        assert browser.get("/api/account").status_code == 401
    assert Browser(site.app).get("/api/account", headers={"cookie": f"__Host-chessbrain={token}"}).status_code == 401
    assert waiting.enters(code_in(resend.sent[-1])).status_code == 400
    assert state.spent_today() == 0.25, "what it cost still counts for the day"

    del alex.headers[players.HEADER]
    alex.comes_in(resend, ALEX)
    assert alex.get("/api/health").json()["players"] == [] and alex.get("/api/account").json()["link_asked"] is False


@pytest.fixture
def late(monkeypatch):
    """A request that is under way while something else is done: whatever is given is done once it has been let in and
    before it writes. After that it is on a copy of the program that has not made this player's tables yet."""
    from chess_coach import postgres

    def let(what) -> None:
        real = state.record_attempt

        def record(*args, **more):
            what()
            postgres._ready.clear()
            real(*args, **more)
            state.add_spend(0.25)
            state.note_engine(state.spender(), 4.0)

        monkeypatch.setattr(state, "record_attempt", record)

    return let


ATTEMPT = {"puzzle_id": "quoll", "result": "solved", "first_try": True, "mistakes": 0, "hints": 0, "ms": 5}


def test_a_request_that_ends_after_the_deletion_leaves_nothing_for_good(alex, full, site, resend, supabase, data_dir,
                                                                        late):  # fmt: skip
    player, its_id = theirs(alex), alex.account().id
    with config.playing_as(player):
        state.note_engine(its_id, 6.0)
        state.add_spend(0.5)
    late(lambda: accounts_store.delete(its_id))
    assert alex.post("/api/attempts", json=ATTEMPT).status_code == 200
    supabase.objects[f"{player.id}/coach.duckdb.0123.gz"] = b"what the computer that analyses sent meanwhile"
    (data_dir / "players" / player.id).mkdir(parents=True)
    assert len(_left(player.id, supabase.objects, data_dir)) >= 5, "it did write"

    Browser(site.app).comes_in(resend, SAM)  # after a sign-in what was left behind goes
    the_worker_clears()
    assert _left(player.id, supabase.objects, data_dir) == []
    assert its_id not in "".join(str(tables(schema)) for schema in schemas())
    assert state.spent_today() == 0.75 and state.engine_use(None) == (0, 10.0, 10.0), "none of it became the owner's"
    with state.common() as con:
        assert con.execute("SELECT count(*) FROM model_spend_by WHERE account_id IS NULL").fetchone()[0] == 0


def test_only_what_an_accounts_player_left_is_cleared_away(alex, full, resend, supabase, data_dir):
    """And never anything of the owner's, whatever the settings on this computer say about who there is."""
    p = "p7k2m9x4qd3"  # as somebody who was added in the app on the owner's computer, and published from there
    owners = [config.Player(name, name, None, data_dir / "players" / name) for name in (p, "wasinthesettings")]
    for one in owners:
        with config.playing_as(one):
            state.add_memory("goal", "win")
            state.add_spend(0.1)
        supabase.objects[f"{one.id}/manifest.json"] = b"{}"
        one.data.mkdir(parents=True, exist_ok=True)
    before = {schema: tables(schema) for schema in schemas()}, dict(supabase.objects)
    accounts_store.finish()
    assert ({schema: tables(schema) for schema in schemas()}, supabase.objects) == before
    assert all(one.data.is_dir() for one in owners) and alex.get("/api/games").json()["games"]


def test_nobody_from_the_settings_can_have_the_id_of_an_accounts_player(alex, monkeypatch):
    add(alex)
    listed = f'[{{"id": "{theirs(alex).id}", "username": "example_friend"}}]'
    monkeypatch.setenv("CHESS_COACH_MORE_PLAYERS", listed)
    with pytest.raises(players.PlayersError):
        players.more()


def test_games_that_arrive_after_the_unlinking_are_not_shown_with_the_next_name(alex, full, supabase):
    player = theirs(alex)
    assert alex.delete("/api/player/account").status_code == 200
    give_games(player, "wombat", too_late=True)
    assert alex.get("/api/games").json()["games"] == []
    assert alex.patch("/api/player", json=LINK | {"username": "example_other"}).status_code == 200
    assert alex.get("/api/games").json()["games"] == []
    told(alex.patch("/api/player", json=LINK), 409, "conflict")


def test_games_that_arrive_after_the_unlinking_go(alex, full, supabase):
    player = theirs(alex)
    assert alex.delete("/api/player/account").status_code == 200
    give_games(player, "wombat", too_late=True)
    accounts_store.finish()
    assert [name for name in supabase.objects if name.startswith(player.id)] == []


def test_the_owners_account_stays(site, resend):
    site.comes_in(resend, OWNER)
    told(site.delete("/api/account"), 409, "conflict")
    assert site.get("/api/games").status_code == 200


STEPS = [(state, "common"), (supabase_calls, "names"), (supabase_calls, "delete"), (published, "put_away"),
         (accounts_store, "delete_state"), (accounts_store.shutil, "rmtree")]  # fmt: skip


def _break_at(monkeypatch, number: int) -> list[str]:
    """Have the `number`th of all these calls fail, and everything after it, as when the server stops there. Returns
    the calls that were made."""
    calls = []

    def breaking(name: str, real):
        def call(*args, **more):
            calls.append(name)
            if len(calls) >= number:
                raise OSError("the server stopped")
            return real(*args, **more)

        return call

    for where, name in STEPS:
        monkeypatch.setattr(where, name, breaking(name, getattr(where, name)))
    return calls


def test_a_deletion_that_stops_anywhere_is_finished_later(alex, full, site, resend, sites, supabase, data_dir):
    number = 0
    while True:
        number += 1
        player = theirs(alex)
        its_id = alex.account().id
        with pytest.MonkeyPatch.context() as then:
            calls = _break_at(then, number)
            stopped = False
            try:
                accounts_store.delete(its_id)
            except OSError:
                stopped = True
        if not stopped:
            assert number > 8, calls
            the_worker_clears()
            assert _left(player.id, supabase.objects, data_dir) == []
            return
        if accounts_store.named(ALEX):
            assert number == 1, f"only the first step can fail and leave the account: {calls}"
            assert alex.get("/api/games").json()["games"]
            continue
        assert alex.get("/api/account").status_code == 401, "nobody gets in, however little is gone"
        assert ALEX not in str(tables("chess_coach")), "and the address goes first"
        left = _left(player.id, supabase.objects, data_dir)
        accounts_store.finish()
        assert _left(player.id, supabase.objects, data_dir) == left, "whoever began it is left to it at first"
        with state.common() as con:
            con.execute("UPDATE accounts SET deleted_at = deleted_at - 121")
        # The next one who comes in finishes it.
        Browser(site.app).comes_in(resend, SAM)
        the_worker_clears()
        assert _left(player.id, supabase.objects, data_dir) == [], calls
        del alex.headers[players.HEADER]
        with state.common() as con:
            con.execute("DELETE FROM sign_in_tries")
        alex.comes_in(resend, ALEX)
        add(alex, **LINK)
        give_games(theirs(alex), "wombat")
        give_work(theirs(alex), "quoll")


def test_an_unlinking_that_stops_anywhere_is_finished_later(alex, full, supabase, data_dir):
    player = theirs(alex)
    for number in range(2, 20):
        with pytest.MonkeyPatch.context() as then:
            calls = _break_at(then, number)
            stopped = False
            try:
                accounts_store.unlink(player.id)
            except OSError:
                stopped = True
        assert alex.get("/api/games").json()["games"] == [], "nobody sees them from the first step on"
        with state.common() as con:
            con.execute("UPDATE account_players SET unlinked_at = unlinked_at - 121")
            con.execute("DELETE FROM account_links")
        if number % 2:
            accounts_store.finish()
        assert alex.patch("/api/player", json=LINK).status_code == 200  # or linking another one does
        assert [name for name in supabase.objects if name.startswith(player.id)] == [], calls
        if not stopped:
            assert number > 4
            return
        give_games(theirs(alex), "wombat")
    raise AssertionError("it never ran to its end")


def test_the_route_says_deleted_also_when_it_stops_half_way(alex, full, supabase):
    player = theirs(alex)
    with pytest.MonkeyPatch.context() as then:
        then.setattr(supabase_calls, "names", lambda folder: (_ for _ in ()).throw(supabase_calls.StorageError("no")))
        reply = alex.delete("/api/account")
    assert reply.status_code == 200 and alex.get("/api/account").status_code == 401
    assert [name for name in supabase.objects if name.startswith(player.id)], "it is not all gone yet"


# ---------- from before there were accounts ----------


def test_the_owners_work_is_untouched_by_the_step_that_brings_accounts(shared, data_dir, monkeypatch):
    from tests import saved, world

    with monkeypatch.context() as before:
        before.setattr(migrations, "MIGRATIONS", migrations.MIGRATIONS[:14])
        world.build(data_dir)
        saved.fill("main", "quokka")
        with state.common() as con:
            con.execute("INSERT INTO invites (id, secret_hash, created_at, expires_at) VALUES ('i', 'h', 1, 2)")
            con.execute("INSERT INTO sign_ins (token_hash, email_hash, created_at, expires_at) VALUES ('t', ?, 1, 2)",
                        (OWNER,))  # fmt: skip
        was = tables("chess_coach")
        shared.close()
    state.list_sets()
    now = tables("chess_coach")
    assert {name: rows for name, rows in now.items() if name in was and name != "migrations"} == {
        name: rows for name, rows in was.items() if name != "migrations"
    }
    assert now["accounts"] == now["account_players"] == []


# ---------- the owner's commands ----------


@pytest.fixture
def run(alex, full, monkeypatch, capsys):
    """`chess-coach accounts ...` as on the owner's computer, which has the settings and is not the hosted copy."""

    def command(*args: str) -> str:
        with monkeypatch.context() as there:
            there.delenv("CHESS_COACH_HOSTED")
            cli.main(["accounts", *args])
        return capsys.readouterr().out

    capsys.readouterr()
    return command


def test_the_list_says_who_there_is_and_how_much_they_use(run, alex, site, resend):
    site.comes_in(resend, OWNER)
    with config.playing_as(theirs(alex)):
        state.add_spend(0.25)
        state.note_engine(state.spender(), 12.0)
    state.note_engine(None, 7.0)
    said = run("list")
    assert f"{ALEX}\n" in said and f"{OWNER}  (you)" in said and "2 accounts." in said
    assert f"player {theirs(alex).id}: example_alex on chess.com, " in said and "$0.25 in 30 days" in said
    assert said.index(ALEX) < said.index("searched 12 seconds") < said.index(OWNER) < said.index("searched 7 seconds")
    assert "player main: from the settings" in said and " 0.0 MB" not in said


def test_the_list_says_when_the_worker_was_last_heard_of(run):
    assert "The computer that reads games was never heard of." in run("list").splitlines()
    work_queue.seen("away", "b1")
    work_queue.seen("worker", "b1")
    for seconds, ago in ((5, "less than a minute"), (200, "3 minutes"), (3700, "1 hour"), (2.5 * 86400, "2 days")):
        with state.common() as con:
            con.execute("UPDATE workers SET seen_at = ? WHERE name = 'worker'", (time.time() - seconds,))
            con.execute("UPDATE workers SET seen_at = ? WHERE name = 'away'", (time.time() - 9 * 86400,))
        assert f"The computer that reads games was last heard of {ago} ago." in run("list").splitlines()


def test_the_owner_stops_an_account_and_lets_it_back_in(run, alex, site, resend):
    assert "let-in" in run("stop", ALEX.upper())
    assert alex.get("/api/games").status_code == 401 and "stopped" in run("list")
    later(61)
    alex.wants_code(ALEX)
    code = code_in(resend.sent[-1])
    assert "closed by the person" in told(alex.enters(code), 403, "closed")["message"]
    run("let-in", ALEX)
    assert alex.enters(code).status_code == 200 and alex.get("/api/games").json()["games"]


def test_the_owner_signs_out_one_browser_or_all(run, alex, site, resend):
    phone = Browser(site.app).comes_in(resend, ALEX)
    lines = run("browsers", ALEX).splitlines()
    assert len(lines) == 2 and all("until" in line for line in lines)
    assert "1 browser signed out" in run("sign-out", ALEX, lines[0].split()[0])
    assert sorted(b.get("/api/account").status_code for b in (alex, phone)) == [200, 401]
    with pytest.raises(SystemExit):
        run("sign-out", ALEX, "nope")
    assert "1 browser signed out" in run("sign-out", ALEX)
    assert "Not signed in anywhere" in run("browsers", ALEX)


def test_the_owner_deletes_an_account(run, alex, supabase, data_dir, monkeypatch):
    player = theirs(alex)
    monkeypatch.setattr("builtins.input", lambda _: "no")
    assert "Nothing deleted" in run("delete", ALEX) and alex.get("/api/games").status_code == 200
    monkeypatch.setattr("builtins.input", lambda _: "yes")
    assert "is deleted" in run("delete", ALEX)
    the_worker_clears()
    assert _left(player.id, supabase.objects, data_dir) == []


def test_the_commands_say_what_they_cannot_do(run, site, resend, monkeypatch):
    site.comes_in(resend, OWNER)
    for wrong in (("stop", OWNER), ("delete", OWNER, "--yes"), ("stop", "nobody@example.com")):
        with pytest.raises(SystemExit) as error:
            run(*wrong)
        assert "own account" in str(error.value) or "Nobody has an account" in str(error.value)
    monkeypatch.delenv("ALLOWED_EMAIL")
    with pytest.raises(SystemExit, match="ALLOWED_EMAIL"):
        run("list")
    monkeypatch.setenv("CHESS_COACH_STATE", "sqlite")
    with pytest.raises(SystemExit, match="hosted copy"):
        run("list")

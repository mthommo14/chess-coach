"""Players who are added in the app: with an account or without, changed, removed and brought back."""

import json
import os
import subprocess
import sys

import pytest
from fastapi.testclient import TestClient

from chess_coach import analyse, api, config, db, endpoints, jobs, level, newcomer, players, state, stockfish
from chess_coach.coach import prompts
from tests.sites_fake import chess_com_game, lichess_game

NOW = 1_797_000_000
HOUR = 3600
MOVES = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 6. Nxf7 Kxf7"
# Everything a player's screens ask for. None of it may fail for somebody who has nothing yet.
SCREENS = [
    "/api/player", "/api/profile", "/api/puzzle-sets", "/api/lessons", "/api/games", "/api/progress", "/api/jobs",
    "/api/strength", "/api/training-options",
]  # fmt: skip


@pytest.fixture
def no_process(monkeypatch):
    spawned = []
    monkeypatch.setattr(jobs, "_spawn", lambda job_id: spawned.append((config.player().id, job_id)))
    return spawned


@pytest.fixture
def client(sites, no_process):
    db.build()
    with TestClient(api.create_app()) as c:
        yield c


@pytest.fixture
def nobody(monkeypatch, tmp_path):
    """A new installation: no settings file and nothing in the environment."""
    monkeypatch.delenv("CHESS_COACH_USERNAME")
    monkeypatch.setattr(config, "player_file", lambda: tmp_path / "no-player.json")


def as_(player: dict) -> dict:
    return {players.HEADER: player["id"]}


def add(client, **body) -> dict:
    reply = client.post("/api/players", json=body)
    assert reply.status_code == 200, reply.text
    return reply.json()


def refused(reply, status: int, code: str) -> str:
    assert (reply.status_code, reply.json()["error"]["code"]) == (status, code), reply.text
    return reply.json()["error"]["message"]


# ---------- a first visit ----------


def test_a_first_visit_and_somebody_without_an_account(nobody, client):
    assert client.get("/api/health").json()["players"] == []
    assert "Nobody is set up here yet" in refused(client.get("/api/games"), 404, "not_found")
    assert len(client.get("/api/steps").json()["steps"]) == 10  # a first game against Stockfish needs nobody

    sam = add(client, name="  Sam ", level="new", time_zone="Europe/London")
    assert (sam["name"], sam["site"], sam["username"], sam["added_here"]) == ("Sam", None, "", True)
    assert sam["level"] == {"name": "new", "source": "said", "rating": 400, "by_rating": None}
    assert (sam["games"], sam["rating"], sam["fetched_at"], sam["job"]) == (0, None, None, None)
    listed = client.get("/api/health").json()["players"]
    assert [(p["id"], p["time_zone"]) for p in listed] == [(sam["id"], "Europe/London")]
    for path in SCREENS:
        reply = client.get(path, headers=as_(sam))
        assert reply.status_code == 200, (path, reply.text)
    assert client.get("/api/profile", headers=as_(sam)).json()["suggestions"][0] == "Show me how the pieces move"
    refused(client.get("/api/games"), 404, "not_found")  # the usual player is still nobody
    message = refused(client.post("/api/jobs", headers=as_(sam), json={"kind": "refresh"}), 400, "bad_request")
    assert "no account to fetch games from" in message


@pytest.mark.parametrize("body", [
    {}, {"name": "Sam"}, {"name": "x" * 41, "level": "new"},
    {"name": "Sam", "level": "god"}, {"name": "Sam", "level": "new", "time_zone": "Mars/Olympus"},
    {"site": "chess.com"}, {"username": "example_friend"}, {"site": "fide", "username": "example_friend"},
])  # fmt: skip
def test_half_a_player_is_not_added(client, body):
    refused(client.post("/api/players", json=body), 400, "bad_request")
    assert len(client.get("/api/health").json()["players"]) == 1
    assert not list(config.shared_dir().glob("players/*/player.json"))


@pytest.mark.parametrize("body", [{"level": "beginner"}, {"name": None, "level": "beginner"},
                                  {"name": " ", "level": "beginner"}])  # fmt: skip
def test_just_let_me_play_takes_no_name_and_the_coach_uses_none(client, body):
    guest = add(client, **body)
    assert (guest["name"], guest["username"], guest["level"]["name"]) == (None, "", "beginner")
    for path in SCREENS:
        assert client.get(path, headers=as_(guest)).status_code == 200, path
    with config.playing_as(players.find(guest["id"])):
        assert "have not been told the player's name" in prompts.app_prompt()
        assert 'added in the app: "You", then "Who plays here", then "Add a player"' in prompts.app_prompt()
    named = client.patch("/api/player", headers=as_(guest), json={"name": "Sam"}).json()
    assert (named["id"], named["name"]) == (guest["id"], "Sam")
    with config.playing_as(players.find(guest["id"])):
        assert "The player's name is Sam" in prompts.app_prompt()
    assert client.patch("/api/player", headers=as_(guest), json={"name": None}).json()["name"] is None


def test_who_has_not_said_how_well_they_play_goes_by_their_rating_later(client, sites, no_process):
    guest = add(client, name=None, level=None)
    assert guest["level"] == {"name": "beginner", "source": "unknown", "rating": 800, "by_rating": None}
    with config.playing_as(players.find(guest["id"])):
        assert "Nobody has said how well they play" in prompts.app_prompt()
    sites.lichess["example_friend"] = []
    now = client.patch("/api/player", headers=as_(guest), json={"site": "lichess", "username": "example_friend"}).json()
    assert (now["level"]["source"], now["level"]["name"]) == ("rating", now["level"]["by_rating"])


# ---------- accounts ----------


def test_looking_up_and_adding_an_account(client, sites, no_process):
    sites.chess_com["example_friend"] = [chess_com_game(1, "Example_Friend", "opp", NOW)]
    asked = {"site": "chess.com", "username": "@Example_Friend"}
    found = client.post("/api/players/look-up", json=asked).json()
    assert (found["username"], found["level"], found["player_id"]) == ("example_friend", "club", None)
    assert not list(config.shared_dir().glob("players/*"))  # looking keeps nothing

    friend = add(client, **asked)
    assert friend["job"]["kind"] == "first" and friend["job"]["ready"] is None
    assert (friend["level"]["name"], friend["level"]["source"]) == ("club", "rating")  # before any game is here
    assert no_process == [(friend["id"], friend["job"]["id"])]
    assert client.post("/api/players/look-up", json=asked).json()["player_id"] == friend["id"]
    assert "here already" in refused(client.post("/api/players", json=asked), 409, "conflict")


def test_the_account_that_was_just_shown_is_added_without_asking_the_site_again(client, sites):
    sites.lichess["example_friend"] = [lichess_game("abcdefgh", "Example_Friend", "opp", NOW)]
    asked = {"site": "lichess", "username": "Example_Friend"}
    assert client.post("/api/players/look-up", json=asked).status_code == 200
    before = len(sites.asked)
    sites.refuse = [429]  # what Lichess answers to a second question within seconds
    assert add(client, **asked)["username"] == "example_friend"
    assert len(sites.asked) == before


def test_the_usual_players_account_cannot_be_added_again(client, sites):
    sites.chess_com["example_player"] = []
    refused(client.post("/api/players", json={"site": "chess.com", "username": "example_player"}), 409, "conflict")


def test_what_a_site_answers_is_told_in_its_own_words(client, sites, monkeypatch):
    asked = {"site": "chess.com", "username": "example_friend"}
    assert "no player called" in refused(client.post("/api/players/look-up", json=asked), 404, "not_found")
    sites.refuse = [429]
    assert "too many requests" in refused(client.post("/api/players", json=asked), 429, "too_many")
    monkeypatch.setattr(endpoints, "PAUSES", (0.0, 0.0))  # the minute of quiet is over
    sites.refuse = [500]
    refused(client.post("/api/players", json=asked), 503, "unavailable")
    assert len(client.get("/api/health").json()["players"]) == 1


def test_somebody_gets_an_account_later_and_keeps_their_work(client, sites, no_process):
    sam = add(client, name="Sam", level="beginner")
    with config.playing_as(players.find(sam["id"])):
        state.add_memory("goal", "castle early")
    sites.lichess["example_friend"] = []
    account = {"site": "lichess", "username": "example_friend"}
    now = client.patch("/api/player", headers=as_(sam), json=account).json()
    assert (now["id"], now["site"], now["saved"]["notes"], now["job"]["kind"]) == (sam["id"], "lichess", 1, "first")
    assert now["level"]["source"] == "said" and now["level"]["by_rating"]
    refused(client.patch("/api/player", headers=as_(sam), json=account), 409, "conflict")


# ---------- what is told of them ----------


def test_what_is_kept_of_a_player_is_told_from_two_looks_at_it(client, visit):
    for name in ("Forks", "Pins"):
        state.create_set(name, "why", [{"id": "mine:1", "fen": "x"}])
    for _ in range(3):
        state.record_attempt("mine:1", "solved", True, 0, 0, 900, None)
    state.save_chat_session("s1", None)
    for text in ("Check captures", "Castle early", "Use the clock", "Look for forks"):
        state.add_memory("goal", text)
    level.say("strong")
    level.say_rating(1900, None)
    # One look for the numbers and what they said about their level, and one for their jobs, which are in a place of
    # their own on the hosted copy. A look is four statements before the first question.
    assert visit(client, "/api/player") == (2, 4 + 2 + 4 + 1)
    told = client.get("/api/player").json()
    assert told["saved"] == {"puzzle_sets": 2, "attempts": 3, "chats": 1, "lessons": 0, "notes": 4}
    assert (told["level"]["name"], told["level"]["source"], told["level"]["rating"]) == ("strong", "said", 1900)


# ---------- changing ----------


def test_changing_the_usual_player_leaves_their_file_alone(client, monkeypatch, tmp_path):
    before = client.get("/api/player").json()
    assert before["id"] == "main" and before["name"] == "Alex" and not before["added_here"]
    changed = client.patch("/api/player", json={"name": "Lee", "level": "strong", "time_class": "blitz"}).json()
    assert (changed["name"], changed["time_class"]) == ("Lee", "blitz")
    assert changed["level"]["name"] == "strong" and changed["level"]["source"] == "said"
    assert client.get("/api/games").json()["player"] == "Lee"
    back = client.patch("/api/player", json={"level": None, "name": None}).json()
    assert back["name"] is None and back["level"]["source"] == "unknown"
    refused(client.patch("/api/player", json={}), 400, "bad_request")
    refused(client.patch("/api/player", json={"time_zone": "Mars/Olympus"}), 400, "bad_request")
    refused(client.patch("/api/player", json={"site": "lichess", "username": "x1"}), 409, "conflict")
    refused(client.patch("/api/player", json={"since": "2020-01-01"}), 400, "bad_request")  # all of them are here
    refused(client.delete("/api/player"), 409, "conflict")


def test_games_are_brought_in_from_the_day_they_said_and_an_earlier_one_later(client, sites):
    sites.chess_com["example_friend"] = []
    friend = add(client, site="chess.com", username="example_friend", since="2026-10-01")
    assert friend["since"] == "2026-10-01"
    changed = client.patch("/api/player", headers=as_(friend), json={"since": "2026-01-01"}).json()
    assert changed["since"] == "2026-01-01"
    waiting = client.get("/api/jobs", headers=as_(friend)).json()["jobs"]
    assert sorted(job["kind"] for job in waiting) == ["first", "refresh"]
    assert changed["job"]["kind"] == "refresh" and changed["job"] in waiting
    [listed] = [p for p in client.get("/api/health").json()["players"] if p["id"] == friend["id"]]
    assert listed["since"] == "2026-01-01"
    told = refused(client.patch("/api/player", headers=as_(friend), json={"since": "2026-02-01"}), 400, "bad_request")
    assert "2026-01-01" in told
    nobody_there = client.post("/api/players", json={"level": "new", "since": "2026-01-01"})
    refused(nobody_there, 400, "bad_request")


@pytest.mark.parametrize("day", ["0024-09-27", "1969-12-31", "2006-12-31"])
def test_a_day_before_either_site_had_games_is_refused_by_its_name(client, sites, day):
    """A year that was typed as 24 is one of them, and Windows cannot even say when that was."""
    sites.chess_com["example_friend"] = []
    body = {"site": "chess.com", "username": "example_friend"}
    assert "1 January 2007" in refused(client.post("/api/players", json=body | {"since": day}), 400, "bad_request")
    friend = add(client, **body, since="2026-10-01")
    told = refused(client.patch("/api/player", headers=as_(friend), json={"since": day}), 400, "bad_request")
    assert "1 January 2007" in told and told.endswith("Choose that day or a later one.")
    first = client.patch("/api/player", headers=as_(friend), json={"since": "2007-01-01"})
    assert first.json()["since"] == "2007-01-01"


# ---------- removing ----------


def test_removing_keeps_everything_and_can_be_undone(client):
    sam = add(client, name="Sam", level="new")
    with config.playing_as(players.find(sam["id"])):
        state.create_set("Forks", "why", [{"id": "mine:1", "fen": "x"}])
        folder = config.data_dir()
    assert client.get("/api/player", headers=as_(sam)).json()["saved"]["puzzle_sets"] == 1
    gone = client.delete("/api/player", headers=as_(sam)).json()
    assert gone == {"id": sam["id"], "backup": str(folder)}
    assert (folder / "state.sqlite").exists()
    assert [p["id"] for p in client.get("/api/health").json()["players"]] == ["main"]
    refused(client.get("/api/puzzle-sets", headers=as_(sam)), 404, "not_found")
    listed = {"id": sam["id"], "name": "Sam", "username": "", "site": None}
    assert client.get("/api/players/removed").json() == {"players": [listed]}
    back = client.post("/api/players/restore", json={"id": sam["id"]}).json()
    assert client.get("/api/players/removed").json() == {"players": []}
    assert back["name"] == "Sam" and back["saved"]["puzzle_sets"] == 1
    for unknown in (sam["id"], "p0000000000", "../../x", "main"):
        refused(client.post("/api/players/restore", json={"id": unknown}), 404, "not_found")


def test_a_removed_player_whose_account_came_back_in_between(client, sites):
    sites.chess_com["example_friend"] = []
    account = {"site": "chess.com", "username": "example_friend"}
    first = add(client, **account)
    client.delete("/api/player", headers=as_(first))
    second = add(client, **account)
    assert second["id"] != first["id"]
    refused(client.post("/api/players/restore", json={"id": first["id"]}), 409, "conflict")


def test_removing_stops_the_jobs_process(data_dir):
    job, _ = state.add_job("refresh", {})
    code = "import time; time.sleep(120)"
    how = {"start_new_session": True} if os.name != "nt" else {}
    running = subprocess.Popen([sys.executable, "-c", code, job["id"]], **how)
    state.update_job(job["id"], status="running", pid=running.pid)
    try:
        jobs.stop_all()
        assert running.wait(20) != 0
        assert state.get_job(job["id"])["error"] == "It was stopped."
    finally:
        running.kill()


def test_a_process_that_only_has_the_jobs_number_is_left_alone(data_dir):
    job, _ = state.add_job("refresh", {})
    running = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"], start_new_session=True)
    state.update_job(job["id"], status="running", pid=running.pid)
    try:
        jobs.stop_all()
        assert running.poll() is None
    finally:
        running.kill()


def test_a_file_that_cannot_be_read_does_not_shut_the_others_out(client):
    sam = add(client, name="Sam", level="new")
    broken = config.shared_dir() / "players" / "p1" / "player.json"
    broken.parent.mkdir()
    broken.write_text("{")
    assert [p["id"] for p in client.get("/api/health").json()["players"]] == ["main", sam["id"]]


# ---------- the first job ----------


@pytest.fixture
def quick_engine(monkeypatch):
    """No Stockfish: every fourth position is bad for White, so there are mistakes of theirs to name."""
    monkeypatch.setattr(stockfish.Engine, "analyse", None)

    def evaluate(_engine, board, _depth):
        return (-250 if board.ply() % 4 == 1 else 30), None, list(board.legal_moves)[:1]

    monkeypatch.setattr(analyse, "evaluate", evaluate)


@pytest.fixture
def no_puzzles(monkeypatch):
    from chess_coach import openings, puzzles

    monkeypatch.setattr(openings, "download", lambda force=False: (_ for _ in ()).throw(OSError("no network")))
    monkeypatch.setattr(puzzles, "run", lambda workers, on_progress: None)


def run_first(player: dict) -> tuple[dict, list[int]]:
    """The body of the job, and what `ready` was told on the way."""
    ready, update = [], state.update_job

    def watch(job_id, result=None, **fields):
        if result:
            ready.append(result.get("ready"))
        update(job_id, result, **fields)

    with config.playing_as(players.find(player["id"])), pytest.MonkeyPatch.context() as patch:
        patch.setattr(state, "update_job", watch)
        config.play_all_along(config.player())
        try:
            jobs.run(player["job"]["id"])
        finally:
            config.play_all_along(None)
    return player, ready


def test_the_first_games_are_there_after_the_first_part(client, sites, quick_engine, no_puzzles, monkeypatch):
    monkeypatch.setattr(newcomer, "PARTS", (2, 3))
    sites.chess_com["example_friend"] = [
        chess_com_game(100 + i, "Example_Friend", "opp", NOW - i * HOUR, "blitz" if i % 3 else "rapid", MOVES, "180")
        for i in range(12)
    ]
    friend = add(client, site="chess.com", username="example_friend")
    _, ready = run_first(friend)
    assert ready == [2, 5, 5]
    now = client.get("/api/player", headers=as_(friend)).json()
    assert (now["time_class"], now["games"], now["analysed_games"], now["job"]) == ("blitz", 12, 5, None)
    shown = client.get("/api/games", headers=as_(friend)).json()
    assert shown["total"] == 8 and [g["analysed"] for g in shown["games"]] == [True] * 5 + [False] * 3
    progress = client.get("/api/progress", headers=as_(friend)).json()
    assert progress["analysed_games"] == 5 and progress["mistakes"]
    done = client.get(f"/api/jobs/{friend['job']['id']}", headers=as_(friend)).json()
    assert (done["status"], done["ready"]) == ("done", 5)
    assert client.get("/api/games").json()["total"] == 0  # none of it at the usual player's


def test_as_many_games_as_they_asked_for_and_more_later(client, sites, quick_engine, no_puzzles, monkeypatch):
    from chess_coach import cluster

    monkeypatch.setattr(cluster, "MIN_GAMES", 99)  # looking for patterns takes minutes, and this is not about them
    monkeypatch.setattr(newcomer, "PARTS", (1, 1, 18))
    sites.chess_com["example_friend"] = [
        chess_com_game(100 + i, "Example_Friend", "opp", NOW - i * 20 * 24 * HOUR, "rapid", MOVES) for i in range(24)
    ] + [chess_com_game(200, "Example_Friend", "opp", NOW - HOUR, "blitz", MOVES, "180")]
    friend = add(client, site="chess.com", username="example_friend", games_asked=20)
    _, ready = run_first(friend)
    assert ready == [1, 2, 20, 20]
    now = client.get("/api/player", headers=as_(friend)).json()
    assert (now["games_asked"], now["analysed_of_kind"], now["analysed_games"]) == (20, 20, 20)
    assert now["games"] == now["games_of_kind"] + 1 and now["since"] > "2007-01-01"
    more = client.patch("/api/player", headers=as_(friend), json={"games_asked": 40}).json()
    _, ready = run_first(more)
    assert ready[-1] == 24  # which are all there are
    now = client.get("/api/player", headers=as_(friend)).json()
    assert (now["games_asked"], now["analysed_of_kind"]) == (40, 24)
    assert now["since"] == "2007-01-01" and now["job"] is None


@pytest.mark.parametrize("step", ["analysis", "puzzles"])
def test_a_first_job_outlasts_a_minute_without_stockfish(client, sites, quick_engine, no_puzzles, monkeypatch, step):
    from chess_coach import one_game, puzzles

    monkeypatch.setattr(newcomer, "PARTS", (2, 3))
    waited = []
    monkeypatch.setattr(newcomer.time, "sleep", waited.append)
    where, name = (one_game, "look") if step == "analysis" else (puzzles, "run")
    works, failures = getattr(where, name), [1]

    def busy(*args, **kwargs):
        if failures:
            failures.pop()
            raise stockfish.EngineFailedError()
        return works(*args, **kwargs)

    monkeypatch.setattr(where, name, busy)
    sites.chess_com["example_friend"] = [
        chess_com_game(100 + i, "Example_Friend", "opp", NOW - i * HOUR, "rapid", MOVES) for i in range(5)
    ]
    friend = add(client, site="chess.com", username="example_friend")
    run_first(friend)
    done = client.get(f"/api/jobs/{friend['job']['id']}", headers=as_(friend)).json()
    assert (done["status"], done["ready"], waited) == ("done", 5, [60])


def test_a_stockfish_that_never_answers_ends_the_job(monkeypatch):
    monkeypatch.setattr(newcomer.time, "sleep", lambda _: None)
    tries = []

    def broken():
        tries.append(1)
        raise stockfish.EngineFailedError()

    with pytest.raises(stockfish.EngineFailedError):
        newcomer.patiently(broken)
    assert len(tries) == 2


def test_an_account_without_games_is_told_so(client, sites, no_puzzles):
    sites.lichess["example_friend"] = []
    friend = add(client, site="lichess", username="example_friend")
    run_first(friend)
    done = client.get(f"/api/jobs/{friend['job']['id']}", headers=as_(friend)).json()
    assert done["status"] == "done" and "no games in that time" in done["step"]


def test_a_first_job_that_cannot_reach_the_site_says_which(client, sites):
    sites.lichess["example_friend"] = [lichess_game("aaaaaaaa", "Example_Friend", "Opp", NOW)]
    friend = add(client, site="lichess", username="example_friend")
    sites.refuse = [500]
    with pytest.raises(Exception, match="Lichess"):
        run_first(friend)
    done = client.get(f"/api/jobs/{friend['job']['id']}", headers=as_(friend)).json()
    assert done["status"] == "failed" and "Lichess could not answer" in done["error"]


# ---------- the hosted copy ----------


def test_added_players_stay_on_this_computer(client, monkeypatch):
    from chess_coach import published

    add(client, name="Sam", level="new")
    assert published._those_published() == [None]
    assert "Sam" not in json.dumps(published._coaching_settings())
    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    assert players.added() == []
    for call in (lambda: players.only_on_this_computer("Adding a player"), lambda: players.change(name="Lee")):
        with config.playing_as(None), pytest.raises(players.NotHereError):
            call()

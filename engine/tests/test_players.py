"""More than one player on one server: each request is about one of them, and nothing crosses to the other."""

import json
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest

from chess_coach import config, db, jobs, lessons, openings, players, review, state
from chess_coach.coach import openrouter
from tests.chat_fakes import parse_stream
from tests.test_openrouter import asks, rereads, sorts, stream

MINE, THEIRS = {}, {players.HEADER: "friend"}
# What only one player's data holds: usernames, names, opponents, and the word `_fill` marks their saved work with.
SIGNS = {
    "owner": ("example_player", "Alex", "opp1", "opp2", "owner's"),
    "friend": ("example_friend", "Sam", "pal1", "pal2", "friend's"),
}


def _headers(who: str) -> dict:
    return THEIRS if who == "friend" else MINE


def _fill(who: str) -> None:
    """Saved work for one player, under the same ids for both wherever an id can be chosen."""
    with config.playing_as(players.find(who if who == "friend" else None)):
        puzzle = {"id": "mine:1:7:missed_chance", "fen": "8/8/8/8/8/8/8/8 w - - 0 1", "orientation": "white"}
        made = state.create_set(f"{who}'s set", f"{who}'s reason", [puzzle])
        state.record_attempt(puzzle["id"], "failed", False, 2 if who == "friend" else 1, 0, 900, made["id"])
        lesson = {
            "title": f"{who}'s lesson", "opening": {"name": "Italian Game", "eco": "C50"}, "side": "white",
            "intro": "i", "lines": [{"id": "l1", "name": f"{who}'s line", "moves": []}], "links": [],
        }  # fmt: skip
        state.create_lesson("les_1", lesson, None, None)
        state.save_chat_session("s1", None)
        state.add_chat_messages("s1", [{"role": "user", "content": f"{who}'s question"}])
        state.add_memory("goal", f"{who}'s goal")
        state.save_board_event({"id": "b1", "kind": "line", "title": f"{who}'s board"}, "s1")
        state.add_simulation("fen", "white" if who == "owner" else "black", 3, "1", 4)


@pytest.fixture(params=["sqlite", "postgres"])
def both(request, chat_client, friend):
    """The app with two players who each have games and saved work, with either database behind it."""
    if request.param == "postgres":
        request.getfixturevalue("shared")
    openings.openings_dir().mkdir()
    for part in openings.PARTS:
        (openings.openings_dir() / f"{part}.tsv").write_text("eco\tname\tpgn\nC20\tKings Pawn Game\t1. e4 e5\n")
    openings.import_book()
    _fill("owner")
    _fill("friend")
    return chat_client


def _asked(client, who: str) -> dict[str, str]:
    """Everything one player's screens read, and what the coach's SQL tool reads for them."""
    headers = _headers(who)
    sets = client.get("/api/puzzle-sets", headers=headers).json()["sets"]
    paths = [
        "/api/profile", "/api/puzzle-sets", f"/api/puzzle-sets/{sets[0]['id']}", "/api/lessons", "/api/lessons/les_1",
        "/api/games", "/api/games/1", "/api/games/2", "/api/progress", "/api/training-options", "/api/jobs",
    ]  # fmt: skip
    out = {}
    for path in paths:
        reply = client.get(path, headers=headers)
        assert reply.status_code == 200, (who, path, reply.text)
        out[path] = reply.text
    return out


def _inside(who: str) -> dict[str, str]:
    """The same below the API, where the caches are."""
    with config.playing_as(players.find(who if who == "friend" else None)):
        index = openings.game_index("white")
        found = {
            "review": review.review("1"), "index": [g["outcome"] for g in index.games.values()],
            "sql": db.run_readonly_query("SELECT opp_username FROM games ORDER BY 1")["rows"],
            "sql_state": db.run_readonly_query("SELECT title FROM state.puzzle_sets")["rows"],
            "messages": state.chat_messages("s1"), "memory": [m["text"] for m in state.list_memory()],
            "event": state.get_board_event("b1"), "who": [config.username(), config.player_name()],
        }  # fmt: skip
    return {name: json.dumps(value, default=str) for name, value in found.items()}


def _nothing_crossed(who: str, found: dict[str, str]) -> None:
    other = "owner" if who == "friend" else "friend"
    for where, text in found.items():
        assert not [s for s in SIGNS[other] if s in text], (who, where)


def test_each_player_gets_only_their_own_in_turn(both):
    first = {}
    for who in ("owner", "friend", "owner", "friend"):  # the second time from what was kept the first time
        found = _asked(both, who) | _inside(who)
        _nothing_crossed(who, found)
        assert first.setdefault(who, found) == found
    for where in (
        "/api/profile",
        "/api/puzzle-sets",
        "/api/lessons/les_1",
        "/api/games",
        "/api/games/1",
        "review",
        "sql",
        "sql_state",
        "messages",
        "memory",
        "event",
        "who",
    ):
        assert any(s in first["owner"][where] for s in SIGNS["owner"]), where  # or the test would prove nothing
        assert any(s in first["friend"][where] for s in SIGNS["friend"]), where
    assert first["owner"]["index"] != first["friend"]["index"]


def test_each_player_gets_only_their_own_at_the_same_time(both):
    alone = {who: _asked(both, who) | _inside(who) for who in SIGNS}
    review._review.cache_clear()
    openings._index_cache.clear()

    def ask(n: int) -> None:
        who = ("owner", "friend")[n % 2]
        found = _asked(both, who) | _inside(who)
        _nothing_crossed(who, found)
        assert found == alone[who]

    with ThreadPoolExecutor(6) as pool:
        list(pool.map(ask, range(18)))


def test_what_one_saves_the_other_cannot_reach(both):
    ids = {}
    for who in SIGNS:
        made = both.post("/api/training-sets", headers=_headers(who), json={"source": "mine", "count": 1})
        assert made.status_code == 200, made.text
        walk = both.post(
            "/api/walks", headers=_headers(who), json={"line": {"fen": START, "moves": ["e4"], "title": "t"}}
        )
        assert walk.status_code == 200, walk.text
        ids[who] = (made.json()["id"], walk.json()["id"])
    for who, other in (("owner", "friend"), ("friend", "owner")):
        for path, id_ in zip(("/api/puzzle-sets", "/api/walks"), ids[other], strict=True):
            assert both.get(f"{path}/{id_}", headers=_headers(who)).status_code == 404
            assert both.get(f"{path}/{id_}", headers=_headers(other)).status_code == 200
        attempt = {"puzzle_id": "x", "result": "solved", "first_try": True, "mistakes": 0, "hints": 0, "ms": 1}
        reply = both.post("/api/attempts", headers=_headers(who), json=attempt | {"set_id": ids[other][0]})
        assert reply.status_code == 404


START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"


def test_lesson_drafts_are_apart(both):
    draft = {"title": "d"}
    with config.playing_as(players.find("friend")):
        kept = lessons.keep_draft(draft)
        assert lessons.get_draft(kept) == draft
    assert lessons.get_draft(kept) is None


@pytest.fixture
def talking(both, monkeypatch):
    """The coach on a stand-in model that asks for the games, the notes and the saved sets, then ends its answer."""
    sent = []

    def answer(request: httpx.Request) -> httpx.Response:
        messages = json.loads(request.content)["messages"]
        if sorts(messages) or rereads(messages):
            return httpx.Response(200, text=stream({"content": "0" if sorts(messages) else "OK"}, cost=0))
        sent.append(messages)
        since = len(messages) - max(i for i, m in enumerate(messages) if m["role"] == "user") - 1
        tools = [("list_games", '{"limit": 2}'), ("get_memory", "{}"),
                 ("query_data", '{"sql": "SELECT title FROM state.puzzle_sets"}')]  # fmt: skip
        step = since // 2
        return httpx.Response(200, text=stream(*asks(*tools[step])) if step < 3 else stream({"content": "Done."}))

    monkeypatch.setenv("CHESS_COACH_PROVIDER", "openrouter")
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    real = openrouter.OpenRouterClient
    monkeypatch.setattr(openrouter, "OpenRouterClient", lambda s, p: real(s, p, transport=httpx.MockTransport(answer)))
    return both, sent


def test_the_chat_and_its_tools_are_about_the_player_who_asks(talking):
    client, sent = talking

    def ask(who: str) -> str:
        reply = client.post("/api/chat", headers=_headers(who), json={"session_id": None, "message": f"{who}'s hello"})
        events = parse_stream(reply.text)
        assert [d["ok"] for name, d in events if name == "tool_end"] == [True] * 3 and events[-1][0] == "done"
        return events[0][1]["session_id"]

    ask("owner")
    ask("friend")
    with ThreadPoolExecutor(4) as pool:
        sessions = list(pool.map(ask, ["owner", "friend"] * 3))
    assert len(sent) == 8 * 4
    for messages in sent:
        text = json.dumps(messages, ensure_ascii=False)
        who = "friend" if "friend's hello" in text else "owner"
        _nothing_crossed(who, {"what the model was sent": text})
    full = [json.dumps(m, ensure_ascii=False) for m in sent if len(m) == 8]
    assert len(full) == 8
    for text in full:
        who = "friend" if "friend's hello" in text else "owner"
        assert all(s in text for s in (SIGNS[who][2], f"{who}'s goal", f"{who}'s set"))

    theirs = sessions[1]
    assert state.chat_messages(theirs) == [] and state.get_chat_session(theirs) is None
    with config.playing_as(players.find("friend")):
        assert len(state.chat_messages(theirs)) == 8
        assert state.spent_today() == pytest.approx(8 * 4 * 0.0004)  # one limit for both
    assert state.spent_today() == pytest.approx(8 * 4 * 0.0004)


def test_an_unknown_player_is_refused_and_no_choice_is_the_usual_one(both):
    for path in ("/api/games", "/api/profile"):
        reply = both.get(path, headers={players.HEADER: "nobody"})
        assert reply.status_code == 404 and reply.json()["error"]["message"] == "There is no such player here."
    assert both.get("/api/games", headers={players.HEADER: "main"}).text == both.get("/api/games").text
    health = both.get("/api/health", headers={players.HEADER: "nobody"}).json()
    same = {"site": "chess.com", "time_zone": "Australia/Perth", "time_class": "rapid", "since": None,
            "games_asked": None, "added_here": False}  # fmt: skip
    assert health["players"] == [
        {"id": "main", "username": "example_player", "name": "Alex"} | same,
        {"id": "friend", "username": "example_friend", "name": "Sam"} | same,
    ]


def test_a_job_is_told_whose_games_it_is_about(friend, monkeypatch):
    seen = []
    monkeypatch.setenv("CHESS_COACH_COACHING_START", "2026-11-01")  # the usual player's, and not for the other
    usual, theirs = config.data_dir(), friend.data
    monkeypatch.setattr(jobs.subprocess, "Popen", lambda *a, env, **k: seen.append(env) or type("P", (), {"pid": 1}))
    jobs._spawn(state.add_job("refresh", {})[0]["id"])
    with config.playing_as(friend):
        jobs._spawn(state.add_job("refresh", {})[0]["id"])
        assert (config.data_dir() / "job_logs").exists()

    def in_the_job(env: dict) -> list:
        """What the job's process knows, also in a thread that Stockfish reports its progress from."""
        monkeypatch.setenv("CHESS_COACH_PLAYER", env["CHESS_COACH_PLAYER"])
        config.play_all_along(players.wanted())
        with ThreadPoolExecutor(1) as pool:
            return pool.submit(lambda: [config.username(), config.data_dir(), config.coaching().start]).result()

    try:
        assert in_the_job(seen[0])[:2] == ["example_player", usual]
        assert in_the_job(seen[1]) == ["example_friend", theirs, None]
        assert config.shared_dir() == usual  # the opening book and the library are not fetched again for them
    finally:
        config.play_all_along(None)


@pytest.mark.parametrize("text", [
    "{", "5", '[{"id": "a"}]', '[{"id": "main", "username": "x"}]', '[{"id": "a-b; DROP", "username": "x"}]',
    '[{"id": "a", "username": "x"}, {"id": "a", "username": "y"}]',
    '[{"id": "a", "username": "x", "time_zone": "Mars/Olympus"}]',
])  # fmt: skip
def test_a_list_that_is_wrong_stops_the_start(built, monkeypatch, text):
    from chess_coach import api

    monkeypatch.setenv("CHESS_COACH_MORE_PLAYERS", text)
    with pytest.raises(players.PlayersError):
        api.create_app()


def test_a_wrong_time_zone_stops_the_start(built, monkeypatch):
    from chess_coach import api

    monkeypatch.setenv("CHESS_COACH_TIME_ZONE", "Mars/Olympus")
    with pytest.raises(ValueError, match="Mars/Olympus is no time zone"):
        api.create_app()

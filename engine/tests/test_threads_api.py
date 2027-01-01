"""The threads of the web app, so that every device of a player has the same ones: a change is only kept when the device
knew what it changed, and a deleted thread is gone for all. In SQLite and in Postgres."""

import json

import pytest

from chess_coach import config, state, threads_api

GAME = {"id": "t_1", "name": "My evening game", "boards": [{"line": ["e2e4", "e7e5"]}], "note": "é \0 100%?"}


@pytest.fixture(params=["sqlite", "postgres"])
def client(request, chat_client):
    if request.param == "postgres":
        request.getfixturevalue("shared")
    return chat_client


def keep(client, name: str, rev: int = 0, thread: dict | None = None, age: int = 0, status: int = 200) -> dict:
    sent = {"rev": rev, "age": age, "thread": GAME if thread is None else thread}
    answer = client.put(f"/api/threads/{name}", json=sent)
    assert answer.status_code == status, answer.text
    return answer.json()


def changed(client, since: int = 0) -> dict:
    answer = client.get("/api/threads", params={"since": since})
    assert answer.status_code == 200, answer.text
    return answer.json()


def names(answer: dict) -> list[str]:
    return [one["id"] for one in answer["threads"]]


def test_another_device_reads_what_was_kept(client):
    assert changed(client) == {"threads": [], "rev": 0, "more": False}
    assert keep(client, "t_1", age=60_000) == {"rev": 1, "theirs": None}
    [found] = changed(client)["threads"]
    assert 60_000 <= found.pop("age") < 120_000
    assert found == {"id": "t_1", "rev": 1, "thread": GAME}


def test_only_what_changed_since_is_told_the_oldest_change_first(client):
    for name in ("t_1", "t_2", "t_3"):
        keep(client, name)
    assert (names(changed(client)), changed(client)["rev"]) == (["t_1", "t_2", "t_3"], 3)
    assert keep(client, "t_1", rev=1) == {"rev": 4, "theirs": None}
    assert names(changed(client, 2)) == ["t_3", "t_1"]
    assert changed(client, 4) == {"threads": [], "rev": 4, "more": False}


def test_a_change_that_did_not_know_of_another_is_not_kept_and_gets_the_other(client):
    keep(client, "t_1")
    keep(client, "t_1", rev=1, thread={"name": "from the phone"}, age=5000)
    refused = keep(client, "t_1", rev=1, thread={"name": "from the laptop"})
    assert 5000 <= refused["theirs"].pop("age") < 60_000
    assert refused == {"rev": 2, "theirs": {"id": "t_1", "rev": 2, "thread": {"name": "from the phone"}}}
    assert keep(client, "t_1", thread={"name": "as if it were new"})["theirs"]["thread"] == {"name": "from the phone"}
    assert keep(client, "t_1", rev=2, thread={"name": "both"}) == {"rev": 3, "theirs": None}


def test_a_deleted_thread_is_gone_for_every_device_with_its_words(client):
    keep(client, "t_1")
    keep(client, "t_2")
    assert client.delete("/api/threads/t_1").json() == {"rev": 3}
    assert client.delete("/api/threads/t_1").json() == {"rev": 3}  # once is enough
    [_, gone] = changed(client, 1)["threads"]
    assert (gone["id"], gone["rev"], gone["thread"]) == ("t_1", 3, None)
    # Also for a device that has sent it and has not heard of any other since: it still asks from the start.
    assert [(one["id"], one["thread"]) for one in changed(client)["threads"]] == [("t_2", GAME), ("t_1", None)]
    with state.connect() as con:
        kept = con.execute("SELECT thread_json FROM threads WHERE id = 't_1'").fetchone()
    assert kept[0] is None
    # A device that was away has changed it all the same.
    assert keep(client, "t_1", rev=1)["theirs"]["thread"] is None
    assert client.delete("/api/threads/t_9").status_code == 404


def test_undo_brings_it_back(client):
    keep(client, "t_1")
    client.delete("/api/threads/t_1")
    assert keep(client, "t_1", rev=2) == {"rev": 3, "theirs": None}
    assert [one["thread"] for one in changed(client, 2)["threads"]] == [GAME]


def test_a_server_that_lost_its_threads_takes_them_again(client):
    """Its state was emptied, and the device still counts from before."""
    assert keep(client, "t_1", rev=17) == {"rev": 1, "theirs": None}


def test_many_threads_come_in_parts(client, monkeypatch):
    monkeypatch.setattr(threads_api, "PART", 250)
    for n in range(5):
        keep(client, f"t_{n}", thread={"text": "x" * 100})
    seen, since, parts = [], 0, 0
    while True:
        part = changed(client, since)
        seen, since, parts = seen + names(part), part["threads"][-1]["rev"], parts + 1
        if not part["more"]:
            break
    assert (seen, parts) == ([f"t_{n}" for n in range(5)], 3)
    monkeypatch.setattr(threads_api, "PART", 10)
    assert names(changed(client)) == ["t_0"]  # one at least, however large


def test_there_is_a_limit_to_the_size_and_the_number(client, monkeypatch):
    refused = keep(client, "t_1", thread={"text": "x" * threads_api.LARGEST}, status=400)
    assert refused["error"]["code"] == "too_long" and "Begin a new one" in refused["error"]["message"]
    monkeypatch.setattr(threads_api, "MOST", 2)
    for name in ("t_1", "t_2"):
        keep(client, name)
    assert "2 threads" in keep(client, "t_3", status=400)["error"]["message"]
    keep(client, "t_1", rev=1)  # one that is there can change
    client.delete("/api/threads/t_1")
    keep(client, "t_3")
    keep(client, "t_1", rev=4, status=400)  # and one that comes back is one more


@pytest.mark.parametrize("sent", [
    {"rev": -1, "age": 0, "thread": {}}, {"rev": 0, "age": -1, "thread": {}}, {"rev": 0, "age": 0, "thread": []},
    {"rev": 0, "age": 0}, {"rev": 0, "age": 0, "thread": {}, "more": 1}, {"rev": 2**40, "age": 0, "thread": {}},
])  # fmt: skip
def test_what_is_not_right_is_refused(client, sent):
    assert client.put("/api/threads/t_1", json=sent).status_code == 400
    assert changed(client)["threads"] == []


def test_a_number_that_json_does_not_have_and_a_strange_name_are_refused(client):
    json_header = {"content-type": "application/json"}
    for value in ("NaN", "Infinity", "[" * 100_000):
        body = f'{{"rev": 0, "age": 0, "thread": {{"a": {value}}}}}'
        assert client.put("/api/threads/t_1", content=body, headers=json_header).status_code == 400, value[:9]
    for name in ("a b", "x" * 81, "..%5C"):
        assert client.put(f"/api/threads/{name}", json={"rev": 0, "age": 0, "thread": {}}).status_code == 400, name
    assert client.get("/api/threads", params={"since": 2**40}).status_code == 400


def test_half_a_character_is_kept_as_it_came(client):
    """A browser cuts a text where it likes, also through a picture of a smile."""
    body = '{"rev": 0, "age": 0, "thread": {"draft": "\\ud83d"}}'
    assert client.put("/api/threads/t_1", content=body, headers={"content-type": "application/json"}).status_code == 200
    assert "\\ud83d" in client.get("/api/threads").text


def test_each_player_has_their_own(client, friend):
    keep(client, "t_1")
    theirs = {"X-Chess-Player": "friend"}
    assert client.get("/api/threads", headers=theirs).json() == {"threads": [], "rev": 0, "more": False}
    client.put("/api/threads/t_1", json={"rev": 0, "age": 0, "thread": {"name": "Sam's"}}, headers=theirs)
    assert changed(client)["threads"][0]["thread"] == GAME
    with config.playing_as(friend):
        assert state.counts()["threads"] == 1


def test_no_other_website_can_read_or_change_them(chat_client):
    away = {"Sec-Fetch-Site": "cross-site"}
    sent = {"rev": 0, "age": 0, "thread": {}}
    assert chat_client.get("/api/threads", headers=away).status_code == 403
    assert chat_client.put("/api/threads/t_1", json=sent, headers=away).status_code == 403
    assert chat_client.delete("/api/threads/t_1", headers=away).status_code == 403


def test_the_coach_does_not_see_them_in_its_sql(data_dir):
    assert "threads" in state.NOT_SHOWN and "threads" in state.STATE_TABLES


def test_they_are_stored_as_text_that_any_database_takes(client):
    keep(client, "t_1")
    with state.connect() as con:
        assert json.loads(con.execute("SELECT thread_json FROM threads").fetchone()[0]) == GAME

"""What the player says about an answer is kept with it, read back with it and deleted with it. In SQLite and in
Postgres."""

import json

import pytest

from chess_coach import config, heard, signin, state
from chess_coach.coach import trace
from tests.chat_fakes import FakeClient, parse_stream, result, text_block_events
from tests.test_heard import turn as asked
from tests.test_signin import join, site

__all__ = ["site"]  # a fixture


@pytest.fixture(params=["sqlite", "postgres"])
def client(request, chat_client):
    if request.param == "postgres":
        request.getfixturevalue("shared")
    FakeClient.script = [*text_block_events("A fork hits two things at once."), result()]
    return chat_client


def ask(client, message: str, session_id: str | None = None) -> tuple[str, int]:
    """The conversation and the number of the turn, as the app hears them."""
    answer = client.post("/api/chat", json={"session_id": session_id, "message": message})
    name, data = parse_stream(answer.text)[0]
    assert name == "session"
    return data["session_id"], data["turn"]


def say(client, sid: str, turn: int, verdict: str | None, words: str | None = None, status: int = 200) -> dict:
    answer = client.put(f"/api/chat/{sid}/turns/{turn}/heard", json={"verdict": verdict, "words": words})
    assert answer.status_code == status, answer.text
    return answer.json()


def turns(client, sid: str) -> list[dict]:
    return client.get(f"/api/chat/{sid}").json()["turns"]


def test_it_is_read_back_with_its_own_answer(client):
    sid, first = ask(client, "What is a fork?")
    _, second = ask(client, "And a pin?", sid)
    assert [(t["id"], t["heard"]) for t in turns(client, sid)] == [(first, None), (second, None)]
    kept = {"verdict": "missed", "words": "I asked about a pin"}
    assert say(client, sid, second, "missed", "  I asked\n about a pin ") == {"heard": kept}
    assert [t["heard"] for t in turns(client, sid)] == [None, kept]


def test_it_can_be_changed_and_taken_back(client):
    sid, turn = ask(client, "What is a fork?")
    say(client, sid, turn, "wrong", "That was a pin")
    say(client, sid, turn, "helped")
    assert turns(client, sid)[0]["heard"] == {"verdict": "helped", "words": None}
    assert say(client, sid, turn, None, "never mind") == {"heard": None}
    assert turns(client, sid)[0]["heard"] is None
    with state.connect() as con:
        assert tuple(con.execute("SELECT verdict, remark, heard_at FROM chat_history").fetchone()) == (None,) * 3


def test_only_an_answer_that_is_there_can_be_judged(client):
    sid, turn = ask(client, "What is a fork?")
    other, _ = ask(client, "What is a pin?")
    say(client, sid, turn + 100, "wrong", status=404)
    say(client, sid, 2**70, "wrong", status=400)
    say(client, other, turn, "wrong", status=404)
    say(client, "nobody", turn, "wrong", status=404)
    say(client, sid, turn, "awful", status=400)
    say(client, sid, turn, "wrong", "x" * 301, status=400)
    client.delete(f"/api/chat/{sid}")
    say(client, sid, turn, "wrong", status=404)
    client.post(f"/api/chat/{sid}/restore")
    assert turns(client, sid)[0]["heard"] is None


def test_it_is_deleted_with_the_conversation_and_so_is_a_report_of_it(client):
    sid, turn = ask(client, "What is a fork?")
    say(client, sid, turn, "wrong", "That was a pin")
    state.report_file().write_text("That was a pin")
    client.delete(f"/api/chat/{sid}")
    state.forget_chats("2000")
    assert state.report_file().exists(), "it can still be brought back"
    state.forget_chats("9999")
    assert not state.report_file().exists()
    with state.connect() as con:
        assert con.execute("SELECT count(*) FROM chat_history").fetchone()[0] == 0


def test_the_coach_is_not_told(client):
    sid, turn = ask(client, "What is a fork?")
    say(client, sid, turn, "wrong", "Zugzwang nonsense")
    ask(client, "And a pin?", sid)
    assert "nonsense" not in json.dumps([t["steps"] for t in trace.of(sid)])


def test_a_guest_of_the_hosted_copy_can_say_it_and_a_stranger_cannot(site):
    with config.playing_as(None):
        turn = asked("a", "What is a fork?")
    say(site, "a", turn, "wrong", "Let me in", status=401)
    assert join(site, signin.invite()[1]).status_code == 200
    kept = {"verdict": "wrong", "words": "That was a pin"}
    assert say(site, "a", turn, **kept) == {"heard": kept}
    assert turns(site, "a")[0]["heard"] == kept
    assert [(t.verdict, t.words) for t in heard.read().turns] == [("wrong", "That was a pin")]


def test_the_level_the_player_had_is_kept_with_the_turn(chat_client):
    FakeClient.script = [*text_block_events("Hello."), result()]
    assert chat_client.patch("/api/player", json={"level": "strong"}).status_code == 200
    sid, _ = ask(chat_client, "Hi there coach")
    (coach,) = [s for s in trace.of(sid)[0]["steps"] if s["step"] == "coach"]
    assert coach["level"] == "strong"

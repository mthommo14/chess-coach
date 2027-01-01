"""What the player says about an answer is kept with it, read back with it and deleted with it. In SQLite and in
Postgres."""

import json

import pytest

from chess_coach import config, heard, queries, state
from chess_coach.coach import trace
from tests import world
from tests.chat_fakes import FakeClient, parse_stream, result, text_block_events
from tests.hosted import OWNER
from tests.test_desktop import add_analysed_game
from tests.test_heard import turn as asked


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


def test_on_the_hosted_copy_whoever_signed_in_can_say_it_and_a_stranger_cannot(site, resend):
    with config.playing_as(None):
        turn = asked("a", "What is a fork?")
    say(site, "a", turn, "wrong", "Let me in", status=401)
    site.comes_in(resend, OWNER)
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


# ---------- what is said to be wrong ----------


def wrong(client, status: int = 200, **body) -> dict:
    answer = client.post("/api/said-wrong", json=body)
    assert answer.status_code == status, answer.text
    return answer.json()


@pytest.fixture
def game(client) -> dict:
    add_analysed_game()
    return client.get("/api/games/900001").json()


def kept_wrong() -> list[tuple]:
    with state.connect() as con:
        rows = con.execute("SELECT kind, words, about_json FROM said_wrong ORDER BY id").fetchall()
    return [(kind, words, json.loads(about)) for kind, words, about in rows]


def test_a_puzzle_is_kept_with_its_position_its_game_and_its_answer(client):
    puzzle = {  # in no database any more, so it is shown as it was when the set was made
        "id": "mine:9:7:missed_chance", "fen": world.FEN, "orientation": "white", "explanation": "It is mate.",
        "solution": [{"uci": "h5f7", "san": "Qxf7#"}], "acceptable": [],
        "game": {"id": "1", "url": "https://chess.example/1", "opponent": "someone"},
    }  # fmt: skip
    made = state.create_set("Mine", "", [puzzle])
    body = {"kind": "puzzle", "set_id": made["id"], "puzzle_id": puzzle["id"]}
    assert wrong(client, **body, words="  Bxf7+ wins\n too ") == {"ok": True}
    ((kind, words, about),) = kept_wrong()
    assert (kind, words) == ("puzzle", "Bxf7+ wins too")
    assert (about["position"], about["game"], about["answer"]) == (world.FEN, "1", "Qxf7#")
    assert about["address"] == "https://chess.example/1" and "someone" not in json.dumps(about)
    wrong(client, 404, **body | {"puzzle_id": "lichess:a"}, words="x")
    wrong(client, 404, **body | {"set_id": "set_a"}, words="x")
    assert len(kept_wrong()) == 1


@pytest.mark.parametrize("puzzle_id", ["mine:1:7:safe_move", "lichess:tst01"])
def test_a_puzzle_is_kept_as_it_was_shown_and_not_as_it_was_when_the_set_was_made(client, puzzle_id):
    old = [{"uci": "a2a3", "san": "a3"}]
    before = queries.get_puzzles([puzzle_id])[puzzle_id] | {
        "explanation": "An older reading.", "solution": old, "acceptable": old,
    }  # fmt: skip
    made = state.create_set("Mine", "", [before])
    (shown,) = client.get(f"/api/puzzle-sets/{made['id']}").json()["puzzles"]
    wrong(client, kind="puzzle", set_id=made["id"], puzzle_id=puzzle_id, words="Another move wins as well")
    ((_, _, about),) = kept_wrong()
    assert about["it says"] == shown["explanation"] != "An older reading."
    assert about["answer"] == (" ".join(m["san"] for m in shown["solution"]) or None) != "a3"
    assert about["also counts"] == (", ".join(m["san"] for m in shown["acceptable"]) or None) != "a3"


def test_the_label_of_a_move_is_kept_as_it_is_now(client, game):
    move = game["moves"][6]
    wrong(client, kind="label", game_id=game["id"], ply=move["ply"], words="It was forced")
    ((_, _, about),) = kept_wrong()
    assert (about["game"], about["position"], about["label"]) == (game["id"], move["fen_before"], move["label"])
    assert about["move"].endswith(move["san"]) and about["it says"] == move["comment"]
    wrong(client, 404, kind="label", game_id=game["id"], ply=999, words="x")
    wrong(client, 404, kind="label", game_id="987", ply=1, words="x")


def test_a_pattern_is_kept_with_the_move_it_was_last_found_in(client, game):
    (found, *_) = client.get("/api/progress").json()["mistakes"]
    wrong(client, kind="pattern", pattern=found["pattern"], words="That is not what happened")
    ((_, _, about),) = kept_wrong()
    assert about["pattern"] == found["title"] and about["game"] == found["newest"]["game_id"] and about["position"]
    wrong(client, 404, kind="pattern", pattern="nonsense", words="x")


@pytest.mark.parametrize("words", ["", " \n\x00 ", "zugzwang " * 40, None, 7])
def test_it_needs_one_line_and_an_error_does_not_repeat_it(client, words, caplog):
    said = wrong(client, 400, kind="label", game_id="1", ply=1, words=words)
    assert kept_wrong() == [] and "zugzwang" not in json.dumps(said) + caplog.text


def test_the_coach_and_its_tools_cannot_read_it(client, game):
    wrong(client, kind="label", game_id=game["id"], ply=1, words="Zugzwang nonsense")
    assert "said_wrong" not in state.shown() and "nonsense" not in json.dumps(state.shown())

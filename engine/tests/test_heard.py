"""The private page of what players ask (`heard.py`), from made-up conversations. In SQLite and in Postgres."""

import json
import re

import pytest

from chess_coach import cli, config, heard, state
from chess_coach.coach import tools, trace
from tests.test_apart import _addresses

ONCE = "2026-12-20T10:00:00Z"


@pytest.fixture(params=["sqlite", "postgres"])
def kept(request, built):
    if request.param == "postgres":
        request.getfixturevalue("shared")


def turn(chat: str, asked: str, steps: list | None = None, *, used=(), status="done", says=None, seconds=2.0,
         answer="An answer.", board=None, choices=()) -> int:  # fmt: skip
    """One question with its answer, as `coach/chat.py` keeps them. Without `steps` it is from before traces were."""
    if state.get_chat_session(chat) is None:
        state.save_chat_session(chat, None)
    number = state.add_chat_turn(chat, asked, board)
    events = [{"event": "tool_start", "data": {"id": name, "name": name, "label": ""}} for name in used]
    if answer:
        events.append({"event": "text_delta", "data": {"text": answer}})
    if choices:
        events.append({"event": "choices", "data": {"prompt": None, "options": [{"message": m} for m in choices]}})
    state.end_chat_turn(number, status, events)
    if steps is not None:
        with state.connect() as con:
            con.execute(
                "INSERT INTO turn_traces (id, session_id, seconds, usd, steps_json) VALUES (?, ?, ?, ?, ?)",
                (number, chat, seconds, 0.0, json.dumps(steps)),
            )
    if says:
        assert state.hear_about_turn(chat, number, *says)
    return number


def coach(level: str) -> dict:
    return {"step": "coach", "at": 0.0, "model": "m", "level": level, "prompt": "p"}


def tool(name: str, result: dict, ok: bool = True, **args) -> dict:
    return {"step": "tool", "at": 0.1, "name": name, "args": args, "ok": ok, "result": json.dumps(result)}


def search(found: int) -> dict:
    return {"step": "search", "at": 0.1, "stream": "notes", "query": "q", "found": found}


def items(*ids: str, taken: bool) -> dict:
    listed = [{"id": i, "title": i, "ranks": {}, "jev": None, "taken": taken, "why": "", "words": 3} for i in ids]
    return {"step": "items", "at": 0.2, "stream": "notes", "items": listed}


def part(page: str, name: str) -> str:
    """The section of the page with this id."""
    return page.split(f'id="{name}"')[1].split("<h2")[0]


def test_every_tool_says_what_a_question_was_about_or_is_known_to_say_nothing():
    known = set(heard._BY_TOOL) | set(heard.ANY)
    assert {s.name for s in tools.specs("app")} | set(tools.LABELS) == known
    assert not set(heard._BY_TOOL) & set(heard.ANY)


def test_what_is_asked_is_counted_by_subject_and_level(kept):
    turn("a", "How did my last game go?", [coach("club")], used=["search_knowledge", "review_game"])
    turn("a", "Why does that matter?", [coach("strong"), search(4), items("note:endgames/opposition#0", taken=True)])
    turn("b", "What is a fork?", [coach("club")])
    turn("b", "", [coach("club")], board={"answer": {"event_id": "e"}})
    turn("c", "Why is that wrong?", board={"puzzle": {"set_id": "s"}})
    turn("c", "Blorp?")
    found = heard.read()
    assert [(t.subject, t.level) for t in found.turns[:4]] == [
        ("Their games", "club"), ("Endgames", "strong"), ("Tactics", "club"), (heard.MOVED, "club"),
    ]  # fmt: skip
    assert [t.subject for t in found.turns[4:]] == ["Puzzles", heard.ELSE]
    assert found.turns[5].level == config.level().name, "nothing says what it was then"
    table = part(heard.page(found), "asked")
    assert re.search(r"Their games</a><td class=\"n\">1<td class=\"n\"><td class=\"n\">1", table)


@pytest.mark.parametrize(
    ("first", "second", "again"),
    [
        ("How do I stop hanging pieces?", "What can I do about hanging my pieces?", True),
        ("What is a fork?", "what's a fork", True),
        ("What is a fork?", "No, I meant the one in my last game", True),
        ("What is a fork?", "That's not what I asked", True),
        ("What is a fork?", "I still don't understand", True),
        ("What is a fork?", "And what is a pin?", False),
        ("What is a fork?", "How do I fork the king and the rook?", False),
        ("Shall we go on?", "No thanks", False),
        ("Shall we go on?", "no", False),
        ("", "Not what I wanted", False),
        ("What is a fork?", "", False),
    ],
)
def test_a_question_asked_again_in_other_words_is_found(first, second, again):
    assert heard.asked_again(first, second) is again


def test_only_the_next_question_of_the_same_conversation_asks_again(kept):
    turn("a", "What is a skewer?", choices=["Show me a skewer"])
    turn("a", "Show me a skewer")  # pressed
    turn("a", "Show a skewer, please", status="failed")
    turn("a", "Show a skewer, please")  # sent once more, because no answer came
    turn("b", "What is a skewer?")
    assert [(a.asked, b.asked) for a, b in heard.read().again] == [("Show me a skewer", "Show a skewer, please")]


@pytest.mark.parametrize(
    ("steps", "says"),
    [
        ([tool("search_knowledge", {"notes": [], "topics": {}}, query="blorp")], 'There is no note on "blorp"'),
        ([search(0)], "No passage was found, and no tool was used"),
        ([search(5), items("note:rules/draws#0", taken=False)], "None of 5 passages was taken, and no tool was used"),
        ([search(5), items("note:rules/draws#0", taken=False), tool("list_games", {})], None),
        ([search(5), items("note:rules/draws#0", taken=True)], None),
        ([search(0), tool("list_games", {}, ok=False)], "No passage was found, and no tool was used"),
        ([tool("search_knowledge", {"notes": [{"id": "rules/draws"}]}, query="draws")], None),
        ([], None),
    ],
)
def test_where_nothing_was_found(steps, says):
    assert heard.nothing_found(steps) == says


def test_the_page_says_where_the_coach_failed_and_every_row_opens_the_whole_turn(kept):
    turn("a", "What is a fork?", [coach("club")], says=("helped", None))
    turn("a", "And a windmill?", [coach("club"), search(0)], seconds=31.0, says=("missed", "I meant the mill"))
    turn("b", "Tell me everything", [coach("club")], status="stopped")
    turn("c", "Hello?", status="failed", answer="")
    page = heard.page(heard.read())
    assert "4 questions in 3 conversations" in page
    marks = part(page, "marks")
    assert "And a windmill?" in marks and "<b>Not what they asked</b>. I meant the mill" in marks
    assert "What is a fork?" not in marks
    assert "And a windmill?" in part(page, "nothing")
    waits = part(page, "waits")
    assert "One in ten took 31&nbsp;s or more" in waits and waits.index("windmill") < waits.index("fork")
    before, none, last = part(page, "stops").split("<h3>")[1:]
    assert "Tell me everything" in before and "Hello?" in none
    assert last.count("<tr><td") == 3 and "What is a fork?" not in last
    linked = set(re.findall(r'href="#([\w-]+)"', page))
    assert {"turn-1", "turn-2", "turn-3", "turn-4", "about-0"} <= linked
    assert linked <= set(re.findall(r'id="([\w-]+)"', page)), "every link leads somewhere"
    whole = page.split('id="turn-2"')[1].split("</details>")[0]
    assert "31.0 seconds" in whole and "An answer." in whole and "Before: <a" in whole and "After" not in whole
    assert "The player wrote:\nHello?" in page and "0.0 seconds" not in page, "it is not known how long that took"


def test_nothing_that_a_player_writes_can_do_anything_on_the_page(kept):
    bad = '<script>alert(1)</script><a href="#x" onclick="x()">"\'&'
    turn("a", bad, [coach("club"), tool("search_knowledge", {"notes": []}, query=bad)], used=[bad], answer=bad,
         says=("wrong", bad))  # fmt: skip
    turn("a", bad + " not that")
    page = heard.page(heard.read())
    assert "<script" not in page and "onclick=&quot;" in page and 'onclick="' not in page
    assert "default-src 'none'" in page


def test_what_was_deleted_is_not_in_it(kept):
    turn("a", "A secret wish")
    turn("b", "What is a pin?")
    state.delete_chat("a")
    assert [t.asked for t in heard.read().turns] == ["What is a pin?"]


def test_the_command_writes_everyones_questions_into_one_file(friend, capsys, monkeypatch):
    monkeypatch.setattr(state, "now_iso", lambda: ONCE)
    turn("a", "What is a fork?")
    with config.playing_as(friend):
        turn("b", "What is a pin?")
    cli.main(["heard"])
    path = state.report_file()
    assert str(path) in capsys.readouterr().out
    page = path.read_text(encoding="utf-8")
    assert "2 questions in 2 conversations of 2 players, 20 December 2026" in page
    assert "Sam, 20 Dec 18:00" in page, "in the player's own time zone"
    cli.main(["heard", "--days", "1"])
    assert "Nobody has asked anything yet." in path.read_text(encoding="utf-8")


def test_no_address_gives_it_out(chat_client):
    turn("a", "What is a zugzwang fork?")
    path = heard.write()
    assert "zugzwang fork" in path.read_text(encoding="utf-8")
    assert {path: ways for path, ways in _addresses(chat_client.app).items() if "heard" in path} == {
        "/api/chat/{session_id}/turns/{turn}/heard": ["put"]
    }
    for address in ("/heard.html", "/data/heard.html", "/api/heard", "/api/heard.html", "/../heard.html"):
        assert "zugzwang fork" not in chat_client.get(address).text


def test_the_coach_cannot_read_what_players_say_about_it():
    assert {"chat_history", "turn_traces"} <= set(state.NOT_SHOWN)


def test_a_whole_turn_is_told_as_the_command_traces_tells_it(kept):
    number = turn("a", "What is a fork?", [coach("club"), search(3)])
    (found,) = heard.read().turns
    assert found.whole == trace.in_words(trace.read(number))

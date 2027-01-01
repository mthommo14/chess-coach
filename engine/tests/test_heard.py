"""The private page of what players ask (`heard.py`), from made-up conversations. In SQLite and in Postgres."""

import json
import re
import time
import unicodedata
from datetime import date

import pytest

from chess_coach import accounts_store, cli, config, heard, players, postgres, state
from chess_coach.coach import tools, trace
from tests.hosted import OWNER, schemas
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


# ---------- one account, or all testers ----------


@pytest.fixture(params=["sqlite", "postgres"])
def two(request, friend, monkeypatch) -> dict[str, config.Player | None]:
    """Two testers, by what the command calls them: two players of this computer, or two accounts of the hosted copy."""
    if request.param == "sqlite":
        return {"main": None, "friend": friend}
    request.getfixturevalue("shared")
    monkeypatch.setenv("ALLOWED_EMAIL", OWNER)
    monkeypatch.setenv("CHESS_COACH_SIGN_UP", "open")
    return {one: an_account(one) for one in ("alex@example.com", "sam@example.com")}


def an_account(email: str) -> config.Player:
    with state.common() as con:
        accounts_store.sign_in(con, email, time.time())
    new = accounts_store.new_player_id()
    data = config.shared_dir() / "players" / new
    accounts_store.add_player(accounts_store.named(email).id, config.Player(new, "", None, data, added_here=True))
    return accounts_store.player(new)


def test_a_question_is_listed_with_its_board_its_answer_its_steps_and_what_they_said(two):
    (who, player), _ = two.items()
    board = {"fen": "8/8/8/8/8/8/8/K6k w - - 0 1", "game": {"game_id": "143", "ply": 12}}
    puzzle = {"puzzle": {"puzzle_id": "p7", "set_id": "s7", "status": "failed"}}
    with config.playing_as(player):
        turn("a", "Why not?", [coach("club"), tool("list_games", {"n": 7})], board=board, says=("missed", "I meant h4"))
        turn("a", "And now?", [coach("club")], board=puzzle)
    first, second, counted = heard.of_account(who).split("\n\n\n")
    assert "On the board: game 143 after 12 moves of either side, 8/8/8/8/8/8/8/K6k w - - 0 1\n" in first
    assert "The player wrote:\n    Why not?" in first and "The player read:\n    An answer." in first
    assert "list_games {}" in first and '{"n": 7}' in first
    assert first.endswith("Did this help? Not what they asked: I meant h4")
    assert "On the board: puzzle p7 of the set s7, failed\n" in second and second.endswith("They did not say.")
    assert counted == "2 questions, and 0 things said to be wrong."


def test_a_day_is_one_by_the_players_own_clock(two, monkeypatch):
    (who, player), _ = two.items()
    times = {"Late": "19T15:59:59Z", "First": "19T16:00:00Z", "Last": "20T15:59:59Z", "Early": "20T16:00:00Z"}
    with config.playing_as(player):
        for asked, when in times.items():
            monkeypatch.setattr(state, "now_iso", lambda when=when: f"2026-12-{when}")
            turn("a", asked)
            state.say_wrong("puzzle", f"{asked} too", {})
    told = heard.of_account(who, date(2026, 12, 20))
    assert "20 December 2026, 00:00" in told and "First too" in told and "Last too" in told
    assert "Late" not in told and "Early" not in told and "2 questions, and 2 things" in told


def test_one_tester_is_listed_without_the_other_and_nobody_with_what_they_deleted(two):
    (who, one), (other, second) = two.items()
    with config.playing_as(one):
        turn("a", "What is a fork?")
        turn("b", "A secret wish")
        state.delete_chat("b")
    with config.playing_as(second):
        turn("c", "What is a pin?")
        state.say_wrong("label", "It was the best move", {"position": "8/8 w", "game": None})
    mine, theirs = heard.of_account(who), heard.of_account(other)
    assert "What is a fork?" in mine and "a pin" not in mine and "best move" not in mine and "secret" not in mine
    assert "What is a pin?" in theirs and "a fork" not in theirs
    assert "The label of a move: It was the best move\nposition: 8/8 w\n\n\n" in theirs
    both = heard.newest(50)
    assert both.index("What is a fork?") < both.index("What is a pin?") and "secret" not in both


def test_the_last_ones_are_the_last_of_all_testers_together(two, monkeypatch):
    for n in range(6):
        monkeypatch.setattr(state, "now_iso", lambda n=n: f"2026-12-20T10:0{n}:00Z")
        with config.playing_as(list(two.values())[n % 2]):
            turn("a", f"Question {n}")
            state.say_wrong("pattern", f"Wrong {n}", {})
    told = heard.newest(3)
    said = re.findall(r"(?:Question|Wrong) \d", told)
    assert said == ["Question 3", "Wrong 3", "Question 4", "Wrong 4", "Question 5", "Wrong 5"]


def test_the_owner_is_no_tester_and_looking_makes_nothing(shared, built, monkeypatch, capsys):
    monkeypatch.setenv("ALLOWED_EMAIL", OWNER)
    monkeypatch.setenv("CHESS_COACH_SIGN_UP", "open")
    with state.common() as con:
        accounts_store.sign_in(con, OWNER, time.time())
    an_account("alex@example.com")
    turn("a", "My own question")
    cli.main(["heard", "--account", OWNER.upper()])
    assert "My own question" in capsys.readouterr().out
    cli.main(["heard", "--last"])
    assert capsys.readouterr().out == "0 questions, and 0 things said to be wrong.\n"
    assert schemas() == {postgres.SCHEMA_NAME}
    with pytest.raises(SystemExit, match="Nobody has an account"):
        cli.main(["heard", "--account", "sam@example.com"])


def test_the_owner_is_looked_up_without_making_anything_for_who_is_only_on_this_computer(
    friend, request, monkeypatch, capsys
):
    added = players.add(None, "Robin", "club")
    request.getfixturevalue("shared")
    monkeypatch.setenv("ALLOWED_EMAIL", OWNER)
    with state.common() as con:
        accounts_store.sign_in(con, OWNER, time.time())
    with config.playing_as(friend):
        turn("a", "What is a pin?")
    there = {postgres.SCHEMA_NAME, f"{postgres.SCHEMA_NAME}_{friend.id}"}
    assert added in players.everyone() and schemas() == there
    cli.main(["heard", "--account", OWNER])
    assert "What is a pin?" in capsys.readouterr().out and schemas() == there
    assert [t.asked for t in heard.read().turns] == ["What is a pin?"] and schemas() == there
    monkeypatch.setenv(config.WANTED_VARIABLE, added.id)
    assert heard.read().turns == [] and schemas() == there


def test_nothing_that_a_tester_writes_can_do_anything_in_the_terminal(two, capsys):
    (who, player), _ = two.items()
    bad = "\x1b[2J\x1b]52;c;eA==\x07\x9b2J\x08\u202e\u2066\r"
    good = "Почему?\n\tなぜ שלום क्\u200dया é ♞"
    places = ("question", "answer", "step", "remark", "report", "position")
    said = {place: f"{bad}{place} {good}" for place in places}
    with config.playing_as(player):
        step = {"step": "sent_back", "at": 0.1, "said": said["step"], "problem": bad}
        turn("a", said["question"], [coach("club"), step], answer=said["answer"], says=("wrong", said["remark"]),
             board={"fen": bad, "answer": {"san": bad}})  # fmt: skip
        turn("a", said["question"], answer=said["answer"])  # from before traces were kept
        state.say_wrong("puzzle", said["report"], {"position": said["position"]})
    for options in (["--account", who], ["--last"]):
        cli.main(["heard", *options])
        out = capsys.readouterr().out
        assert {c for c in out if unicodedata.category(c) == "Cc" or c in "\u202e\u2066"} == {"\n", "\t"}
        first, second = good.split("\n")
        assert all(f"{place} {first}\n" in out for place in places) and out.count(second) == len(places) + 2


def test_the_command_lists_and_writes_no_file(friend, capsys):
    turn("a", "What is a fork?")
    cli.main(["heard", "--account", players.USUAL, "--days", "1"])
    assert "What is a fork?" in capsys.readouterr().out
    cli.main(["heard", "--last", "1"])
    assert "What is a fork?" in capsys.readouterr().out
    assert not state.report_file().exists()
    for wrong, why in ((["--account", "nobody"], "There are: main, friend"), (["--day", "2026-12-20"], "--account"),
                       (["--last", "--days", "2"], "--days")):  # fmt: skip
        with pytest.raises(SystemExit, match=why):
            cli.main(["heard", *wrong])


def test_the_page_has_what_is_said_to_be_wrong(kept):
    state.say_wrong("puzzle", "<b>Nxe5</b> wins too", {"position": "8/8 w", "game": None})
    section = part(heard.page(heard.read()), "wrong")
    assert "A puzzle: &lt;b&gt;Nxe5&lt;/b&gt; wins too" in section and "<pre>position: 8/8 w</pre>" in section

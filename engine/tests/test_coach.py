import json
from datetime import UTC, datetime, timedelta

import chess
import pytest
from claude_agent_sdk import (
    AssistantMessage,
    RateLimitEvent,
    RateLimitInfo,
    TextBlock,
    ToolResultBlock,
    ToolUseBlock,
    UserMessage,
)

from chess_coach import classify, config, state, stockfish, validate
from chess_coach.coach import board, chat, direct, doing, engine, messages, offers, tools
from chess_coach.coach.sse import PING, Translator, sse
from tests.chat_fakes import FakeClient, parse_stream, result, text_block_events, tool_call
from tests.test_chat_history import until


@pytest.fixture(scope="module", autouse=True)
def stop_engine():
    yield
    engine.close()


SET = {"id": "set_1", "title": "Forks", "rationale": "r", "created_at": "2026-12-20T03:15:00Z", "count": 2,
       "attempted": 0, "solved_first_try": 0}  # fmt: skip


def feed_all(messages) -> list[tuple[str, dict]]:
    tr = Translator()
    out = []
    for m in messages:
        out += tr.feed(m)
    return out + tr.finish()


def test_text_deltas_are_streamed_once():
    events = feed_all([*text_block_events("Hello Alex. ", "You hang ", "pieces."), result()])
    assert events == [("text_delta", {"text": "Hello Alex. You hang "}), ("text_delta", {"text": "pieces."})]
    assert feed_all([*text_block_events("Hello ", "Alex."), result()]) == [("text_delta", {"text": "Hello Alex."})]


def test_whole_text_when_no_partial_events():
    events = feed_all([AssistantMessage(content=[TextBlock(text="Hi.")], model="m"), result()])
    assert events == [("text_delta", {"text": "Hi."})]


def test_tool_calls_and_puzzle_set():
    msgs = [
        *text_block_events("One moment. Let me look."),
        *tool_call("t1", "search_my_puzzles", {"puzzles": [], "summary": "Found 23 of your puzzles"}),
        *tool_call("t2", "create_puzzle_set", {"set": SET, "summary": 'Created "Forks" with 2 puzzles'}),
        *text_block_events("Here you go."),
        result(),
    ]
    events = feed_all(msgs)
    assert events == [
        ("tool_start", {"id": "t1", "name": "search_my_puzzles", "label": "Searching your games"}),
        ("tool_end", {"id": "t1", "ok": True, "summary": "Found 23 of your puzzles"}),
        ("tool_start", {"id": "t2", "name": "create_puzzle_set", "label": "Creating a puzzle set"}),
        ("tool_end", {"id": "t2", "ok": True, "summary": 'Created "Forks" with 2 puzzles'}),
        ("puzzle_set", {"set": SET}),
        ("text_delta", {"text": "Here you go."}),
    ]


def test_what_the_coach_says_to_itself_before_a_tool_is_not_for_the_player():
    """ "Now to move 12." stood in the middle of an answer to a grandmaster."""
    looked = tool_call("t1", "analyse_position", {"summary": "Stockfish prefers Nf3"})
    asked = tool_call("t2", "offer_choices", {"choices": {"prompt": None, "options": []}, "summary": "Asked you"})

    def said(*messages) -> str:
        return "".join(data["text"] for name, data in feed_all([*messages, result()]) if name == "text_delta")

    assert (
        said(*text_block_events("Now to ", "move 12."), *looked, *text_block_events("Nf3 is best.")) == "Nf3 is best."
    )
    assert said(*text_block_events("Nf3 is best."), *looked) == "Nf3 is best."  # nothing else came
    assert said(*text_block_events("Which side do you play?"), *asked) == "Which side do you play?"
    noted = text_block_events("A term: search ", "knowledge first.")  # beside a lesson, asked what a fork is
    assert said(*noted, *looked, *text_block_events("A fork hits two.")) == "A fork hits two."
    noted = text_block_events("Need black record by opening. ", "Query data.")  # two of them, on his own games
    assert said(*noted, *looked, *text_block_events("1...Nc6 scores best.")) == "1...Nc6 scores best."
    noted = text_block_events("Terms need search_knowledge ", "first.\n\nA fork", " hits two.")  # after the tool
    assert said(*looked, *noted) == "A fork hits two."
    whole = "You were better there. The knight had to move."
    assert said(*text_block_events(whole), *looked, *text_block_events("So move it.")) == f"{whole}\n\nSo move it."


def test_a_button_says_in_the_talk_what_stands_on_it():
    """ "Start day 1" was written down as "Start this step.", which the coach had copied from another button."""
    options = [{"label": "Start day 1", "message": "Start this step."}, {"label": "Black", "message": "I play Black."}]
    made = doing.offer_choices({"options": options})["app"]["choices"]["options"]
    assert [o["message"] for o in made] == ["Start day 1", "I play Black."]


def test_a_move_the_coach_copied_wrongly_is_put_right_on_its_way_to_the_player(chat_client):
    fen = "8/5kpp/4p3/r2b1pP1/5p2/3B2P1/5P1K/R7 w - - 0 38"
    line = "38.Rxa5 fxg3+ 39.Kxg3 e5 40.Bxf5 g6 41.Bc2"
    FakeClient.script = [
        *tool_call("t1", "analyse_position", {"fen": fen, "lines": [{"line": line}], "summary": "Looked"}),
        *text_block_events("You are winning. The line is 38.Rxa5 fx", "g3+ 39.Kxg3 e5 40.Bxf5 g6 41.B", "h8. So take."),
        result(),
    ]
    events = parse_stream(chat_client.post("/api/chat", json={"message": "and here?"}).text)
    said = [data["text"] for name, data in events if name == "text_delta"]
    assert "".join(said).strip() == f"You are winning. The line is {line}. So take." and len(said) == 3


def test_a_training_set_gets_its_card_too():
    events = feed_all([*tool_call("t1", "build_training_set", {"set": SET, "summary": 'Built "Forks" with 2 puzzles'})])
    assert events[-1] == ("puzzle_set", {"set": SET})


def test_failed_tool_and_no_puzzle_set_event():
    events = feed_all([*tool_call("t1", "create_puzzle_set", {"error": "bad ids", "summary": "bad ids"}, True)])
    assert events == [
        ("tool_start", {"id": "t1", "name": "create_puzzle_set", "label": "Creating a puzzle set"}),
        ("tool_end", {"id": "t1", "ok": False, "summary": "That did not work"}),
    ]


def test_unfinished_tool_is_closed():
    events = feed_all([AssistantMessage(content=[ToolUseBlock(id="t9", name="mcp__coach__analyse_position",
                                                               input={})], model="m")])  # fmt: skip
    assert events[-1] == ("tool_end", {"id": "t9", "ok": False, "summary": "Stopped"})


def test_tool_cut_off_by_an_interrupt_is_stopped():
    # Claude Code's own rejection text for an interrupted tool call must not reach the app.
    tr = Translator()
    rejection = "The user doesn't want to proceed with this tool use. The tool use was rejected."
    msgs = [
        AssistantMessage(content=[ToolUseBlock(id="t1", name="mcp__coach__query_data", input={})], model="m"),
        UserMessage(content=[ToolResultBlock(tool_use_id="t1", is_error=True, content=rejection)]),
    ]
    events = tr.feed(msgs[0])
    tr.interrupted = True
    events += tr.feed(msgs[1]) + tr.finish()
    assert events[1:] == [("tool_end", {"id": "t1", "ok": False, "summary": "Stopped"})]


@pytest.mark.parametrize(
    ("msg", "code"),
    [
        (result(True, 401), "signed_out"),
        (result(True, 529), "unavailable"),
        (result(True, None, "error_max_turns"), "internal"),
        (result(True, None, "error_during_execution"), "unavailable"),
    ],
)
def test_result_errors(msg, code):
    events = feed_all([msg])
    assert events[0][0] == "error" and events[0][1]["code"] == code
    assert events[0][1]["message"].endswith(".")


def test_nothing_is_said_after_an_error():
    """As docs/api.md has it. The app would put it under the message that says what went wrong."""
    answer = "You keep leaving pieces where they can be taken, and that is what to work on first of all."
    buttons = tool_call("t1", "offer_choices", {"choices": {"options": ["Practise this"]}, "summary": "Asked you"})
    more = "Shall we practise it now, or would you rather see one of the games first?"
    events = feed_all([*text_block_events(answer), *buttons, *text_block_events(more), result(True, 529)])
    assert [name for name, _ in events][-1] == "error" and "choices" not in dict(events)
    assert "".join(d["text"] for n, d in events if n == "text_delta") == f"{answer}\n\n{more}"

    tr = Translator()  # its program stops while a tool runs
    events = tr.feed(AssistantMessage([ToolUseBlock("t2", "mcp__coach__explain_move", {})], model="m"))
    events += tr.finish({"code": "unavailable", "message": "Not now."}) + tr.finish()
    assert [name for name, _ in events] == ["tool_start", "tool_end", "error"]


def test_a_used_up_plan_says_until_when(monkeypatch):
    """Claude Code says when the plan can be used again, and that can be days away."""
    monkeypatch.setenv("CHESS_COACH_TIME_ZONE", "Asia/Tokyo")
    monkeypatch.setattr(messages, "_now", lambda: datetime(2026, 12, 23, 3, 0, tzinfo=UTC))  # noon in Tokyo

    def said(*free: int) -> str:
        info = RateLimitInfo(status="rejected", resets_at=int(datetime(2026, *free, tzinfo=UTC).timestamp()))
        limited = AssistantMessage(content=[TextBlock("You've hit your limit")], model="m", error="rate_limit")
        [(name, error)] = feed_all([RateLimitEvent(info, "u", "s"), limited, result(True, 429)])
        assert name == "error" and error["code"] == "unavailable"
        return error["message"]

    assert said(12, 23, 6, 29, 5) == "The Claude plan has reached its limit until 3:30 pm. Please ask again then."
    assert "until tomorrow at 12:00 am." in said(12, 23, 15, 0)
    assert "until Sunday at 9:00 am." in said(12, 27, 0, 0)
    assert "until 31 December at 9:00 am." in said(12, 31, 0, 0)


def test_a_limit_without_a_time_does_not_invent_one():
    events = feed_all([result(True, 429)])
    assert events[0][1]["message"] == "The Claude plan has reached its limit for now. Please ask again later."


def test_a_warning_about_the_plan_is_not_a_limit():
    near = RateLimitEvent(RateLimitInfo(status="allowed_warning", resets_at=1), "u", "s")
    assert "busy" in feed_all([near, result(True, 529)])[0][1]["message"]


def test_interrupted_result_is_not_an_error():
    tr = Translator()
    tr.interrupted = True
    assert tr.feed(result(True, None, "error_during_execution")) == []


def test_an_answer_is_not_said_again_after_its_buttons():
    answer = "Stockfish likes 5.Nf3 most, and after 5...c6 6.Bd3 Bg4 you are a little better with White."
    buttons = tool_call("t1", "offer_choices", {"choices": {"options": ["Teach me"]}, "summary": "Asked you"})
    again = text_block_events("Stockfish's choice is 5.Nf3, and you stay a little better after 5...c6.")
    said = [d["text"] for n, d in feed_all([*text_block_events(answer), *buttons, *again, result()])
            if n == "text_delta"]  # fmt: skip
    assert "".join(said) == answer
    # Buttons that came before the answer, or a look-up after them, leave the words that follow to be said.
    for before in (buttons, [*text_block_events(answer), *buttons, *tool_call("t2", "get_profile", {})]):
        assert "5...c6." in "".join(
            d["text"] for n, d in feed_all([*before, *again, result()]) if n == "text_delta")  # fmt: skip
    # Nor is an answer lost that only comes after them.
    first = "You have a choice here, and both are good for somebody who likes to attack the king early on."
    later = "The first is the Italian: your bishop goes to c4 and looks at f7."
    events = feed_all([*text_block_events(first), *buttons, *text_block_events(later), result()])
    assert later in "".join(d["text"] for n, d in events if n == "text_delta")


def test_a_name_with_an_underscore_is_not_a_tool():
    for text in (
        "You beat chess_lover on Tuesday with a fork on move 19. The rest was calm, and you kept the knight.",
        "Your last game was against mr_rook_fan. You lost it on time in a winning position.",
    ):
        events = feed_all([*text_block_events(*[text[i : i + 9] for i in range(0, len(text), 9)]), result()])
        assert "".join(d["text"] for n, d in events if n == "text_delta") == text


def test_sse_format():
    assert sse("done", {}) == "event: done\ndata: {}\n\n"
    assert sse("text_delta", {"text": "a\nb"}) == 'event: text_delta\ndata: {"text":"a\\nb"}\n\n'
    assert PING == ": ping\n\n"


# ---------- options: isolation ----------


def test_options_isolate_the_coach(data_dir, monkeypatch):
    monkeypatch.delenv("CHESS_COACH_MODEL", raising=False)
    o = chat.options("0b4d7a1e-5d55-4bb1-9c3f-5a9e7d3a1f00", resume=False, mcp_server={"type": "sdk"})
    assert o.tools == [] and o.setting_sources == [] and o.skills == [] and o.strict_mcp_config is True
    assert o.permission_mode == "dontAsk" and o.model == "claude-opus-5-5"
    assert sorted(o.allowed_tools) == sorted(f"mcp__coach__{n}" for n in tools.tool_names())
    assert {"mcp__coach__show_position", "mcp__coach__show_line", "mcp__coach__set_find_move"} <= set(o.allowed_tools)
    assert o.cwd == str(data_dir / "coach_workdir") and not any((data_dir / "coach_workdir").iterdir())
    assert o.env["CLAUDE_CODE_DISABLE_AUTO_MEMORY"] == "1" and o.env["ENABLE_CLAUDEAI_MCP_SERVERS"] == "false"
    assert o.session_id and o.resume is None
    again = chat.options("0b4d7a1e-5d55-4bb1-9c3f-5a9e7d3a1f00", resume=True)
    assert again.resume == "0b4d7a1e-5d55-4bb1-9c3f-5a9e7d3a1f00" and again.session_id is None
    monkeypatch.setenv("CHESS_COACH_MODEL", "claude-sonnet-5-5")
    assert chat.options("x", resume=True).model == "claude-sonnet-5-5"


def test_system_prompt_rules():
    text = chat.system_prompt()
    for rule in (
        "Never invent a position",
        "Alex",
        "em dash",
        "Be honest about small samples",
        "under 35 words",
        "No headings",
        "No offers and no closing question",
        "do not list the moves",
        "Every position and move on the board comes from a tool, a game, a puzzle or the block",
    ):
        assert rule in text
    assert "\u2014" not in text


# ---------- tools against the small world ----------


def test_get_profile_tool(built):
    out = tools.get_profile()
    assert out["player"]["username"] == "example_player" and [c["id"] for c in out["clusters"]] == [1, 2]
    assert out["most_played_openings"] == [{"opening_family": "Kings Pawn Opening", "games": 1}]
    assert "coaching_focus" in out["kpis"] and out["summary"] == "Read your profile"
    json.dumps(out)


def test_search_tools(built):
    mine = tools.search_my_puzzles({"themes": ["mateIn1"]})
    assert [p["id"] for p in mine["puzzles"]] == ["mine:1:7:missed_chance"]
    assert tools.search_my_puzzles({"flavour": "safe_move"})["puzzles"][0]["flavour"] == "safe_move"
    assert tools.search_my_puzzles({"opening": "wayward queen"})["summary"] == "Found 3 of your puzzles"
    lib = tools.search_library_puzzles({"themes": ["mateIn1"], "rating_max": 800})
    assert lib["matches"] == 1 and lib["puzzles"][0]["id"] == "lichess:tst02"


def test_safe_move_difficulty_in_search(built):
    found = tools.search_my_puzzles({"order": "fewest_safe_moves"})["puzzles"]
    assert found[0]["flavour"] == "safe_move" and (found[0]["safe_moves"], found[0]["legal_moves"]) == (2, 40)
    assert all("safe_moves" not in p for p in found if p["flavour"] != "safe_move")
    assert tools.search_my_puzzles({})["puzzles"]  # default order still works


def test_exclusions(built):
    state.record_attempt("mine:1:7:missed_chance", "solved", True, 0, 0, 100, None)
    state.record_attempt("lichess:tst02", "failed", False, 1, 0, 100, None)
    assert "mine:1:7:missed_chance" not in [p["id"] for p in tools.search_my_puzzles({})["puzzles"]]
    assert tools.search_library_puzzles({"themes": ["mateIn1"]})["matches"] == 1
    assert tools.search_library_puzzles({"themes": ["mateIn1"], "exclude_attempted": False})["matches"] == 2
    hist = tools.get_training_history({})
    assert hist["attempts"] == 2 and hist["first_try_rate"] == 0.5
    state.record_attempt("lichess:tst02", "good", False, 0, 0, 100, None)
    hist = tools.get_training_history({})
    assert (hist["attempts"], hist["good_move"], hist["first_try_rate"]) == (3, 1, 0.5)


def test_what_was_skipped_is_not_counted_as_wrong(built):
    for n, how in enumerate(["solved"] * 3 + ["failed"] + ["skipped"] * 4):
        state.record_attempt(f"lichess:x{n}", how, how == "solved", 0, 0, 100, None)
    hist = tools.get_training_history({})
    assert (hist["attempts"], hist["skipped"], hist["first_try_rate"]) == (8, 4, 0.75)


def test_the_puzzles_of_this_week_are_not_those_of_all_time(built, monkeypatch):
    """A week ends with today on the player's own clock, also when nothing was solved on some of its days."""
    now = datetime.now(config.time_zone()).replace(hour=0, minute=30)
    for days, how in ((40, "failed"), (7, "failed"), (6, "solved"), (0, "solved")):
        at = (now - timedelta(days)).astimezone(UTC)
        monkeypatch.setattr(state, "now_iso", lambda at=at: at.strftime("%Y-%m-%dT%H:%M:%SZ"))
        state.record_attempt(f"lichess:x{days}", how, how == "solved", 0, 0, 100, None)
    week, ever = tools.get_training_history({"days": 7}), tools.get_training_history({})
    assert (week["attempts"], week["first_try_rate"], len(week["by_day"])) == (2, 1.0, 2)
    assert week["summary"] == "2 attempts in the last 7 days, 2 solved first try"
    assert (ever["attempts"], ever["first_try_rate"], ever["period"]) == (4, 0.5, "of all time")


def test_list_openings(built):
    found = tools.list_openings({"query": "kings pawn"})
    assert found["my_games"][0]["games"] == 2
    assert {r["tag"] for r in found["library"]} == {"Kings_Pawn_Game", "Kings_Pawn_Game_Wayward_Queen_Attack"}
    with pytest.raises(tools.ToolError):
        tools.list_openings({"query": "k"})


def test_create_puzzle_set(built):
    out = tools.create_puzzle_set(
        {"title": "Mates", "rationale": "Because.", "puzzle_ids": ["mine:1:7:missed_chance", "lichess:tst01"]}, "sess"
    )
    assert out["set"]["count"] == 2 and "1 from your games" in out["summary"]
    for p in state.get_set_items(out["set"]["id"]):
        assert validate.problems(p) == []
    for bad in (
        {"title": "", "rationale": "r", "puzzle_ids": ["lichess:tst01"]},
        {"title": "t", "rationale": "r", "puzzle_ids": []},
        {"title": "t", "rationale": "r", "puzzle_ids": ["lichess:nope"]},
        {"title": "t", "rationale": "r", "puzzle_ids": ["lichess:tst01", "lichess:tst01"]},
    ):
        with pytest.raises(tools.ToolError):
            tools.create_puzzle_set(bad, None)


def test_query_data_tool(built):
    out = tools.query_data({"sql": "SELECT count(*) AS n FROM events"})
    assert out["rows"] == [[1]] and out["summary"] == "Checked your mistakes"
    assert tools.query_summary("SELECT * FROM state.attempts") == "Checked your puzzle history"
    assert tools.query_summary("SELECT rating FROM library.puzzles LIMIT 1") == "Checked the puzzle library"
    assert tools.query_summary("SELECT count(*) FROM puzzles") == "Checked your puzzles"
    assert tools.query_summary("SELECT outcome FROM games") == "Checked your games"
    with pytest.raises(tools.ToolError, match="Only SELECT"):
        tools.query_data({"sql": "DELETE FROM events"})
    with pytest.raises(tools.ToolError, match="failed"):
        tools.query_data({"sql": "SELECT * FROM read_text('C:/private/secret.txt')"})


# ---------- the chat endpoint with a fake SDK client ----------


def test_chat_stream_end_to_end(chat_client):
    FakeClient.script = [
        *text_block_events("Sure. Here are 10 for you."),
        *tool_call("t1", "create_puzzle_set", {"set": SET, "summary": "Created"}),
        result(),
    ]
    resp = chat_client.post("/api/chat", json={"session_id": None, "message": "10 puzzles please"})
    assert resp.status_code == 200 and resp.headers["content-type"].startswith("text/event-stream")
    events = parse_stream(resp.text)
    names = [e[0] for e in events]
    assert names[0] == "session" and names[-1] == "done"
    assert names == ["session", "text_delta", "tool_start", "tool_end", "puzzle_set", "done"]
    sid = events[0][1]["session_id"]
    assert state.get_chat_session(sid)["sdk_session_id"] == "s"
    assert FakeClient.instances[0].options.resume is None

    FakeClient.script = [*text_block_events("Again."), result()]
    resp = chat_client.post("/api/chat", json={"session_id": sid, "message": "more"})
    assert [e[0] for e in parse_stream(resp.text)] == ["session", "text_delta", "done"]
    assert FakeClient.instances[1].options.resume == "s" and FakeClient.instances[1].prompt == f"more\n\n{chat.SHORT}"


def test_chat_without_a_board_sends_the_message_as_it_is(chat_client):
    FakeClient.script = [result()]
    chat_client.post("/api/chat", json={"message": "why?"})
    assert FakeClient.instances[0].prompt == f"why?\n\n{chat.SHORT}"


def test_somebody_in_trouble_is_not_answered_in_35_words(chat_client, monkeypatch):
    assert chat._prompt("I keep losing and I don't want to be alive", None, "s1").endswith("alive")
    monkeypatch.setenv("CHESS_COACH_PROVIDER", "openrouter")  # its answers are counted when they arrive
    assert chat._prompt("why?", None, "s1") == "why?"


def test_chat_error_event_then_done(chat_client):
    FakeClient.script = [result(True, 401)]
    events = parse_stream(chat_client.post("/api/chat", json={"message": "hi"}).text)
    assert [e[0] for e in events] == ["session", "error", "done"]


def test_chat_bad_input_and_unknown_session(chat_client):
    assert chat_client.post("/api/chat", json={"message": ""}).status_code == 400
    assert chat_client.post("/api/chat", json={"message": "   "}).status_code == 400
    assert chat_client.post("/api/chat", json={}).status_code == 400
    resp = chat_client.post("/api/chat", json={"session_id": "nope", "message": "hi"})
    assert resp.status_code == 404 and resp.json()["error"]["code"] == "not_found"


def test_chat_conflict_and_interrupt(chat_client):
    import threading

    FakeClient.script = [result()]
    sid = parse_stream(chat_client.post("/api/chat", json={"message": "hi"}).text)[0][1]["session_id"]

    FakeClient.script = [
        *text_block_events("Thinking. Your"),
        *["pause"] * 20,
        *text_block_events("never sent"),
        result(),
    ]
    box = {}
    worker = threading.Thread(
        target=lambda: box.update(resp=chat_client.post("/api/chat", json={"session_id": sid, "message": "long"}))
    )
    worker.start()
    manager = chat_client.app.state.chat
    until(lambda: FakeClient.instances[-1].pausing)
    assert manager.is_running(sid)
    clash = chat_client.post("/api/chat", json={"session_id": sid, "message": "again"})
    assert clash.status_code == 409 and clash.json()["error"]["code"] == "conflict"
    assert chat_client.post(f"/api/chat/{sid}/interrupt").json() == {"ok": True}
    worker.join(timeout=60)
    events = parse_stream(box["resp"].text)
    names = [e[0] for e in events]
    assert names[0] == "session" and names[-1] == "done" and "error" not in names
    assert ("text_delta", {"text": "never sent"}) not in events
    assert not manager.is_running(sid)
    assert chat_client.post("/api/chat/not-running/interrupt").json() == {"ok": True}


def test_health_reports_claude_status(chat_client):
    assert chat_client.get("/api/health").json()["claude"] == "unknown"  # nothing was asked yet


def test_ping_while_waiting(chat_client, monkeypatch):
    monkeypatch.setattr(chat, "PING_SECONDS", 0.1)
    FakeClient.script = ["pause", *text_block_events("Done."), result()]
    raw = chat_client.post("/api/chat", json={"message": "slow"}).text
    assert ": ping\n\n" in raw
    names = [e[0] for e in parse_stream(raw)]
    assert names == ["session", "text_delta", "done"]


def test_a_turn_whose_app_went_away_gives_way_to_a_new_one(built, monkeypatch):
    """Reopening the app mid-reply and tapping Retry used to get 409 for the turn being wound down."""
    import asyncio

    monkeypatch.setattr(chat.sdk, "ClaudeSDKClient", FakeClient)
    FakeClient.instances = []
    FakeClient.script = [*text_block_events("Thinking. Your"), *["pause"] * 20, result()]

    async def scenario():
        manager = chat.ChatManager()
        sid = await manager.begin(None)
        stream = manager.stream(sid, "long", None)
        assert (await anext(stream)).startswith("event: session")
        assert (await anext(stream)).startswith("event: text_delta")  # the coach has begun
        assert not await manager.take_over(sid, wait=0.2)  # the app is still reading: a real conflict
        closing = asyncio.create_task(stream.aclose())  # the app goes away
        await asyncio.sleep(0.05)
        assert not manager.is_running(sid) or manager.turns[sid].abandoned
        assert await manager.take_over(sid, wait=15)
        await closing
        assert not manager.is_running(sid) and FakeClient.instances[0].interrupted

    asyncio.run(scenario())


def test_a_turn_cancelled_with_its_request_is_released(built, monkeypatch):
    """When a request is cancelled, anyio keeps cancelling every await in the generator's cleanup. The turn used to stay
    registered for good, so every later message in that conversation got 409 until the backend restarted (found in QA
    round 1 by reloading mid-reply). It ends by itself, and its answer is kept."""
    import anyio

    monkeypatch.setattr(chat.sdk, "ClaudeSDKClient", FakeClient)
    FakeClient.instances = []
    FakeClient.script = [*text_block_events("Thinking. Your"), *["pause"] * 4, *text_block_events("it over."), result()]

    async def scenario():
        manager = chat.ChatManager()
        sid = await manager.begin(None, "long")
        stream = manager.stream(sid, "long", None)

        async def consume():
            async for _ in stream:
                pass

        async with anyio.create_task_group() as tg:
            tg.start_soon(consume)
            while not (FakeClient.instances and FakeClient.instances[0].pausing):
                await anyio.sleep(0.01)
            tg.cancel_scope.cancel()
        for _ in range(600):
            if not manager.is_running(sid):
                break
            await anyio.sleep(0.1)
        assert not manager.is_running(sid)
        assert await manager.take_over(sid, wait=0.1)
        assert not FakeClient.instances[0].interrupted
        [turn] = (await manager.read(sid))["turns"]
        assert turn["status"] == "done" and turn["events"][-1]["data"]["text"].endswith("it over.")

    anyio.run(scenario)


def test_a_signed_out_claude_is_an_error_and_not_something_the_coach_said():
    tr = Translator()
    said = AssistantMessage(
        content=[TextBlock(text="Not logged in \u00b7 Please run /login")], model="m", error="authentication_failed"
    )
    out = [*tr.feed(said), *tr.feed(result(is_error=True))]
    assert out == [("error", {"code": "signed_out", "message": "The coach is not signed in to Claude."})]


@pytest.mark.parametrize("err", [KeyError("cp"), SystemExit("Stockfish not found"), stockfish.EngineFailedError()])
def test_whatever_goes_wrong_in_a_tool_comes_back_as_an_answer(built, monkeypatch, err):
    def broken(*_, **__):
        raise err

    monkeypatch.setattr(tools.engine, "analyse", broken)
    spec = next(s for s in tools.SPECS if s.name == "analyse_position")
    out, ok = tools.call(spec, {"fen": chess.STARTING_FEN}, None)
    assert not ok and out["error"] and out["summary"]
    assert ("Stockfish did not answer" in out["error"]) == isinstance(err, stockfish.EngineFailedError)


def test_a_missing_opening_book_is_told_as_that_and_not_as_a_tool_that_broke(data_dir, monkeypatch):
    monkeypatch.setenv("CHESS_COACH_OFFLINE", "1")
    spec = next(s for s in tools.SPECS if s.name == "teach")
    out, ok = tools.call(spec, {"opening": "Vienna Game"}, "s1")
    assert not ok and out["error"] == out["summary"] == "The opening book is not here yet."


def test_a_line_from_the_start_of_a_game_needs_no_fen():
    moves = ["e4", "c6", "d4", "d5"]
    spec = next(s for s in tools.SPECS if s.name == "analyse_position")
    out, ok = tools.call(spec, {"moves": moves, "depth": 10, "lines": 1}, None)
    assert ok and out["fen"].startswith("rnbqkbnr/pp2pppp/2p5/3p4/3PP3/8/PPP2PPP/RNBQKBNR w")
    named, _, _ = board._source({"moves": moves}, None)
    assert named.fen() == out["fen"]
    out, ok = tools.call(spec, {"fen": "rnb1kb1r/pp2ppp/p2ppn2/8 w - - 0 1"}, None)
    assert not ok and "leave the position out" in out["error"]


def test_mostly_is_said_of_more_than_half_and_not_of_what_the_title_says():
    pattern = {
        "pattern": "quiet_mistake", "title": "Slipped in the middlegame", "meaning": "", "count": 37, "games": 15,
        "share_of_loss": 0.31, "examples": [], "train_themes": [],
        "often": [{"context": "middlegame", "count": 37}, {"context": "after_their_mistake", "count": 21},
                  {"context": "while_ahead", "count": 17}],
    }  # fmt: skip
    assert tools._pattern_text(pattern, 24)["mostly_when"] == ["after their mistake (21 of 37)"]


def _patterns(**shares: float) -> dict:
    kinds = [{"pattern": p, "title": classify.PATTERNS[p][0], "meaning": "", "count": 10, "games": 5, "often": [],
              "share_of_loss": share, "examples": [], "train_themes": []} for p, share in shares.items()]  # fmt: skip
    return {"analysed_games": 24, "mistakes": 10 * len(kinds), "enough_games": True, "patterns": kinds}


def test_the_costliest_kind_goes_first_and_what_one_habit_stops_is_added_up(built, monkeypatch):
    """Quiet slips were called the problem at 31%, while giving away and missing material came to more in two halves.
    Both are said now, and the first is the one that the page of progress puts first."""
    found = _patterns(quiet_mistake=0.31, lost_material=0.2, missed_free_material=0.2, endgame_slip=0.1)
    monkeypatch.setattr(tools.review, "mistakes", lambda *_: found)
    out = tools.get_mistakes({"limit": 1})
    assert out["answer"].startswith(
        "You slipped in the middlegame in 5 of your 24 analysed games, 10 times in all. That is 31% of what all your"
    )
    assert "Pieces, mates and tactics given away or missed cost more together: 20 mistakes; 40%" in out["answer"]
    assert out["checks_and_captures"]["kinds"] == ["Gave away material", "Missed a winning capture"]
    assert len(out["patterns"]) == 1
    # The one button under the answer starts the work on what it names first.
    assert offers.after("what am I doing wrong?", None, [("get_mistakes", out)]) == {
        "prompt": None,
        "options": [
            {"label": "Practise this", "message": "Practise this.",
             "do": {"tool": "mistake_puzzles", "args": {"pattern": "quiet_mistake"}}},
        ],
    }  # fmt: skip
    asked = []
    built_set = SET | {"rationale": "All 8 are from your own games.", "from_your_games": 8, "asked_for": 8, "count": 8}
    monkeypatch.setattr(tools.training, "build", lambda **wish: asked.append(wish) or dict(built_set))
    do = direct.Do("mistake_puzzles", {"pattern": "lost_material"})
    made, ok = direct.run(do, None, "s1")
    assert ok and made["says"] == "Here are 8 puzzles on it."
    assert made["set"]["rationale"] == "All 8 are from your own games."  # said by the app when the set opens
    assert (asked[0]["pattern"], asked[0]["count"], made["set"]["count"]) == ("lost_material", 8, 8)


def test_one_large_kind_of_mistake_is_still_named_first(built, monkeypatch):
    monkeypatch.setattr(tools.review, "mistakes", lambda *_: _patterns(endgame_slip=0.6, lost_material=0.2))
    out = tools.get_mistakes({})
    assert out["answer"].startswith("You slipped in the endgame in 5 of your 24") and "checks_and_captures" not in out
    assert out["work_on"] == "endgame_slip"
    assert tools.get_profile()["costs_most"] == out["answer"]  # one count, whichever tool is asked


def test_old_games_are_counted_when_the_days_asked_for_have_none(built, monkeypatch):
    """Somebody whose games were from 2021 heard "no mistakes on record", and then about a habit in 2 of 6 blunders."""
    none = {"analysed_games": 0, "mistakes": 0, "enough_games": False, "patterns": []}
    monkeypatch.setattr(tools.review, "mistakes", lambda days, _: none if days else _patterns(missed_tactic=0.5))
    out = tools.get_mistakes({"days": 365})
    assert out["answer"].startswith("You missed a tactic in 5 of your 24") and "last 365 days" in out["caution"]


def test_a_review_says_why_the_move_that_turned_it_was_bad(monkeypatch):
    asked = []
    told = {"move": "13.Qa4+", "in_short": "13.Qa4+ lets them win a rook, starting with 13...Nc2+.", "answer": "No.",
            "better": {"in_short": "13.Bxd4 was better: it stays about level."}, "summary": "No."}  # fmt: skip
    monkeypatch.setattr(tools.explain, "explain_move", lambda args, session, show: asked.append(args) or told)
    found = {"id": "7", "yours": True, "report": {"turning_ply": 25}, "verdict": "One blunder decided it.",
             "moments": [{"ply": 25, "move": "13.Qa4+", "by": "you", "label": "Blunder"}]}  # fmt: skip
    said = tools._what_turned_it(found, "s1")
    assert asked == [{"game_id": "7", "ply": 25, "move": "Qa4+"}]
    assert said["answer"] == (
        "One blunder decided it. It lets them win a rook, starting with 13...Nc2+. 13.Bxd4 was better: it stays about "
        "level."
    )
    assert "answer" not in said["why_it_was_so_bad"] and "summary" not in said["why_it_was_so_bad"]
    theirs = [found["moments"][0] | {"by": "opponent"}]
    for other in ({"yours": False}, {"report": None}, {"report": {"turning_ply": None}}, {"moments": theirs}):
        assert tools._what_turned_it(found | other, "s1") == {}


def test_a_day_is_told_on_the_players_clock(built, monkeypatch):
    """The games ended at 03:00 UTC on 2 November, which was the evening of the first in Los Angeles."""
    monkeypatch.setenv("CHESS_COACH_TIME_ZONE", "America/Los_Angeles")
    ended = datetime(2026, 11, 2, 3, 0, tzinfo=UTC)
    row = {"game_id": "1", "ply": 7, "opp_username": "opp", "end_time": ended, "outcome": "L", "san": "Qh5",
           "spent_s": 4.0, "clock_s": 300.0, "mover_win_before": 90.0, "mover_win_after": 20.0}  # fmt: skip
    monkeypatch.setattr(tools.review, "thrown_away", lambda limit, time_class: [row])
    monkeypatch.setattr(tools, "_so_bad", lambda args, session_id, opening, show: ({"answer": opening}, None))
    found = tools.find_thrown_games({}, "s1")
    assert found["worst"]["date"] == "01 November 2026" and "on 01 November 2026" in found["answer"]
    record = {"games": 1, "wins": 1, "draws": 0, "losses": 0, "last_played": "2026-11-02T03:00:00Z"}
    assert tools._record_text(record)["last_played"] == "2026-11-01"
    assert {p["played_on"] for p in tools.search_my_puzzles({})["puzzles"]} == {"2026-11-01"}


def test_mistakes_and_thrown_games_are_of_the_kind_the_player_plays(built, monkeypatch):
    spec = {s.name: s for s in tools.specs("mcp")}
    asked = []
    monkeypatch.setattr(tools.review, "thrown_away", lambda limit, time_class: asked.append(time_class) or [])
    monkeypatch.setenv("CHESS_COACH_TIME_CLASS", "blitz")
    assert tools.call(spec["get_mistakes"], {}, "s1")[0]["time_class"] == "blitz"
    assert tools.call(spec["get_mistakes"], {"time_class": "rapid"}, "s1")[0]["time_class"] == "rapid"
    tools.call(spec["find_thrown_games"], {}, "s1")
    assert asked == [None]  # `review` then takes the player's own

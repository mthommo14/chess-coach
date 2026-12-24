"""What the coach is given to read before it answers (`coach/streams.py`), against a stand-in for Jev."""

import asyncio
import json

import httpx
import pytest

from chess_coach import shelf
from chess_coach.coach import board, chat, first, jev, openrouter, streams, tools, trace
from tests import world
from tests.chat_fakes import FakeClient, result, text_block_events
from tests.test_openrouter import Number, ask, asks, server, stream
from tests.test_trace import steps

__all__ = ["server"]  # a fixture

FORK = "answer:tactics/fork#0"


@pytest.fixture
def on(monkeypatch):
    monkeypatch.setenv("CHESS_COACH_JEV", "1")
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")


class Sure(dict):
    """How sure Jev is of a passage, by its id. It says 0.1 of all others."""

    def __init__(self) -> None:
        super().__init__()
        self.asked: list[tuple[dict, dict]] = []  # what it was sent: what is known, and the questions

    async def decide(self, about, questions, *, what, http=None, patience=jev.PATIENCE) -> jev.Decisions:
        if what == "which notes answer the question":  # a turn on the paid model asks it about more than that
            self.asked.append((about, questions))
        return jev.Decisions({i: self.get(i, 0.1) for i in questions}, 0.4, 0.00001)


@pytest.fixture
def sure(on, monkeypatch) -> Sure:
    likely = Sure()
    monkeypatch.setattr(jev, "decide", likely.decide)
    return likely


@pytest.fixture
def silent(on, monkeypatch):
    async def decide(about, questions, *, what, http=None, patience=jev.PATIENCE):
        return jev.Decisions(failed="no answer in 1 seconds")

    monkeypatch.setattr(jev, "decide", decide)


def gather(question: str, **more) -> streams.Context | None:
    return asyncio.run(streams.gather(streams.Asked(question, **more)))


def test_only_what_answers_goes_in_and_the_surest_first(built, sure):
    ids = [f.passage.id for f in shelf.find("what is a fork", kinds=streams.KINDS)][:4]
    sure |= {ids[0]: 0.6, ids[1]: 0.55, ids[2]: 0.95, ids[3]: 0.49}
    found = gather("what is a fork")
    assert [p.id for p in found.passages] == [ids[2], ids[0]] and found.about == streams.CHOSEN
    why = {i.passage.id: i.why for i in found.items}
    assert why[ids[1]] == "others answer better" and why[ids[3]] == "does not answer"
    assert len(why) == len(sure.asked[0][1]) <= streams.CANDIDATES


def test_jev_reads_the_question_with_what_came_before_it(built, sure):
    gather("and with a pawn?", before=("what is a fork", "One piece attacks two."))
    about, questions = sure.asked[0]
    assert about["said_before"] == {"player": "what is a fork", "coach": "One piece attacks two."}
    assert about["player_wrote"] == "and with a pawn?" and about["player_level"]
    asked = next(iter(questions.values()))["instructions"]
    assert asked["question"] == streams.ANSWERS and asked["passage"]["title"]
    assert all(len(q["instructions"]["passage"]["text"].split()) <= streams.WORDS for q in questions.values())


def test_nothing_that_answers_is_a_result(built, sure):
    found = gather("what is the capital of france")
    assert found.passages == [] and found.about == streams.NOTHING
    assert found.result() == {"passages": [], "about": streams.NOTHING, "summary": "No note on that"}


def test_without_jev_the_best_of_the_search_go_in_and_the_coach_is_told(built, silent):
    found = gather("what is a fork")
    best = [f.passage.id for f in shelf.find("what is a fork", kinds=streams.KINDS)][: streams.MOST]
    assert [p.id for p in found.passages] == best and found.about == streams.UNCHOSEN
    assert {i.jev for i in found.items} == {None}


def test_without_the_setting_or_when_the_search_breaks_there_is_nothing(built, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    assert gather("what is a fork") is None

    monkeypatch.setenv("CHESS_COACH_JEV", "1")
    monkeypatch.setattr(shelf, "find", lambda *a, **k: 1 / 0)
    assert gather("what is a fork") is None
    assert tools.search_knowledge({"query": "what is a fork"}, None)["best"]["id"] == "tactics/fork"


def test_the_tool_gives_what_answers_and_keeps_to_what_was_asked_for(built, sure):
    sure[FORK] = 0.9
    told = tools.search_knowledge({"query": "what is a fork"}, None)
    assert [p["note"] for p in told["passages"]] == ["tactics/fork"] and told["passages"][0]["boards"] > 0
    assert tools.search_knowledge({"query": "what is a fork", "topic": "endgames"}, None)["passages"] == []
    assert all(q.startswith(("note:endgames/", "answer:endgames/")) for q in sure.asked[-1][1])
    assert tools.search_knowledge({"topic": "endgames"}, None)["notes"], "a list by topic needs no choice"


def test_a_paid_model_gets_it_as_the_result_of_its_own_tool(server, sure):
    client, replies, sent = server
    sure[FORK] = 0.9
    replies += [Number("0"), stream({"content": "One piece attacks two at once."})]
    events = ask(client, "what is a fork")
    assert [d["name"] for n, d in events if n == "tool_start"] == ["search_knowledge"]
    call, told = sent[0]["messages"][-2:]
    assert call["tool_calls"][0]["function"]["name"] == "search_knowledge"
    assert [p["note"] for p in json.loads(told["content"])["passages"]] == ["tactics/fork"]

    (turn,) = trace.of(events[0][1]["session_id"])
    (search,), (items,), (context,) = (steps(turn, s) for s in ("search", "items", "context"))
    assert search["query"] == "what is a fork" and len(items["items"]) == search["found"]
    assert [i["id"] for i in items["items"] if i["taken"]] == [FORK] and "tactics/fork" in context["text"]


def test_a_paid_model_is_told_that_no_note_answers(server, sure):
    client, replies, sent = server
    replies += [Number("0"), stream({"content": "I do not know that."})]
    ask(client, "who invented the chess clock for blind players")
    assert json.loads(sent[0]["messages"][-1]["content"])["about"] == streams.NOTHING


def test_what_goes_on_from_the_last_question_is_looked_for_with_it(server, sure):
    client, replies, _ = server
    replies += [Number("0"), stream({"content": "One piece attacks two."})]
    sid = ask(client, "what is a fork")[0][1]["session_id"]
    replies += [Number("0"), stream({"content": "Yes, a pawn can too."})]
    ask(client, "and with a pawn?", sid)
    assert sure.asked[-1][0]["said_before"] == {"player": "what is a fork", "coach": "One piece attacks two."}


def test_a_checked_answer_needs_nothing_from_here(server, sure):
    client, replies, sent = server
    number = 1 + next(n for n, k in enumerate(openrouter.known.questions()) if k.question == "What is a fork?")
    replies.append(Number(str(number)))
    events = ask(client, "what is a fork")
    assert [d["name"] for n, d in events if n == "tool_start"] == ["read_knowledge"] and not sent


def test_a_search_of_its_own_later_in_the_turn_is_a_new_one(server, sure):
    client, replies, sent = server
    replies += [Number("0"), stream(*asks("search_knowledge", '{"query": "skewer"}')), stream({"content": "It is."})]
    ask(client, "what is a fork")
    assert [a["player_wrote"] for a, _ in sure.asked] == ["what is a fork", "skewer"] and len(sent) == 2


def test_claude_has_it_before_the_question(chat_client, sure):
    sure[FORK] = 0.9
    FakeClient.script = [*text_block_events("One piece attacks two."), result()]
    sid = ask(chat_client, "what is a fork")[0][1]["session_id"]
    prompt = FakeClient.instances[-1].prompt
    assert prompt.startswith(f"[{streams.BESIDE} {streams.CHOSEN}") and "(note tactics/fork)" in prompt
    assert prompt.index("tactics/fork") < prompt.index("what is a fork\n") and prompt.endswith(chat.SHORT)
    assert steps(trace.of(sid)[0], "context")

    ask(chat_client, "and with a pawn?", sid)
    assert sure.asked[-1][0]["said_before"] == {"player": "what is a fork", "coach": "One piece attacks two."}


def test_claude_is_let_go_when_the_player_stops_during_the_search(chat_client, sure, monkeypatch):
    left = []

    async def stopped(turn, message, parsed):
        raise chat._StoppedError

    async def disconnect(self):
        left.append(self)

    monkeypatch.setattr(chat, "_looked_up", stopped)
    monkeypatch.setattr(FakeClient, "disconnect", disconnect)
    assert ask(chat_client, "what is a fork")[-1][0] == "done"
    assert left == FakeClient.instances


def test_claude_is_asked_as_before_without_the_setting(chat_client):
    FakeClient.script = [*text_block_events("One piece attacks two."), result()]
    ask(chat_client, "what is a fork")
    assert FakeClient.instances[-1].prompt == f"what is a fork\n\n{chat.SHORT}"


@pytest.mark.parametrize(
    ("message", "looks"),
    [
        ("what is a fork", True),
        ("hi how do i castle", True),
        ("no i meant the exchange variation of the french", True),
        ("hi coach", False),
        ("ok got it", False),
        ("yes please", False),
        ("ah that makes sense, thanks a lot!", False),
        ("What should I work on this week?", False),
    ],
)
def test_the_notes_are_not_searched_for_a_thank_you(message, looks):
    assert bool(first.ready_for(message, None)["look_up"]) == looks


def test_the_position_on_the_board_is_looked_for_too(built):
    fen = "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"
    moves = [{"uci": "e2e4", "by": "me"}, {"uci": "c7c5", "by": "me"}]
    shown = {"mode": "free", "start_fen": world.START, "fen": fen, "moves": moves}
    parsed = board.parse_state(shown)
    assert first.ready_for("what is the idea of this opening", parsed)["look_up"].key == f"{fen.split()[0]} w"


def test_the_stream_uses_the_open_connection(built, on):
    """One request for all candidates, on the client that is there."""
    sent = []

    def answer(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        answers = {i: {"type": "noul", "noul": 0.9} for i in sent[0]["questions"]}
        return httpx.Response(200, json={"answers": answers, "usage": {"cost": 0.00001}})

    async def run() -> streams.Context:
        async with httpx.AsyncClient(transport=httpx.MockTransport(answer)) as http:
            return await streams.gather(streams.Asked("what is a fork"), http=http)

    assert len(asyncio.run(run()).passages) == streams.MOST and len(sent) == 1
    assert 1 < len(sent[0]["questions"]) <= streams.CANDIDATES

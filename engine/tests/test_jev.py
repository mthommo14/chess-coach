"""The small model that decides (`coach/jev.py`), against a stand-in for its server: no test spends money."""

import asyncio
import json

import httpx
import pytest

from chess_coach import state
from chess_coach.coach import jev, paid, trace

ASKED = {"a": jev.question("Is it about chess?"), "b": jev.question("Is it long?", yes="over 50 words", no="shorter")}


@pytest.fixture(autouse=True)
def key(data_dir, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")


def decide(answer, **more) -> jev.Decisions:
    async def run() -> jev.Decisions:
        async with httpx.AsyncClient(transport=httpx.MockTransport(answer)) as http:
            return await jev.decide({"text": "e4"}, ASKED, what="a test", http=http, **more)

    return asyncio.run(run())


def says(**usage):
    answers = {"a": {"type": "noul", "noul": 0.98}, "b": {"type": "noul", "noul": 0.03}}
    return httpx.Response(200, json={"answers": answers, "usage": usage})


def test_every_question_gets_how_likely_a_yes_is():
    sent = []
    found = decide(lambda request: (sent.append(json.loads(request.content)), says(cost=0.00002))[1])
    assert found.yes == {"a": 0.98, "b": 0.03} and not found.failed
    assert found.usd == 0.00002 == state.spent_today()
    assert sent[0]["model"] == jev.MODEL and sent[0]["provider"] == paid.PRIVACY and sent[0]["state"] == {"text": "e4"}
    assert sent[0]["questions"]["b"]["criteria"] == {"true": "over 50 words", "false": "shorter"}


def test_what_one_question_is_about_goes_with_it():
    asked = jev.question("Does `note` help?", note={"title": "Fork"})
    assert asked["instructions"] == {"question": "Does `note` help?", "note": {"title": "Fork"}}


@pytest.mark.parametrize(
    ("answer", "why"),
    [
        (lambda request: httpx.Response(503), "503"),
        (lambda request: httpx.Response(200, text="busy"), "JSONDecodeError"),
        (lambda request: httpx.Response(200, json={"error": "none"}), "answers"),
        (lambda request: httpx.Response(200, json=[]), "ValidationError"),
        (lambda request: answers({}), "no answer to 2 of 2 questions"),
        (lambda request: answers({"a": {"noul": 0.9}}), "no answer to 1 of 2 questions"),
        (lambda request: answers({"a": {"noul": 0.9}, "b": {"noul": None}}), "ValidationError"),
        (lambda request: answers({"a": {"noul": 0.9}, "b": {"noul": 9}}), "ValidationError"),
        (lambda request: answers([{"noul": 0.9}, {"noul": 0.9}]), "ValidationError"),
    ],
)
def test_no_answer_is_no_error(answer, why):
    """Whatever is not a likelihood for every question counts as none: whoever asked reads all of them."""
    found = decide(answer)
    assert found.yes == {} and why in found.failed
    assert 0 <= state.spent_today() < 0.0001


def answers(given) -> httpx.Response:
    return httpx.Response(200, json={"answers": given, "usage": {"cost": 0.00001}})


def test_nobody_waits_for_it_long():
    async def slowly(request):
        await asyncio.sleep(60)

    found = decide(slowly, patience=0.05)
    assert found.yes == {} and found.failed == "no answer in 0.05 seconds" and found.seconds < 30
    assert 0 < state.spent_today() < 0.0001  # it may have run, so it is not free


def test_it_is_not_asked_once_the_day_is_spent(monkeypatch):
    monkeypatch.setenv("CHESS_COACH_DAILY_USD", "0.05")
    state.add_spend(0.05)
    found = decide(lambda request: pytest.fail("it was asked"))
    assert "budget" in found.failed


def test_it_is_in_the_trace_of_the_turn():
    turn = trace.begin()
    decide(lambda request: says(cost=0.00002))
    (step,) = turn.steps
    assert (step["step"], step["what"], step["questions"], step["usd"]) == ("jev", "a test", 2, 0.00002)


def test_the_key_alone_does_not_turn_it_on(monkeypatch):
    monkeypatch.delenv("CHESS_COACH_JEV", raising=False)
    assert not jev.enabled()
    monkeypatch.setenv("CHESS_COACH_JEV", "1")
    assert jev.enabled()
    monkeypatch.delenv("OPENROUTER_API_KEY")
    assert not jev.enabled()

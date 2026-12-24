"""Which checked answer a question has: what Jev may settle by itself, and what goes on to the slower model."""

import asyncio
import json

import httpx
import pytest

from chess_coach.coach import known

RESIGN = "Is it rude to resign?"


@pytest.fixture(autouse=True)
def on(data_dir, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    monkeypatch.setenv("CHESS_COACH_JEV", "1")


def settle(likely, question="is it bad manners to resign early", before=None, *, said=(), sent=None, **more):
    """What `sure_of` makes of a Jev that finds the known question `RESIGN` this `likely`, and nothing else. `more` is
    how likely a yes is to a question about the message itself."""

    def answer(request):
        body = json.loads(request.content)
        if sent is not None:
            sent.append(body)
        yes = {i: more.get(i, 1.0) for i in body["questions"] if ":" not in i}
        for i, asked in body["questions"].items():
            about = asked["instructions"]
            if ":" in i:
                yes[i] = likely if RESIGN in (about.get("answers_the_question"), about.get("known_question")) else 0.01
        return httpx.Response(200, json={"answers": {i: {"type": "noul", "noul": y} for i, y in yes.items()}})

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(answer)) as http:
            return await known.sure_of(question, before, said=said, http=http)

    return asyncio.run(run())


def test_it_settles_only_what_it_is_sure_of():
    (found,) = settle(known.SURE)
    assert found.question == RESIGN and found.answer
    assert settle(known.SURE - 0.01) is None  # likely, and not sure
    assert settle(known.NONE) is None
    assert settle(known.NONE - 0.01) == []  # nothing in the notes answers it, and that is sure as well


BEFORE = ("How do I stop hanging pieces?", "Before every move, look at what your opponent attacks.")


def test_the_slower_model_reads_a_first_message_in_another_language():
    for likely in (0.99, 0.01):
        assert settle(likely, english=0.2) is None


def test_in_the_middle_of_a_talk_only_what_jev_is_sure_of_is_said_as_it_stands():
    assert settle(known.SURE, before=BEFORE) == settle(known.SURE)
    assert settle(known.SURE - 0.01, before=BEFORE) == []  # the coach words it, and no slower model chooses
    assert settle(0.01, before=BEFORE) == []
    assert settle(0.99, before=BEFORE, english=0.2) == []


def test_a_checked_answer_is_said_once_in_a_talk():
    (found,) = settle(0.99)
    assert settle(0.99, before=("Is it rude to resign?", found.answer)) == []
    assert settle(0.99, before=BEFORE, said=[f"Hello. {found.answer}", BEFORE[1]]) == []
    assert settle(0.99, before=BEFORE, said=["Something else."]) == [found]


def test_both_questions_are_asked_of_every_answer_in_the_nearest_notes():
    sent = []
    settle(0.99, before=BEFORE, sent=sent)
    (body,) = sent
    assert body["state"] == {
        "player_wrote_before": BEFORE[0], "coach_said": BEFORE[1], "player_wrote": "is it bad manners to resign early",
    }  # fmt: skip
    asked = body["questions"]
    pairs = {i.partition(":")[2] for i in asked if ":" in i}
    assert set(asked) == {"english"} | {f"{way}:{n}" for way in ("fits", "same") for n in pairs}
    first = asked["fits:0"]["instructions"]
    assert first["answer"] in {k.answer for k in known.questions() if k.question == first["answers_the_question"]}
    assert known.NOTES <= len(pairs) < len(known.questions()) / 2


def test_a_message_that_no_note_is_near_to_has_no_checked_answer():
    assert known._near("zzzz qqqq") == []
    assert settle(0.99, "zzzz qqqq") == []


@pytest.mark.parametrize("why", ["off", "down"])
def test_without_jev_the_slower_model_says_it(monkeypatch, why):
    if why == "off":
        monkeypatch.delenv("CHESS_COACH_JEV")

    def refuse(request):
        assert why == "down"
        return httpx.Response(503)

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(refuse)) as http:
            return await known.sure_of("is it bad manners to resign early", http=http)

    assert asyncio.run(run()) is None


def test_the_slower_model_answers_with_numbers_and_nothing_else():
    first, second = known.questions()[:2]
    assert known.chosen("1") == ([first], True) and known.chosen("2, 1*") == ([second, first], False)
    assert known.chosen("0") == known.chosen("I think it is 1") == known.chosen("1 2 3") == ([], True)
    assert known.is_the_same(first.question.upper(), [first]) and not known.is_the_same("why?", [first])
    asked = known.asked("and now?", BEFORE, on_the_board=True)
    assert asked.splitlines()[0] == f"({known.ON_THE_BOARD})" and asked.endswith("Now they write:\nand now?")

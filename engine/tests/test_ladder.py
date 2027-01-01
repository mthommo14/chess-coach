"""The versions of the coach that the ladder compares, against stand-ins for the model and for Jev."""

import asyncio
import json

import httpx
import pytest

from chess_coach import knowledge, shelf
from chess_coach.coach import chat, jev, known, openrouter
from chess_coach.shelf import passages
from evals import client, ladder
from evals.ladder import VERSIONS, Asked, Version
from tests.test_openrouter import Number, asks, server, stream  # noqa: F401  (server is a fixture)

FORK = {"id": "tactics-spot-forks", "turns": ["how do i see a fork coming"], "board": None}


@pytest.fixture
def sure(monkeypatch):
    """Jev, who is as sure of a passage as `of` says for this question, and else not at all. `asked` is what it got."""
    of: dict[tuple[str, str], float] = {}
    asked: list[tuple[str, dict, dict]] = []

    async def decide(about, questions, *, what, **_):
        asked.append((what, about, questions))
        if of.get((what, "")) == -1:
            return jev.Decisions(failed="no answer")
        return jev.Decisions({i: of.get((what, i), 0.0) for i in questions})

    monkeypatch.setattr(jev, "decide", decide)
    return of, asked


def pick(name: str, row: dict = FORK, before: tuple[str, str] | None = None) -> list[str]:
    found = asyncio.run(VERSIONS[name].pick(Asked(row["turns"][-1], before, row)))
    return [p.id for p in found]


def test_jev_lets_in_the_two_it_is_surest_of(sure):
    of, asked = sure
    best = pick("best_three")
    assert len(best) == ladder.UNCHOSEN
    of |= {(ladder.ANSWERS, i): p for i, p in zip(best, (0.6, 0.9, 0.7), strict=True)}
    assert pick("jev") == [best[1], best[2]]
    assert len(asked) == 1 and asked[0][1] == {"player_wrote": FORK["turns"][0]}
    assert len(asked[0][2]) <= ladder.CANDIDATES


def test_a_part_of_the_answer_counts_only_when_nothing_is_the_whole_of_it(sure):
    of, asked = sure
    best = pick("best_three")
    of[ladder.A_PART, best[2]] = 0.8
    assert pick("jev") == [best[2]]
    assert [what for what, _, _ in asked] == [ladder.ANSWERS, ladder.A_PART]
    of.clear()
    assert pick("jev") == []


def test_the_search_decides_when_jev_is_silent_and_the_map_then_opens_nothing(sure):
    of, _ = sure
    of |= {(ladder.ANSWERS, ""): -1, (ladder.OPEN_IT, ""): -1}
    assert pick("jev") == pick("best_three")[: ladder.MOST]
    assert pick("map") == []


def test_the_map_has_every_note_and_opens_the_surest_whole(sure):
    of, asked = sure
    of |= {(ladder.OPEN_IT, "tactics/pin"): 0.6, (ladder.OPEN_IT, "tactics/fork"): 0.9}
    row, before = FORK, ("what is a pin", "A piece that cannot move.")
    found = asyncio.run(ladder.by_the_map(Asked(row["turns"][-1], before, row)))
    assert [p.note for p in found] == ["tactics/fork", "tactics/pin"]
    question, answer = knowledge.notes()["tactics/fork"].asked[0]
    assert question in found[0].text and answer in found[0].text
    assert {i for _, _, questions in asked for i in questions} == set(knowledge.notes())
    assert all(about["before_that"]["player_wrote"] == before[0] for _, about, _ in asked)


def test_what_is_put_in_by_hand_is_the_answer_first_and_only_for_the_last_question():
    assert pick("by_hand") == ["answer:tactics/fork#1", "note:tactics/fork#0"]
    row = FORK | {"turns": ["whats a pin", "and how do i see a fork coming"]}
    assert asyncio.run(ladder.by_hand(Asked("whats a pin", None, row)))[0].note == "tactics/pin"
    assert pick("by_hand", FORK | {"id": "nobody-has-a-note-on-this"}) == []


def test_every_question_with_a_note_names_passages_that_exist():
    questions = ladder._right()
    assert questions and all(ladder.wanted(question) for question in questions)


def test_the_answers_written_for_a_question_can_be_hidden_from_everything_that_looks():
    question = knowledge.notes()["tactics/fork"].asked[1][0]
    assert ladder.written_for(FORK["id"]) == {question}
    everything = len(known.questions()), len(passages.of_notes())
    with ladder._without({question}):
        assert pick("by_hand") == ["note:tactics/fork#0"]
        assert question not in known.instructions() and "tactics/fork" in passages.by_note()
        assert "answer:tactics/fork#1" not in {f.passage.id for f in shelf.find(question)}
        assert (len(known.questions()), len(passages.of_notes())) == (everything[0] - 1, everything[1] - 1)
    assert question in known.instructions() and pick("by_hand")[0] == "answer:tactics/fork#1"
    assert (len(known.questions()), len(passages.of_notes())) == everything


def talk(version: Version, row: dict) -> client.Talk:
    with ladder._as(version, row):
        return asyncio.run(client.talk(row["turns"], "app", openrouter.DEFAULT_MODEL))


def test_the_coach_reads_the_passages_in_the_place_of_what_it_finds_today(server, monkeypatch):  # noqa: F811
    _, replies, sent = server
    monkeypatch.setattr(ladder, "Handed", _with(server))
    replies.append(stream({"content": "Look for two pieces on squares of the same colour."}))
    told = talk(VERSIONS["by_hand"], FORK)
    assert [c.name for c in told.calls] == ["search_knowledge"]
    assert [p["note"] for p in told.calls[0].result["passages"]] == ["tactics/fork"] * 2
    assert json.loads(sent[0]["messages"][-1]["content"])["passages"] == told.calls[0].result["passages"]
    kept = {"turns": [{}], "calls": [vars(told.calls[0])]}
    assert ladder.notes_read(kept) == ladder.notes_handed(kept) == {"tactics/fork"}

    # What the model looks up by itself afterwards is the tool as it always is.
    replies += [stream(*asks("search_knowledge", '{"query": "fork"}')), stream({"content": "Two at once."})]
    told = talk(VERSIONS["nothing"], FORK)
    assert told.calls[0].result["passages"] == [] and told.calls[1].result["best"]["id"] == "tactics/fork"
    kept = {"turns": [{}], "calls": [vars(call) for call in told.calls]}
    assert ladder.notes_handed(kept) == set() and "tactics/fork" in ladder.notes_read(kept)


def test_with_every_note_in_the_prompt_nothing_is_looked_up_and_what_a_note_says_counts_as_read(server, monkeypatch):  # noqa: F811
    _, replies, sent = server
    monkeypatch.setattr(ladder, "Handed", _with(server))
    replies.append(stream({"content": "The Vienna Gambit goes 3.f4 on move three."}))
    told = talk(VERSIONS["all_notes"], FORK)
    assert not told.calls and told.reply.startswith("The Vienna") and not told.sent_back
    assert sent[0]["messages"][0]["content"].startswith(ladder.READ_THEM)
    assert all(p.text in ladder.all_notes() for p in passages.of_notes().values() if p.kind == "answer")


def _with(server):  # noqa: F811
    """`Handed`, talking to the stand-in that the app's own client talks to."""
    transport = openrouter.OpenRouterClient("s", "p")._transport
    assert isinstance(transport, httpx.MockTransport)
    return lambda *args: _HANDED(*args, transport=transport)


_HANDED = ladder.Handed


def test_the_app_has_its_own_coach_again_afterwards():
    before, every = chat.new_client, ladder.run.EVERY
    with ladder._as(VERSIONS["all_notes"], FORK):
        assert chat.new_client is not before and ladder.run.EVERY is not every
    assert chat.new_client is before and ladder.run.EVERY is every
    with ladder._as(VERSIONS["today"], FORK):
        assert chat.new_client is before


def test_only_one_version_has_the_apps_own_use_of_jev_whatever_is_set_outside(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "not-a-key")
    monkeypatch.setenv("CHESS_COACH_JEV", "1")
    on = set()
    for name, version in VERSIONS.items():
        with ladder._as(version, FORK):
            on |= {name} if jev.enabled() else set()
        assert jev.enabled()
    assert on == {"app_jev"}


def test_a_difference_of_few_questions_has_a_wide_range():
    same = [(True, True)] * 6 + [(False, False)] * 2
    assert ladder.difference([*same, (False, True), (False, True)])[0] == pytest.approx(20)
    _, low, high = ladder.difference([*same, (False, True), (False, True)])
    assert low < 0 < 20 < high
    _, low, high = ladder.difference([(False, True)] * 30 + [(True, True)] * 30)
    assert 30 < low < 50 < high < 70


def test_the_report_puts_the_versions_side_by_side(tmp_path, monkeypatch):
    monkeypatch.setattr(ladder.money, "OUT", tmp_path)
    good = dict.fromkeys(ladder.MARKS, True)
    for version, right in (("today", False), ("by_hand", True)):
        folder = tmp_path / "x" / version
        folder.mkdir(parents=True)
        case = {"case": FORK["id"], "n": 1, "failed": {}, "seconds": 4.0 + right, "usd": 0.0004}
        broke = case | {"case": "it-broke", "failed": {"ran": "stopped with an error"}}
        (folder / "scores.json").write_text(json.dumps({"rows": [case, broke]}))
        (folder / "judged.json").write_text(json.dumps({f"{FORK['id']}.1": good | {"answers": right}}))
        read = {"name": "read_knowledge", "turn": 1, "failed": False, "result": {"id": "tactics/fork"}}
        (folder / f"{FORK['id']}.1.json").write_text(json.dumps({"turns": [{}], "calls": [read] * right}))
    told = ladder.report("x")
    assert "| today | 1 of 1 | 0% (0 to 79) |" in told and "| by_hand | 1 of 1 | 100% (21 to 100) |" in told
    assert "| by_hand | 1 | +100 (" in told and "1 and 0, 1.00 may be luck" in told and told.count("+1.0 |") == 1
    assert "| today | - | 0% (0 to 79) | - | - |" in told and "| by_hand | - | 100% (21 to 100) | - | - |" in told

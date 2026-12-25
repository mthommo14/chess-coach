"""The parts of the measure `coach` that decide: which requests count as the same, what is asked again, and what most
readings say. Nothing here asks a model."""

import asyncio
import json

import httpx
import pytest

from loops.talks import marks, spent, standin
from loops.talks.standin import Replies, Reply, StandIn

JOB_A, JOB_B = "job_01MAQJ71EP2B5F9PZGNN1KJPFV", "job_01MAQJAVDX2B5F9PZGNN1KJPFV"


def body(job: str = JOB_A, said: str = "hi", **more: object) -> dict:
    return {
        "messages": [
            {"role": "system", "content": "You coach."},
            {"role": "user", "content": said},
            {"role": "tool", "tool_call_id": "call_0123456789ab", "content": f'{{"id": "{job}"}}'},
        ],
        "tools": [{"type": "function", "function": {"name": "job_status", "description": "", "parameters": {}}}],
    } | more


def test_names_that_code_made_up_do_not_make_a_request_another_one():
    assert standin.same(body(JOB_A)) == standin.same(body(JOB_B))


def test_other_words_other_tools_and_other_limits_do():
    plain = standin.same(body())
    assert standin.same(body(said="hello")) != plain
    assert standin.same(body(tools=[])) != plain
    assert standin.same(body(max_tokens=5)) != plain


def test_who_may_answer_and_at_what_price_does_not():
    assert standin.same(body(provider={"order": ["x"]})) == standin.same(body())


def test_a_shared_answer_speaks_of_the_job_of_its_own_conversation(tmp_path):
    first = Replies(tmp_path / "a.json")
    first.keep(first.key(body(JOB_A)), body(JOB_A), Reply(calls=[{"name": "job_status", "args": {"job_id": JOB_A}}]))
    second = Replies(tmp_path / "b.json", also=tmp_path / "a.json")
    found = second.find(second.key(body(JOB_B)), body(JOB_B))
    assert found.calls == [{"name": "job_status", "args": {"job_id": JOB_B}}]
    assert (second.asked, second.shared) == (1, 1)


def test_the_same_request_twice_is_two_questions(tmp_path):
    replies = Replies(tmp_path / "a.json")
    assert replies.key(body()) != replies.key(body())


def test_a_long_conversation_goes_in_as_text_and_the_first_message_as_it_is():
    _, prompt = standin.paper({"messages": [{"role": "system", "content": "s"}, {"role": "user", "content": "hi"}]})
    assert prompt == "hi"
    system, prompt = standin.paper(body())
    assert system == "You coach."
    assert "## It returned" in prompt
    assert prompt.endswith(standin.GO_ON)


def _ask(stand_in: StandIn, url: str) -> httpx.Response:
    return asyncio.run(stand_in.answer(httpx.Request("POST", url, content=json.dumps(body()))))


def test_the_stand_in_answers_the_model_and_refuses_everybody_else(tmp_path):
    async def says_hello(_: dict) -> Reply:
        return Reply(text="hello")

    stand_in = StandIn(says_hello)
    stand_in.begin(Replies(tmp_path / "a.json"))
    got = _ask(stand_in, "https://openrouter.ai/api/v1/chat/completions")
    assert got.status_code == 200
    assert "hello" in got.text
    assert '"cost": 0' in got.text
    assert _ask(stand_in, "https://openrouter.ai/api/v1/embeddings").status_code == 503
    with pytest.raises(httpx.ConnectError):
        _ask(stand_in, "https://example.com/")


def test_a_request_that_nobody_answered_is_known(tmp_path, monkeypatch):
    async def fails(_: dict) -> Reply:
        raise ValueError("no")

    async def at_once(_: float) -> None: ...

    monkeypatch.setattr(standin.asyncio, "sleep", at_once)
    stand_in = StandIn(fails)
    stand_in.begin(Replies(tmp_path / "a.json"))
    assert _ask(stand_in, "https://openrouter.ai/api/v1/chat/completions").status_code == 503
    assert isinstance(stand_in.fatal, ValueError)


def test_waits_are_long_and_other_numbers_stay(tmp_path):
    (tmp_path / "harness").mkdir()
    (tmp_path / "playbook").mkdir()
    (tmp_path / "harness" / "1-find.md").write_text("patience: 6\nwait: 2\nlongest: 9\n", encoding="utf-8")
    to = standin.without_hurry(tmp_path / "harness", tmp_path / "playbook", tmp_path / "to")
    told = (to / "1-find.md").read_text(encoding="utf-8")
    assert "patience: 6\n" not in told
    assert "wait: 2\n" not in told
    assert "longest: 9\n" in told


# ---------- the marks ----------


def test_two_readings_differ_when_one_point_does():
    assert not marks.differ([{"want0": "a"}], [{"want0": "b"}])  # both yes, each with other words
    assert marks.differ([{"want0": "a"}], [{"want0": False}])


def test_a_point_has_what_most_readings_say():
    yes, no = [{"want0": "a", "never0": False}], [{"want0": False, "never0": False}]
    assert marks.most([yes, no, yes]) == [{"want0": "a", "never0": False}]
    assert marks.most([yes, no, no]) == [{"want0": False, "never0": False}]


def test_what_was_marked_is_kept_by_what_was_shown(tmp_path, monkeypatch):
    monkeypatch.setattr(marks, "KEPT", tmp_path)
    marks.Kept("points", "model", f"the set {JOB_A}").add({"yes": True})
    assert marks.Kept("points", "model", f"the set {JOB_B}").said == [{"yes": True}]
    assert marks.Kept("points", "model", "another answer").said == []


def test_tokens_are_counted_from_a_moment_on(tmp_path):
    rows = [{"at": at, "model": "m", "fresh": 1, "kept": 2, "again": 3, "written": 4} for at in (1, 5, 9)]
    file = tmp_path / "tokens.jsonl"
    file.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
    assert spent.since([file, tmp_path / "none"], 5)["m"]["calls"] == 2
    assert spent.since([file], 5)["m"]["written"] == 8

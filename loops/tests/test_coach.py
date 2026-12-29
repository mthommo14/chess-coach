"""The parts of the measure `coach` that decide: which requests count as the same, what is asked again, and what most
readings say. Nothing here asks a model."""

import asyncio
import contextlib
import json

import httpx
import pytest

from loops import book, places, verdict
from loops.measures import coach
from loops.talks import ask as ask_module
from loops.talks import marks, paid, spent, standin
from loops.talks.ask import Stand
from loops.talks.child import BrokenError
from loops.talks.standin import Replies, Reply, StandIn

stands: list[Stand] = []  # the new versions that the judgements of a test asked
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


def test_what_a_mend_left_alone_keeps_the_answer_of_the_judgement_before(tmp_path):
    for name, text in (("base", "from the base"), ("first", "from the first"), ("older", "from the older")):
        had = Replies(tmp_path / f"{name}.json")
        had.keep(had.key(body()), body(), Reply(text=text))
        if name != "base":
            had.keep(had.key(body(said="why?")), body(said="why?"), Reply(text=text))
    before = [tmp_path / "first.json", tmp_path / "older.json"]
    now = Replies(tmp_path / "now.json", also=tmp_path / "base.json", before=before)
    assert now.find(now.key(body()), body()).text == "from the base"
    assert now.find(now.key(body(said="why?")), body(said="why?")).text == "from the first"
    assert now.find(now.key(body(said="new")), body(said="new")) is None
    assert (now.asked, now.shared) == (3, 1), "only what the base sends as well is untouched by the change"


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


@pytest.fixture
def engine(tmp_path, monkeypatch):
    """The programs of the measure find `evals` because they are started with it. A test has to be told."""
    monkeypatch.syspath_prepend(str(places.BASE / "engine"))
    monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(tmp_path / "data"))


def _ask(stand_in: StandIn, url: str) -> httpx.Response:
    return asyncio.run(stand_in.answer(httpx.Request("POST", url, content=json.dumps(body()))))


def test_the_stand_in_answers_the_model_and_refuses_everybody_else(tmp_path, engine):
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


def test_a_request_that_nobody_answered_is_known(tmp_path, monkeypatch, engine):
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


# ---------- the paid model ----------


@pytest.fixture
def nothing_runs(tmp_path, monkeypatch):
    started = []
    monkeypatch.setattr(paid, "WORD", tmp_path / "PAID")
    monkeypatch.setattr(paid.subprocess, "run", lambda *a, **_: started.append(a))
    monkeypatch.delenv(paid.KEY, raising=False)
    return started


@pytest.mark.parametrize(("word", "key"), [(None, "x"), ("a lot", "x"), ("5", "x"), ("0", "x"), ("1", None)])
def test_the_paid_model_is_off_without_the_word_of_the_owner(tmp_path, monkeypatch, nothing_runs, word, key):
    if word:
        (tmp_path / "PAID").write_text(word, encoding="utf-8")
    if key:
        monkeypatch.setenv(paid.KEY, key)
    monkeypatch.setattr("sys.argv", ["paid", str(tmp_path), str(tmp_path)])
    with pytest.raises(paid.OffError):
        paid.main()
    assert nothing_runs == []


def test_a_paid_run_has_the_budget_that_the_owner_wrote(tmp_path, monkeypatch, nothing_runs):
    (tmp_path / "PAID").write_text("4.4\n", encoding="utf-8")
    monkeypatch.setenv(paid.KEY, "x")
    asked = paid.command("a-run", paid.budget())
    assert asked[asked.index("--budget") + 1] == "4.4"


# ---------- what decides ----------


def test_a_round_never_reads_what_decides():
    about = coach.kinds()
    read, first, second = coach.shown(about), coach.apart(about), coach.apart(about, coach.AGAIN)
    assert not set(read) & {*first, *second}
    assert not set(first) & set(second)
    assert {name for name, _ in first} == set(about)
    assert all(n % 2 == 0 for name, n in first if about[name] in coach.TRY_ON)  # only in other words


def test_one_pair_is_one_conversation_however_often_it_was_asked():
    asks = [("a", 1), ("a", 2), ("b", 2)]
    marks_ = {("a", 1): 0.4, ("a", 2): 0.8, ("b", 2): 0.5}
    assert coach.by_name(asks, marks_.get) == {"a": pytest.approx(0.6), "b": 0.5}


def test_a_change_that_helps_one_conversation_is_not_called_better():
    was = {f"t{n}": 0.5 for n in range(54)}
    one, five = was | {"t0": 1.0}, was | {f"t{n}": 0.8 for n in range(5)}
    say = lambda now: verdict.compare(coach.paired(was, now, "more", "goal", real=coach.REAL, absolute=True))["said"]  # noqa: E731
    assert say(was) == "same"
    assert say(one) == "same"
    assert say(five) == "better"


def test_only_what_the_change_touched_is_asked_again(tmp_path):
    a, b = Stand(tmp_path, tmp_path / "a"), Stand(tmp_path, tmp_path / "b")
    for stand, said in ((a, "one"), (b, "two")):
        for name, words in (("same", "one"), ("other", said)):
            for part in ("talks", "rows"):
                (stand.home / part).mkdir(parents=True, exist_ok=True)
            talk = {"turns": [{"said": words, "shown": [], "seconds": len(said)}]}
            (stand.talks / f"{name}.2.json").write_text(json.dumps(talk), encoding="utf-8")
            (stand.home / "rows" / f"{name}.2.json").write_text('{"asked": 3, "shared": 3}', encoding="utf-8")
    assert coach.touched(a, b, [("same", 2), ("other", 2)]) == {"other"}


def _judged(tmp_path, monkeypatch, gain: float, moved: int = 1000, key: str = "x") -> list[set[int]]:
    """Which numbers of asks a judgement asked for, when the new version gains so much in every conversation."""
    numbers: list[set[int]] = []

    def asked(*pairs):
        stands.append(pairs[0][1])
        (pairs[0][1].home).mkdir(parents=True, exist_ok=True)
        numbers.append({n for _, _, asks in pairs for _, n in asks})
        told = lambda mark, asks: {one: {"mark": mark, "false": []} for one in asks}  # noqa: E731
        return [(told(0.5, asks), told(0.5 + gain, asks)) for _, _, asks in pairs]

    monkeypatch.setattr(coach, "_asked", asked)
    monkeypatch.setattr(coach, "key", lambda _: key)
    monkeypatch.setattr(coach, "COUNTS", {})
    monkeypatch.setattr(coach, "_seconds", lambda *_: coach.paired({"t": 1.0}, {"t": 1.0}, "less", "guard", real=1))
    monkeypatch.setattr(coach, "touched", lambda *_: set(list(coach.kinds())[:moved]))
    monkeypatch.setattr(places, "HOME", tmp_path / "home")
    coach.run(tmp_path, tmp_path, tmp_path)
    return numbers


def test_it_asks_a_second_time_only_after_a_gain_that_counts(tmp_path, monkeypatch):
    assert _judged(tmp_path, monkeypatch, 0.001) == [{1, 2}]
    assert _judged(tmp_path, monkeypatch, -0.1) == [{1, 2}]
    assert _judged(tmp_path, monkeypatch, 0.1) == [{1, 2}, {3, 4}]


def test_little_that_was_touched_is_asked_more_often_whatever_came_out(tmp_path, monkeypatch):
    for gain in (0.02, 0.1):
        assert _judged(tmp_path, monkeypatch, gain, moved=5) == [{1, 2}, set(range(3, 3 + 2 * coach.MOST_TIMES))]
    about = coach.kinds()
    asks = coach.apart(about)
    assert coach.times(set(about), asks) == 1
    assert coach.times(set(), asks) == coach.MOST_TIMES


def test_a_second_judgement_knows_the_answers_of_the_first(tmp_path, monkeypatch):
    stands.clear()
    for key in ("one", "two"):
        _judged(tmp_path, monkeypatch, 0.001, key=key)
    first, second = stands
    assert (first.before, second.before) == ((), (first.home,))


def test_a_round_hears_how_far_its_change_came_and_no_name(tmp_path, monkeypatch):
    _judged(tmp_path, monkeypatch, 0.1, moved=5)
    said = (tmp_path / "coach.md").read_text(encoding="utf-8")
    assert "touched 5. The mark moved by +0.100 in each, 5 of them up." in said
    assert not any(name in said for name in coach.kinds())
    assert coach.reach(set(), {"a": 1.0}, {"a": 1.0}).endswith("the change touched 0.")


def _timed(tmp_path, monkeypatch, slower: float) -> str:
    """What is said when the code of the new version takes so many seconds more for every answer."""
    names = coach.timed(coach.kinds())

    def plays(stand, asks, **_):
        for name, n in asks:
            more = slower if stand.home.name.startswith("time-b") else 0.0
            talk = {"turns": [{"seconds": 5.3 + more}], "traces": [{"steps": [{"step": "model", "seconds": 5.0}]}]}
            places.write(stand.talks / f"{name}.{n}.json", json.dumps(talk))

    monkeypatch.setattr(coach, "ask", plays)
    monkeypatch.setattr(coach.heavy, "slots", lambda _: contextlib.nullcontext())
    a, b = Stand(tmp_path, tmp_path / "a"), Stand(tmp_path, tmp_path / "b")
    number = coach._seconds(a, b, names, tmp_path / "work")
    assert len(number["a"]) == len(names)
    return verdict.compare(number)["said"]


def test_the_time_of_the_code_counts_when_somebody_would_notice_it(tmp_path, monkeypatch):
    assert _timed(tmp_path / "less", monkeypatch, 0.3) == "same"
    assert _timed(tmp_path / "more", monkeypatch, 1.0) == "worse"


def test_what_was_asked_before_does_not_wait_for_the_computer(tmp_path, monkeypatch):
    stand = Stand(tmp_path, tmp_path / "home")
    places.write(stand.talks / "t0.1.json", "{}")
    monkeypatch.setattr(coach.heavy, "slots", lambda _: pytest.fail("it waited"))
    monkeypatch.setattr(coach.marks, "mark", lambda _, asks: {one: {"mark": 1} for one in asks})
    assert coach._asked((stand, stand, [("t0", 1)])) == [({("t0", 1): {"mark": 1}},) * 2]


def test_the_page_of_the_loop_gives_tools_and_code_and_keeps_the_rules_for_truth_out():
    may = book.loop("coach").may
    source = "engine/src/chess_coach/coach"
    assert book.allowed(f"{source}/tools.py", may)
    assert book.allowed(f"{source}/playbook/jobs/move.md", may)
    assert not book.allowed(f"{source}/playbook/rules/facts.md", may)
    assert not book.allowed(f"{source}/openrouter.py", may)
    assert not book.allowed("engine/src/chess_coach/harness/7-mark.md", may)


# ---------- a coach that breaks ----------


def _broken(tmp_path, monkeypatch, fatal: bool) -> Stand:
    folder = tmp_path / "questions" / "tuning"
    folder.mkdir(parents=True)
    for n in range(10):
        (folder / f"t{n}.toml").write_text('level = "new"\n[[turn]]\nsays = "hi"\n', encoding="utf-8")
    stand = Stand(tmp_path, tmp_path / "home", questions=tmp_path / "questions")

    def answers_all_but_the_first(to, asks, *_):
        for name, n in asks:
            row = {"failed": {"ran": "stopped"} if name == "t0" else {}, "fatal": fatal}
            places.write(to.home / "rows" / f"{name}.{n}.json", json.dumps(row))
            if name != "t0":
                places.write(to.talks / f"{name}.{n}.json", "{}")

    monkeypatch.setattr(ask_module, "_child", answers_all_but_the_first)
    return stand


def test_a_conversation_in_which_the_coach_broke_was_answered_with_nothing(tmp_path, monkeypatch):
    stand = _broken(tmp_path, monkeypatch, fatal=False)
    ask_module.ask(stand, [(f"t{n}", 1) for n in range(10)])
    talk = stand.talk(("t0", 1))
    assert [t["said"] for t in talk["turns"]] == [""]
    assert talk["broke"] == "stopped"


def test_a_model_that_did_not_answer_is_no_mark_for_the_coach(tmp_path, monkeypatch):
    stand = _broken(tmp_path, monkeypatch, fatal=True)
    with pytest.raises(BrokenError):
        ask_module.ask(stand, [(f"t{n}", 1) for n in range(10)])


def test_where_many_break_nobody_is_marked(tmp_path, monkeypatch):
    stand = _broken(tmp_path, monkeypatch, fatal=False)
    with pytest.raises(BrokenError):
        ask_module.ask(stand, [("t0", 1), ("t1", 1)])

"""How conversations are marked, how a lost point is put down to a step, and the page and the drafts made of that."""

import asyncio
import json
import re

import pytest

from chess_coach import state
from chess_coach.shelf.passages import Passage
from evals import blame, compare, draft, judge, marking, money, page, ruler, threads
from evals.blame import Lost
from evals.marking import Mark
from evals.threads import Point

ONE = """
about = "Two questions about one move"
kind = "rule"
level = "beginner"

[[turn]]
says = "what is <this>"
want = [[3, "Says what it is"], [1, "Shows it"]]
never = [[2, "Says that it is a queen"]]

[[turn]]
says = "and then?"
want = [[2, "Says what follows"], [2, "Says why"]]
"""


def step(kind: str, **more) -> dict:
    return {"step": kind, "at": 0.1, **more}


ANSWERED = step("model", what="the answer", provider="Some", fresh=1, cached=0, written=1, usd=0.0, seconds=1.0)


def traced(turn: int, *steps: dict) -> dict:
    return {"id": turn, "session_id": "s", "created_at": "2026-12-24T09:00:00", "status": "done", "question": "?",
            "board": None, "answer": "It is a rook.", "seconds": 1.0, "usd": 0.0, "steps": list(steps)}  # fmt: skip


def said(asked: str, answer: str) -> dict:
    return {"asked": asked, "sent": asked, "said": answer, "last": answer, "seconds": 1.0, "shown": []}


@pytest.fixture
def talk() -> dict:
    tool = step("tool", name="search_knowledge", args={"query": "x"}, ok=True, result="A rook moves in lines.")
    return {"turns": [said("what is <this>", "It is a rook."), said("and then?", "Then it moves.")],
            "traces": [traced(1, tool, ANSWERED), traced(2, ANSWERED)]}  # fmt: skip


@pytest.fixture
def thread(tmp_path, monkeypatch) -> threads.Thread:
    """One conversation as the only one there is, and a folder for its runs."""
    (tmp_path / "threads" / "tuning").mkdir(parents=True)
    (tmp_path / "threads" / "held_out").mkdir()
    (tmp_path / "threads" / "tuning" / "one.toml").write_text(ONE, encoding="utf-8")
    always = (threads.HERE / "always.toml").read_text(encoding="utf-8")
    (tmp_path / "threads" / "always.toml").write_text(always, encoding="utf-8")
    monkeypatch.setattr(threads, "HERE", tmp_path / "threads")
    monkeypatch.setattr(money, "OUT", tmp_path)
    return threads.load("tuning")[0]


def all_met(thread: threads.Thread, turn: int, *odd: str) -> dict[str, str | bool]:
    """Marks where everything is as it should be, but for the points in `odd`."""
    want, never = threads.points(thread, turn)
    good = {f"want{i}": "It" for i in range(len(want))} | {f"never{i}": False for i in range(len(never))}
    return good | {at: False if good[at] else "It" for at in odd}


def kept_run(name: str, talk: dict, *turns: dict) -> None:
    folder = money.OUT / name
    folder.mkdir()
    (folder / "one.1.json").write_text(json.dumps(talk), encoding="utf-8")
    threads.marks_file(name).write_text(json.dumps({"one.1": turns}), encoding="utf-8")


# ---------- the marks ----------


def test_a_mark_is_the_share_of_the_weights_less_a_part_for_what_must_not_happen():
    three, one = Mark(Point("a", 3), False, True, True), Mark(Point("b", 1), False, True, False)
    assert marking.of_turn([three, one]) == 0.75
    happened, kept_clear = Mark(Point("c", 2), True, True, True), Mark(Point("d", 3), True, True, False)
    assert marking.of_turn([three, one, happened, kept_clear]) == pytest.approx(0.75 - 2 * marking.NEVER_COSTS)
    assert marking.of_turn([one, *[happened] * 9]) == 0


def test_done_and_not_done_are_counted_apart():
    pairs = [(True, True)] * 8 + [(True, False)] * 2 + [(False, False)] * 3 + [(False, True)]
    assert marking.agreement(pairs).startswith("8 of 10 | 3 of 4 | 79% | 0.5")


def test_two_runs_are_compared_conversation_by_conversation():
    by, off, n = marking.difference({"a": 0.2, "b": 0.8, "c": 1.0}, {"a": 0.3, "b": 0.9})
    assert (round(by, 3), round(off, 3), n) == (0.1, 0.0, 2)


def test_claude_gets_every_answer_with_its_points_and_no_word_of_how_it_came_about(thread, talk):
    states = [marking.given(thread, talk, i) for i in range(2)]
    told = marking.paper(states, [threads.points(thread, i) for i in range(2)])
    assert "a1: Says what it is" in told and "b2: Says why" in told and "It is a rook." in told
    assert "search_knowledge" not in told and "moves in lines" not in told
    alone = marking.paper(states[1:], [threads.points(thread, 1)])
    assert (
        "Before that, the player wrote: what is <this>" in alone
        and "It is a rook." in alone
        and "a1: Says what follows" in alone
    )


def test_what_the_app_showed_is_said_in_words():
    line = {"kind": "line", "caption": "The pin", "prompt": None, "walk": None,
            "moves": [{"san": "Bb5", "note": "It pins."}, {"san": "a6", "note": ""}]}  # fmt: skip
    told = marking.in_words({"event": "board", "data": line})
    assert told == "a line of moves on the board. The pin. moves: Bb5 (It pins.); a6"
    choices = {"options": [{"label": "Yes"}, {"label": "No"}]}
    assert marking.in_words({"event": "choices", "data": choices}) == "buttons to press: Yes, No"


# ---------- which step lost it ----------


def test_a_lost_point_costs_its_part_of_the_mark(thread, talk):
    kept_run("run", talk, all_met(thread, 0, "want0", "never0"), all_met(thread, 1))
    found = blame.lost("run")
    assert [(one.turn, one.at, one.never) for one in found] == [(0, "want0", False), (0, "never0", True)]
    whole = sum(p.weight for p in threads.points(thread, 0)[0])
    assert found[0].cost == pytest.approx(3 / whole / 2)
    assert found[1].cost == pytest.approx(2 * marking.NEVER_COSTS / 2)


def item(name: str, taken: bool, why: str = "") -> dict:
    return {"id": name, "title": name, "ranks": {}, "jev": 0.4, "taken": taken, "why": why, "words": 9}


PASSAGE = Passage("note:a#0", "notes", "note", "A", "x", "The right text.")


@pytest.mark.parametrize(
    "steps, needs, texts, expected",
    [
        ([], "knowledge", {"S1": "the right text"}, "note"),  # no model worded it
        ([ANSWERED], "manner", {}, "manner"),
        ([step("tool", name="t", args={}, ok=True, result="the right text"), ANSWERED], "knowledge",
         {"H1": "right text", "S1": "right text"}, "unused"),
        ([step("items", stream="notes", items=[item("note:b#0", True)]), ANSWERED], "knowledge", {"S1": "right text"},
         "search"),
        ([step("items", stream="notes", items=[item("note:a#0", False, "does not answer")]), ANSWERED], "knowledge",
         {"S1": "right text"}, "jev"),
        ([step("items", stream="notes", items=[item("note:a#0", False, "others answer better")]), ANSWERED],
         "knowledge", {"S1": "right text"}, "budget"),
        ([ANSWERED], "tool", {}, "tool"),
        ([ANSWERED], "knowledge", {}, "shelf"),
        ([ANSWERED], "knowledge", {"S1": "words that do not stand there", "S9": "right text"}, "shelf"),
        ([step("sent_back", said="a better one", problem="too long"), ANSWERED], "knowledge", {"D1": "a better one"},
         "check"),
    ],
)  # fmt: skip
def test_the_first_step_that_should_have_brought_it_is_to_blame(
    thread, talk, monkeypatch, steps, needs, texts, expected
):
    async def reply(system, prompt, model):
        assert "p1: it missed: Says what it is" in prompt and "===== S1\nA\nThe right text." in prompt
        return f"```json\n{json.dumps({'p1': {'needs': needs, 'texts': texts}})}\n```"

    monkeypatch.setattr(judge, "reply", reply)
    talk["traces"][0]["steps"] = steps
    one = Lost("one.1", 0, "want0", "Says what it is", False, True, 0.1)
    asyncio.run(blame._steps([one], {"one.1": talk}, [[PASSAGE]]))
    assert one.step == expected
    assert one.right == (["note:a#0"] if "right text" in texts.get("S1", "") else [])


def test_what_must_not_happen_is_put_down_to_a_text_that_leads_there_or_to_the_model(thread, talk, monkeypatch):
    answers = iter([{"H1": "A rook moves"}, {}])

    async def reply(system, prompt, model):
        return f"```json\n{json.dumps({'p1': {'texts': next(answers)}})}\n```"

    monkeypatch.setattr(judge, "reply", reply)
    for expected in (("wrong", "search_knowledge"), ("own", "")):
        one = Lost("one.1", 0, "never0", "Says that it is a queen", True, True, 0.1)
        asyncio.run(blame._steps([one], {"one.1": talk}, [[]]))
        assert (one.step, one.where) == expected


def test_a_step_that_claude_could_not_name_twice_is_not_guessed(thread, talk, monkeypatch):
    asked = []

    async def reply(system, prompt, model):
        asked.append(prompt)
        return "I do not know."

    monkeypatch.setattr(judge, "reply", reply)
    one = Lost("one.1", 0, "want0", "Says what it is", False, True, 0.1)
    asyncio.run(blame._steps([one], {"one.1": talk}, [[PASSAGE]]))
    assert one.step == "unknown" and len(asked) == 2


def test_a_replay_says_whether_the_passage_mends_it():
    def ways(with_it: list[str | bool], without: list[str | bool]) -> dict:
        return {"with": [{"yes": {"want0": y}} for y in with_it], "without": [{"yes": {"want0": y}} for y in without]}

    found = [Lost(f"t{i}.1", 0, "want0", "x", False, True, 0.1, "search", right=["note:a#0"]) for i in range(4)]
    again = {"t0.1 0": ways(["x", "x", False], [False, False, "x"]), "t1.1 0": ways(["x", False, False], [False] * 3),
             "t2.1 0": ways(["x"] * 3, ["x", "x", False])}  # fmt: skip
    blame.prove(found, again)
    assert [one.proof for one in found] == ["passage", "model", "luck", ""]


def test_the_earlier_turns_are_there_when_a_turn_is_asked_again(talk):
    session = blame.seed(talk, 1)
    kept = state.chat_messages(session)
    assert [m["role"] for m in kept] == ["user", "assistant", "tool", "assistant"]
    assert kept[2]["content"] == "A rook moves in lines." and kept[3]["content"] == "It is a rook."
    assert [t["message"] for t in state.chat_turns(session)] == ["what is <this>"]
    assert blame.seed(talk, 0) is None


# ---------- the page ----------


def test_the_page_shows_every_answer_with_its_points_and_two_runs_side_by_side(thread, talk):
    kept_run("first", talk, all_met(thread, 0, "want0"), all_met(thread, 1))
    kept_run("second", talk, all_met(thread, 0), all_met(thread, 1, "never0"))
    lost = Lost("one.1", 0, "want0", "Says what it is", False, True, 0.3, "search", right=["note:a#0"], proof="model")
    blame._keep("first", [lost], {})

    alone = page.write("first").read_text(encoding="utf-8")
    assert "what is &lt;this&gt;" in alone and "<this>" not in alone
    assert "The search did not find it. The shelf has it in note:a#0." in alone and page.PROOFS["model"] in alone
    assert alone.count('class="missed"') == 1

    both = page.write("second", "first").read_text(encoding="utf-8")
    assert both.count("It is a rook.") >= 2 and "from first" in both and "second, marked by Claude" in both
    assert len(re.findall(r'<td class="at"><span', both)) == 2 * len(re.findall(r'<td class="at weight', both))


# ---------- a draft from a conversation that was had ----------


def test_a_kept_conversation_becomes_a_draft_that_only_lacks_its_points(tmp_path):
    board = {"mode": "free", "orientation": "black", "start_fen": None, "fen": "x",
             "moves": [{"uci": "e2e4", "by": "me"}, {"uci": "e7e5", "by": "me"}]}  # fmt: skip
    turns = [
        {"message": 'what is "this"\nhere', "board": board, "heard": {"verdict": "wrong", "words": "not that"},
         "events": [{"event": "text_delta", "data": {"text": "It is\na pawn."}}]},
        {"message": "ok", "board": board, "heard": None, "events": []},
    ]  # fmt: skip
    text = draft.write(turns, "club")
    (tmp_path / "one.toml").write_text(text, encoding="utf-8")
    made = threads.read(tmp_path / "one.toml")
    assert [t.says for t in made.turns] == ['what is "this"\nhere', "ok"] and made.level == "club"
    assert made.turns[0].board == {"moves": "e4 e5", "side": "black"} and made.turns[1].board is None
    assert "# The coach: a pawn." in text and "# The player on that: wrong not that" in text
    assert [w for w in threads.malformed(made) if "wants 0 things" not in w] == [
        f"kind is one of {', '.join(threads.KINDS)}"
    ]


# ---------- the words behind a yes ----------


def test_a_yes_of_claude_counts_only_with_words_that_stand_in_the_answer(thread, talk, monkeypatch):
    text = "It\u2019s a rook,\nand Black plays ...Nf6 next. buttons to press: Show me, Later. a\\nline"
    for quote in ("it\u2019s a rook, and", "plays ...Nf6", "It's a rook ... next", "Show me", "a line"):
        assert marking.stands_in(quote, text), quote
    for quote in ("a bishop", "roo", "", "..."):
        assert not marking.stands_in(quote, text), quote

    async def reply(system, prompt, model):
        return '```json\n[{"a1": "It is a rook.", "a2": "It is a queen.", "a3": false, "a4": true}]\n```'

    monkeypatch.setattr(marking.judge, "reply", reply)
    want, never = [Point("a", 1), Point("b", 1)], [Point("c", 1), Point("d", 1)]
    found = asyncio.run(marking.by_claude([marking.given(thread, talk, 0)], [(want, never)], "x"))
    assert found == [{"want0": "It is a rook.", "want1": False, "never0": False, "never1": False}]


# ---------- two rulers ----------


def test_marks_that_were_measured_differently_are_not_compared(thread, talk):
    for name in ("before", "after"):
        kept_run(name, talk, all_met(thread, 0), all_met(thread, 1))
    assert "Nobody kept what before and after" in ruler.hold("before", "after", threads.MARKS)

    ruler.keep("before", threads.MARKS, marking.ruler_of(marking.MODEL, ["one"]))
    ruler.keep("after", threads.MARKS, marking.ruler_of(marking.MODEL, ["one"]))
    assert ruler.hold("before", "after", threads.MARKS) == ""
    assert page.write("after", "before").exists()

    path = threads.HERE / "tuning" / "one.toml"
    path.write_text(ONE.replace("Says why", "Says why not"), encoding="utf-8")
    ruler.keep("after", threads.MARKS, marking.ruler_of(marking.MODEL, ["one"]))
    with pytest.raises(SystemExit, match="what a good answer does in 1 of them: one"):
        page.write("after", "before")
    with pytest.raises(SystemExit, match="marked with another ruler"):
        asyncio.run(threads._mark_all("before", marking.MODEL, 1, again=False))


def test_every_part_of_a_ruler_that_differs_is_named():
    one = ruler.of("a", "Claude Code 1", {"the words": "x"}, {"q1": 1, "q2": 2})
    other = ruler.of("b", "Claude Code 2", {"the words": "y"}, {"q1": 1, "q2": 3, "q3": 4})
    assert ruler.differences(one, other) == [
        "who marked: a and b", "the program: Claude Code 1 and Claude Code 2", "the words",
        "what a good answer does in 1 of them: q2",
    ]  # fmt: skip
    assert ruler.differences(one, one) == []


def test_a_run_says_which_coach_it_was_made_with():
    made = ruler.made()
    assert re.fullmatch(r"[0-9a-f]{7,}", made["commit"]) and re.fullmatch(r"[0-9a-f]{8}", made["harness"])
    assert isinstance(made["changed_since"], bool)


def test_compare_stops_when_the_judge_had_other_words(tmp_path, monkeypatch):
    monkeypatch.setattr(money, "OUT", tmp_path)
    for name, words in (("before", "x"), ("after", "y")):
        row = {"case": "q1", "n": 1, "failed": {}, "seconds": 1, "words": 9, "calls": 0, "usd": 0.001}
        (tmp_path / name).mkdir()
        (tmp_path / name / "scores.json").write_text(json.dumps({"rows": [row]}), encoding="utf-8")
        judged = {"q1.1": dict.fromkeys(judge.MARKS, True)}
        (tmp_path / name / "judged.json").write_text(json.dumps(judged), encoding="utf-8")
        ruler.keep(name, "judged", ruler.of("m", "p", {"the words that ask the judge": words}, {"q1": 1}))
    with pytest.raises(SystemExit, match=r"(?s)do not compare.*the words that ask the judge"):
        compare.report("before", "after")
    ruler.keep("after", "judged", ruler.kept("before", "judged"))
    assert "All five marks of the judge" in compare.report("before", "after")

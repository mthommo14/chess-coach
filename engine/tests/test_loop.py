"""The loop that improves the coach: what it may change, when it keeps a change, and that it can be stopped."""

import dataclasses
import json
import os
import shutil
import subprocess
import sys

import pytest

from chess_coach import harness
from evals import loop, notes, threads
from evals.loop import Change, Made, RefusedError, StoppedError

WHY = "A model that reads less keeps closer to what was asked, whatever the question is."
SURER = Change("2-choose.md", "sure: 0.5", "sure: 0.7", WHY)

CHOOSE = """---
model: some/model
sure: 0.5   # how likely it must be
most: 2
---
# 2. Choose

It chooses.

**Gets:** passages.

**Does:** asks about each.

**Hands on:** those that answer.

**You see that it worked** in the trace.

**When it cannot work:** the first ones go in.

## Words: asks

```
Does this passage answer the question of the player?
```
"""

RULES = """You text like a club coach.

- One or two sentences.
  Three only when they ask.
- One idea each time. No lists.
- {{LEVEL}}

> "why is this bad?"
> Their knight takes your queen.
"""


@pytest.fixture
def base(tmp_path):
    folder = tmp_path / "base" / "harness"
    folder.mkdir(parents=True)
    (folder / "2-choose.md").write_text(CHOOSE, encoding="utf-8", newline="\n")
    mark = "---\nmet: 0.5\n---\n# 7. Mark\n" + "".join(f"\n**{part}:** it marks.\n" for part in harness.SAYS)
    (folder / "7-mark.md").write_text(mark, encoding="utf-8", newline="\n")
    (folder / "MAP.md").write_text("The map.\n", encoding="utf-8", newline="\n")
    told = folder / "playbook" / "rules"
    told.mkdir(parents=True)
    (told / "voice.md").write_text(RULES, encoding="utf-8", newline="\n")
    (told / "facts.md").write_text("- Say only what is true.\n", encoding="utf-8", newline="\n")
    return folder


def make(change, base, can=(("choose", "sure"), ("choose", "asks")), named=frozenset({"castling"})):
    return loop.make(change, base, base.parents[1] / "trial" / "harness", can, named)


# ---------- what may change ----------


def test_one_number_is_changed_in_a_copy_and_nowhere_else(base):
    assert make(SURER, base) == Made("choose", "sure", "0.5", "0.7")
    copy = base.parents[1] / "trial" / "harness"
    assert loop.entries(copy)["choose", "sure"] == "0.7" and loop.entries(base)["choose", "sure"] == "0.5"
    assert (copy / "7-mark.md").read_bytes() == (base / "7-mark.md").read_bytes()
    assert loop.mark_of(copy) != loop.mark_of(base)


@pytest.mark.parametrize(
    "change, said",
    [
        (Change("7-mark.md", "met: 0.5", "met: 0.1", WHY), "`7-mark.md` may not be changed"),
        (Change("MAP.md", "The map", "A map", WHY), "`MAP.md` may not be changed"),
        (Change("../../evals/marking.py", "a", "b", WHY), "may not be changed"),
        (Change("facts.md", "true", "nice", WHY), "`facts.md` may not be changed"),
        (Change("playbook/rules/facts.md", "true", "nice", WHY), "may not be changed"),
        (Change("voice.md", "No lists.\n- {{LEVEL}}", "Be brief.\n- Be kind.", WHY), "it changes 2"),
        (Change("voice.md", "- {{LEVEL}}", "- Say it simply.", WHY), "{{blank}} is gone or new"),
        (Change("voice.md", "One idea", "One idea", WHY), "it changes none"),
        (Change("2-choose.md", "sure: 0.6", "sure: 0.7", WHY), "stands 0 times"),
        (Change("2-choose.md", "a", "b", WHY), "it must be there once"),
        (Change("2-choose.md", "It chooses.", "It picks.", WHY), "nothing that is read"),
        (Change("2-choose.md", "It chooses", "It chooses", WHY), "nothing that is read"),
        (Change("2-choose.md", "most: 2", "most: 3", WHY), "`most` is not in the list"),
        (Change("2-choose.md", "0.5   # how likely it must be\nmost: 2", "0.6\nmost: 3", WHY), "`sure`, `most`"),
        (Change("2-choose.md", "sure: 0.5", "sure 0.7", WHY), "cannot be read any more: harness/2-choose.md, line 3"),
        (Change("2-choose.md", "sure: 0.5", "sure: 0.7", "It is better."), "it has no reason"),
        (Change("2-choose.md", "sure: 0.5", "sure: 0.7", f"{WHY} See castling."), "conversations are about (castling)"),
        (Change("2-choose.md", "the player?", "the player, such as castling?", WHY), "are about (castling)"),
        (Change("2-choose.md", "the player?", "the player \u2014 all of it?", WHY), "em dash"),
    ],
)  # fmt: skip
def test_anything_else_is_refused_with_the_reason(base, change, said):
    with pytest.raises(RefusedError) as told:
        make(change, base)
    assert said in str(told.value)


def test_a_rule_for_speaking_can_get_other_words_go_or_be_new(base):
    copy = base.parents[1] / "trial" / "harness" / "playbook" / "rules" / "voice.md"
    other = make(Change("voice.md", "No lists.", "Sentences only.", WHY), base)
    assert other == Made("voice", "rule 3", "- One idea each time. No lists.", "- One idea each time. Sentences only.")
    gone = make(Change("voice.md", "- One idea each time. No lists.\n", "", WHY), base)
    assert gone == Made("voice", "rule 3", "- One idea each time. No lists.", "")
    assert copy.read_text(encoding="utf-8") == RULES.replace("- One idea each time. No lists.\n", "")
    more = make(Change("voice.md", "- {{LEVEL}}", "- Name the square.\n- {{LEVEL}}", WHY), base)
    assert more == Made("voice", "rule 4", "", "- Name the square.")


@pytest.mark.parametrize(
    "old, new, left",
    [
        ("- One idea. No lists.", "- One idea. Sentences only.", "- One idea."),
        ("- One idea. No lists.", "- Say one thing.", ""),
        ("- One idea. No lists.", "- One idea.", "- One idea."),
        ("Look it up.", "Look it up. Then answer in one line.", "Look it up."),
        ("- Short.\n  Longer when they ask.", "- Very short.\n  Longer when they ask.", "- Longer when they ask."),
    ],
)
def test_a_sentence_is_taken_out_again_to_see_whether_it_does_anything(old, new, left):
    assert loop.without(old, new) == left


def test_everything_that_can_be_tried_is_in_the_files_and_no_model_and_nothing_that_marks_is_among_it():
    can = loop.measured_by(loop.ENGINE / "src")
    there = loop.entries(loop.FILES)
    assert can and set(can) <= set(there)
    assert {step for step, _ in can} <= {"find", "choose", "streams", "answer"}
    assert not [key for key in can if "/" in there[key] and " " not in there[key]]  # the name of a model


def test_a_slow_minute_of_the_network_does_not_look_like_a_worse_coach(tmp_path):
    folder = tmp_path / "harness"
    shutil.copytree(loop.FILES, folder)
    before = loop.entries(folder)
    loop._wait_longer(folder)
    after = loop.entries(folder)
    assert {key for key in before if before[key] != after[key]} == loop.WAITS
    assert {after[key] for key in loop.WAITS} == {"10"} and not loop.WAITS & set(loop.measured_by(loop.ENGINE / "src"))


def test_the_subject_of_one_conversation_is_told_from_what_all_are_about():
    def thread(name, about, says):
        return threads.Thread(name, about, "rule", "club", (threads.Turn(says, (), (), (), None),))

    found = [
        thread("rule-castling", "Asks Tal about the king", "may the king castle"),
        thread("rule-check", "Is in check", "my king stands in check"),
        thread("rule-pin", "Has a pin", "the king again, and a check"),
    ]
    assert loop.subjects(found, "a rule for the player", "Castling. The pin. The king.") == {
        "castling",
        "check",
        "pin",
        "tal",
    }


def test_the_conversations_are_split_by_subject_and_the_others_stay_shut():
    parts, kinds = loop.parts(), {t.name: t.kind for t in threads.load("tuning")}
    assert sorted(parts["try"] + parts["confirm"]) == sorted(kinds)
    assert not {kinds[n] for n in parts["try"]} & {kinds[n] for n in parts["confirm"]}
    assert abs(len(parts["try"]) - len(parts["confirm"])) < 6


def test_the_coach_reads_the_harness_it_is_told_to(tmp_path):
    folder = tmp_path / "harness"
    shutil.copytree(harness.HERE, folder)
    path = folder / "5-check.md"
    path.write_text(path.read_text(encoding="utf-8").replace("most words: 60", "most words: 41"), encoding="utf-8")
    done = subprocess.run(
        [sys.executable, "-c", "from chess_coach import harness; print(harness.step('check').count('most words'))"],
        env=os.environ | {"CHESS_COACH_HARNESS": str(folder)}, capture_output=True, encoding="utf-8",
    )  # fmt: skip
    assert done.stdout.strip() == "41", done.stderr


# ---------- luck ----------


def test_a_small_gain_is_luck_and_a_large_one_on_all_conversations_is_not():
    names = [f"c{n}" for n in range(25)]
    before = [dict.fromkeys(names, 0.6), dict.fromkeys(names, 0.8)]
    spread = loop.within(before)
    assert spread == pytest.approx(0.1414, abs=0.001)
    small = loop.held(before, [dict.fromkeys(names, 0.72)] * 2, spread)
    large = loop.held(before, [dict.fromkeys(names, 0.80)] * 2, spread)
    assert small.luck == pytest.approx(1.96 * 0.1414 / 5, abs=0.001)
    assert (small.more, small.better, large.better) == (pytest.approx(0.02), False, True)


def test_a_gain_that_one_conversation_made_is_luck():
    names = [f"c{n}" for n in range(10)]
    before = [dict.fromkeys(names, 0.5)] * 2
    after = [dict.fromkeys(names, 0.5) | {"c0": 1.0}] * 2
    told = loop.held(before, after, 0.0)
    assert told.more == pytest.approx(0.05) and not told.better


def test_a_question_counts_when_its_answer_goes_in_and_useless_passages_cost_a_part_of_that():
    assert notes.points({"a", "b"}, {"a"}, {"b"}) == 1.0  # b has a part of the answer, so it costs nothing
    assert notes.points({"a", "c"}, {"a"}, {"b"}) == 0.75
    assert notes.points({"b"}, {"a"}, {"b"}) == 0.0
    assert notes.points(set(), set(), set()) == 1.0 and notes.points({"c"}, set(), set()) == -0.25


def test_marks_of_another_ruler_are_made_again_and_those_of_this_one_stay(tmp_path, monkeypatch):
    monkeypatch.setattr(loop.money, "OUT", tmp_path)
    (tmp_path / "a").mkdir()
    was = loop.ruler.of("claude", "Claude Code", {"the words": "one"}, {"pin": "says why"})
    loop.ruler.keep("a", threads.MARKS, was)
    marks = threads.marks_file("a")
    marks.write_text("{}", encoding="utf-8")
    loop._forget("a", threads.MARKS, was)
    assert marks.exists()
    now = loop.ruler.of("claude", "Claude Code", {"the words": "one"}, {"pin": "names the pin"})
    loop._forget("a", threads.MARKS, now)
    assert not marks.exists()


def test_only_what_is_better_on_the_cheap_measure_goes_on():
    was = {"scores": [1, 0, 1], "seen": [["a"], [], ["b"]], "asked": "x"}
    better = {"scores": [1, 1, 1], "seen": [["a"], ["c"], ["b"]], "asked": "y"}
    other = {"scores": [1, 1, 0], "seen": [["a"], ["c"], []], "asked": "y"}
    assert loop.passes(was, better, number=True, light=False)[0]
    assert not loop.passes(was, other, number=True, light=False)[0]
    assert loop.passes(was, other, number=True, light=True)[0]
    assert not loop.passes(better, was, number=True, light=True)[0]
    assert not loop.passes(was, was, number=True, light=False)[0]
    assert loop.passes(was, was, number=False, light=False)[0]  # words that go to the coach and not to Jev


# ---------- a trial from beginning to end ----------


@pytest.fixture
def trial(base, tmp_path, monkeypatch):
    """A trial whose conversations have the marks the test gives them: `marks[part]` is the coach before and after."""
    monkeypatch.setattr(loop, "LOOP", tmp_path / "loop")
    monkeypatch.setattr(loop, "TRIED", tmp_path / "TRIED.md")
    monkeypatch.setattr(loop, "what_measures", lambda: {"marks": given["ruler"]})
    ruler = loop.ruler.of("claude", "Claude Code", {"the words": "a"}, {})
    stand = loop.Stand("abc1234", "claude", {"marks": ruler}, within=0.02)
    shutil.copytree(base, stand.harness)
    given = {
        "try": (0.70, 0.80), "confirm": (0.70, 0.80), "true": (0.9, 0.9), "asked": [],
        "first": (0.5, 0.6), "change": SURER, "ruler": ruler,
    }  # fmt: skip
    names = [f"c{n}" for n in range(20)]

    def of(run):
        changed, _, rest = run.partition("/")
        part = rest.rpartition("-")[0]
        return {f"{part}-{n}": given[part][changed == "after"] for n in names}

    def rounds(stand, folder, part, times, purse, **_):
        purse.need(0.001)
        way = "before" if folder in (stand.harness, folder.parent / "without") else "after"
        if folder != stand.harness:
            given["asked"].append((part, times) if folder.name == "harness" else (part, times, "without"))
        return [f"{way}/{part}-{n}" for n in range(1, times + 1)]

    def propose(stand, into, purse):
        given["asked"].append("proposed")
        change = given["change"]
        made = loop.make(change, stand.harness, into / "harness", [("choose", "sure")], set())
        return {
            "stand": stand.commit, "base": loop.mark_of(stand.harness), "refused": [], "usd": 0.0, "file": change.file,
            "why": WHY, "text": [change.old, change.new], "measure": loop.TALK,
        } | dataclasses.asdict(made)  # fmt: skip

    monkeypatch.setattr(loop.marking, "of_run", of)
    monkeypatch.setattr(loop, "_rounds", rounds)
    monkeypatch.setattr(loop, "_propose", propose)
    monkeypatch.setattr(loop, "measured_by", lambda src: {})
    monkeypatch.setattr(loop, "_missing", lambda run, names: ["c"])
    monkeypatch.setattr(loop, "_seconds", lambda run: dict.fromkeys(names, 5.0))
    monkeypatch.setattr(loop, "_true", lambda run: dict.fromkeys(names, given["true"][run.startswith("after")]))
    monkeypatch.setattr(loop, "_commit", lambda row: given["asked"].append("committed") or "c0ffee1")

    def go(cents=5.0):
        return loop._trial(stand, loop.Purse(cents / 100), None)

    return given, go, stand


def test_a_change_that_is_better_and_holds_is_kept_and_becomes_the_coach(trial):
    given, go, stand = trial
    row = go()
    assert row["kept"] and row["commit"] == "c0ffee1" and given["asked"][-1] == "committed"
    assert loop.entries(stand.harness)["choose", "sure"] == "0.7"
    assert "0.700 to 0.800" in loop.message(row) and "0.5 to 0.7" in loop.message(row)
    assert loop.journal() == [json.loads(json.dumps(row))]
    assert "| 0.700 | 0.800 | 40 conversations, twice | claude | yes: better" in loop.TRIED.read_text(encoding="utf-8")


@pytest.mark.parametrize(
    "marks, said, asked",
    [
        ({"try": (0.70, 0.69)}, "no better when asked once", [("try", 1)]),
        ({"try": (0.70, 0.70)}, "no better when asked once", [("try", 1)]),
        ({"try": (0.70, 0.705)}, "may be luck", [("try", 1), ("try", 2)]),
        ({"confirm": (0.70, 0.69)}, "does not hold", [("try", 1), ("try", 2), ("confirm", 2)]),
        ({"true": (0.9, 0.89)}, "fewer conversations without anything false", None),
    ],
)
def test_a_change_is_thrown_away_at_the_first_thing_that_speaks_against_it(trial, marks, said, asked):
    given, go, stand = trial
    given |= marks
    row = go()
    assert not row["kept"] and said in row["verdict"] and "committed" not in given["asked"]
    assert loop.entries(stand.harness)["choose", "sure"] == "0.5"
    if asked:
        assert given["asked"] == ["proposed", *asked]


def test_it_stops_before_the_money_is_gone_and_goes_on_with_the_same_change(trial):
    given, go, _ = trial
    with pytest.raises(StoppedError, match="cents"):
        go(cents=0.05)
    assert loop.journal() == []
    assert go()["kept"] and given["asked"].count("proposed") == 1


OTHER = Change("voice.md", "No lists.", "Write only whole sentences to them.", WHY)


def test_a_sentence_that_does_something_goes_on_as_it_is(trial):
    given, go, stand = trial
    given["change"] = OTHER
    row = go()
    assert given["asked"][:3] == ["proposed", ("first", 1, "without"), ("first", 1)]
    assert row["kept"] and row["sentence"] == [0.5, 0.6] and "proposed" not in row
    assert "Write only whole sentences" in loop._place(stand.harness, "voice.md").read_text(encoding="utf-8")


def test_a_sentence_that_does_no_more_than_none_is_left_out_and_that_is_what_goes_on(trial):
    given, go, stand = trial
    given |= {"change": OTHER, "first": (0.6, 0.6), "try": (0.7, 0.7), "confirm": (0.7, 0.7)}
    row = go()
    assert row["kept"] and ("try", 2, "without") in given["asked"] and ("try", 2) not in given["asked"]
    assert (row["old"], row["new"]) == ("- One idea each time. No lists.", "- One idea each time.")
    assert "Write only whole sentences to them." in row["proposed"]
    assert "- One idea each time.\n- {{LEVEL}}" in loop._place(stand.harness, "voice.md").read_text(encoding="utf-8")
    assert "It did no better than no sentence at all" in loop.message(row)


def test_it_stops_when_what_measures_is_changed_on_the_way(trial):
    given, go, _ = trial
    given["ruler"] = given["ruler"] | {"words": {"the words": "b"}}
    with pytest.raises(StoppedError, match="What measures has changed: the words"):
        go()
    assert loop.journal() == [] and given["asked"] == []


def test_what_was_kept_when_somebody_else_marked_is_not_compared_with(trial):
    """It ended in a KeyError, and did not say what to do."""
    before = loop.Stand("abc1234", "claude", {"jev": {}, "claude": {}}, within=0.02)
    with pytest.raises(StoppedError, match="What measures has changed: who marks"):
        loop._same_ruler(before)


def test_the_change_goes_into_the_file_of_the_checkout_with_its_row(base, tmp_path, monkeypatch):
    def git(*args):
        return subprocess.run(["git", *args], cwd=tmp_path, capture_output=True, encoding="utf-8", check=True).stdout

    git("init", "-q", "--template=")  # without the hooks that this machine gives every new repository
    git("config", "user.name", "example_player")
    git("config", "user.email", "player@example.com")
    tried = tmp_path / "TRIED.md"
    tried.write_text("| a |\n", encoding="utf-8")
    git("add", ".")
    git("commit", "-qm", "Before")
    for name, value in {"ENGINE": tmp_path, "FILES": base, "TRIED": tried,
                        "VOICE_IS_IN": base / "playbook" / "rules"}.items():  # fmt: skip
        monkeypatch.setattr(loop, name, value)
    tried.write_text("| a |\n| b |\n", encoding="utf-8")
    row = {
        "n": 4, "file": "voice.md", "entry": "rule 3", "old": "- One idea each time. No lists.", "new": "", "why": WHY,
        "text": ["\n- One idea each time. No lists.", ""], "verdict": "as good, and shorter", "stand": "abc1234",
        "try": [0.7, 0.71, 0.03], "confirm": [0.7, 0.7, 0.03], "whole": [0.7, 0.705, 0.02], "true": [0.9, 0.9],
        "seconds": [9.0, 8.5],
    }  # fmt: skip
    assert loop._commit(row) == git("rev-parse", "--short", "HEAD").strip()
    assert "Change `rule 3` in voice.md to nothing: as good, and shorter" in git("log", "-1", "--format=%B")
    assert sorted(git("show", "--name-only", "--format=").split()) == [
        "TRIED.md", "base/harness/playbook/rules/voice.md",
    ]  # fmt: skip
    assert "reads otherwise" in loop._commit(row)


# ---------- the journal ----------


def test_the_journal_shows_every_trial_as_a_table_and_as_a_picture():
    row = {
        "n": 1, "file": "2-choose.md", "entry": "asks", "old": "Does it | <b>?", "new": "Is it?", "why": "Shorter.",
        "usd": 0.004, "kept": False, "verdict": "may be luck", "try": [0.7, 0.71, 0.03], "seconds": [9.0, 8.5],
        "last": [0.7, 0.71, "26 conversations, twice"], "at": "2026-12-24 10:00", "measure": loop.CHOOSE,
    }  # fmt: skip
    early = {k: v for k, v in row.items() if k not in ("try", "seconds")} | {"n": 2, "cheap": [0.8, 0.7]}
    refused = early | {"n": 3, "file": "", "entry": "", "old": "", "new": ""}
    head = next(line for line in loop.TRIED.read_text(encoding="utf-8").splitlines() if line.startswith("| Date"))
    lines = [loop.tried(row, "claude"), loop.tried(early, "claude")]
    assert {line.count("|") for line in lines} == {head.count("|")}
    assert "| 0.700 | 0.710 | 26 conversations, twice | claude | no: may be luck |" in lines[0]
    assert loop.jev.MODEL in lines[1]
    page = loop.page([row, early, refused])
    assert "0.700 to 0.710 (luck 0.030)" in page and "0.40" in page
    assert page.count("<circle") == 1 and "&lt;b&gt;" in page and "<b>" not in page
    assert loop.page([]).count("<tr") == 1

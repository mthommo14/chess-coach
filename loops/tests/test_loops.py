"""The parts of the loops that decide: whose turn it is, what a round may touch, and what the numbers mean. And one
round from its beginning to its end, in a small repository of its own."""

import json
import math
import subprocess
import time
from dataclasses import replace
from datetime import datetime

import pytest

from loops import book, limits, places, run, verdict
from loops.book import Loop

HOUR = 3600


def number(a, b, better="less", role="goal", real=0.05, **more):
    return {"a": a, "b": b, "better": better, "role": role, "real": real} | more


# ---------- numbers ----------


def test_a_count_that_falls_is_better_and_one_that_rises_is_worse():
    assert verdict.compare(number([100], [90]))["said"] == "better"
    assert verdict.compare(number([100], [110]))["said"] == "worse"
    assert verdict.compare(number([100], [110], better="more"))["said"] == "better"


def test_a_difference_that_is_smaller_than_what_matters_is_none():
    assert verdict.compare(number([100], [97]))["said"] == "same"
    assert verdict.compare(number([0], [1], real=1, absolute=True))["said"] == "worse"


def test_a_gain_that_luck_could_give_is_none():
    wobbles = verdict.compare(number([10, 12, 9, 11, 10, 12], [9, 13, 8, 12, 9, 11]))
    assert wobbles["said"] == "same"
    assert wobbles["low"] < 0 < wobbles["high"]
    steady = verdict.compare(number([10, 12, 9, 11, 10, 12], [8, 10, 7, 9, 8.5, 9.5]))
    assert steady["said"] == "better"


@pytest.mark.parametrize("b", [[], [None], [math.nan], [1, 2]])
def test_what_was_not_measured_is_never_a_yes(b):
    loop = Loop("x", "", ())
    numbers = {"speed": verdict.compare(number([5], [1])), "faults": verdict.compare(number([1], b, role="guard"))}
    assert numbers["faults"]["said"] == "missing"
    assert verdict.decide(loop, numbers)
    assert verdict.decide(loop, {})


def test_a_guard_that_got_worse_stops_a_gain_and_a_guard_that_got_better_is_no_gain():
    loop = Loop("x", "", ())
    better, worse = number([5], [1]), number([1], [5], role="guard")
    assert not verdict.decide(loop, {"goal": verdict.compare(better)})
    assert verdict.decide(loop, {"goal": verdict.compare(better), "guard": verdict.compare(worse)})
    assert verdict.decide(loop, {"guard": verdict.compare(number([5], [1], role="guard"))})


def test_many_goals_each_need_more_certainty():
    pairs = number([10, 11, 10, 12, 11, 10, 12, 10], [9, 11.5, 9, 11, 10.4, 10.2, 10, 9.8], real=0.0)
    alone, among = verdict.compare(pairs), verdict.compare(pairs, tests=20)
    assert among["low"] < alone["low"]


# ---------- files ----------


def test_a_glob_reaches_as_far_as_it_says():
    assert book.fits("app/src/features/board.tsx", "app/src/**")
    assert book.fits("app/a.css", "app/*.css")
    assert not book.fits("app/src/a.css", "app/*.css")
    assert book.fits("README.md", "**/*.md") and book.fits("a/b/README.md", "**/*.md")
    assert book.allowed("app/src/a.ts", ("app/**", "!app/dev/**"))
    assert not book.allowed("app/dev/a.ts", ("app/**", "!app/dev/**"))


def test_no_loop_may_say_which_tests_of_the_app_run():
    assert not [loop.name for loop in book.loops() if not book.forbidden("app/jest.config.js", False, loop)]


def test_two_areas_overlap_when_one_is_inside_the_other():
    assert book.overlap("app/**", "app/src/features/**")
    assert not book.overlap("app/src/**", "engine/src/**")


# ---------- turns ----------


def row(hours_ago, kept, now):
    return {"at": now - hours_ago * HOUR, "kept": kept, "did": "", "learned": "", "numbers": "", "kind": "better"}


def test_the_loop_that_waited_longest_comes_first_and_one_that_brings_nothing_rests():
    now = time.time()
    a, b, c = (Loop(n, "", (f"{n}/**",)) for n in "abc")
    rows = {"a": [row(1, True, now)], "b": [row(9, True, now)], "c": [row(h, False, now) for h in (5, 4, 3, 2)]}
    assert [loop.name for _, loop in run.turns([a, b, c], rows, set(), now)] == ["b", "a"]
    later = {**rows, "c": [row(h, False, now) for h in (40, 39, 38, 30)]}
    assert "c" in [loop.name for _, loop in run.turns([a, b, c], later, set(), now)]


def test_a_round_that_was_not_judged_was_a_turn_as_well():
    now = time.time()
    a, b = Loop("a", "", ("a/**",)), Loop("b", "", ("b/**",))
    rows = {"a": [row(20, True, now), row(0, False, now) | {"kind": run.UNJUDGED}], "b": [row(5, True, now)]}
    assert [loop.name for _, loop in run.turns([a, b], rows, set(), now)] == ["b", "a"]


def test_a_loop_waits_while_another_has_the_same_files_open():
    a, b, c = Loop("a", "", ("app/**",)), Loop("b", "", ("app/src/**",)), Loop("c", "", ("engine/**",))
    assert [loop.name for _, loop in run.turns([a, b, c], {}, {"a"}, time.time())] == ["c"]


# ---------- the limit ----------


@pytest.mark.parametrize(
    ("used", "days_left", "stops"), [(0.10, 6, False), (0.40, 6, True), (0.50, 3, False), (0.90, 0.5, True)]
)
def test_the_loops_keep_to_the_pace_of_the_week_and_leave_the_owner_his_part(monkeypatch, used, days_left, stops):
    now = 1_800_000_000.0
    monkeypatch.setattr(limits, "newest", lambda: (used, now + days_left * 86400, now))
    assert bool(limits.too_much(now)) is stops


def test_an_old_or_unknown_limit_stops_nothing(monkeypatch):
    monkeypatch.setattr(limits, "newest", lambda: None)
    assert limits.too_much(5.0) == ""
    monkeypatch.setattr(limits, "newest", lambda: (0.99, 4.0, 1.0))
    assert limits.too_much(5.0) == ""


# ---------- one round ----------


@pytest.fixture
def small(tmp_path, monkeypatch):
    """A repository with one loop, whose measure counts the lines of a file."""
    top = tmp_path / "top"
    top.mkdir()

    def git(*args, at=top):
        subprocess.run(["git", "-c", "user.name=x", "-c", "user.email=x@example.com", *args], cwd=at, check=True,
                       capture_output=True)  # fmt: skip

    git("init", "-q", "--template=", "-b", "main")  # without the hooks that this machine gives every new repository
    git("config", "user.name", "x")
    git("config", "user.email", "x@example.com")
    (top / "slow.txt").write_text("one\ntwo\nthree\nfour\n", encoding="utf-8")
    loops = top / "loops"
    loops.mkdir()
    head = '+++\ngoal = "Fewer lines"\nmay = ["slow.txt", "test_a.py"]\nmeasure = "lines"\ntries = 2\n+++\nWords.\n'
    (loops / "lines.md").write_text(head, encoding="utf-8")
    git("add", ".")
    git("commit", "-q", "-m", "Begin")
    git("branch", "loops")
    base = tmp_path / "base"
    git("worktree", "add", "-q", str(base), "loops")
    home = tmp_path / "home"
    home.mkdir()
    for name, value in {"BASE": base, "MAIN": top, "HOME": home, "ROUNDS": home / "rounds", "STATE": home / "state",
                        "PAUSE": home / "PAUSE", "LINKS": ()}.items():  # fmt: skip
        monkeypatch.setattr(places, name, value)
    monkeypatch.setattr(places.git, "__kwdefaults__", {"at": base, "fails": False})
    monkeypatch.setattr(places, "private", lambda folder, since: [])
    monkeypatch.setattr(book, "HERE", base / "loops")
    monkeypatch.setattr(book, "LEDGER", base / "loops" / "ledger")
    monkeypatch.setattr(book, "IDEAS", base / "loops" / "ideas")
    monkeypatch.setattr(limits, "newest", lambda: None)

    def measure(loop, a, b, work):
        count = [len((side / "slow.txt").read_text(encoding="utf-8").splitlines()) for side in (a, b)]
        return {"lines": verdict.compare(number([count[0]], [count[1]]))}

    monkeypatch.setattr(verdict, "measure", measure)
    monkeypatch.setattr(verdict, "look", lambda *a: {"yes": True, "why": [], "remarks": []})
    for n in range(3):
        book.add_idea("lines", f"idea {n}", "because", 3, "test")
    git("add", ".", at=base)
    git("commit", "-q", "-m", "Ideas", at=base)
    return base


def change(a_round, name, text):
    folder = places.Path(a_round["folder"])
    (folder / name).parent.mkdir(parents=True, exist_ok=True)
    (folder / name).write_text(text, encoding="utf-8")
    places.git("add", ".", at=folder)
    places.git("commit", "-q", "-m", "Change it", at=folder)


def test_a_better_change_lands_and_leaves_its_row_and_nothing_else(small):
    a_round = run.next_round(1, None)
    assert (a_round["loop"], a_round["kind"]) == ("lines", "change")
    assert "idea 0" in run.brief(a_round)
    with pytest.raises(run.Stop, match="has not said yes"):
        run.keep(a_round["name"], "Fewer", "", 0)
    change(a_round, "slow.txt", "one\ntwo\n")
    assert run._judge(a_round["name"])["yes"]
    run.keep(a_round["name"], "Halve it", "Lines can go", 1)
    assert (small / "slow.txt").read_text(encoding="utf-8") == "one\ntwo\n"
    (told,) = book.rows("lines")
    assert told["kept"] and told["did"] == "Halve it" and "lines 4 to 2" in told["numbers"]
    assert [i["done"][:4] for i in sorted(book.ideas("lines"), key=lambda i: i["id"])] == ["kept", "", ""]
    assert not places.Path(a_round["folder"]).exists() and not run.open_rounds()
    assert places.git("status", "--porcelain") == ""


def test_a_change_that_is_no_better_is_refused_and_its_patch_kept(small):
    a_round = run.next_round(1, None)
    change(a_round, "slow.txt", "one\ntwo\nthree\nfour\nfive\n")
    for _ in range(2):
        assert not run._judge(a_round["name"])["yes"]
    with pytest.raises(run.Stop, match="judged 2 times"):
        run._judge(a_round["name"])
    run.drop(a_round["name"], "One more line", "More is not less", 2)
    assert (small / "slow.txt").read_text(encoding="utf-8").count("\n") == 4
    assert "+five" in (places.HOME / "dropped" / f"{a_round['name']}.patch").read_text(encoding="utf-8")
    assert not book.rows("lines")[0]["kept"]


def test_an_answer_that_came_between_two_calls_is_told_and_not_asked_for_again(small, monkeypatch):
    begun = []
    monkeypatch.setattr(run, "PATIENCE", 0)
    monkeypatch.setattr(run, "_begin", begun.append)
    a_round = run.next_round(1, "lines")
    change(a_round, "slow.txt", "one\n")
    assert run.judge(a_round["name"]) is None  # it takes longer than this call waits
    run.judging(a_round["name"])  # and is done before the next one
    assert run.judge(a_round["name"])["yes"]
    assert run.judge(a_round["name"])["yes"]
    assert len(begun) == 1

    change(a_round, "slow.txt", "")
    assert run.judge(a_round["name"]) is None, "another commit is judged anew"
    assert len(begun) == 2


def test_tests_that_failed_between_two_calls_are_told_before_they_run_again(small, monkeypatch):
    begun = []
    monkeypatch.setattr(run, "PATIENCE", 0)
    monkeypatch.setattr(run, "_begin", begun.append)
    monkeypatch.setattr(run, "_checks", lambda *_: ["the tests of the engine"])
    a_round = run.next_round(1, "lines")
    change(a_round, "slow.txt", "one\n")
    assert run.judge(a_round["name"]) is None
    run.judging(a_round["name"])
    assert "the tests of the engine" in run.judge(a_round["name"])["why"][0]
    assert len(begun) == 1
    assert run.judge(a_round["name"]) is None, "it was told, and a test may have failed by chance"
    assert len(begun) == 2


def test_what_is_out_of_bounds_is_refused_before_anything_is_measured(small):
    a_round = run.next_round(1, None)
    change(a_round, "loops/lines.md", '+++\ngoal = "Anything"\nmay = ["**"]\n+++\n')
    change(a_round, "other.py", "x = 1\n")
    said = run._judge(a_round["name"])
    assert not said["yes"] and said["free"]
    assert any("other.py is not yours" in w for w in said["why"])
    assert any("loops/lines.md says how changes are judged" in w for w in said["why"])


def test_lines_that_went_can_count_less_than_lines_that_came(small, monkeypatch):
    monkeypatch.setattr(run, "_behind", lambda folder: False)
    a_round = run.next_round(1, None)
    change(a_round, "slow.txt", "five\n")  # four went and one came
    loop = Loop("lines", "", ("slow.txt",), most_lines=3)
    assert "1 lines came and 4 went, and 3 are allowed" in run._faults(a_round, loop)[0]
    assert not run._faults(a_round, replace(loop, gone=0.5))
    assert run._faults(a_round, replace(loop, gone=0.5, most_lines=2))


def test_a_round_of_an_agent_that_stopped_goes_to_the_next_one_and_not_for_ever(small, monkeypatch):
    class Still(datetime):  # all of it in one second, as on a fast computer
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 12, 29, 8, 0, 59, tzinfo=tz)

    monkeypatch.setattr(run, "datetime", Still)
    first = run.next_round(1, None)
    assert run.next_round(1, None)["name"] == first["name"]
    assert "stopped" in run.brief(run.load(first["name"]))
    assert run.next_round(1, None)["name"] == first["name"]
    assert run.next_round(1, None)["name"] != first["name"]
    assert run.load(first["name"])["state"] == "dropped"


def test_two_rounds_beside_each_other_have_to_take_in_what_landed(small):
    head = '+++\ngoal = "Other"\nmay = ["words/*"]\nmeasure = "lines"\n+++\n'
    (small / "loops" / "other.md").write_text(head, encoding="utf-8")
    for n in range(3):
        book.add_idea("other", f"idea {n}", "because", 3, "test")
    places.commit(["loops"], "Another loop")
    one, two = run.next_round(1, None), run.next_round(2, None)
    assert {one["loop"], two["loop"]} == {"lines", "other"}
    lines, other = (one, two) if one["loop"] == "lines" else (two, one)
    change(lines, "slow.txt", "one\n")
    assert run._judge(lines["name"])["yes"]
    run.keep(lines["name"], "One line", "", 0)
    change(other, "words/a.txt", "a\n")
    assert "gone on since" in run._judge(other["name"])["why"][0]


def test_a_loop_without_ideas_plans_first(small):
    for idea in book.ideas("lines")[:2]:
        book.close_idea("lines", idea["id"], "kept in x")
    places.commit(["loops"], "Few ideas")
    a_round = run.next_round(1, None)
    assert a_round["kind"] == "plan"
    with pytest.raises(run.Stop, match="wrote 0 ideas"):
        run.planned(a_round["name"])
    for n in range(3):
        book.add_idea("lines", f"new {n}", "because", 5, a_round["name"])
    places.commit(["loops"], "More")
    run.planned(a_round["name"])
    assert run.next_round(1, None)["kind"] == "change"


def test_an_idea_is_written_down_by_the_command_that_rounds_use(small, monkeypatch):
    monkeypatch.chdir(small)
    monkeypatch.setattr(run.sys, "stdout", run.sys.__stdout__)
    told = ["idea", "lines", "--what", "Three lines less", "--why", "because", "--worth", "4", "--by", "me"]
    monkeypatch.setattr(run.sys, "argv", ["run", *told])
    run.main()
    assert [(i["what"], i["worth"]) for i in book.ideas("lines") if i["from"] == "me"] == [("Three lines less", 4)]
    assert not places.git("status", "--porcelain", at=small)


def test_what_waits_for_the_owner_is_listed_and_given_to_no_round(small):
    for idea in book.ideas("lines")[:2]:
        book.close_idea("lines", idea["id"], "kept in x")
    for n in range(3):
        book.add_idea("lines", f"a new table {n}", "because", 5, "test", owner=True)
    places.commit(["loops"], "Ideas for the owner")
    a_round = run.next_round(1, "lines")
    assert a_round["kind"] == "plan"  # one idea is left that a round may take
    assert "- lines 4: a new table 0" in run.status()


def test_every_file_that_waits_for_the_owner_is_there():
    there = places.git("ls-files", at=places.Path(__file__).parents[2]).splitlines()
    assert [glob for glob in book.OWNERS if not any(book.fits(name, glob) for name in there)] == []


def test_no_key_of_this_computer_is_handed_on(monkeypatch):
    for name in ("OPENROUTER_API_KEY", "CHESSBRAIN_OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "RESEND_API_KEY"):
        monkeypatch.setenv(name, "secret")
    assert "secret" not in places.environment(places.BASE).values()


def test_a_round_may_not_touch_the_files_that_wait_for_the_owner(small, monkeypatch):
    monkeypatch.setattr(book, "OWNERS", ("lines/**",))
    a_round = run.next_round(1, "lines")
    change(a_round, "lines/a.txt", "one\n")
    assert any("waits for the owner" in fault for fault in run._faults(a_round, book.loop("lines")))


def test_what_was_kept_goes_to_main_after_a_while_and_not_before(small, monkeypatch):
    now = time.time()
    assert not run._ship_due(now)
    for n in range(run.SHIP_AT):
        book.add("lines", row(0, True, now + n + 1))
    assert not run._ship_due(now + HOUR)
    assert run._ship_due(now + run.SHIP_AFTER + 60)
    places.commit(["loops"], "Kept")
    monkeypatch.setattr(run.time, "time", lambda: now + run.SHIP_AFTER + 60)
    a_round = run.next_round(1, None)
    assert a_round["kind"] == "ship" and "SHIP.md" in run.brief(a_round)
    with pytest.raises(RuntimeError):  # there is no origin to ask
        run.shipped(a_round["name"])


def test_pausing_stops_the_next_round(small):
    places.write(places.PAUSE, "The owner wants it quiet")
    with pytest.raises(run.Stop, match="wants it quiet"):
        run.next_round(1, None)


def test_the_loops_stop_when_round_after_round_ends_without_having_been_measured(small, monkeypatch):
    monkeypatch.setattr(places, "private", lambda folder, since: ["the look for private words cannot run"])
    for n in range(run.UNMEASURED):
        a_round = run.next_round(1, "lines")
        change(a_round, "slow.txt", f"one\n{n}\n")
        run.judging(a_round["name"])
        run.drop(a_round["name"], "Finished, and never judged", "The judge is broken", 0)
    with pytest.raises(run.Stop, match="without having been measured"):
        run.next_round(1, "lines")
    assert places.PAUSE.exists() and "without having been measured" in run.status()

    places.PAUSE.unlink()  # somebody has mended it, and the next rounds have as many tries again
    monkeypatch.setattr(places, "private", lambda folder, since: [])
    a_round = run.next_round(1, "lines")
    change(a_round, "slow.txt", "one\n")
    assert run._judge(a_round["name"])["yes"]


def test_a_dropped_round_keeps_new_files_that_nobody_added(small):
    a_round = run.next_round(1, "lines")
    (places.Path(a_round["folder"]) / "new.txt").write_text("the work of an hour\n", encoding="utf-8")
    run.drop(a_round["name"], "Began", "It stopped", 0)
    assert "+the work of an hour" in (places.HOME / "dropped" / f"{a_round['name']}.patch").read_text(encoding="utf-8")


@pytest.mark.parametrize("path", ["C:/{}/alex/x", "C:\\{}\\alex\\x", "/c/{}/alex/x"])
def test_no_folder_of_this_computer_is_written_down(path):
    with pytest.raises(run.Stop, match="folder of this computer"):
        run.fit("Fine", f"The patch is in {path.format('Users')}.")
    run.fit("The patch is in .scratch_loops/work/x, and /api/players/home/ is an address.")


def test_a_round_that_the_judge_could_not_measure_says_nothing_against_its_loop():
    loop, now = Loop("x", "", ()), 1e9
    lost = [row(n, False, now) for n in range(5)]
    assert "brought nothing" in run._rests(loop, lost, now)
    assert not run._rests(loop, [r | {"kind": run.UNJUDGED} for r in lost], now)
    [(tired, _)] = run.turns([loop], {"x": lost[:3]}, set(), now)
    [(fresh, _)] = run.turns([loop], {"x": [r | {"kind": run.UNJUDGED} for r in lost[:3]]}, set(), now)
    assert fresh > tired


def test_a_test_that_goes_away_is_seen(small):
    a_round = run.next_round(1, None)
    folder = places.Path(a_round["folder"])
    (small / "test_a.py").write_text("def test_one():\n    pass\n\n\ndef test_two():\n    pass\n", encoding="utf-8")
    places.commit(["test_a.py"], "Tests")
    places.git("merge", "-q", "loops", at=folder)
    change(a_round, "test_a.py", "def test_one():\n    pass\n")
    assert run._weaker_tests(folder, "loops", ["test_a.py"]) == ["test_a.py: 1 tests fewer, 0 skipped"]


@pytest.mark.parametrize("opens", ["test('one', () => {", "it.each([1, 2])('one', () => {", "describe.each`"])
def test_a_table_of_tests_that_goes_away_is_seen(small, opens):
    a_round = run.next_round(1, None)
    folder = places.Path(a_round["folder"])
    (small / "a.test.ts").write_text(f"{opens}\n", encoding="utf-8")
    places.commit(["a.test.ts"], "Tests")
    places.git("merge", "-q", "loops", at=folder)
    change(a_round, "a.test.ts", "const contest = protest(1);\n")
    assert run._weaker_tests(folder, "loops", ["a.test.ts"]) == ["a.test.ts: 1 tests fewer, 0 skipped"]


def test_the_ledger_is_one_line_for_each_round(small):
    a_round = run.next_round(1, None)
    run.drop(a_round["name"], "Nothing\nat all", "Two\nlines", 0)
    text = (book.LEDGER / "lines.jsonl").read_text(encoding="utf-8")
    assert text.count("\n") == 1 and json.loads(text)["learned"] == "Two\nlines"

"""What decides whether a bug was there and is gone: what a proof may do, what its runs say, why a test failed, and what
becomes of the list. Without a browser."""

import json
import os
import sys

import pytest

from loops import book, heavy, places, run, verdict
from loops.measures import bugs
from loops.tests.test_loops import change, small  # noqa: F401 - the small repository of a whole round
from loops.walking import kinds, listed, proving, suites

GOOD = '''"""After a press on Take back the board still has the move that was taken back."""

KIND = "lost work"
DEVICE = "desk"
DARK = False


def proof(player):
    player.opens("")
    player.moves("e2e4", "drag")
    player.presses("Take back")
    player.must(player.position().startswith("rnbqkbnr/pppppppp/8/8/8/8"), "The move was not taken back.")
'''


def said(how, says="", held=(), met=()):
    return {"how": how, "says": says, "held": list(held), "met": list(met), "seconds": 1}


WRONG, RIGHT = said("wrong", "x is gone"), said("right", held=["x is gone"])
LOST = said("lost", "CannotError: There is nothing to press that is called “Go”.")


# ---------- a proof ----------


def test_a_bug_that_went_by_itself_leaves_the_list(monkeypatch):
    every = [listed.read(GOOD, name) for name in ("mended", "gone", "still", "sometimes", "lost")]
    monkeypatch.setattr(listed, "those", lambda state, checkout=None: every)
    ends = {"mended": ("wrong", "right"), "gone": ("right", "right"), "still": ("wrong", "wrong"),
            "sometimes": ("now and then", "right"), "lost": ("wrong", "lost")}  # fmt: skip
    before, after = ({name: {"how": how[side]} for name, how in ends.items()} for side in (0, 1))
    assert set(listed.gone(before, after)) == {"mended", "gone"}


def test_a_proof_that_does_what_a_person_does_is_taken():
    assert listed.complaints(GOOD) == []
    proof = listed.read(GOOD, "taken-back")
    assert (proof.kind, proof.weight, proof.device, proof.dark) == (
        "lost work",
        kinds.weight("lost work"),
        "desk",
        False,
    )
    assert proof.says.startswith("After a press")


@pytest.mark.parametrize(
    ("old", "new", "why"),
    [
        ('    player.opens("")\n', '    player._page.goto("x")\n', "_page"),
        ('    player.opens("")\n', '    player.breaks("x")\n', "nothing a person does"),
        (
            '    player.opens("")\n',
            "    try:\n        player.opens('')\n    except Exception:\n        pass\n",
            "no `try`",
        ),
        ('    player.opens("")\n', "    import os\n", "os is not for a proof"),
        ('    player.opens("")\n', '    open("x", "w")\n', "`open`"),
        ('    player.opens("")\n', "    return\n", "no `return`"),
        ("    player.must(", "    if player.names():\n        player.must(", "may not depend"),
        ('"The move was not taken back."', "player.position()", "fixed words"),
        ('KIND = "lost work"', 'KIND = "ugly"', "KIND is 'ugly'"),
        ('DEVICE = "desk"', 'DEVICE = "watch"', "DEVICE is 'watch'"),
        ("def proof(player)", "def check(player)", "one function"),
        ("DARK = False\n", "DARK = False\nprint(1)\n", "stand at the top"),
    ],
)
def test_a_proof_that_could_say_what_it_likes_is_refused(old, new, why):
    assert old in GOOD
    assert any(why in c for c in listed.complaints(GOOD.replace(old, new)))


def test_a_proof_looks_for_the_kind_it_says_it_is():
    text = GOOD.replace('player.must(player.position()', 'player.must_have_met_no("cut off", "x")\n    player.must(player.position()')  # fmt: skip  # noqa: E501
    assert any("'cut off', and its KIND is 'lost work'" in c for c in listed.complaints(text))
    assert any("never says" in c for c in listed.complaints(GOOD.split("    player.must")[0]))


def test_only_three_times_the_same_shows_a_bug():
    assert listed.shows([WRONG] * 3) == ""
    assert "ran 2 times" in listed.shows([WRONG] * 2)
    assert "is right" in listed.shows([WRONG, WRONG, RIGHT])
    assert "something else each time" in listed.shows([WRONG, WRONG, said("wrong", "y is gone")])


def test_a_proof_that_does_not_get_to_the_place_shows_nothing_on_either_side():
    assert "does not get to the place" in listed.shows([LOST] * 3)
    assert "does not get to the place" in listed.mended([LOST] * 3, [RIGHT] * 3)
    assert "any more" in listed.mended([WRONG] * 3, [RIGHT, RIGHT, LOST])


def test_mended_is_what_was_wrong_three_times_and_was_looked_at_and_right_three_times():
    assert listed.mended([WRONG] * 3, [RIGHT] * 3) == ""
    assert "does not show" in listed.mended([RIGHT] * 3, [RIGHT] * 3)
    assert "still wrong" in listed.mended([WRONG] * 3, [RIGHT, WRONG, RIGHT])
    assert "never looked" in listed.mended([WRONG] * 3, [said("right")] * 3)
    broke = said("right", held=["x is gone"], met=["broken: TypeError"])
    assert "now meets" in listed.mended([WRONG] * 3, [broke] * 3)
    assert listed.mended([WRONG] * 3, [broke, RIGHT, RIGHT]) == ""  # once is no fault of the change


# ---------- tests of the suites ----------


def failed(message, trace):
    return f'<testsuites><testsuite><testcase classname="tests.test_a" name="test_x"><failure message="{message}">{trace}</failure></testcase></testsuite></testsuites>'  # noqa: E501


@pytest.mark.parametrize(
    ("message", "trace", "how"),
    [
        ("assert 3 == 4", "tests\\test_a.py:5: AssertionError", "wrong"),
        ("AssertionError: it said b", "tests\\test_a.py:5: AssertionError", "wrong"),
        (
            "AttributeError: module &apos;a&apos; has no attribute &apos;new&apos;",
            "tests\\test_a.py:5: AttributeError",
            "lost",
        ),
        (
            "TypeError: f() got an unexpected keyword argument &apos;x&apos;",
            "src\\chess_coach\\a.py:5: TypeError",
            "lost",
        ),
        ("KeyError: &apos;uci&apos;", "tests\\test_a.py:5: in test_x\nsrc\\chess_coach\\a.py:9: KeyError", "wrong"),
        ("KeyError: &apos;new&apos;", "tests\\test_a.py:5: KeyError", "lost"),
    ],
)
def test_the_reason_why_a_test_of_the_engine_failed(message, trace, how):
    assert [c.how for c in suites.from_pytest(failed(message, trace))] == [how]


def test_a_file_that_cannot_be_read_shows_nothing():
    xml = '<testsuites><testsuite><testcase classname="" name="tests.test_a"><error message="collection failure">ImportError: cannot import name x</error></testcase></testsuite></testsuites>'  # noqa: E501
    assert [c.how for c in suites.from_pytest(xml)] == ["lost"]


@pytest.mark.parametrize(
    ("message", "how"),
    [
        ("Error: expect(received).toBe(expected)\n\nExpected: 1\nReceived: 2\n    at a (src/a.test.ts:4:1)", "wrong"),
        ("TypeError: (0 , _a.fresh) is not a function\n    at Object.<anonymous> (src/a.test.ts:4:1)", "lost"),
        (
            "TypeError: Cannot read properties of undefined (reading 'uci')\n    at best (src/features/a.ts:4:1)",
            "wrong",
        ),
        (
            "TypeError: Cannot read properties of null (reading 'click')\n    at Object.<anonymous> (src/a.test.tsx:4:1)",  # noqa: E501
            "lost",
        ),
    ],
)
def test_the_reason_why_a_test_of_the_app_failed(message, how):
    told = {"testResults": [{"name": "C:\\x\\app\\src\\a.test.ts", "status": "failed", "assertionResults": [
        {"fullName": "a does b", "status": "failed", "failureMessages": [message]}]}]}  # fmt: skip
    (case,) = suites.from_jest(json.dumps(told))
    assert (case.name, case.how) == ("src/a.test.ts::a does b", how)


def test_one_test_has_to_fail_before_and_pass_after_every_time():
    case = suites.Case
    before = [[case("old", "right"), case("new", "wrong", "assert 1 == 2")]] * 3
    after = [[case("old", "right"), case("new", "right")]] * 3
    assert suites.shown(before, after) == (["new"], "")
    assert "pass without its change" in suites.shown(after, after)[1]
    assert "fail with the change too" in suites.shown(before, before)[1]
    assert "now and then" in suites.shown([before[0], after[0], after[0]], after)[1]
    lost = [[case("new", "lost", "ImportError: no such name")]] * 3
    assert "for a reason that no player meets: ImportError" in suites.shown(lost, after)[1]


def test_which_files_are_tests():
    names = ["engine/tests/test_a.py", "engine/tests/fakes.py", "app/src/a.test.tsx", "app/src/a.tsx"]
    assert suites.tests_in(names) == ["engine/tests/test_a.py", "app/src/a.test.tsx"]


# ---------- the measure ----------


def test_a_proof_that_ends_so_only_now_and_then_counts_on_neither_side():
    one, two = listed.read(GOOD, "one"), listed.read(GOOD, "two")
    a = {"one": {"how": "wrong"}, "two": {"how": "wrong"}}
    b = {"one": {"how": "right"}, "two": {"how": "now and then"}}
    assert bugs.count([one, two], a, "wrong", b) == ["one"]
    assert bugs.count([one, two], b, "wrong", a) == []


def test_the_sides_are_asked_again_only_where_they_differ(monkeypatch):
    asked = []

    def ask(side, proofs, times=3):
        asked.append((str(side), [p.name for p in proofs], times))
        how = {"a": "wrong", "b": "right"}
        return {p.name: [said(how[str(side)] if p.name == "one" else "right")] * times for p in proofs}

    monkeypatch.setattr(proving, "ask", ask)
    left, right = bugs._both("a", "b", [listed.read(GOOD, "one"), listed.read(GOOD, "two")])
    assert (left["one"]["how"], right["one"]["how"], left["two"]["how"]) == ("wrong", "right", "right")
    assert asked[2:] == [("a", ["one"], 2), ("b", ["one"], 2)]


# ---------- the list, and a whole round ----------


@pytest.fixture
def buggy(small):  # noqa: F811
    """The small repository with the loop `bugs` in it and two open bugs."""
    head = '+++\ngoal = "Mend"\nmay = ["slow.txt"]\nproof = true\nlisted = true\n+++\n'
    (small / "loops" / "bugs.md").write_text(head, encoding="utf-8")
    here = small / "loops" / "proofs" / "open"
    here.mkdir(parents=True)
    (here / "small-one.py").write_text(GOOD.replace("lost work", "no name"), encoding="utf-8")
    (here / "bad-one.py").write_text(GOOD, encoding="utf-8")
    places.commit(["loops"], "Bugs")
    return small


def test_a_round_gets_the_worst_bug_and_its_proof_stays_when_it_is_mended(buggy, monkeypatch):
    a_round = run.next_round(1, "bugs")
    assert (a_round["kind"], a_round["bug"]) == ("change", "bad-one")
    assert "loops/proofs/open/bad-one.py" in run.brief(a_round)
    monkeypatch.setattr(proving, "ask", lambda side, proofs, times=3: {
        p.name: [WRONG if side == places.BASE else RIGHT] * times for p in proofs})  # fmt: skip
    change(a_round, "slow.txt", "one\n")
    assert run._judge(a_round["name"])["yes"]
    run.keep(a_round["name"], "Mend it", "", 0)
    assert [p.name for p in listed.those("mended")] == ["bad-one"]
    assert [p.name for p in listed.those("open")] == ["small-one"]
    assert book.rows("bugs")[0]["bug"] == "bad-one"
    assert places.git("status", "--porcelain") == ""


def test_a_bug_that_rounds_have_dropped_waits_and_an_empty_list_gives_no_round(buggy):
    first = run.next_round(1, "bugs")
    run.drop(first["name"], "Tried", "It is hard", 0)
    assert run.next_round(1, "bugs")["bug"] == "bad-one"
    assert listed.next_one({"bad-one": 3}).name == "small-one"
    for proof in listed.those("open"):
        (buggy / "loops" / "proofs" / "open" / f"{proof.name}.py").unlink()
    assert "no bug" in run._rests(book.loop("bugs"), [], 0)


def test_without_a_proof_nothing_is_mended(buggy, monkeypatch):
    a_round = run.next_round(1, "bugs")
    monkeypatch.setattr(proving, "ask", lambda side, proofs, times=3: {p.name: [WRONG] * times for p in proofs})
    change(a_round, "slow.txt", "one\n")
    judged = run._judge(a_round["name"])
    assert not judged["yes"] and "still wrong" in judged["why"][0]
    log = places.HOME / "work" / a_round["name"] / "judge.log"
    assert verdict.proof(buggy, buggy, {}, log)[0] == ["There is no test and no proof.py that shows the fault."]
    places.write(log.parent / "proof.py", GOOD.replace("player.opens", "player._opens"))
    assert "proof.py" in verdict.proof(buggy, buggy, {}, log)[0][0]


# ---------- waiting for a turn ----------


def test_a_heavy_command_inside_of_another_waits_for_nobody(monkeypatch, tmp_path):
    monkeypatch.setattr(heavy.places, "STATE", tmp_path)
    monkeypatch.delenv(heavy.HELD, raising=False)
    for n in range(1, heavy.SLOTS):  # others hold all of them but one
        (tmp_path / f"heavy-{n}.lock").write_text("somebody", encoding="utf-8")
    asks = f"import os, sys; sys.exit(int(os.environ['{heavy.HELD}']))"
    with heavy.turn():
        assert len(list(tmp_path.glob("*.lock"))) == heavy.SLOTS
        assert heavy.run([sys.executable, "-c", asks]) == 1  # and it knows that one is held already
        with heavy.turn():
            pass
    assert len(list(tmp_path.glob("*.lock"))) == heavy.SLOTS - 1
    assert heavy.HELD not in os.environ

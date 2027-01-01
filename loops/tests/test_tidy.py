"""What `tidy` counts, and whether it sees that a test went which held something. The last tests run its measure in a
small repository of their own, with the real pytest."""

import random
import subprocess
import sys
from pathlib import Path

import pytest

from loops import places, verdict
from loops.measures import tidy, tidy_code, tidy_runs, tidy_spare
from loops.measures.tidy_code import python

# ---------- what is counted ----------


def test_words_do_not_count_what_nobody_runs():
    plain = python("a.py", "def f(a, b):\n    return a + b\n")
    told = python("a.py", '"""Why."""\n\n\ndef f(\n    a, b\n):\n    """Adds."""\n    # both\n    return a + b\n')
    assert plain.words == told.words
    assert len(python("a.py", "def f(a, b):\n    return a + b + 1\n").words) == len(plain.words) + 2


def test_a_copy_counts_once_and_the_first_of_it_does_not():
    lines = "".join(f"    x{n} = first(a, {n}) + second(b)\n" for n in range(8))
    one, other = python("a.py", f"def f(a, b):\n{lines}"), python("b.py", f"def g(a, b):\n{lines}    return a\n")
    assert tidy_code.twice([one]) == 0
    assert 45 <= tidy_code.twice([one, other]) <= len(one.words)


def test_a_name_that_only_tests_use_is_used_by_nobody():
    made = python("a.py", "def used():\n    pass\n\n\ndef lost():\n    pass\n\n\ndef told():\n    pass\n")
    user = python("b.py", "import a\n\na.used()\nTOOLS = ['told']\n")
    assert [name for _, _, name in tidy_code.unused([made], [made, user])] == ["lost"]


def test_what_is_too_much_in_one_function_counts():
    long = python("a.py", "def f():\n" + "    call(1)\n" * 100)
    assert tidy_code.big([long]) == 100 * 4 + 5 - tidy_code.BIG
    crowded = python("test_a.py", "def test_a():\n" + "    assert f()\n" * 15)
    assert crowded.crowds == 15 - tidy_code.CROWDED


# ---------- planted faults ----------

CODE = '''def worth(piece, last):
    """Pawns. If 3 < 4."""
    if piece == "queen" and last:
        return 9
    note(piece, 1)
    return "no such piece" if piece < 0 else piece * 3


def stop(process):
    if process.poll() is None:
        process.kill()
'''


def test_each_fault_changes_one_place_and_leaves_code_that_can_be_read():
    faults = python("a.py", CODE).faults
    assert {f.kind for f in faults} == {
        "a comparison turned round", "a number off by one", "a branch left out", "and for or", "an answer left out",
        "a step left out", "a text left out",
    }  # fmt: skip
    for fault in faults:
        before, after = CODE.split("\n"), fault.text(CODE).split("\n")
        assert [n for n, (x, y) in enumerate(zip(before, after, strict=True), 1) if x != y] == [fault.line]
        compile(fault.text(CODE), "a.py", "exec")


def test_each_way_of_saying_something_can_be_left_out():
    source = """import re\n\nON = re.compile(\n    r"(what now|and then|go on)"\n    r" (please|now)?")\n"""
    left = [f.text(source).split("\n")[f.line - 1].strip() for f in python("a.py", source).faults]
    assert left == ['r"(what now|go on)"', 'r"(what now|and then)"', 'r" (please)?")']


def test_a_pattern_can_be_made_to_say_yes_to_more():
    source = """import re\n\nON = re.compile(r"\\bshow me\\b(?! the answer)$")\n\n\n"""
    source += "def on(a):\n    return ON.fullmatch(a)\n"
    kind = "a pattern that lets more through"
    left = [f.text(source).split("\n")[f.line - 1].strip() for f in python("a.py", source).faults if f.kind == kind]
    assert left == [r'ON = re.compile(r"\bshow me(?! the answer)$")', r'ON = re.compile(r"\bshow me\b$")',
                    r'ON = re.compile(r"\bshow me\b(?! the answer)")', "return ON.match(a)"]  # fmt: skip


def test_no_fault_is_planted_where_programs_are_ended_or_in_what_only_tells():
    assert {f.inside for f in python("a.py", CODE).faults} == {"worth"}
    assert not [f for f in python("a.py", CODE).faults if f.line == 2]


def test_the_app_is_read_in_the_same_form():
    here = Path(__file__).parents[2]
    name = "app/src/features/board/geometry.ts"
    code = tidy_code.app(here, [name])[name]
    source = (here / name).read_text(encoding="utf-8")
    assert len(code.words) == len(code.lines) > 100 and code.made and code.functions and code.runs
    assert {"a number off by one", "an answer left out"} <= {f.kind for f in code.faults}
    assert all(f.text(source).count("\n") == source.count("\n") for f in code.faults)


def test_a_test_that_asks_for_less_is_another_one_and_one_with_fewer_cases_is_not():
    cases = "@mark(['a', 'b'])\ndef test_a(x):\n    assert f(x) == 2\n\n\ndef test_b():\n    pass\n"
    was = tidy_code.bodies(cases)
    assert tidy_code.bodies(cases.replace("'a', ", "")) == was
    less = tidy_code.bodies(cases.replace("== 2", "> 0"))
    assert less["test_a"] != was["test_a"] and less["test_b"] == was["test_b"] and less[""] == was[""]
    assert tidy_code.bodies("import re\n" + cases)[""] != was[""]


def test_a_fixture_is_another_one_when_what_it_uses_is():
    source = "import os\nimport shutil\n\n\n@pytest.fixture\ndef a():\n    return shutil.which('a')\n"
    was = tidy_code.fixtures(source)
    assert tidy_code.fixtures(source.replace("import os\n", "")) == was
    assert tidy_code.fixtures(source.replace("import shutil", "import other as shutil"))["a"] != was["a"]
    everybody = tidy_code.fixtures(source.replace("@pytest.fixture", "@pytest.fixture(autouse=True)"))
    assert set(everybody) == {""} and everybody[""] != was[""]


def test_a_table_without_any_case_for_a_no_is_noticed():
    rows = [
        f"('{word}', {yes}, {n}),"
        for n, (word, yes) in enumerate([("a", True), ("b", True), ("c", False), ("d", False)])
    ]
    table = "@pytest.mark.parametrize(('word', 'yes', 'n'), [\n{}\n])\ndef test_a(word, yes, n):\n    pass\n"
    was = tidy_code.outcomes(table.format("\n".join(rows)))
    assert was == {"test_a": [set(), {"True", "False"}, set()]}
    assert "False" not in tidy_code.outcomes(table.format("\n".join(rows[:2])))["test_a"][1]


def test_what_a_test_names_is_near_and_what_that_names_too():
    codes = {n: python(n, text) for n, text in {
        "src/first.py": "import last\n\n\ndef find(a):\n    return last.look(a)\n\n\ndef other(a):\n    return a\n",
        "src/last.py": "def look(a):\n    return deep(a)\n\n\ndef deep(a):\n    return a\n",
        "src/away.py": "def find(a):\n    return a\n",
    }.items()}  # fmt: skip
    test = python("test_a.py", "import first\n\n\ndef test_a():\n    assert first.find(1)\n")
    assert tidy_code.near([(test, test.words)], codes) == {"src/first.py": {4, 5}, "src/last.py": {1, 2}}


def test_a_test_about_a_few_lines_cares_more_for_them_than_one_that_runs_everything():
    code = python("a.py", "".join(f"def f{n}(a):\n    return a < {n}\n" for n in range(20)))
    every = sum(1 << line for line in range(1, 41))
    tests = {
        "small": tidy_runs.Test("passed", 0.1, {"a.py": 0b110}),
        "wide": tidy_runs.Test("passed", 0.1, {"a.py": every}),
    }
    has = tidy.shares(tests, ["small"], {"a.py": code})["a.py"]
    assert list(has) == [1, 2] and has[2] > 0.9
    assert {f.line for f in tidy.draw(random.Random(1), {"a.py": code}, {"a.py": has})} == {2}
    first = tidy.draw(random.Random(1), {"a.py": code}, {"a.py": has | {4: 0.01}})[:3]
    assert {f.line for f in first} == {2}


def test_the_fewest_tests_that_find_as_much():
    assert tidy_spare.fewest({1: {"a", "b"}, 2: {"b"}, 3: {"b", "c"}, 4: {"c", "a"}}) == ["b", "a"]
    assert tidy_spare.fewest({}) == []


# ---------- lines ----------


def test_a_line_is_found_again_where_it_is_now():
    assert tidy.same_lines("a\nb\nc\nd", "new\na\nc\nd") == {1: 2, 3: 3, 4: 4}
    assert tidy.bits_of(0b10110) == [1, 2, 4]


def test_only_tests_that_have_to_do_with_a_change_are_run_again(tmp_path):
    def test(*files):
        return tidy_runs.Test("passed", 1.0, dict.fromkeys(files, 2))

    files = {n: "1" for n in ("engine/src/a.py", "engine/src/b.py", "engine/tests/test_a.py", "engine/tests/test_b.py")}
    tests = {"tests/test_a.py::one": test("engine/src/a.py"), "tests/test_a.py::two": test("engine/src/b.py"),
             "tests/test_b.py::three": test("engine/src/b.py")}  # fmt: skip
    old = tidy_runs.Record("engine", files, tests)
    assert tidy_runs.again(old, tmp_path, files | {"engine/src/a.py": "2"}) == (set(), {"tests/test_a.py::one"})
    assert tidy_runs.again(old, tmp_path, files | {"engine/tests/test_b.py": "2"}) == (
        {"engine/tests/test_b.py"},
        set(),
    )
    everybody = tmp_path / "engine" / "tests" / "conftest.py"
    everybody.parent.mkdir(parents=True)
    everybody.write_text("import os\n\nos.environ['A'] = '1'\n", encoding="utf-8")
    assert tidy_runs.again(old, tmp_path, files | {"engine/tests/conftest.py": "2"}) == (None, set())


@pytest.mark.parametrize("name", ["app/jest.config.js", "app/jest.web.js", "app/jest.setup.js"])
def test_every_test_of_the_app_runs_again_when_jest_is_set_up_in_another_way(tmp_path, monkeypatch, name):
    test = "app/src/a.test.ts"
    (tmp_path / test).parent.mkdir(parents=True)
    (tmp_path / test).write_text("test('a', () => {});\n", encoding="utf-8")
    was, now = {test: "1", name: "1"}, {test: "1", name: "2"}
    monkeypatch.setattr(tidy_runs, "files", lambda folder, part: now)
    old = tidy_runs.Record("app", was, {f"{test}::a": tidy_runs.Test("passed", 1.0, {})})
    assert tidy_runs.again(old, tmp_path, now) == (None, set())


def test_asking_for_the_fast_cores_is_in_no_test_of_the_engine(tmp_path, monkeypatch):
    monkeypatch.setattr(places, "STATE", tmp_path / "state")
    test = "tests/test_classify.py::test_contexts_say_when_it_happened"
    lines = tidy_runs.only(places.BASE, "engine", {test}, tmp_path, "one")[test].lines
    assert "engine/src/chess_coach/classify.py" in lines
    assert "engine/src/chess_coach/fullspeed.py" not in lines


def test_lots_take_about_as_long_as_each_other():
    lots = tidy_runs.shares({"a": 10, "b": 6, "c": 5, "d": 1}, 2)
    assert sorted(map(sorted, lots)) == [["a", "d"], ["b", "c"]]


def test_what_each_lot_loads_is_put_together(tmp_path, monkeypatch):
    loads = [{"a.py": 0b10}, {"a.py": 0b100, "b.py": 0b10}]
    monkeypatch.setattr(tidy_runs, "together", lambda jobs, longest: [0] * len(jobs))
    monkeypatch.setattr(tidy_runs, "_told", lambda *a: {"::": tidy_runs.Test(tidy_runs.LOADED, 0.0, loads.pop(0))})
    lots = [["engine/tests/test_a.py"], ["engine/tests/test_b.py"]]
    got = tidy_runs._take(tmp_path, "engine", lots, {f for lot in lots for f in lot}, set(), tmp_path, "record")
    assert got["::"].lines == {"a.py": 0b110, "b.py": 0b10}


# ---------- the numbers ----------

PART = {"tests": (50, 40), "gone": 0, "unasked": 0, "lost": 0, "bare": (1, 1), "found": (30, 30), "share": ([], []),
        "seconds": ([9.0, 9.5, 9.1], [9.2, 9.4, 9.0]), "restless": (0, 0)}  # fmt: skip


def said(**changed) -> dict:
    numbers = tidy.joined({"engine": PART | changed})
    return {name: n["said"] for name, n in ((k, verdict.compare(v)) for k, v in numbers.items()) if n["said"] != "same"}


def test_fewer_tests_are_better_as_long_as_nothing_is_lost():
    assert said() == {"tests": "better"}
    assert said(found=(30, 29))["planted faults that are found"] == "worse"
    assert said(lost=1)["lines that no test runs any more"] == "worse"
    assert said(others=2)["answers that are others"] == "worse"
    assert said(tests=(50, 55)) == {} and said(tests=(50, 60)) == {"tests": "worse"}


def test_faults_in_new_code_are_missed_by_luck_now_and_then_and_that_is_no_no():
    half, less, none = [100.0, 0.0] * 6, [100.0, 0.0] * 5 + [0.0, 0.0], [0.0] * 12
    assert "faults found in the changed code" not in said(share=(half, less))
    assert said(share=(half, none))["faults found in the changed code"] == "worse"


def test_an_answer_that_wobbles_is_held_beside_the_other_without_its_numbers():
    assert tidy.is_other("51%", "51%", "51%", "51%") is False
    assert tidy.is_other("51%", "52%", "51%", "51%") is False  # it was luck
    assert tidy.is_other("51%", "52%", "51%", "52%") is True
    assert tidy.is_other("stays at 51%", "stays at 53%", "stays at 52%", "stays at 53%") is False
    assert tidy.is_other("stays at 51%", "is 51%", "stays at 52%", "is 52%") is True
    assert tidy.is_other("Nf3", "Nf3 or d4", "Nc3", "Nf3 or d4") is None


# ---------- the app's own Jest ----------


def test_the_app_is_asked_for_a_fault_from_the_closest_file_on_and_only_to_the_first_that_fails(tmp_path, monkeypatch):
    """Jest by itself begins with the largest file, and runs the others after a failure as well."""
    monkeypatch.setattr(places, "STATE", tmp_path / "state")
    files = sorted((places.BASE / "app" / "src").rglob("*.test.ts"), key=lambda f: f.stat().st_size)
    small, large = (f.relative_to(places.BASE).as_posix() for f in (files[0], files[-1]))
    fault = tidy_code.Fault(small, 1, "a test that fails", 0, 0, "test('no', () => expect(1).toBe(2));\n")
    assert tidy_runs._ask(places.BASE, "app", [fault], [[small, large]], tmp_path, "one", 120) == [
        tidy_runs.Find(True, small, (small,))
    ]


# ---------- the measure, in a small repository ----------

SOURCE = """def worth(piece):
    if piece == "queen":
        return 9
    if piece == "rook":
        return 5
    return 1


def nobody(piece):
    return piece * 2
"""
TESTS = """import pieces
import pytest


@pytest.fixture(scope="module")
def queen():
    return pieces.worth("queen")


def test_a_queen(queen):
    assert queen == 9


def test_a_queen_again(queen):
    assert queen > 8


def test_a_rook():
    assert pieces.worth("rook") == 5


def test_a_pawn():
    sum(range(5_000_000))  # something to time
    assert pieces.worth("pawn") == 1
"""


@pytest.fixture
def two(tmp_path, monkeypatch):
    """The same small engine twice, with what is kept and the heavy slots in a folder of the test."""
    for name, value in {"HOME": tmp_path / "home", "STATE": tmp_path / "home" / "state"}.items():
        monkeypatch.setattr(places, name, value)
    monkeypatch.setattr(places, "python", lambda folder: sys.executable)
    monkeypatch.setattr(places.git, "__kwdefaults__", {"at": tmp_path, "fails": False})
    for module in (tidy, tidy_runs):
        monkeypatch.setattr(module, "KEPT", tmp_path / "home" / "tidy")
    monkeypatch.setattr(tidy, "FAULTS", 6)
    monkeypatch.setattr(tidy, "TURNS", 1)
    monkeypatch.setattr(tidy, "answers", lambda *a: 0)
    for side in "ab":
        for name, text in {"src/pieces.py": SOURCE, "tests/test_pieces.py": TESTS}.items():
            file = tmp_path / side / "engine" / name
            file.parent.mkdir(parents=True)
            file.write_text(text, encoding="utf-8")
        subprocess.run(["git", "init", "-q"], cwd=tmp_path / side, check=True)
    return tmp_path / "a", tmp_path / "b", tmp_path / "work"


def without(folder: Path, name: str) -> None:
    file = folder / "engine" / "tests" / "test_pieces.py"
    tests = file.read_text(encoding="utf-8").split("\n\n\n")
    file.write_text("\n\n\n".join(t for t in tests if f"def {name}(" not in t), encoding="utf-8")


def test_after_a_change_to_a_fixture_those_run_again_that_use_it(two):
    a, b, work = two
    fixture = "import pytest\n\n\n@pytest.fixture\ndef king():\n    return 0\n"
    for side, text in ((a, fixture), (b, fixture.replace("0", "1"))):
        (side / "engine" / "tests" / "conftest.py").write_text(text, encoding="utf-8")
        tests = "def test_a_king(king):\n    assert king < 2\n\n\ndef test_no_king():\n    pass\n"
        (side / "engine" / "tests" / "test_king.py").write_text(tests, encoding="utf-8")
    old = tidy_runs.record(a, "engine", work)
    now = tidy_runs.files(b, "engine")
    assert tidy_runs.again(old, b, now) == (set(), {"tests/test_king.py::test_a_king"})


def test_a_test_that_says_what_another_one_says_may_go(two):
    a, b, work = two
    without(b, "test_a_queen_again")
    numbers = tidy.run(a, b, work)
    assert (numbers["tests"]["a"], numbers["tests"]["b"]) == ([4], [3])
    assert numbers["lines that no test runs any more"]["b"] == [0]
    found = numbers["planted faults that are found"]
    assert found["a"] == found["b"] and found["a"][0] > 0
    assert min(numbers["seconds that all tests use of the processor"]["a"]) > 0
    ran = {name.split("::")[1]: tidy.bits_of(t.lines["engine/src/pieces.py"])
           for name, t in tidy_runs.record(a, "engine", work).real().items()}  # fmt: skip
    assert ran == {"test_a_rook": [2, 4, 5], "test_a_pawn": [2, 4, 6], "test_a_queen": [2, 3],
                   "test_a_queen_again": [2, 3]}  # fmt: skip


def test_a_test_that_alone_holds_something_may_not_go(two):
    a, b, work = two
    without(b, "test_a_rook")
    numbers = tidy.run(a, b, work)
    assert numbers["lines that no test runs any more"]["b"] == [1]
    assert numbers["planted faults that are found"]["a"] > numbers["planted faults that are found"]["b"]
    assert "engine/src/pieces.py:5" in (work / "tidy" / "told.md").read_text(encoding="utf-8")


SHAKY = """import os
import pieces


def test_shaky():
    pieces.worth("rook")
    with open(os.environ["TIDY"]) as told:
        assert '"fault"' not in told.read()
"""


def test_one_that_fails_without_a_fault_as_well_does_not_find_it(two):
    a, b, work = two
    for side in (a, b):
        (side / "engine" / "tests" / "test_shaky.py").write_text(SHAKY, encoding="utf-8")
    without(b, "test_a_rook")
    numbers = tidy.run(a, b, work)
    assert numbers["lines that no test runs any more"]["b"] == [0]
    assert numbers["planted faults that are found"]["a"] > numbers["planted faults that are found"]["b"]
    assert "- tests/test_shaky.py::test_shaky" in (work / "tidy" / "told.md").read_text(encoding="utf-8")

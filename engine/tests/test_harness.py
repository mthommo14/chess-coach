"""The harness: every word and number of a step in its file, read by the code, and a fault that names file and line."""

import ast
import re
import shutil
from collections.abc import Iterator
from pathlib import Path

import pytest

from chess_coach import harness
from chess_coach.coach import proof

ENGINE = Path(__file__).parents[1]
STEPS = ["find", "choose", "streams", "answer", "check", "trace", "mark"]
PARTS = ("Gets", "Does", "Hands on", "You see that it worked", "When it cannot work")
READS = ("setting", "number", "share", "count", "words")
TRIED_OUT = {"evals.ladder"}  # compares wordings side by side, before the best of them goes into a file


def text_of(name: str) -> str:
    return (harness.ROOT.parent / harness.step(name).file).read_text(encoding="utf-8")


# ---------- the files ----------


def test_every_step_is_there_in_order_and_says_the_same_five_things():
    assert list(harness.read(harness.ROOT)) == STEPS
    for name in STEPS:
        text = text_of(name)
        assert [p for p in PARTS if text.count(f"\n**{p}") != 1] == [], name


def test_the_map_shows_every_file_and_stays_small():
    text = (harness.ROOT / "MAP.md").read_text(encoding="utf-8")
    assert re.findall(r"\]\((.+?)\)", text) == [p.name for p in sorted(harness.ROOT.glob("[0-9]-*.md"))]
    assert len(text.splitlines()) < 60
    named = set(re.findall(r"`((?:\.\./|coach/|shelf/|evals/)?[\w/]+(?:\.py|/))`", text)) - {"shelf/"}
    places = (harness.ROOT, harness.ROOT.parent, ENGINE)
    assert [n for n in named if not any((place / n).exists() for place in places)] == []


def test_no_file_has_an_em_dash():
    assert [p.name for p in harness.ROOT.glob("*.md") if "\u2014" in p.read_text(encoding="utf-8")] == []


# ---------- a file with a fault ----------

GOOD = """---
enough: 0.5   # how sure
most: 2
model: some/model-1.16
---
# 1. A step

## Words: asks

When it is asked.

```
Is it {{this}}?

Yes or no.
```

## Something else

```
not sent
```
"""


def made(tmp_path: Path, text: str) -> harness.Step:
    (tmp_path / "1-try.md").write_text(text, encoding="utf-8", newline="\n")
    return harness.read(tmp_path)["try"]


def test_a_step_gives_its_numbers_and_its_words_as_they_stand(tmp_path):
    step = made(tmp_path, GOOD)
    assert (step.share("enough"), step.count("most"), step.setting("model")) == (0.5, 2, "some/model-1.16")
    asks = step.words("asks", "this")
    assert asks == "Is it {{this}}?\n\nYes or no."
    assert harness.fill(asks, this="a {{blank}} \\1") == "Is it a {{blank}} \\1?\n\nYes or no."
    assert list(step.wording) == ["asks"]


def test_it_does_not_matter_which_editor_saved_it(tmp_path):
    (tmp_path / "1-try.md").write_bytes(b"\xef\xbb\xbf" + GOOD.replace("\n", "\r\n").encode())
    assert harness.read(tmp_path)["try"] == made(tmp_path, GOOD)


@pytest.mark.parametrize(
    "old, new, said",
    [
        ("---\nenough", "enough", "1-try.md, line 1: it must begin with a line `---`"),
        ("most: 2", "most 2", "line 3: expected `name: value`, and it is `most 2`"),
        ("most: 2", "enough: 2", "line 3: `enough` is there already, on line 2"),
        ("most: 2\n", "", "line 4: `most: ...` is missing above this line"),
        ("most: 2", "most: 2.5", "line 3: `most` must be a whole number, and it is 2.5"),
        ("0.5 ", "0,5 ", "line 2: `enough` must be a number such as 2 or 0.5, and it is `0,5`"),
        ("0.5 ", "5 ", "line 2: `enough` must be from 0 to 1, and it is 5"),
        ("most: 2", "most: -2", "line 3: `most` must be 0 or more, and it is -2"),
        ("## Words: asks", "## Words: ask", "line 22: the part `## Words: asks` is missing"),
        ("{{this}}", "{{that}}", "line 8: the blanks in `asks` must be {{this}}, and they are {{that}}"),
        ("{{this}}", "it", "line 8: the blanks in `asks` must be {{this}}, and they are none"),
        ("Is it {{this}}?\n\nYes or no.\n", "", "line 12: there is nothing between the fences of `asks`"),
        ("not sent\n```", "not sent", "line 20: this fence is never closed"),
        ("```\nIs it {{this}}?\n\nYes or no.\n```\n", "", "line 8: `asks` has no words between two lines ```"),
        ("## Something else", "## Words: asks", "line 18: `## Words: asks` is there already, on line 8"),
    ],
)
def test_a_fault_is_told_with_the_file_and_the_line(tmp_path, old, new, said):
    assert GOOD.count(old) >= 1
    with pytest.raises(harness.BrokenError) as told:
        step = made(tmp_path, GOOD.replace(old, new, 1))
        step.share("enough"), step.count("most"), step.words("asks", "this")
    assert said in str(told.value) and str(told.value).startswith(f"{tmp_path.name}/1-try.md, line ")


def test_a_file_that_is_not_utf8_is_told_too(tmp_path):
    (tmp_path / "1-try.md").write_bytes(GOOD.replace("When", "\u201cWhen").encode("cp1252"))
    with pytest.raises(harness.BrokenError, match=r"1-try\.md, line 10: it is not saved as UTF-8"):
        harness.read(tmp_path)


# ---------- the mark of the version ----------


@pytest.fixture
def copied(tmp_path, monkeypatch):
    """The harness and the playbook in a folder of this test's own, as after a start of the app."""
    for name in ("ROOT", "PLAYBOOK"):
        shutil.copytree(getattr(harness, name), tmp_path / name)
        monkeypatch.setattr(harness, name, tmp_path / name)
    harness._own.cache_clear()
    yield tmp_path
    harness._own.cache_clear()


def test_the_mark_changes_with_a_word_of_a_step_after_a_restart_and_of_the_playbook_at_once(copied):
    before = harness.version()
    assert re.fullmatch(r"[0-9a-f]{8}", before) and harness.version() == before

    step = copied / "ROOT" / "5-check.md"
    step.write_text(step.read_text(encoding="utf-8").replace("most words: 60", "most words: 61"), encoding="utf-8")
    assert harness.version() == before  # what runs is still what was read at the start
    harness._own.cache_clear()
    after = harness.version()
    assert after != before

    voice = copied / "PLAYBOOK" / "rules" / "voice.md"
    voice.write_text(voice.read_text(encoding="utf-8") + "- One more rule.\n", encoding="utf-8")
    assert harness.version() not in (before, after)


def test_the_mark_is_the_same_on_windows_and_linux(copied):
    before = harness.version()
    for path in copied.rglob("*.md"):
        path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))
    harness._own.cache_clear()
    assert harness.version() == before


# ---------- one home for every word and number ----------


def sources() -> dict[str, ast.Module]:
    """Every module of the engine and of the evals by the name the files use: `coach.jev`, `evals.judge`."""
    package = ENGINE / "src" / "chess_coach"
    found = {p: p.relative_to(package) for p in package.rglob("*.py")}
    found |= {p: p.relative_to(ENGINE) for p in (ENGINE / "evals").rglob("*.py")}
    return {
        ".".join(name.with_suffix("").parts): ast.parse(path.read_text(encoding="utf-8"))
        for path, name in found.items()
    }


def assigned(tree: ast.Module) -> dict[str, ast.expr]:
    """What stands at the top of a module, by name."""
    out = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
            out[node.targets[0].id] = node.value
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.value:
            out[node.target.id] = node.value
    return out


def step_of(node: ast.expr, named: dict[str, ast.expr]) -> str | None:
    """The step that an expression is: `harness.step("choose")`, or a name for it."""
    if isinstance(node, ast.Name):
        return step_of(named[node.id], {}) if node.id in named else None
    if isinstance(node, ast.Call) and ast.unparse(node.func) == "harness.step":
        return ast.literal_eval(node.args[0])
    return None


def read_from_steps(tree: ast.Module) -> Iterator[tuple[str, str, bool]]:
    """Every number and wording a module takes: the step, its name, and whether that is when the module is loaded."""
    named = assigned(tree)
    later = {n for f in ast.walk(tree) if isinstance(f, ast.FunctionDef | ast.AsyncFunctionDef | ast.Lambda)
             for n in ast.walk(f)}  # fmt: skip
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr in READS
            and (step := step_of(node.func.value, named))
        ):  # fmt: skip
            yield step, ast.literal_eval(node.args[0]), node not in later


def test_everything_in_a_file_is_read_and_when_the_app_starts():
    """A number that nobody reads is worse than none: it is changed, and nothing happens."""
    read: dict[str, set[str]] = {name: set() for name in STEPS}
    for module, tree in sources().items():
        for step, name, at_start in read_from_steps(tree):
            assert at_start, f"{module} reads `{name}` in the middle of its work. Read it at the top of the module"
            read[step].add(name)
    for name in STEPS:
        step = harness.step(name)
        assert {*step.head, *step.wording} == read[name], step.file


def still_in_the_code() -> set[str]:
    """What the files say has not moved yet: `coach.jev.MODEL` and so on."""
    out = []
    for name in STEPS:
        listed = text_of(name).partition("\n## Still in the code\n")[2]
        out += re.findall(r"^- `([\w.]+)`: ", listed, re.M)
    assert len(out) == len(set(out))
    return set(out)


def test_what_is_still_in_the_code_is_there_and_has_not_moved():
    modules = sources()
    for place in still_in_the_code():
        module, _, name = place.rpartition(".")
        assert module in modules, place
        value = assigned(modules[module]).get(name)
        functions = {n.name for n in modules[module].body if isinstance(n, ast.FunctionDef)}
        assert value or name in functions, f"{place} is gone. Take it off the list"
        moved = isinstance(value, ast.Call) and isinstance(value.func, ast.Attribute) and value.func.attr in READS
        assert not moved, f"{place} is read from the harness now. Take it off the list"


def own_words_for_jev(tree: ast.Module) -> set[str]:
    """The wording and the thresholds that a module which asks Jev has of its own, by name or as they stand."""
    calls = [n for n in ast.walk(tree) if isinstance(n, ast.Call)]
    asks = [n for n in calls if ast.unparse(n.func) in ("jev.question", "jev.decide")]
    if not asks:
        return set()
    top, out = assigned(tree), set()

    def written(node: ast.expr) -> bool:
        return isinstance(node, ast.JoinedStr | ast.BinOp) or (
            isinstance(node, ast.Constant) and isinstance(node.value, str)
        )

    def threshold(node: ast.expr) -> bool:
        return isinstance(node, ast.Constant) and isinstance(node.value, float) and 0.01 <= node.value < 1

    out |= {name for name, value in top.items() if threshold(value) or (written(value) and "?" in ast.unparse(value))}
    for call in asks:
        if ast.unparse(call.func) == "jev.question":
            for given in [*call.args, *(k.value for k in call.keywords if k.arg in ("asks", "yes", "no"))]:
                name = given.id if isinstance(given, ast.Name) else ""
                if written(top.get(name, given)):
                    out.add(name or ast.unparse(given))
    for node in ast.walk(tree):
        if isinstance(node, ast.Compare):
            out |= {ast.unparse(node) for part in [node.left, *node.comparators] if threshold(part)}
    return out


def test_no_wording_for_jev_and_no_threshold_stands_anywhere_else():
    listed = still_in_the_code()
    for module, tree in sources().items():
        for own in own_words_for_jev(tree) if module not in TRIED_OUT else ():
            assert f"{module}.{own}" in listed, f"{module} has `{own}` of its own. It belongs in a file of the harness"


OF_ITS_OWN = """
SURE = 0.5
ASKS = "Does it answer?"
YES = "It does"
READ = CHOOSE.words("a part of it")
WAIT = 2.5
def choose(p):
    jev.question(ASKS, yes=YES, passage=p)
    jev.question("Is it " + p, no="It does not")
    jev.question(READ)
    return [x for x in p if x > 0.7 and x > SURE and x > 0]
"""


def test_that_test_finds_them():
    assert own_words_for_jev(ast.parse(OF_ITS_OWN)) == {
        "SURE",
        "ASKS",
        "YES",
        "'Is it ' + p",
        "'It does not'",
        "x > 0.7",
    }
    assert own_words_for_jev(ast.parse('SURE = 0.5\nASKS = "Does it answer?"')) == set()  # it does not ask Jev


# ---------- the first ones that moved ----------


def test_what_the_model_is_told_after_a_bad_answer_is_what_it_was_before_the_words_moved():
    assert proof.MOST_WORDS == 60
    assert proof.note([("Nf3", "No tool said Nf3.")], 90, 60) == (
        "[From the app, not the player. Your answer was not shown yet. Write it again with these put right, and add "
        "nothing about the change:\n- No tool said Nf3.\n- It is 90 words long. Say it in 30 words or fewer: one or "
        "two sentences.]"
    )

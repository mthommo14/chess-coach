"""The harness: every word and number of a step in its file, read by the code, and a fault that names file and line."""

import asyncio
import importlib
import json
import os
import re
import shutil
import subprocess
import sys
from collections.abc import Awaitable, Callable
from pathlib import Path

import httpx
import pytest

from chess_coach import harness
from chess_coach.coach import known, proof, reread, streams

ENGINE = Path(__file__).parents[1]
STEPS = ["find", "choose", "streams", "answer", "check", "trace", "mark"]


# ---------- the files ----------


def test_every_step_is_there_in_order_and_says_the_same_five_things():
    assert list(harness.read(harness.ROOT)) == STEPS  # a step that leaves one of `harness.SAYS` out cannot be read


def test_the_map_shows_every_file_and_stays_small():
    text = (harness.ROOT / "MAP.md").read_text(encoding="utf-8")
    assert re.findall(r"\]\((.+?)\)", text) == [p.name for p in sorted(harness.ROOT.glob("[0-9]-*.md"))]
    assert len(text.splitlines()) < 60
    named = set(re.findall(r"`((?:\.\./|coach/|shelf/|evals/)?[\w/]+(?:\.py|/))`", text)) - {"shelf/"}
    places = (harness.ROOT, harness.ROOT.parent, ENGINE)
    assert [n for n in named if not any((place / n).exists() for place in places)] == []


def test_nothing_that_the_code_takes_from_a_step_has_an_em_dash():
    for name, step in harness.read(harness.ROOT).items():
        taken = [*step.head, *step.wording, *(text for _, text in [*step.head.values(), *step.wording.values()])]
        assert [text for text in taken if "\u2014" in text] == [], name


# ---------- a file with a fault ----------

GOOD = """---
enough: 0.5   # how sure
most: 2
model: some/model-1.16
---
# 1. A step

**Gets:** a question.

**Does:** asks it.

**Hands on:** a yes or a no.

**You see that it worked** when it is asked.

**When it cannot work:** nobody is asked.

## Words: asks

When it is asked.

```
Is it {{this}}?

Yes or no.
```

## Something else

```
**Gets:** not sent
```

## Still in the code

- `some.module.NUMBER`: what a thing counts for
- `another.WORDING`: what somebody is told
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
    assert step.still == {"some.module.NUMBER": 36, "another.WORDING": 37}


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
        ("## Words: asks", "## Words: ask", "line 37: the part `## Words: asks` is missing"),
        ("{{this}}", "{{that}}", "line 18: the blanks in `asks` must be {{this}}, and they are {{that}}"),
        ("{{this}}", "it", "line 18: the blanks in `asks` must be {{this}}, and they are none"),
        ("Is it {{this}}?\n\nYes or no.\n", "", "line 22: there is nothing between the fences of `asks`"),
        ("not sent\n```", "not sent", "line 30: this fence is never closed"),
        ("```\nIs it {{this}}?\n\nYes or no.\n```\n", "", "line 18: `asks` has no words between two lines ```"),
        ("## Something else", "## Words: asks", "line 28: `## Words: asks` is there already, on line 18"),
        ("**Does:**", "**Gets:**", "line 10: `**Gets` is there already, on line 8"),
        (
            "- `some.module.NUMBER`",
            "- some.module.NUMBER",
            "line 36: under `## Still in the code` a line must read like - `coach.jev.MODEL`: what it is, and it is "
            "`- some.module.NUMBER: what a thing counts for`",
        ),
        ("`another.WORDING`", "`WORDING`", "line 37: under `## Still in the code` a line must read like"),
        ("another.WORDING", "some.module.NUMBER", "line 37: `some.module.NUMBER` is there already, on line 36"),
    ],
)
def test_a_fault_is_told_with_the_file_and_the_line(tmp_path, old, new, said):
    assert GOOD.count(old) >= 1
    with pytest.raises(harness.BrokenError) as told:
        step = made(tmp_path, GOOD.replace(old, new, 1))
        step.share("enough"), step.count("most"), step.words("asks", "this")
    assert said in str(told.value) and str(told.value).startswith(f"{tmp_path.name}/1-try.md, line ")


@pytest.mark.parametrize("part", harness.SAYS)
def test_a_step_that_leaves_out_one_of_the_five_things_is_told_too(tmp_path, part):
    with pytest.raises(harness.BrokenError) as told:
        made(tmp_path, GOOD.replace(f"\n**{part}", f"\n{part}", 1))
    assert str(told.value) == (
        f"{tmp_path.name}/1-try.md, line 37: no line begins with `**{part}`, and every step says that of itself"
    )


def test_a_file_that_is_not_utf8_is_told_too(tmp_path):
    (tmp_path / "1-try.md").write_bytes(GOOD.replace("When it is asked", "\u201cWhen it is asked").encode("cp1252"))
    with pytest.raises(harness.BrokenError, match=r"1-try\.md, line 20: it is not saved as UTF-8"):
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


EVERY_MODULE = """
import importlib, json, pkgutil, sys
import chess_coach, evals
from chess_coach import harness

with harness.watching() as read:
    for package in (chess_coach, evals):
        for found in pkgutil.walk_packages(package.__path__, f"{package.__name__}."):
            importlib.import_module(found.name)
got = [one for every_time in read.values() for one in every_time]
moved = []
for place in sys.argv[1:]:
    module, _, name = place.rpartition(".")
    has = getattr(sys.modules.get(module), name, None)
    if isinstance(has, str | float) and any(has is one for one in got):
        moved.append(place)
print(json.dumps({"read": sorted(read), "moved": moved}))
"""


def starting(*code: str, **env: str) -> subprocess.CompletedProcess:
    """Python as it starts for the app, in a process of its own, so that every module is loaded anew."""
    return subprocess.run(
        [sys.executable, "-c", *code], cwd=ENGINE, env=os.environ | env, capture_output=True, encoding="utf-8"
    )


def still_in_the_code() -> dict[str, tuple[str, str]]:
    """What the files say has not moved yet, as they name it, with its module and its name there. `coach.jev.MODEL` is
    `MODEL` in `chess_coach.coach.jev`, and only the evals are named from the top."""
    listed = [place for step in harness.read(harness.ROOT).values() for place in step.still]
    assert len(listed) == len(set(listed)), "Two steps list the same thing"
    out = {}
    for place in listed:
        module, _, name = place.rpartition(".")
        out[place] = (module if module.split(".")[0] == "evals" else f"chess_coach.{module}", name)
    return out


@pytest.fixture(scope="module")
def started() -> dict:
    """A start of the app: what every module read from the files while it was loaded (`read`), and which of the things
    that are still in the code got what they hold from a file (`moved`)."""
    done = starting(EVERY_MODULE, *(f"{module}.{name}" for module, name in still_in_the_code().values()))
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.splitlines()[-1])


@pytest.fixture
def another(tmp_path) -> Path:
    """A harness of this test's own to change, for CHESS_COACH_HARNESS."""
    folder = tmp_path / "harness"
    shutil.copytree(harness.ROOT, folder, ignore=shutil.ignore_patterns("*.py", "__pycache__"))
    return folder


def test_everything_in_a_file_is_read_when_the_app_starts_and_nothing_else_is(started):
    """A number that nobody reads is worse than none: it is changed, and nothing happens."""
    read = {tuple(one) for one in started["read"]}
    there = {(step.file, name) for step in harness.read(harness.ROOT).values() for name in [*step.head, *step.wording]}
    assert there - read == set(), "Nobody reads these while the modules are loaded. Read them at the top of a module"
    assert read - there == set()


def test_a_module_that_reads_what_its_file_lacks_does_not_load(another):
    path = another / "6-trace.md"
    path.write_text(path.read_text(encoding="utf-8").replace("longest result:", "longest:"), encoding="utf-8")
    done = starting("import chess_coach.coach.trace", CHESS_COACH_HARNESS=str(another))
    assert done.returncode != 0
    assert "harness/6-trace.md, line 3: `longest result: ...` is missing above this line" in done.stderr


def test_what_a_file_says_is_still_in_the_code_is_there_and_does_not_come_from_a_file(started):
    """Whether it comes from a file can be told of a text and of a number with a point: what a module has from there is
    the very one that the file gave. Of a whole number it cannot, because 3 is the same 3 wherever it comes from."""
    for place, (module, name) in still_in_the_code().items():
        assert hasattr(importlib.import_module(module), name), f"{place} is gone. Take it off the list"
    assert started["moved"] == [], "A file gives these what they hold now. Take them off the list"


# ---------- what Jev is asked, and what it decides by ----------

PROMISED = "Keep your king safe. I've emailed you the puzzles."


@pytest.fixture
def on(data_dir, monkeypatch):
    monkeypatch.setenv("CHESS_COACH_JEV", "1")
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")


def with_jev(
    asking: Callable[[httpx.AsyncClient], Awaitable], likely: float = 1.0, **more: float
) -> tuple[object, list[dict]]:
    """What `asking` comes to against a stand-in for Jev at the last step before the network, and what Jev was sent.
    It finds a yes to every question `likely`, and to one that `more` names as likely as that says."""
    sent = []

    def answer(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        return httpx.Response(200, json={"answers": {i: {"noul": more.get(i, likely)} for i in sent[-1]["questions"]}})

    async def ask():
        async with httpx.AsyncClient(transport=httpx.MockTransport(answer)) as http:
            return await asking(http)

    return asyncio.run(ask()), sent


async def passages(http: httpx.AsyncClient) -> list[str]:
    """What the coach is given to read for a question."""
    found = await streams.gather(streams.Asked("what is a fork"), http=http)
    return [p.id for p in found.passages]


async def checked_answer(http: httpx.AsyncClient) -> list[str] | None:
    """The question whose checked answer the player gets as it stands. None when Jev is not sure which it is."""
    found = await known.sure_of("is it bad manners to resign early", http=http)
    return found and [k.question for k in found]


async def broken_promises(http: httpx.AsyncClient) -> list[str]:
    """The sentences that are left out of an answer."""
    return [said for said, _, _ in await reread.promises(PROMISED, http=http)]


@pytest.mark.parametrize(
    "asking, parts",
    [
        (passages, {"does the passage answer"}),
        (checked_answer, {"is it English", "does the checked answer fit", "is it the known question"}),
        (broken_promises, {"a promise it cannot keep"}),
    ],
)
def test_jev_is_asked_in_the_words_of_a_file_and_in_no_others(on, asking, parts):
    """Of everybody who asks Jev for the coach: `streams`, `known` and `reread`. What a question asks, and what counts
    as a yes and as a no, is a part of a step's file, or it stands under "Still in the code". The ladder of the evals
    asks Jev in words of its own, which it tries side by side before the best of them goes into a file."""
    home = {text: name for step in harness.read(harness.ROOT).values() for name, (_, text) in step.wording.items()}
    for place, (module, name) in still_in_the_code().items():
        if isinstance(has := getattr(importlib.import_module(module), name, None), str):
            home[has] = place
    fixed = set()
    for question in (one for body in with_jev(asking)[1] for one in body["questions"].values()):
        asks = question["instructions"]
        fixed |= {asks["question"] if isinstance(asks, dict) else asks, *question.get("criteria", {}).values()}
    assert {home.get(words, words) for words in fixed if words} == parts


# A number of a step, two values for it, who decides by it, and what Jev says that lies between the two.
FOLLOWS = {
    "sure of a passage": ("choose", (0.4, 0.8), passages, {"likely": 0.6}),
    "passages let in": ("choose", (1, 3), passages, {}),
    "sure of the checked answer": ("choose", (0.7, 0.95), checked_answer, {"likely": 0.8, "english": 1.0}),
    "no checked answer": ("choose", (0.1, 0.5), checked_answer, {"likely": 0.3, "english": 1.0}),
    "a plain yes": ("choose", (0.3, 0.7), checked_answer, {"english": 0.5}),
    "broken promise": ("check", (0.6, 0.9), broken_promises, {"likely": 0.75}),
}
DECIDES = """
import importlib, json, os, sys
for number, folder in json.loads(sys.argv[1]):
    for name in [name for name in sys.modules if name.split(".")[0] in ("chess_coach", "evals", "tests")]:
        del sys.modules[name]
    os.environ["CHESS_COACH_HARNESS"] = folder
    print(json.dumps(importlib.import_module("tests.test_harness").decided(number)))
"""


def decided(number: str) -> object:
    """What is decided by one of FOLLOWS. A Python of its own runs this, started with another harness (DECIDES)."""
    _, _, asking, says = FOLLOWS[number]
    return with_jev(asking, **says)[0]


def test_what_is_decided_follows_the_numbers_in_the_files(on, another, tmp_path):
    """A number that also stands in a module does not: the file is changed, and the same thing is decided. One Python
    asks for all of them, because to start it takes the longest, and loads every module of ours anew for each."""
    asked = []
    for number, (step, values, _, _) in FOLLOWS.items():
        for value in values:
            folder = tmp_path / f"{len(asked)}"
            shutil.copytree(another, folder)
            path = folder / Path(harness.step(step).file).name
            text = path.read_text(encoding="utf-8")
            text, changed = re.subn(rf"^{number}: +\S+", f"{number}: {value}", text, flags=re.M)
            assert changed == 1
            path.write_text(text, encoding="utf-8")
            asked.append((number, str(folder)))
    done = starting(DECIDES, json.dumps(asked))
    assert done.returncode == 0, done.stderr[-2000:]
    decisions = [json.loads(line) for line in done.stdout.splitlines()]
    assert len(decisions) == len(asked)
    pairs = zip(FOLLOWS, decisions[::2], decisions[1::2], strict=True)
    same = {number: FOLLOWS[number][1] for number, low, high in pairs if low == high}
    assert not same, "These numbers were changed from the first to the second, and nothing changed"


# ---------- the first ones that moved ----------


def test_what_the_model_is_told_after_a_bad_answer_is_what_it_was_before_the_words_moved():
    assert proof.MOST_WORDS == 60
    assert proof.note([("Nf3", "No tool said Nf3.")], 90, 60) == (
        "[From the app, not the player. Your answer was not shown yet. Write it again with these put right, and add "
        "nothing about the change:\n- No tool said Nf3.\n- It is 90 words long. Say it in 30 words or fewer: one or "
        "two sentences.]"
    )

"""The made-up player's data that a measure stands on: written by the engine of the checkout that is measured."""

import os
import sys
import time

import pytest

from loops import places, stand

STEP = "def {name}(*_, **__):\n    pass\n"
PUZZLES = """import os
from pathlib import Path


def run(workers):
    data = Path(os.environ["CHESS_COACH_DATA_DIR"])
    with (data / "runs").open("a") as f:
        f.write("x")
    (data / "words").write_text("{words}")
"""


def engine(top, words):
    """A checkout with an engine that has every step and does only one of them."""
    code = top / "engine" / "src" / "chess_coach"
    code.mkdir(parents=True, exist_ok=True)
    (code / "__init__.py").touch()
    steps = {"analyse": "build_games", "openings": "refresh_games", "db": "build", "events": "run", "classify": "run",
             "cluster": "run", "state": "init"}  # fmt: skip
    for module, name in steps.items():
        (code / f"{module}.py").write_text(STEP.format(name=name), encoding="utf-8")
    (code / "puzzles.py").write_text(PUZZLES.format(words=words), encoding="utf-8")
    return top


@pytest.fixture
def games(tmp_path, monkeypatch):
    home = tmp_path / "home"
    (home / "world").mkdir(parents=True)
    for name, text in {"coach.duckdb": "the games", "words": "of long ago"}.items():
        (home / "world" / name).write_text(text, encoding="utf-8")
    monkeypatch.setattr(places, "HOME", home)
    monkeypatch.setattr(places, "STATE", home / "state")
    monkeypatch.setattr(places, "python", lambda _: sys.executable)
    return home / "world"


def words(folder):
    return (folder / "words").read_text(encoding="utf-8")


def test_each_side_reads_the_words_that_its_own_engine_writes(tmp_path, games):
    before, after = engine(tmp_path / "a", "They won a queen."), engine(tmp_path / "b", "They won a pawn.")
    assert words(stand.world(tmp_path / "data-a", before)) == "They won a queen."
    assert words(stand.world(tmp_path / "data-b", after)) == "They won a pawn."
    assert words(games) == "of long ago"


def test_they_are_written_once_for_each_state_of_the_engine_and_of_the_games(tmp_path, games):
    checkout = engine(tmp_path / "a", "They won a queen.")
    first = stand.player(checkout)
    stand.world(tmp_path / "data", checkout)
    assert stand.player(checkout) == first and (first / "runs").read_text() == "x"
    engine(checkout, "They won a pawn.")  # not committed, as in the middle of a round
    assert words(stand.player(checkout)) == "They won a pawn."
    engine(checkout, "They won a queen.")
    assert stand.player(checkout) == first
    os.utime(games / "coach.duckdb", (1, 1))
    assert stand.player(checkout) != first


def test_an_engine_that_cannot_write_them_says_why_and_leaves_nothing(tmp_path, games):
    checkout = engine(tmp_path / "a", "")
    (checkout / "engine" / "src" / "chess_coach" / "puzzles.py").write_text("raise ValueError('no such move')\n")
    for _ in range(2):
        with pytest.raises(RuntimeError, match="no such move"):
            stand.player(checkout)
    assert [f.suffix for f in (places.HOME / "players").iterdir()] == [".log"]


def test_what_nobody_asked_for_since_yesterday_goes(tmp_path, games):
    old, used = stand.player(engine(tmp_path / "a", "a")), stand.player(engine(tmp_path / "b", "b"))
    for folder in (old, used):
        os.utime(folder, (time.time() - 2 * stand.KEPT,) * 2)
    assert stand.player(tmp_path / "b") == used
    assert used.exists() and not old.exists()

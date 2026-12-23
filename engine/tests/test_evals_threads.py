"""The conversations of `evals/threads/`: that they can be read, and that they are marked as they say."""

import tomllib

import pytest

from evals import threads
from evals.client import Talk, Turn

ONE = """
about = "Two questions about one move"
kind = "rule"
level = "beginner"

[[turn]]
says = "what is this"
board = { moves = "e4 e5", side = "black" }
want = [[3, "Says what it is"], [1, "Shows it"]]

[[turn]]
says = "and then?"
want = [[2, "Says what follows"], [2, "Says why"]]
never = [[3, "Says that it is over"]]
"""


@pytest.fixture
def thread(tmp_path) -> threads.Thread:
    (tmp_path / "one.toml").write_text(ONE, encoding="utf-8")
    return threads.read(tmp_path / "one.toml")


def test_every_conversation_to_tune_on_can_be_read():
    found = threads.load("tuning")
    assert found
    assert [why for t in found for why in threads.malformed(t)] == []


def test_a_word_the_format_does_not_have_is_refused(tmp_path):
    (tmp_path / "one.toml").write_text(ONE.replace("never =", "nevr ="), encoding="utf-8")
    with pytest.raises(ValueError, match="nevr"):
        threads.read(tmp_path / "one.toml")


def test_what_is_wrong_with_a_conversation_is_said(tmp_path):
    bad = ONE.replace('"rule"', '"rules"').replace("[[3, ", "[[5, ").replace("e4 e5", "e4 e4")
    (tmp_path / "one.toml").write_text(bad, encoding="utf-8")
    said = " ".join(threads.malformed(threads.read(tmp_path / "one.toml")))
    assert "kind is one of" in said and "a weight that is not" in said and "a board that cannot be" in said


def test_what_holds_for_every_answer_is_added_and_the_thread_only_after_the_first(thread):
    always = tomllib.loads((threads.HERE / "always.toml").read_text(encoding="utf-8"))
    first, second = threads.points(thread, 0), threads.points(thread, 1)
    assert len(first[0]) == 2 + len(always["want"]) and len(second[0]) == 2 + len(always["want"]) + len(always["later"])
    assert [p.text for p in second[1]] == ["Says that it is over", *(text for _, text in always["never"])]


def test_the_board_stays_until_the_coach_shows_another(thread):
    screen = threads._on_screen(thread)
    assert screen(Talk())["orientation"] == "black" and len(screen(Talk())["moves"]) == 2
    quiet = Talk(turns=[Turn("what is this", said="A move.")])
    assert screen(quiet)["mode"] == "free"
    board = {"id": "b1", "kind": "position", "fen": "4k3/8/8/8/8/8/8/4K2R w K - 0 1", "orientation": "white",
             "moves": [], "walk": None}  # fmt: skip
    shown = Talk(turns=[Turn("what is this", said="Look.", shown=[{"event": "board", "data": board}])])
    assert screen(shown)["mode"] == "position" and screen(shown)["fen"] == board["fen"]

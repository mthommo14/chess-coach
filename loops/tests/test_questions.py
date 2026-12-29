"""The loop that writes new questions may add them, and nobody may change one that is there."""

import json

import pytest

from loops import book
from loops.measures import questions
from loops.talks import proven
from loops.talks.ask import Stand

THREAD = "engine/evals/threads/tuning/rule-first-day.toml"
QUESTIONS = book.Loop(
    name="questions", goal="", may=("engine/evals/threads/**",),
    adds=("engine/evals/threads/tuning/**", "engine/evals/threads/held_out/**"),
)  # fmt: skip
COACH = book.Loop(name="coach", goal="", may=("engine/src/**",))


def test_a_new_conversation_may_be_added():
    assert not book.forbidden(THREAD, True, QUESTIONS)


def test_a_conversation_that_is_there_may_not_be_changed():
    assert book.forbidden(THREAD, False, QUESTIONS)


def test_no_other_loop_may_add_one():
    assert book.forbidden(THREAD, True, COACH)


def test_what_every_answer_is_held_to_is_not_added_to():
    assert book.forbidden("engine/evals/threads/always.toml", True, QUESTIONS)
    assert book.forbidden("engine/evals/marking.py", True, QUESTIONS)


def test_other_files_are_left_to_what_a_loop_may_change():
    assert not book.forbidden("engine/src/chess_coach/coach/tools.py", False, COACH)


def test_the_name_alone_decides_what_is_kept_apart():
    sides = [questions.side(f"rule-number-{n}") for n in range(300)]
    assert sides == [questions.side(f"rule-number-{n}") for n in range(300)]
    assert 70 < sides.count(questions.APART) < 130


def test_nearly_the_same_question_is_found():
    says = {
        "new": questions.words("can my horse jump over a pawn? does it take it"),
        "old": questions.words("Can the horse jump over pawns? does it take the pawn"),
        "other": questions.words("which opening should i stop playing"),
    }
    assert questions.asked_before("new", says) == "old"
    assert questions.asked_before("other", says) == ""


def _stand(tmp_path, tools: list[str]) -> Stand:
    steps = [{"step": "tool", "name": t} for t in tools] + [{"step": "model", "what": "the answer"}]
    (tmp_path / "talks").mkdir()
    for n in questions.TIMES:
        (tmp_path / "talks" / f"new.{n}.json").write_text(json.dumps({"traces": [{"steps": steps}]}), encoding="utf-8")
    return Stand(tmp_path, tmp_path)


def _marked(*lost: bool) -> dict:
    point = {"turn": 0, "at": "want0", "own": True, "text": "Says that the knight jumps over pieces", "cost": 0.3}
    return {("new", n): {"points": [point | {"met": not no}]} for n, no in zip(questions.TIMES, lost, strict=True)}


def test_a_point_that_was_lost_once_is_no_failure(tmp_path):
    stand = _stand(tmp_path, ["search_knowledge"])
    assert questions.failures(stand, _marked(True, False, False), questions.OFTEN) == {"new": []}
    [(text, way)] = questions.failures(stand, _marked(True, False, True), questions.OFTEN)["new"]
    assert text.startswith("Says that the knight")
    assert way == (True, ("search_knowledge",))


def test_the_same_failure_on_the_same_way_is_known():
    way = (True, ("search_knowledge",))
    found = [("Says that the knight jumps over pieces", way)]
    assert questions.known_failure(found, [("old", "Says the knight jumps over other pieces", way)]) == "old"
    assert questions.known_failure(found, [("old", "Says the knight jumps over other pieces", (False, ()))]) == ""
    assert questions.known_failure(found, [("old", "Gives the move that wins", way)]) == ""


def test_a_round_that_adds_nothing_has_no_goal(tmp_path, monkeypatch):
    monkeypatch.setattr(questions, "judged", lambda *_: {})
    got = questions.run(tmp_path, tmp_path, tmp_path)
    assert got["new failures shown"]["b"] == [0]


def test_one_that_does_not_count_makes_the_round_worse(tmp_path, monkeypatch):
    from loops import verdict

    monkeypatch.setattr(questions, "judged", lambda *_: {"a": "", "b": "asks nearly the same as `c`"})
    got = {name: verdict.compare(n) for name, n in questions.run(tmp_path, tmp_path, tmp_path).items()}
    assert got["new failures shown"]["said"] == "better"
    assert got["added and does not count"]["said"] == "worse"
    assert "nearly the same" in (tmp_path / "questions.md").read_text(encoding="utf-8")


def test_a_conversation_whose_points_changed_is_asked_and_marked_anew(tmp_path):
    folder = tmp_path / questions.THREADS / "tuning"
    folder.mkdir(parents=True)
    (folder / "new.toml").write_text('want = ["says why"]\n', encoding="utf-8")
    first = questions.as_written(tmp_path, ["new"])
    (folder / "old.toml").write_text("another one\n", encoding="utf-8")
    assert questions.as_written(tmp_path, ["new"]) == first
    (folder / "new.toml").write_text('want = ["says that"]\n', encoding="utf-8")
    assert questions.as_written(tmp_path, ["new"]) != first


def test_what_was_proven_before_is_not_read_when_the_program_fails(tmp_path, monkeypatch):
    (tmp_path / "proven.json").write_text('{"new": []}', encoding="utf-8")
    monkeypatch.setattr(proven.child, "run", lambda *_: 1)
    with pytest.raises(FileNotFoundError):
        proven.faults(tmp_path, ["new"], tmp_path)

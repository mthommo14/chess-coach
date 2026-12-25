"""The loop that writes new questions may add them, and nobody may change one that is there."""

from loops import book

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

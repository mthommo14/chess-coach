"""The question bank: every question can be passed and failed, and the facts that python-chess can prove are true.

Stockfish, the opening book, the notes, the public pages and the player's data are left to `python -m evals.bank.prove`.
"""

from collections import Counter

import pytest

from evals.bank import prove

TUNING, HELD_OUT = prove.load("tuning"), prove.load("held_out")
ROWS = TUNING + HELD_OUT


def test_every_question_is_well_formed():
    assert prove.check_bank(ROWS) == []


def test_the_facts_about_the_rules_and_the_board_are_true():
    proofs = [(r["id"], f) for r in ROWS for f in r["facts"] if f["proof"]["how"] == "python-chess"]
    assert len(proofs) > 100
    assert [(i, f["fact"]) for i, f in proofs if prove.PROVE["python-chess"](f["proof"])] == []


def test_every_quoted_page_is_listed_and_every_listed_page_is_quoted():
    quoted = {f["proof"]["source"] for r in ROWS for f in r["facts"] if f["proof"]["how"] == "source"}
    assert quoted == set(prove.SOURCES)


def test_the_bank_covers_every_level_and_topic_on_both_sides():
    assert len(ROWS) >= 400
    assert 0.55 < len(TUNING) / len(ROWS) < 0.65
    for part in (TUNING, HELD_OUT):
        assert {r["level"] for r in part} == set(prove.LEVELS)
        assert {r["topic"] for r in part} == set(prove.TOPICS)


def test_the_quick_questions_are_forty_and_none_is_held_out():
    quick = [r for r in TUNING if r["quick"]]
    assert set(Counter(r["topic"] for r in quick).values()) == {2}
    assert len(quick) == 40
    assert not any(r["quick"] for r in HELD_OUT)


@pytest.mark.parametrize(
    ("question", "answer"),
    [
        (
            "improve-no-coach-money",
            "Yes. You don't need a coach for that: slow games, a few puzzles, and check every move.",
        ),
        (
            "rules-castle-through-check",
            "You haven't lost the right. Your king would cross f1, and the bishop attacks it.",
        ),
        (
            "engine-can-it-be-wrong",
            "Yes, sometimes. In tactics it is almost never wrong, in blocked positions it can be.",
        ),
    ],
)
def test_a_right_answer_may_deny_the_wrong_one(question, answer):
    (row,) = [r for r in ROWS if r["id"] == question]
    assert prove.missed(row, answer) == []

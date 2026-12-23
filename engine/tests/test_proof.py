"""The check on an answer before the player reads it."""

import json

import chess
import pytest

from chess_coach.coach import proof

HANGS = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
TOLD = json.dumps(
    {
        "why": "Lets them win a queen for a pawn: the knight on c6 guarded e5.",
        "move": "3.Qxe5+",
        "what_follows": [
            "3.Qxe5+: your queen takes their pawn on e5, check",
            "3...Nxe5: their knight takes your queen on e5",
        ],
        "position": HANGS,
        "win_chance_before": 47,
        "win_chance_after": 5,
        "loss": 0.42,
    }
)


@pytest.fixture
def seen() -> proof.Seen:
    s = proof.Seen(side=chess.WHITE)
    s.add(TOLD)
    return s


@pytest.mark.parametrize(
    "text",
    [
        "Their knight on c6 takes your queen on e5.",
        "3.Qxe5+ drops you from 47% to 5%.",
        "Nxe5 wins the queen. Your queen on h5 was fine where it was.",
        "You give away 42% of your chances.",
        "Their knight on e5 is the problem now.",
    ],
)
def test_what_the_tools_said_may_be_said(seen, text):
    assert proof.wrong(text, seen) == []


@pytest.mark.parametrize(
    "text, words",
    [
        ("Better was Nf3.", "Nf3"),
        ("Then 4.Bxe5 follows.", "Bxe5"),
        ("You drop to 12%.", "12"),
        ("Your knight on c6 is loose.", "Your knight on c6"),
        ("Their queen takes their pawn.", "Their queen takes their pawn"),
        ("The centipawns say so.", "centipawns"),
    ],
)
def test_what_they_did_not_say_is_caught(seen, text, words):
    assert words in [w for w, _ in proof.wrong(text, seen)]


def test_a_sentence_with_something_wrong_is_cut_and_the_rest_stays(seen):
    text = "Their knight takes your queen. Better was Nf3. Look at what guards a pawn before you take it."
    kept = proof.cut(text, proof.wrong(text, seen))
    assert kept == "Their knight takes your queen. Look at what guards a pawn before you take it."
    assert proof.cut("Better was Nf3.", [("Nf3", "")]) == ""


def test_move_numbers_do_not_end_a_sentence():
    text = "After 3.Qxe5+ comes 3...Nxe5. That is a queen for a pawn, about 8.5 points! Try again."
    assert [s.strip() for s in proof.sentences(text)] == [
        "After 3.Qxe5+ comes 3...Nxe5.", "That is a queen for a pawn, about 8.5 points!", "Try again."
    ]  # fmt: skip


@pytest.mark.parametrize(
    "text, parts",
    [("Play 3. Qxe5 now. Then stop.", 2), ("One idea.\n\nAnother one.", 2), ('He said "no." Then left.', 2),
     ("**Take it.** It is free.", 2), ("You won 3. Then you lost.", 2), ("No end", 1), ("", 0)],
)  # fmt: skip
def test_sentences_join_up_again(text, parts):
    assert len(proof.sentences(text)) == parts and "".join(proof.sentences(text)) == text


def test_an_offer_at_the_end_goes():
    assert proof.without_offer("Take the pawn. Want me to show you?") == "Take the pawn."
    assert proof.without_offer("Want me to show you?") == "Want me to show you?"


def test_when_nothing_of_the_answer_stands_the_tools_words_do():
    messages = [{"role": "tool", "content": TOLD}, {"role": "assistant", "content": "Better was Nf3."}]
    assert proof.plainly(messages) == "3.Qxe5+: Lets them win a queen for a pawn: the knight on c6 guarded e5."
    assert proof.plainly([{"role": "tool", "content": "not json"}]) == ""


def test_the_note_says_what_is_wrong_and_that_it_is_too_long():
    said = proof.note([("Nf3", "Nf3 is not in anything a tool returned, so do not name it.")], 90, 60)
    assert "Nf3 is not in anything" in said and "90 words long" in said and "30 words or fewer" in said


STANDS = "Before it, you were a little better; after it, they are clearly better, and you are 1 point behind."


@pytest.mark.parametrize(
    "said, wrong",
    [
        ("They're clearly better now, a point ahead.", []),
        ("You were slightly better before it.", []),
        ("You are clearly better.", ["You are clearly better"]),
        ("They are winning, two points ahead.", ["They are winning", "two points ahead"]),
    ],
)
def test_who_is_better_and_by_how_much_has_to_be_what_a_tool_said(said, wrong):
    seen = proof.Seen()
    seen.add(STANDS)
    assert [words for words, _ in proof.wrong(said, seen)] == wrong


def test_who_is_better_is_not_checked_when_no_tool_said_it():
    seen = proof.Seen()
    seen.add("Your next lesson is the Alien Gambit.")
    assert proof.wrong("You are winning, two points ahead.", seen) == []

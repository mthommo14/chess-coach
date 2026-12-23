"""Answers given without a model: every word of them comes from the explanation of the move."""

import pytest

from chess_coach.coach import ready

TOLD = {
    "answer": "9.Bg5 allows 9...f6, which attacks your bishop on g5. It was about level before it; now they are a "
    "little better. 9.c3 was better: it protects your pawn on d4.",
    "in_short": "9.Bg5 allows 9...f6, which attacks your bishop on g5.",
    "move": "9.Bg5", "by": "White, you", "why": "Allows 9...f6, which attacks your bishop on g5.", "label": "Mistake",
    "what_follows": ["9.Bg5: your bishop goes to g5", "9...f6: their pawn goes to f6 and attacks your bishop on g5",
                     "10.Bh4: your bishop goes to h4, out of danger"],
    "count": "Nothing is taken. The count does not change: level in points.",
    "at_the_end": "You have 1 queen; they have 1 queen; level in points",
    "who_is_better": "They are a little better, though the points are level.",
    "now": "They are a little better.", "position": "start", "win_chance_after": 36,
    "better": {"move": "9.c3", "in_short": "9.c3 was better: it protects your pawn on d4."},
}  # fmt: skip
TAKEN = TOLD | {
    "answer": "9.Bh6 lets them win a bishop.", "in_short": "9.Bh6 lets them win a bishop.", "move": "9.Bh6",
    "why": "Lets them win a bishop.", "win_chance_after": 15,
    "what_follows": ["9.Bh6: your bishop goes to h6", "9...gxh6: their pawn takes your bishop on h6"],
}  # fmt: skip


@pytest.mark.parametrize(
    "asked, said",
    [
        ("Why is 9.Bg5 not good here?", TOLD["answer"]),
        ("what should i have played instead of Bg5", TOLD["answer"]),
        ("why was that bad, what should i have looked for?",
         TOLD["answer"] + " Before you move, ask what their next move could attack."),
        ("why cant i just take back after that", "Nothing was taken, so there is nothing to take back. After 9...f6, "
         "their pawn goes to f6 and attacks your bishop on g5."),
        ("who is better after 9.Bg5", "After 9.Bg5, they are a little better, though the points are level."),
    ],
)  # fmt: skip
def test_a_question_about_one_move(asked, said):
    assert ready.answer(asked, [TOLD]) == said


@pytest.mark.parametrize(
    "asked, said",
    [
        ("whos better after that and why", "After 9.Bg5, they are a little better, though the points are level."),
        ("so whats left at the end, who has more",
         "At the end of that line, you have 1 queen; they have 1 queen; level in points."),
        ("ok but what do i lose, i dont see it", TOLD["count"]),
        ("ok so what happens next then, show me the moves", f"9.Bg5 f6 10.Bh4. {TOLD['count']}"),
        ("ok but whats the actual best move there", TOLD["better"]["in_short"]),
    ],
)  # fmt: skip
def test_a_question_that_follows(asked, said):
    assert ready.answer(asked, [], TOLD) == said


@pytest.mark.parametrize(
    "asked",
    [
        "give me a clue then, not the answer",
        "how do i stop doing this",
        "explain why that is bad like i am five",
        "what is their plan",
        "thanks",
        "why " + "very " * 40 + "bad",
    ],
)
def test_everything_else_is_for_the_model(asked):
    assert ready.answer(asked, [TOLD]) is None and ready.answer(asked, [], TOLD) is None
    assert ready.answer(asked, []) is None


def test_the_better_move_stays_out_while_they_are_solving():
    kept = TOLD | {"better": "Kept back: they are still solving this."}
    assert ready.answer("whats the best move", [], kept) is None


def test_the_best_move_is_called_that():
    assert ready.answer("whats the best move", [], {k: v for k, v in TOLD.items() if k != "better"}) == (
        "9.Bg5 was the best move."
    )


def test_two_moves_are_compared():
    said = "No, 9.Bh6 is worse. 9.Bh6 lets them win a bishop. 9.Bg5 allows 9...f6, which attacks your bishop on g5. " \
           "9.c3 was better than both: it protects your pawn on d4."  # fmt: skip
    assert ready.answer("is 9.Bh6 better than 9.Bg5, and why?", [TOLD, TAKEN]) == said
    assert ready.answer("is 9.Bg5 better than 9.Bh6?", [TAKEN, TOLD]).startswith("Yes, 9.Bg5 is better. 9.Bg5 allows")
    assert ready.answer("which is best, 9.Bg5 or 9.Bh6?", [TAKEN, TOLD]).startswith("9.Bg5 is better. ")
    level = TAKEN | {"win_chance_after": 35}
    assert ready.answer("9.Bg5 or 9.Bh6?", [level, TOLD]).startswith("There is little between them. ")
    assert ready.answer("9.Bg5 or 9.Bh6?", [TAKEN | {"position": "another"}, TOLD]) is None


def test_what_the_other_side_can_play():
    theirs = TAKEN | {"by": "White, the opponent", "in_short": "9.Bh6 lets you win a bishop.", "label": "Blunder",
                      "now": "You are winning, and you are 3 points ahead."}  # fmt: skip
    assert ready.answer("cant they just play Bh6?", [theirs]) == (
        "They can, but 9.Bh6 lets you win a bishop. You are winning, and you are 3 points ahead."
    )
    assert ready.answer("cant they just play Bh6?", [theirs | {"in_short": "9.Bh6 is a mistake."}]).startswith(
        "They can, but it does not help them. "
    )
    fine = theirs | {"label": "Best", "in_short": "9.Bh6 is their best move."}
    assert ready.answer("what if they play Bh6", [fine]).startswith("They can. 9.Bh6 is their best move. You are ")


def test_how_a_played_on_game_went():
    cost = "9.Bg5 cost you the most."
    said = ready.answer("How did I do, and what should I have looked for?", [TOLD], None, cost)
    assert said.startswith("9.Bg5 cost you the most. It allows 9...f6, ")
    assert said.endswith("Before you move, ask what their next move could attack.")
    assert ready.answer("how did i do", [], None, "You did well.") == "You did well."


def test_a_bishop_that_was_taken_can_be_taken_back_only_when_the_line_does_so():
    assert ready.answer("cant i take back?", [], TAKEN) is None
    back = TAKEN | {"what_follows": [*TAKEN["what_follows"], "10.Qxh6: your queen takes their pawn on h6"]}
    assert ready.answer("cant i take back?", [], back) == f"You can: 10.Qxh6 takes back. {TOLD['count']}"

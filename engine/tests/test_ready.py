"""Answers given without a model: every word of them comes from the explanation of the move."""

import pytest

from chess_coach.coach import ready

AT = "r1bqkbnr/pppppppp/2n5/8/3P4/5N2/PPP1PPPP/RNBQKB1R w KQkq - 0 9"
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
    "now": "They are a little better.", "position": AT, "win_chance_after": 36,
    "better": {"move": "9.c3", "in_short": "9.c3 was better: it protects your pawn on d4.",
               "why": "Protects your pawn on d4.",
               "what_follows": ["9.c3: your pawn goes to c3 and protects your pawn on d4"]},
    "next_time": "Before you move, ask what their next move could attack.",
}  # fmt: skip
TAKEN = TOLD | {
    "answer": "9.Bh6 lets them win a bishop.", "in_short": "9.Bh6 lets them win a bishop.", "move": "9.Bh6",
    "why": "Lets them win a bishop.", "win_chance_after": 15,
    "what_follows": ["9.Bh6: your bishop goes to h6", "9...gxh6: their pawn takes your bishop on h6"],
}  # fmt: skip


@pytest.mark.parametrize(
    "asked, said",
    [
        ("Why is 9.Bg5 not good here?", f"{TOLD['answer']} {TOLD['next_time']}"),
        ("what should i have played instead of Bg5", f"{TOLD['answer']} {TOLD['next_time']}"),
        ("why was that bad, what should i have looked for?", f"{TOLD['answer']} {TOLD['next_time']}"),
        ("why cant i just take back after that", "You can take back, but it costs you: after fxg5 and Nxg5, they win a "
         "bishop for a pawn."),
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
    assert ready.answer(asked, [], [TOLD]) == said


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
    assert ready.answer(asked, [TOLD]) is None and ready.answer(asked, [], [TOLD]) is None
    assert ready.answer(asked, []) is None


def test_a_miss_is_told_like_a_mistake():
    for asked in ("Why is 9.Bg5 not good here?", "ok but whats the actual best move there"):
        assert ready.answer(asked, [TOLD | {"label": "Miss"}]) == ready.answer(asked, [TOLD]) is not None
    assert (
        ready.verdict("i moved my bishop out??", [TOLD | {"label": "Miss"}]) == f"{TOLD['answer']} {TOLD['next_time']}"
    )


def test_what_to_look_at_next_time_is_said_once():
    assert ready.answer("Why is 9.Bg5 not good here?", [TOLD], [TAKEN]) == TOLD["answer"]


@pytest.mark.parametrize(
    "asked", ["I moved my bishop out and the computer screams??", "what went wrong in the london vs example_friend",
              "i developed my bishop and lost, what happened"]
)  # fmt: skip
def test_a_move_that_the_model_looked_up_is_told_as_it_was_found(asked):
    assert ready.verdict(asked, [TOLD | {"by": "Black, the opponent", "move": "8...d6"}, TOLD]) == (
        f"{TOLD['answer']} {TOLD['next_time']}"
    )


def test_a_move_they_think_of_playing_gets_a_no_first():
    lost = TAKEN | {"answer": "9.Bh6 lets them win a bishop. You had 61% and were a little better before "
                    "it; now you have 24%, and they are clearly better. 9.c3 was better: it protects your pawn on "
                    "d4."}  # fmt: skip
    assert ready.verdict("is Bh6 a serious idea", [lost]) == (
        "No. 9.Bh6 lets them win a bishop. Then you have 24%, and they are clearly better. 9.c3 is better: it protects "
        f"your pawn on d4. {TOLD['next_time']}"
    )


@pytest.mark.parametrize(
    "asked, told",
    [
        ("should i go Bg5 or castle", [TOLD]),
        ("why do i keep doing this", [TOLD]),
        ("find me something better, that was bad", [TOLD]),
        ("where do my rooks go", [TOLD]),
        ("why was that bad", [TOLD, TAKEN]),
        ("why was that bad", [TOLD | {"label": "Good"}]),
        ("why was that bad", [TOLD | {"by": "White, the opponent"}]),
        ("why was that bad", [TOLD | {"why": None}]),
        ("why was that bad", [TOLD | {"better": "Kept back: they are still solving this."}]),
    ],
)
def test_what_is_not_about_one_bad_move_of_theirs_is_for_the_model(asked, told):
    assert ready.verdict(asked, told) is None


def test_how_it_could_have_been_seen():
    asked = "how was i meant to see that"
    check = "Before you move, ask what their next move could attack."
    assert ready.answer(asked, [], [TOLD]) == f"{check} Here that finds 9...f6."
    missed = TOLD | {"why": "Misses a way to win a pawn.", "better": TOLD["better"] | {"move": "9.Bxf7+"}}
    assert ready.answer(asked, [], [missed]) == "Before you move, look at every check and capture you have."
    quiet = missed | {
        "better": TOLD["better"] | {"move": "9.c3"}
    }  # which nobody finds by looking at checks and captures
    assert ready.answer(asked, [], [quiet]) == (
        "When no check or capture works at once, look for a quiet move that gets one ready."
    )
    assert ready.answer(asked, [], [TOLD | {"label": "Best"}]) is None


def test_why_asked_again_is_answered_move_by_move():
    lost = TAKEN | {"count": "In all, they win a bishop."}
    assert ready.answer("why was that move so bad", [], [lost]) == (
        "9...gxh6 takes your bishop on h6. In all, they win a bishop. Before you move, look at everything they can "
        "take."
    )
    assert ready.answer("why was that move so bad", [], [lost | {"label": "Best"}]) is None
    assert ready.answer("why is my king so weak", [], [lost]) is None


def test_a_clue_is_given_as_it_is_and_never_made_up():
    assert ready.answer("give me a clue then, not the answer", [], [TOLD], "Look at every check.") == (
        "Look at every check."
    )
    assert ready.answer("give me a hint", [TOLD]) is None


def test_what_to_work_on_comes_from_the_tool():
    found = {"answer": "Missed a winning capture: 30 times. Look at everything you can take.", "patterns": [
        {"habit": "Look at everything you can take."}]}  # fmt: skip
    assert ready.about_the_player("What should I work on this week?", [found]) == (
        f"{found['answer']} Ask me for puzzles on it and I will make you a set."
    )
    assert ready.about_the_player("whats the one thing i should fix", [found], [f"{found['answer']} Shall I?"]) == (
        "Look at everything you can take. Ask me for puzzles on it and I will make you a set."
    )
    left = found | {"open_checks": [{"text": "See whether you look at every capture."}]}
    assert "left this to check: See whether you look" in ready.about_the_player("what should i work on", [left])
    for made in ("make me a plan for what to work on", "Give me 10 puzzles on my biggest weakness"):
        assert ready.about_the_player(made, [found]) is None
    thrown = {"answer": "Against example_friend on 3 May, 12.Qb3.", "worst": {}}
    assert ready.about_the_player("show me one i was winning and threw", [{"games": []}, thrown]) == thrown["answer"]
    assert ready.about_the_player("what should i work on", [{"patterns": []}]) is None


def test_the_reason_for_the_better_move_can_come_from_the_move_before():
    without = TAKEN | {"better": TOLD["better"] | {"why": None, "in_short": "9.c3 was better: you stay level."}}
    assert ready.answer("whats the best move there", [], [TOLD, without]) == TOLD["better"]["in_short"]
    elsewhere = TOLD | {"position": "another"}
    assert ready.answer("whats the best move there", [], [elsewhere, without]).startswith(
        "9.c3 was better: you stay level."
    )


def test_the_better_move_stays_out_while_they_are_solving():
    kept = TOLD | {"better": "Kept back: they are still solving this."}
    assert ready.answer("whats the best move", [], [kept]) is None


def test_the_best_move_is_called_that():
    assert ready.answer("whats the best move", [], [{k: v for k, v in TOLD.items() if k != "better"}]) == (
        "9.Bg5 was the best move."
    )


def test_who_is_better_is_said_of_the_position_when_the_best_move_was_looked_up():
    assert ready.answer("who is better here", [TOLD | {"label": "Best"}]) == TOLD["who_is_better"]


@pytest.mark.parametrize("asked", ["What are my chances here?", "how are my winning chances in this ending", "odds?"])
def test_the_chances_are_said_of_the_position_too(asked):
    best = TOLD | {"label": "Best"}
    assert ready.answer(asked, [best]) == (None if asked == "odds?" else TOLD["who_is_better"])


def test_two_moves_are_compared_in_chances_for_somebody_who_is_told_them():
    a, b = (TOLD | {"who_is_better": f"You have {n}%, about level."} for n in (54, 53))
    said = ready.answer("9.Bg5 or 9.Bh6?", [b | {"move": "9.Bh6"}, a])
    assert said.startswith("There is little between them. You have 54% after 9.Bg5, and 53% after 9.Bh6. ")
    lost = b | {"move": "9.Bh6", "win_chance_after": 0, "who_is_better": "They have mate in 3, and they are winning."}
    said = ready.answer("9.Bg5 or 9.Bh6?", [lost, a])
    assert "You have 54% after 9.Bg5, and they have mate in 3 after 9.Bh6. " in said


def test_two_moves_are_compared():
    said = "No, 9.Bh6 is worse. 9.Bh6 lets them win a bishop. 9.Bg5 allows 9...f6, which attacks your bishop on g5. " \
           "9.c3 was better than both: it protects your pawn on d4."  # fmt: skip
    assert ready.answer("is 9.Bh6 better than 9.Bg5, and why?", [TOLD, TAKEN]) == said
    assert ready.answer("is 9.Bg5 better than 9.Bh6?", [TAKEN, TOLD]).startswith("Yes, 9.Bg5 is better. 9.Bg5 allows")
    assert ready.answer("which is best, 9.Bg5 or 9.Bh6?", [TAKEN, TOLD]).startswith("9.Bg5 is better. ")
    level = TAKEN | {"win_chance_after": 35}
    assert ready.answer("9.Bg5 or 9.Bh6?", [level, TOLD]).startswith("There is little between them. ")
    assert ready.answer("9.Bg5 or 9.Bh6?", [TAKEN | {"position": "another"}, TOLD]) is None


def test_the_better_of_two_moves_of_the_other_side_is_better_for_them():
    """The number after each is the player's, so without that word the lower one was called the better."""
    theirs = [
        told | {"by": "Black, the opponent", "who_is_better": f"You have {n}%, about level."}
        for told, n in ((TOLD, 51), (TAKEN, 61))
    ]
    said = ready.answer("which is better, 9.Bg5 or 9.Bh6?", theirs)
    assert said.startswith("9.Bg5 is better for them. You have 61% after 9.Bh6, and 51% after 9.Bg5. ")
    assert said.endswith("9.c3 was better for them than both: it protects your pawn on d4.")
    assert ready.answer("is 9.Bh6 better than 9.Bg5?", theirs).startswith("No, 9.Bh6 is worse for them. ")
    assert ready.answer("is 9.Bg5 better than 9.Bh6?", theirs[::-1]).startswith("Yes, 9.Bg5 is better for them. ")


def test_the_better_move_that_is_only_shown_on_the_board_is_not_compared():
    best = TOLD | {"move": "9.c3", "label": "Best", "answer": "9.c3 is the best move."}
    said = ready.answer("what should i have played", [TOLD, best])
    assert said == ready.answer("what should i have played", [TOLD]) and said.startswith(TOLD["answer"])
    assert ready.answer("9.c3 or 9.Bg5?", [TOLD, best]).startswith("There is little between them.")


def test_the_better_move_with_a_reason_is_named_when_two_are_compared():
    level = TAKEN | {"better": TOLD["better"] | {"why": None, "in_short": "9.c3 was better: you stay level."}}
    said = "9.c3 was better than both: it protects your pawn on d4."
    assert ready.answer("9.Bg5 or 9.Bh6?", [level, TOLD]).endswith(said)
    assert ready.answer("9.Bg5 or 9.Bh6?", [TOLD, level]).endswith(said)


def test_what_the_best_move_does_is_said_when_its_reason_leaves_it_out():
    wins = TOLD["better"] | {"in_short": "9.Bxh7 was better: you have mate in 5.",
                             "what_follows": ["9.Bxh7+: your bishop takes their pawn on h7, check"]}  # fmt: skip
    assert ready.answer("whats the best move", [], [TOLD | {"better": wins}]) == (
        "9.Bxh7 was better: you have mate in 5. It takes their pawn on h7, check."
    )


def test_what_is_lost_comes_with_the_captures():
    lost = TAKEN | {"count": "In all, they win a bishop."}
    assert ready.answer("ok but what do i lose", [], [lost]) == (
        "9...gxh6 takes your bishop on h6. In all, they win a bishop."
    )
    many = lost | {"what_follows": [*lost["what_follows"] * 4]}
    assert ready.answer("ok but what do i lose", [], [many]) == "In all, they win a bishop."


def test_what_the_other_side_can_play():
    theirs = TAKEN | {"by": "White, the opponent", "in_short": "9.Bh6 lets you win a bishop.", "label": "Blunder",
                      "now": "You are winning, and you are 3 points ahead."}  # fmt: skip
    assert ready.answer("cant they just play Bh6?", [theirs]) == (
        "They can, but 9.Bh6 lets you win a bishop. You are winning, and you are 3 points ahead."
    )
    assert ready.answer("cant they just play Bh6?", [theirs | {"in_short": "9.Bh6 is a mistake."}]).startswith(
        "They can, but it does not help them. "
    )
    trade = theirs | {"in_short": "9.Bxh6 misses a way to win a knight.", "move": "9.Bxh6"}
    assert ready.answer("cant they just take?", [trade]).startswith(
        "They can, but 9.Bxh6 misses a way to win a knight. 9...gxh6 takes back. "
    )
    quiet = theirs | {"in_short": "9.g4 is an inaccuracy.", "move": "9.g4", "now": "You are winning.",
                      "count": "Nothing is taken. The count does not change: you are 4 points ahead."}  # fmt: skip
    assert ready.answer("cant they just play g4?", [quiet]) == (
        "They can, but it does not help them. Nothing is taken, and you are still 4 points ahead. You are winning."
    )
    fine = theirs | {"label": "Best", "in_short": "9.Bh6 is their best move."}
    assert ready.answer("what if they play Bh6", [fine]).startswith("They can. 9.Bh6 is their best move. You are ")


def test_a_sacrifice_is_answered_with_what_follows_when_it_is_taken():
    works = {"brilliant": True, "answer": "If they take the queen, you mate in 2.", "why_it_is_hard_to_see": ["Quiet."]}
    fails = {"brilliant": False, "answer": "Bh6 is not brilliant: it loses.", "why_it_is_hard_to_see": []}
    assert ready.about_a_sacrifice("why does this sacrifice work?", [works], [TOLD]) == works["answer"]
    assert ready.about_a_sacrifice("is Bh6 brilliant?", [fails], [TAKEN]) == f"{fails['answer']} {TAKEN['answer']}"
    assert ready.about_a_sacrifice("can I sacrifice on h6?", [fails], [TAKEN]) is None  # they did not ask for a title
    assert ready.about_a_sacrifice("why is Bh6 bad?", [], [TAKEN]) is None


def test_that_a_move_is_the_best_does_not_say_why():
    best = TOLD | {"answer": "4.h4 is the best move.", "why": "Keeps the game level.", "label": "Best",
                   "next_time": None}  # fmt: skip
    assert ready.answer("why does 4.h4 make sense?", [best]) is None
    assert ready.answer("is 4.h4 good?", [best]) == "4.h4 is the best move."


def test_how_a_played_on_game_went():
    cost = "9.Bg5 cost you the most."
    said = ready.answer("How did I do, and what should I have looked for?", [TOLD], [], cost)
    assert said.startswith("9.Bg5 cost you the most. It allows 9...f6, ")
    assert said.endswith("Before you move, ask what their next move could attack.")
    assert ready.answer("how did i do", [], [], "You did well.") == "You did well."
    label = TOLD | {"answer": "9.Bg5 is an inaccuracy. The best reply is 9...f6. You are still a little better."}
    assert ready.answer("how did i do", [label], [], cost) == (
        "9.Bg5 cost you the most. The best reply is 9...f6. You are still a little better."
    )
    well = "You did well: none of your moves lost much."
    assert ready.answer("which move was my worst", [], [], well) == "None of your moves lost much."
    assert ready.answer("how did i do, what should i have looked for", [], [], "You did well.") == (
        "You did well. There was nothing you had to spot."
    )


def test_a_move_that_the_app_called_good_is_not_called_anything_else():
    said = "9.Bg5 was a good move, and there was a better one."
    best = TOLD | {"move": "9.c3", "label": "Best", "answer": "9.c3 is the best move."}
    fine = TOLD | {"label": "Good", "answer": "9.Bg5 is fine. It is still about level."}
    slip = TOLD | {"answer": "9.Bg5 is a mistake. It was about level. 9.c3 was better: it protects your pawn on d4."}
    for told, rest in ((fine, "It is still about level."), (slip, "It was about level.")):
        whole = f"{said} {rest} 9.c3 was better: it protects your pawn on d4."
        assert ready.answer("Was that a good move?", [told, best], opening=said) == whole
    assert ready.answer("Was that a good move?", [best, best], opening=said) == said
    # The two moves are looked at to different depths, so the first can have nothing better beside another best move.
    alone = {k: v for k, v in fine.items() if k != "better"}
    assert ready.answer("Was that a good move?", [alone, best], opening=said) == said


def test_a_bishop_that_was_taken_can_be_taken_back_only_when_something_can():
    assert ready.answer("cant i take back?", [], [TAKEN]) == "Nothing of yours can take back."
    back = TAKEN | {"what_follows": [*TAKEN["what_follows"], "10.Qxh6: your queen takes their pawn on h6"]}
    assert ready.answer("cant i take back?", [], [back]) == f"You can: 10.Qxh6 takes back. {TOLD['count']}"


def test_taking_back_after_a_move_of_theirs_is_for_the_model():
    theirs = TOLD | {
        "move": "3...Bxc3", "by": "Black, the opponent", "label": "Excellent",
        "position": "rnbqk1nr/pppp1ppp/8/4p3/1b2P3/2N2N2/PPPP1PPP/R1BQKB1R b KQkq - 3 3",
        "what_follows": ["3...Bxc3: their bishop takes your knight on c3", "4.bxc3: your pawn takes their bishop on c3",
                         "4...Nf6: their knight goes to f6 and attacks your pawn on e4"],
        "count": "What comes off is an even trade. The count does not change: the points are level.",
    }  # fmt: skip
    assert ready.answer("They played 3...Bxc3. Can I take back?", [theirs]) is None
    assert ready.answer("can i take back?", [], [theirs]) is None

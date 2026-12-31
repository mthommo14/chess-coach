"""The accuracy of a game, on made-up games whose answer is known without the formula."""

import random
from itertools import pairwise

import pytest

from chess_coach.game_accuracy import Played, accuracy, costs

MATE = 10_000


def played(scores: list[int], first: str, begins: str = "w") -> list[Played]:
    """A game from Stockfish's scores, before the first move and after each. `first` has a + for a move that was its
    first choice and a - for any other."""
    assert len(scores) == len(first) + 1
    white = [(i % 2 == 0) == (begins == "w") for i in range(len(first))]
    return [Played(side, before, after, mark == "+")
            for side, (before, after), mark in zip(white, pairwise(scores), first, strict=True)]  # fmt: skip


def both(game: list[Played]) -> tuple[float | None, float | None]:
    """The accuracy of White and of Black."""
    found = costs(game)
    return tuple(accuracy(c for one, c in zip(game, found, strict=True) if one.white == white)
                 for white in (True, False))  # fmt: skip


def at_random(roll: random.Random) -> list[Played]:
    size = roll.randint(1, 60)
    kinds = (lambda: roll.randint(-1500, 1500), lambda: roll.randint(-90, 90), lambda: 0, lambda: 9_990, lambda: -9_985)
    scores = [roll.choice(kinds)() for _ in range(size + 1)]
    return played(scores, "".join(roll.choice("+-") for _ in range(size)), roll.choice("wb"))


def mirrored(game: list[Played]) -> list[Played]:
    """The same game with the colours changed."""
    return [Played(not one.white, -one.before_cp, -one.after_cp, one.first_choice) for one in game]


# ---------- the first choice ----------


@pytest.mark.parametrize("scores", [[30, 25, 40, 10, 35], [0, 300, -250, 400, -90], [500, 9_990, 9_991, 9_999, MATE]])
def test_only_first_choices_give_100_to_both(scores):
    assert both(played(scores, "++++")) == (100.0, 100.0)


def test_a_first_choice_never_costs_whatever_the_next_search_says():
    roll = random.Random(41)
    for _ in range(300):
        game = at_random(roll)
        assert all(cost == 0 for one, cost in zip(game, costs(game), strict=True) if one.first_choice)


def test_a_move_whose_harm_shows_only_after_the_answer_is_charged_to_who_played_it():
    """The search after White's move saw nothing wrong with it, and the one after Black's best answer did."""
    seen_late = both(played([0, 0, -400, -400, -400, -400], "-++++"))
    seen_at_once = both(played([0, -400, -400, -400, -400, -400], "-++++"))
    assert seen_late == seen_at_once and 0 < seen_late[0] < 60 and seen_late[1] == 100


def test_any_other_move_costs_a_little_even_when_it_loses_nothing():
    for scores in ([20, 20, 20], [20, 60, 10], [0, 0, 0], [MATE - 9, MATE - 8, MATE - 7]):
        white, black = both(played(scores, "--"))
        assert 90 < white < 100 and 90 < black < 100
    # One among many first choices is hardly seen.
    assert 99 < both(played([20] * 41, "-" + "+" * 39))[0] < 100


# ---------- what a move gives away ----------


def test_the_same_fall_costs_most_while_the_game_is_open():
    level, won, lost = (both(played([cp, cp - 300], "-"))[0] for cp in (100, 1200, -900))
    assert level < 20 and min(won, lost) > 90


def test_a_mistake_that_the_other_side_gives_back_costs_both():
    white, black = both(played([0, -500, 0, 0], "--+"))
    assert white < 75 and black < 25  # and White has a good move beside it


def test_a_mate_that_was_missed_costs_more_than_a_lead_that_shrank():
    missed = both(played([MATE - 2, 500], "-"))[0]
    shrank = both(played([1500, 500], "-"))[0]
    assert missed < shrank - 20
    # A longer way to the same mate, or another move that mates as well, is no loss.
    assert both(played([MATE - 2, MATE - 6], "-")) == both(played([MATE - 1, MATE], "-"))
    assert both(played([MATE - 2, MATE - 6], "-"))[0] > 90


def test_a_mate_that_was_walked_into_costs_nearly_everything():
    white, black = both(played([0, -(MATE - 1), -MATE], "-+"))
    assert white == 0 and black == 100
    # Who is being mated and cannot help it has done nothing wrong.
    assert both(played([-(MATE - 3), -(MATE - 2), -(MATE - 1), -MATE], "+++")) == (100, 100)
    assert both(played([-(MATE - 3), -(MATE - 2), -(MATE - 1), -MATE], "-++"))[0] > 90


def test_a_stalemate_from_a_won_position_costs_who_gave_it():
    white, black = both(played([30, 900, 900, 0], "++-"))
    assert white < 25 and black == 100
    assert both(played([0, 0, 0], "++")) == (100, 100)


# ---------- whose moves they are ----------


def test_a_game_that_black_begins_is_scored_by_who_moved():
    """From a set-up position. By odd and even numbers Black's blunder would be White's."""
    white, black = both(played([0, 600, 600, 600], "-++", begins="b"))
    assert white == 100 and black < 65


def test_the_colours_make_no_difference():
    roll = random.Random(7)
    for _ in range(300):
        game = at_random(roll)
        white, black = both(game)
        assert both(mirrored(game)) == pytest.approx((black, white))
        assert all(one is None or 0 <= one <= 100 for one in (white, black))


def test_a_side_without_a_move_has_no_accuracy_which_is_not_a_0():
    assert both(played([20, 20], "+")) == (100, None)
    assert both(played([20, 20], "+", begins="b")) == (None, 100)
    assert both([]) == (None, None)

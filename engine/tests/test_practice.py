import duckdb
import pytest

from chess_coach import config, practice, queries, state, training


@pytest.fixture
def ready(built):
    state.init()
    return built


def result(puzzle: str, how: str = "solved", first_try: bool = True) -> dict:
    return {"puzzle_id": puzzle, "result": how, "first_try": first_try}


def test_two_that_went_wrong_make_the_next_one_clearly_easier():
    right, wrong = result("a"), [result("b", "failed", False), result("c", first_try=False)]
    assert practice.aim(1200, [right]) == 1200 + practice.UP
    after = practice.aim(1200, [right, *wrong])
    assert after == 1200 + practice.UP - 2 * practice.DOWN
    assert after + practice.EITHER_SIDE < 1200


def test_a_skipped_puzzle_and_a_second_go_change_nothing():
    assert practice.aim(1200, [result("a", "skipped", False)]) == 1200
    assert practice.aim(1200, [result("a", "failed", False), result("a")]) == 1200 - practice.DOWN


def test_after_a_good_move_that_is_not_the_answer_the_next_one_is_as_hard():
    assert practice.aim(1200, [result("a", "good", False)]) == 1200
    assert practice.aim(1200, [result("a", "good", False), result("a", "failed", False)]) == 1200  # the first counts


def test_it_never_leaves_what_the_library_has():
    assert practice.aim(1200, [result(str(n), "failed", False) for n in range(99)]) == practice.LOWEST
    assert practice.aim(1200, [result(str(n)) for n in range(99)]) == practice.HIGHEST


def test_practice_gets_one_puzzle_at_a_time_and_each_only_once(ready):
    made = practice.start()
    assert made["endless"] and made["count"] == 1
    seen = [p["id"] for p in state.get_set_items(made["id"])]
    for have in (1, 2):
        (added,) = practice.more(made["id"], have)
        assert added["id"] not in seen
        seen.append(added["id"])
    # A second window that asks for the same one gets the same one.
    assert [p["id"] for p in practice.more(made["id"], 1)] == seen[1:]


def test_the_practice_of_today_goes_on_and_another_wish_is_another_one(ready):
    made = practice.start()
    assert practice.start()["id"] == made["id"]
    assert practice.start(source="mine")["id"] != made["id"]


def test_a_set_that_ends_gets_no_more(ready):
    built = training.build(count=2)
    assert not state.get_set_summary(built["id"])["endless"]
    assert practice.more(built["id"], 2) is None


def test_a_set_begins_with_the_puzzle_the_player_was_looking_at(ready):
    first = training.pick(training.Wish(3))[-1]["id"]
    picked = [p["id"] for p in training.pick(training.Wish(3, first=first))]
    assert picked[0] == first and len(picked) == len(set(picked)) <= 3
    with pytest.raises(training.TrainingError):
        training.pick(training.Wish(3, first="lichess:nothing"))


def so_many_of_their_own(many: int) -> list[str]:
    """The player has this many puzzles, each from another game, in the order in which they are found."""
    with duckdb.connect(str(config.coach_db())) as con:
        con.execute(
            "CREATE OR REPLACE TABLE puzzles AS SELECT one.* REPLACE (format('mine:{:03d}:7:tactic', n) AS id, "
            "format('{:03d}', n) AS game_id) FROM (FROM puzzles LIMIT 1) one, range(?) t(n)",
            [many],
        )
    return [f"mine:{n:03}:7:tactic" for n in range(many)]


def test_puzzles_that_were_skipped_do_not_hide_those_after_them(ready):
    """They still wait to be solved, so they come first each time that the player's own are asked for."""
    own = so_many_of_their_own(8)
    made = practice.start(source="mine")
    for have in range(1, len(own)):
        last = state.get_set_items(made["id"])[-1]["id"]
        state.record_attempt(last, "skipped", False, 0, 0, 900, made["id"])
        assert len(practice.more(made["id"], have)) == 1
    assert {p["id"] for p in state.get_set_items(made["id"])} == set(own)
    with pytest.raises(training.TrainingError):
        practice.more(made["id"], len(own))


def test_a_long_practice_still_finds_the_oldest_of_their_own(ready):
    *had, oldest = so_many_of_their_own(102)
    there = list(queries.get_puzzles(had).values())
    made = state.create_set("Practice", "", there, goes_on={"source": "mine"})
    assert [p["id"] for p in practice.more(made["id"], len(there))] == [oldest]

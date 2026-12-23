import pytest

from chess_coach import queries, state, training

MISSED = "mine:1:7:missed_chance"


@pytest.fixture
def ready(built):
    state.init()
    return built


def test_a_set_mixes_own_and_library_puzzles_and_stores_it(ready):
    out = training.build(count=3, themes=["mateIn1"], harder=-1)
    stored = state.get_set_items(out["id"])
    assert {p["source"] for p in stored} == {"mine", "lichess"}
    summary = state.list_sets()[0]
    assert (summary["first_fen"], summary["orientation"]) == (stored[0]["fen"], stored[0]["orientation"])


def test_nothing_that_fits_is_said_and_not_faked(ready):
    with pytest.raises(training.TrainingError):
        training.build(themes=["zugzwang"], source="library")


def _set(*ids: str) -> str:
    from chess_coach import queries

    return state.create_set("Test", "Because.", list(queries.get_puzzles(list(ids)).values()))["id"]


def test_a_puzzle_is_asked_without_its_answer(ready):
    out = training.next_puzzle(_set(MISSED))["puzzle"]
    assert out["puzzle_id"] == MISSED and out["ask"].startswith("White to move")
    assert "solution" not in str(out) and "Qxf7" not in str(out)


def test_grading_a_wrong_try_then_the_right_move(ready):
    sid = _set(MISSED)
    wrong = training.answer(sid, MISSED, ["Qf3"])
    assert not wrong["correct"] and "solution" not in wrong
    right = training.answer(sid, MISSED, ["Qxf7#"])
    assert right["correct"] and right["finished"] and not right["first_try"]
    assert state.attempts()[0]["mistakes"] == 1
    with pytest.raises(training.TrainingError):
        training.answer(sid, MISSED, ["Qxf7#"])
    assert training.next_puzzle(sid)["finished"]


def test_an_answer_given_twice_at_once_is_recorded_once(ready, monkeypatch):
    sid = _set(MISSED)
    kept = state.attempts
    monkeypatch.setattr(state, "attempts", lambda: [])  # neither call sees the other's row yet
    assert training.answer(sid, MISSED, ["Qxf7#"]) == training.answer(sid, MISSED, ["Qxf7#"])
    assert len(kept()) == 1


def test_giving_up_shows_the_solution_and_counts_as_failed(ready):
    sid = _set(MISSED)
    out = training.give_up(sid, MISSED)
    assert out["result"] == "failed" and "Qxf7#" in out["solution"]
    assert state.attempts()[0]["result"] == "failed"


def test_illegal_and_empty_answers_are_not_mistakes(ready):
    sid = _set(MISSED)
    for moves in ([], ["Ke5"]):
        with pytest.raises(training.TrainingError):
            training.answer(sid, MISSED, moves)
    training.answer(sid, MISSED, ["Qxf7"])
    assert state.attempts()[0]["first_try"]


def test_the_text_board_is_drawn_from_the_players_side():
    white = training.text_board("8/8/8/8/8/8/8/K6k w - - 0 1", "white").splitlines()
    assert white[7] == "1  K . . . . . . k" and white[8] == "   a b c d e f g h"
    black = training.text_board("8/8/8/8/8/8/8/K6k w - - 0 1", "black").splitlines()
    assert black[0] == "1  k . . . . . . K" and black[8] == "   h g f e d c b a"


def test_theme_names_read_as_words():
    assert [training.theme_name(t) for t in ("rookEndgame", "mateIn2", "fork")] == ["Rook endgame", "Mate in 2", "Fork"]


@pytest.mark.parametrize(
    ("source", "installed", "words"),
    [("mine", True, "own games"), ("library", False, "not installed"), ("library", True, "wider theme")],
)
def test_an_empty_search_says_what_is_missing(ready, monkeypatch, source, installed, words):
    monkeypatch.setattr(training.queries, "library_ready", lambda: installed)
    with pytest.raises(training.TrainingError, match=words):
        training.build(themes=["zugzwang"], source=source)


def test_a_mix_is_filled_from_own_games_when_the_library_is_missing(ready, monkeypatch):
    mine = training.pick(3, source="mine")
    monkeypatch.setattr(training.queries, "search_library", lambda **_: ([], 0))
    assert [p["id"] for p in training.pick(3)] == [p["id"] for p in mine]


def test_a_set_leaves_out_the_position_just_looked_at(ready):
    usual = training.pick(3, themes=["mateIn1"], harder=-1)
    assert usual[0]["id"] == MISSED  # what the player met again after solving it on the home page
    fresh = training.pick(3, themes=["mateIn1"], harder=-1, seen_move=("1", 7))
    assert fresh and not any(p["id"].startswith("mine:1:7:") for p in fresh)
    # It is still better than no set at all.
    only = training.pick(3, themes=["mateIn1"], source="mine", seen_move=("1", 7))
    assert [p["id"] for p in only] == [MISSED]


def test_puzzles_from_one_game_do_not_come_in_a_row():
    puzzles = [{"id": i, "game": {"id": g}} for i, g in enumerate("aaabbc")]
    assert [p["game"]["id"] for p in training._spread(puzzles)] == list("abcaba")


def test_two_sets_on_the_same_thing_have_different_names(ready):
    names = [training.build(count=1, themes=["mateIn1"], source="mine")["title"] for _ in range(3)]
    assert names == ["Mate in 1", "Mate in 1 (2)", "Mate in 1 (3)"]


def test_a_trick_by_name_never_brings_a_position_where_it_must_be_avoided(ready, monkeypatch):
    """A set of mates in two began with the player's own position in which they were about to be mated in two."""
    own = queries.search_my_puzzles(limit=100)
    safe = next(found for found in own if found["puzzle"]["kind"] == "safe_move")
    monkeypatch.setattr(training.queries, "search_my_puzzles", lambda **_: [safe])
    with pytest.raises(training.TrainingError):
        training.pick(1, themes=["mateIn2"], source="mine")
    assert training.pick(1, themes=["defensiveMove"], source="mine") == [safe["puzzle"]]
    assert training.pick(1, themes=["rookEndgame"], source="mine") == [safe["puzzle"]]


def test_a_set_is_found_by_name_or_part_of_it(ready):
    assert training.find_set(None) is None and training.find_set("mates") is None
    made = training.build(1, themes=["mateIn1"], source="mine", title="Mates in one")
    assert training.find_set("mates IN one")["id"] == training.find_set("mates")["id"] == made["id"]
    assert training.find_set(None)["id"] == made["id"] and training.find_set("forks") is None

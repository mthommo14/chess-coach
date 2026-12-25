import pytest

from chess_coach import library, queries, starts, state, training


@pytest.fixture
def ready(built):
    state.init()
    library.index_brilliant(workers=1)
    return built


def test_a_start_says_nothing_of_the_answer(ready):
    found = starts.starts("strong")
    assert found["themes"]
    for theme, one in found["themes"].items():
        puzzle = queries.get_puzzles([one["puzzle_id"]])[one["puzzle_id"]]
        assert theme in puzzle["themes"]
        assert set(one) == {"puzzle_id", "fen", "orientation", "rating", "last_move"}
        assert one["fen"] == puzzle["fen"] and one["last_move"] == puzzle["lead_in"]["uci"]


def test_it_stays_the_same_until_it_was_tried(ready):
    theme, one = next(iter(starts.starts("strong")["themes"].items()))
    assert starts.starts("strong")["themes"][theme] == one
    state.record_attempt(one["puzzle_id"], "failed", False, 1, 0, 1000, None)
    assert starts.starts("strong")["themes"].get(theme) != one


def test_the_library_is_gone_through_again_only_when_something_was_tried(ready, monkeypatch):
    first = starts.starts("strong")
    asked = []
    real = queries.get_puzzles
    monkeypatch.setattr(queries, "get_puzzles", lambda ids: asked.append(ids) or real(ids))
    assert starts.starts("strong") == first and not asked
    state.record_attempt(next(iter(first["themes"].values()))["puzzle_id"], "failed", False, 1, 0, 1000, None)
    assert starts.starts("strong") != first and asked


def test_no_puzzle_is_shown_under_two_names(ready):
    found = starts.starts("strong")
    shown = [one["puzzle_id"] for of_kind in found.values() for one in of_kind.values()]
    assert len(shown) == len(set(shown))


def test_a_set_begins_with_it(ready):
    theme, one = next(iter(starts.starts("strong")["themes"].items()))
    made = training.build(count=3, themes=[theme], level="strong", first=one["puzzle_id"], title="Loose ends")
    assert (made["first_fen"], made["title"]) == (one["fen"], "Loose ends")


def test_the_same_set_is_not_made_twice_before_it_was_tried(ready):
    theme, one = next(iter(starts.starts("strong")["themes"].items()))

    def ask(title="Loose ends"):
        return training.build(count=3, themes=[theme], level="strong", first=one["puzzle_id"], title=title)

    made = ask()
    assert ask()["id"] == made["id"] and ask("Other ends")["id"] != made["id"]
    state.record_attempt(one["puzzle_id"], "failed", False, 1, 0, 1000, made["id"])
    assert ask()["id"] != made["id"]


def test_without_a_library_there_is_none(ready, monkeypatch):
    monkeypatch.setattr(queries, "library_ready", lambda: False)
    assert starts.starts() == {"kinds": {}, "themes": {}}

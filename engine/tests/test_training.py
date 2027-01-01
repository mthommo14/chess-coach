from datetime import UTC, datetime, timedelta

import duckdb
import pytest
import zstandard

from chess_coach import comeback, config, level, library, queries, state, training
from chess_coach.coach import tools
from tests import world

MISSED = "mine:1:7:missed_chance"


@pytest.fixture
def ready(built):
    state.init()
    return built


def pick(count: int, **wish) -> list[dict]:
    return training.pick(training.Wish(count, **wish))


def test_a_set_mixes_own_and_library_puzzles_and_stores_it(ready):
    out = training.build(count=3, themes=["mateIn1"], harder=-1)
    stored = state.get_set_items(out["id"])
    assert {p["source"] for p in stored} == {"mine", "lichess"}
    summary = state.list_sets()[0]
    assert (summary["first_fen"], summary["orientation"]) == (stored[0]["fen"], stored[0]["orientation"])


@pytest.mark.parametrize(
    "mine, others, rated, words",
    [
        (1, 0, [], "It is from your own games."),
        (2, 0, [], "Both are from your own games."),
        (4, 0, [], "All 4 are from your own games."),
        (0, 1, [1500], "It is from a real game on Lichess, rated 1500."),
        (0, 10, [1100, 1400], "All 10 are from real games on Lichess, rated 1100 to 1400."),
        (1, 9, [1100, 1400], "One is from your own games. The other 9 are from Lichess, rated 1100 to 1400."),
        (3, 1, [1100], "3 are from your own games. The other one is from Lichess, rated 1100."),
    ],
)
def test_a_set_says_where_its_puzzles_are_from(mine, others, rated, words):
    assert training._where_from(mine, others, rated) == words


def test_nothing_that_fits_is_said_and_not_faked(ready):
    with pytest.raises(training.TrainingError):
        training.build(themes=["zugzwang"], source="library")


@pytest.fixture
def sixty(ready):
    """A library of 60 puzzles with the same opening, whose answers all count as brilliant."""
    one = world.LIBRARY_ROWS[1]
    csv = "\n".join([world.LIBRARY_HEADER, *(",".join((f"p{n:04}", *one[1:])) for n in range(60))])
    library.csv_path().write_bytes(zstandard.ZstdCompressor().compress(csv.encode()))
    library.import_csv(force=True)
    with duckdb.connect(str(library.brilliant_db())) as con:
        con.execute("CREATE TABLE brilliant (puzzle_id VARCHAR, rating INTEGER, kind VARCHAR, score INTEGER)")
        con.executemany("INSERT INTO brilliant VALUES (?, 900, 'quiet', 5)", [(f"p{n:04}",) for n in range(60)])


@pytest.mark.parametrize("many", [0, 1, 45, 3000])
def test_what_was_tried_is_left_out_and_the_rest_comes_in_the_same_order(sixty, monkeypatch, many):
    def found(tried: set[str]) -> list[list[str]]:
        monkeypatch.setattr(state, "attempted_ids", lambda: tried)
        some, total = queries.search_library(["mateIn1"], limit=100, salt="salt")
        assert total == len(some)
        tagged = queries.library_by_tags(["Kings_Pawn_Game"], "white", 400, 3000, 0, 100, "salt")
        without = [i.removeprefix("lichess:") for i in tried]
        shown = library.some_brilliant("any", 400, 3400, 100, without, "salt")
        return [[p["id"] for p in some], [p["id"] for p in tagged], [f"lichess:{i}" for i in shown]]

    tried = {f"lichess:p{n:04}" for n in range(many)} | {"mine:1:7:missed_chance"}
    everything = found(set())
    assert [len(one) for one in everything] == [60] * 3
    assert found(tried) == [[i for i in one if i not in tried] for one in everything]


@pytest.mark.parametrize("many", [0, 1, 3000])
def test_own_puzzles_that_are_solved_are_left_out(ready, monkeypatch, many):
    everything = [found["puzzle"]["id"] for found in queries.search_my_puzzles()]
    solved = {*everything[:many], *(f"lichess:p{n:04}" for n in range(many))}
    monkeypatch.setattr(state, "solved_ids", lambda: solved)
    assert len(everything) == 3
    assert [found["puzzle"]["id"] for found in queries.search_my_puzzles()] == everything[many:]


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
    assert training.theme_name("mateIn5") == "Mate in 5 or more"  # the longest one that Lichess names


@pytest.mark.parametrize(
    ("source", "installed", "words"),
    [
        ("mine", True, "Choose Both"),
        ("mine", False, "own games has a puzzle like that yet.$"),
        ("library", False, "puzzle library is not on this computer"),
        ("library", True, "wider theme"),
    ],
)
def test_an_empty_search_says_what_is_missing(ready, monkeypatch, source, installed, words):
    monkeypatch.setattr(training.queries, "library_ready", lambda: installed)
    with pytest.raises(training.TrainingError, match=words):
        training.build(themes=["zugzwang"], source=source)


def test_a_mix_is_filled_from_own_games_when_the_library_is_missing(ready, monkeypatch):
    mine = pick(3, source="mine")
    monkeypatch.setattr(training.queries, "search_library", lambda **_: ([], 0))
    assert [p["id"] for p in pick(3)] == [p["id"] for p in mine]


def test_a_set_leaves_out_the_position_just_looked_at(ready):
    usual = pick(3, themes=["mateIn1"], harder=-1)
    assert usual[0]["id"] == MISSED  # what the player met again after solving it on the home page
    fresh = pick(3, themes=["mateIn1"], harder=-1, seen_move=("1", 7))
    assert fresh and not any(p["id"].startswith("mine:1:7:") for p in fresh)
    # It is still better than no set at all.
    only = pick(3, themes=["mateIn1"], source="mine", seen_move=("1", 7))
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
        pick(1, themes=["mateIn2"], source="mine")
    assert pick(1, themes=["defensiveMove"], source="mine") == [safe["puzzle"]]
    assert pick(1, themes=["rookEndgame"], source="mine") == [safe["puzzle"]]


def test_a_set_is_found_by_name_or_part_of_it(ready):
    assert training.find_set(None) is None and training.find_set("mates") is None
    made = training.build(1, themes=["mateIn1"], source="mine", title="Mates in one")
    assert training.find_set("mates IN one")["id"] == training.find_set("mates")["id"] == made["id"]
    assert training.find_set(None)["id"] == made["id"] and training.find_set("forks") is None


# ---------- what comes back ----------


def _at(days: float) -> str:
    return (datetime.now(UTC) + timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")


def _tries(*tries: tuple[float, str, bool]) -> list[dict]:
    return [{"puzzle_id": "p", "created_at": _at(day), "result": result, "first_try": first}
            for day, result, first in tries]  # fmt: skip


@pytest.mark.parametrize(
    ("tries", "wait"),
    [
        ([(-1, "solved", True)], None),  # never went wrong
        ([(0, "failed", False)], 1),
        ([(0, "solved", False)], 1),  # solved in the end is not solved at once
        ([(-1, "failed", False)], 0),
        ([(-3, "failed", False)], -2),
        ([(-3, "failed", False), (-3, "solved", True)], -2),  # again at once proves little
        ([(-3, "failed", False), (0, "skipped", False)], -2),
        ([(-1, "good", False)], None),  # a good move that is not the answer is not wrong
        ([(-3, "failed", False), (0, "good", False)], 1),  # the same wait again
        ([(-13, "failed", False), (-10, "solved", True), (0, "good", False)], 3),
        ([(0, "failed", False), (0, "good", False)], 1),
        ([(-1, "failed", False), (0, "solved", True)], 3),
        ([(-13, "failed", False), (-10, "solved", True), (0, "solved", True)], 7),
        ([(-13, "failed", False), (-10, "solved", True), (0, "failed", False)], 1),  # starts over
        ([(-50, "failed", False), (-45, "solved", True), (-30, "solved", True), (0, "solved", True)], 21),
        ([(-60, "failed", False), *((day, "solved", True) for day in (-55, -50, -30, 0))], None),
    ],
)
def test_a_puzzle_that_went_wrong_comes_back_after_longer_and_longer(tries, wait):
    back = comeback.schedule(_tries(*tries))
    if wait is None:
        assert back == {}
        return
    today = (datetime.now(config.time_zone()) - timedelta(hours=4)).date()
    assert back["p"] == datetime.combine(today + timedelta(days=wait), comeback.MORNING, config.time_zone())
    assert comeback.due(back) == (["p"] if wait <= 0 else [])
    assert comeback.next_after(back) == (None if wait <= 0 else back["p"])


@pytest.mark.parametrize(
    ("wrong", "due"),
    [
        ("2026-12-21T13:00:00Z", "2026-12-21T20:00:00Z"),  # nine in the evening in Perth: from four the next morning on
        ("2026-12-21T15:59:00Z", "2026-12-21T20:00:00Z"),  # a minute before midnight, and not a minute later
        ("2026-12-21T16:30:00Z", "2026-12-21T20:00:00Z"),  # still the same evening
        ("2026-12-21T23:00:00Z", "2026-12-22T20:00:00Z"),  # and seven in the morning is the next day
    ],
)
def test_it_comes_back_in_the_morning_whatever_the_hour_it_went_wrong(wrong, due):
    one = {"puzzle_id": "p", "created_at": wrong, "result": "failed", "first_try": False}
    assert comeback.schedule([one])["p"] == datetime.fromisoformat(due)


def test_what_went_wrong_on_one_day_comes_back_in_the_order_it_was_tried():
    rows = [one | {"puzzle_id": puzzle} for puzzle in "cabc" for one in _tries((-1, "failed", False))]
    older = _tries((-3, "failed", False))
    assert comeback.due(comeback.schedule(rows + older)) == ["p", "a", "b", "c"]


def _went_wrong(monkeypatch, **days: float) -> None:
    """These puzzles were failed so many days ago."""
    rows = [{"puzzle_id": puzzle.replace("_", ":"), "set_id": None, "created_at": _at(-ago), "result": "failed",
             "first_try": 0} for puzzle, ago in days.items()]  # fmt: skip
    monkeypatch.setattr(state, "attempts", lambda: rows)
    monkeypatch.setattr(state, "attempted_ids", lambda: {r["puzzle_id"] for r in rows})


def test_a_set_brings_back_what_is_due_and_says_so(ready, monkeypatch):
    _went_wrong(monkeypatch, lichess_tst01=3)
    out = training.build(5, themes=["mateIn1"], source="library", harder=-1)
    assert [p["id"] for p in state.get_set_items(out["id"])].count("lichess:tst01") == 1
    assert out["rationale"].endswith("1 of them went wrong before and comes back.")
    _went_wrong(monkeypatch, lichess_tst01=0)
    assert "lichess:tst01" not in {p["id"] for p in pick(5, themes=["mateIn1"], harder=-1)}


def test_one_in_five_at_most_comes_back(ready, monkeypatch):
    _went_wrong(monkeypatch, lichess_tst01=3, lichess_tst02=4)
    puzzles = pick(5, themes=["mateIn1"], harder=-1)
    assert [p["id"] for p in puzzles if p["source"] == "lichess"] == ["lichess:tst02"]  # the longest overdue
    assert {p["id"] for p in pick(5, again=True)} == {"lichess:tst01", "lichess:tst02"}
    assert training.build(5, again=True)["title"] == "Puzzles that come back"


def test_only_what_fits_comes_back(ready, monkeypatch):
    _went_wrong(monkeypatch, lichess_tst01=3)
    for other in ({"themes": ["fork"]}, {"source": "mine"}, {"opening": "Sicilian"}, {"level": "club"},
                  {"brilliant": "any"}):  # fmt: skip
        with pytest.raises(training.TrainingError, match="due to come back"):
            pick(5, again=True, **other)
    for same in ({"themes": ["mateIn1"]}, {"pattern": "missed_mate"}, {"opening": "Kings Pawn"}, {"level": "beginner"}):
        assert [p["id"] for p in pick(5, again=True, **same)] == ["lichess:tst01"]


def test_an_own_puzzle_waits_too_unless_there_is_nothing_else(ready, monkeypatch):
    rows = [{"puzzle_id": MISSED, "set_id": None, "created_at": _at(0), "result": "failed", "first_try": 0}]
    monkeypatch.setattr(state, "attempts", lambda: rows)
    assert [p["id"] for p in pick(1, themes=["mateIn1"], source="mine")] == [MISSED]  # better than nothing
    assert MISSED not in {p["id"] for p in pick(3, themes=["mateIn1"], harder=-1)}


def test_the_options_say_what_is_due_and_what_is_next(ready, monkeypatch):
    assert training.coming_back() == {"due": 0, "first": None, "next_at": None, "after_days": 1}
    _went_wrong(monkeypatch, lichess_tst01=3, lichess_tst02=0)
    out = training.coming_back()
    assert out["due"] == 1 and _at(0) < out["next_at"] <= _at(1)


# ---------- the order ----------


def _puzzle(name: str, rating: int | None = None, themes: tuple = (), game: str | None = None, first="Qa1") -> dict:
    return {"id": name, "source": "mine" if game else "lichess", "rating": rating, "themes": list(themes),
            "game": {"id": game} if game else None, "brilliant": None, "acceptable": [],
            "solution": [{"san": first}]}  # fmt: skip


def _order(*puzzles: dict, **wish) -> str:
    return "".join(p["id"] for p in training._in_order(list(puzzles), training.Wish(**wish)))


def test_a_set_goes_from_easier_to_harder_with_own_puzzles_in_between():
    rated = [_puzzle(name, rating) for name, rating in (("c", 1300), ("a", 1100), ("b", 1200), ("d", 1400))]
    assert _order(*rated) == "abcd"
    own = [_puzzle("Q", game="1"), _puzzle("M", game="2", first="Qf7#")]  # a quiet move and a mate in one
    assert _order(*rated, *own) == "aMbcQd"


def test_the_same_idea_does_not_come_twice_in_a_row_when_it_can_be_helped():
    puzzles = [_puzzle("a", 1000, ("fork",)), _puzzle("b", 1010, ("fork",)), _puzzle("c", 1020, ("pin",)),
               _puzzle("d", 1030, ("fork",))]  # fmt: skip
    assert _order(*puzzles) == "acbd"
    assert _order(*puzzles, themes=["fork"]) == "abcd"  # every one has a fork: that is what was asked for


def test_ideas_are_mixed_when_there_are_enough_to_choose_from():
    forks = [_puzzle(f"f{n}", 1000, ("fork",)) for n in range(6)]
    others = [_puzzle("p", 1000, ("pin",)), _puzzle("m", 1000, ("mateIn2", "mate")), _puzzle("x", 1000)]
    chosen = training._varied(forks + others, 6, training.Wish())
    assert [p["id"] for p in chosen] == ["f0", "f1", "p", "m", "x", "f2"]


EVERY = (400, 3000)  # the few puzzles of the test library are far apart


def test_half_of_a_mixed_set_is_on_the_theme_and_nothing_says_which(ready):
    made = training.build(2, themes=["mateIn1"], ratings=EVERY, mixed=True, title="Step")
    puzzles = state.get_set_items(made["id"])
    assert sorted("mateIn1" in p["themes"] for p in puzzles) == [False, True]
    longer = pick(4, themes=["mateIn1"], ratings=EVERY, mixed=True)
    assert [p["source"] for p in longer].count("mine") == 1  # Alex has three from one mistake, and one is enough
    assert made["title"] == "Step" and made["rationale"].endswith("Which ones is for you to find out.")
    assert training._subject(training.Wish(themes=["mateIn1"], mixed=True)) == "Mixed puzzles"
    with pytest.raises(training.TrainingError):
        training.Wish(mixed=True)


def test_a_mixed_set_brings_back_what_is_due_whatever_it_is_about(ready, monkeypatch):
    monkeypatch.setattr(comeback, "due", lambda back: [MISSED])
    ids = [p["id"] for p in pick(5, themes=["mateIn2"], ratings=EVERY, mixed=True)]
    assert MISSED in ids and "lichess:00sHx" in ids and len(ids) == len(set(ids))
    assert MISSED not in [p["id"] for p in pick(5, themes=["mateIn2"], ratings=EVERY)]


def test_a_mixed_set_is_all_on_the_theme_when_there_is_nothing_else(ready):
    made = training.build(2, themes=["opening"], source="mine", mixed=True)  # which all of Alex's puzzles have
    assert made["count"] == 1 and "half" not in made["rationale"]


def test_the_ideas_of_a_mixed_set_take_turns():
    pins = [_puzzle(name, 1000, ("fork", "pin")) for name in "abc"]
    others = [_puzzle(name, 1100, (idea,)) for name, idea in (("x", "fork"), ("y", "skewer"), ("z", "fork"))]
    assert _order(*pins, *others, themes=["pin"], mixed=True) == "axbycz"


def test_the_second_mixed_set_of_a_step_is_not_taken_for_the_first(ready):
    begun = training.build(2, themes=["mateIn1"], ratings=EVERY, mixed=True, title="Step")["id"]
    assert training._unfinished("Step", training.Wish(2, themes=["mateIn1"], mixed=True))["id"] == begun
    assert training._unfinished("Step", training.Wish(2, themes=["skewer"], mixed=True)) is None


def test_each_of_the_two_mixed_sets_of_a_step_goes_on_where_it_was_left(ready):
    """Who left the pins half done and began the skewers got a third set at the next press on the pins."""

    def made(theme: str) -> str:
        puzzles = [_puzzle(f"{theme}{n}", 1000, (theme if n % 2 else "fork",)) for n in range(4)]
        return state.create_set(training.free_title("Step"), "", puzzles, None)["id"]

    def left(theme: str) -> str | None:
        found = training._unfinished("Step", training.Wish(4, themes=[theme], mixed=True))
        return found and found["id"]

    pins, skewers = made("pin"), made("skewer")
    assert (left("pin"), left("skewer")) == (pins, skewers)
    for puzzle in state.get_set_items(pins):
        state.record_attempt(puzzle["id"], "solved", True, 0, 0, 1000, pins)
    assert (left("pin"), left("skewer")) == (None, skewers)


def asked_by_the_coach(name: str, args: dict) -> dict:
    payload, ok = tools.call(next(s for s in tools.specs("app") if s.name == name), args, "s1", board=True)
    assert ok, payload
    return payload


def test_the_coach_makes_nothing_harder_than_suits_the_player_by_naming_a_level(ready, monkeypatch):
    """A child who had said "I am new" asked for easy puzzles, and the coach chose the level "beginner"."""
    bands, three = [], pick(3, themes=["mateIn1"], harder=-1)
    monkeypatch.setattr(training, "pick", lambda wish: bands.append(wish.band) or three)
    level.say("new")
    for args in ({}, {"level": "beginner"}, {"level": "master"}, {"level": "new"}, {"harder": 1}):
        asked_by_the_coach("build_training_set", args)
    assert bands == [(549, 949)] * 4 + [(749, 1149)]
    level.say("club")
    asked_by_the_coach("build_training_set", {"level": "beginner"})
    assert bands[-1] == training.LEVELS["beginner"]


def test_a_search_by_hand_suits_the_player_too(ready):
    level.say("new")
    found = asked_by_the_coach("search_library_puzzles", {"limit": 25})
    assert found["ratings"].startswith("549 to 949") and all(549 <= p["rating"] <= 949 for p in found["puzzles"])
    assert "ratings" not in asked_by_the_coach("search_library_puzzles", {"rating_min": 1200})


def test_the_puzzles_follow_the_level_the_player_says_they_have(ready):
    level.say("new")
    assert training.rating_band() == (549, 949)  # their rating is 1134, so the top of that step
    assert training.Wish(level="strong", harder=1).band == (1900, 2399)
    lows, highs = zip(*training.LEVELS.values(), strict=True)
    assert list(training.LEVELS) == list(level.STEPS) and [low - 1 for low in lows[1:]] == list(highs[:-1])


def test_a_step_begun_again_goes_on_with_the_puzzles_it_has_left(ready):
    begun = training.build(count=1, source="mine", title="Step")["id"]
    assert training.build(count=1, source="mine", title="Step", go_on=True)["id"] == begun
    assert training.build(count=1, source="mine", title="Step")["id"] != begun
    assert training.build(count=1, source="mine", title="Another", go_on=True)["id"] != begun


def test_a_step_that_is_done_begins_with_other_puzzles(ready):
    done = _set(MISSED)
    state.record_attempt(MISSED, "solved", True, 0, 0, 1000, done)
    assert training._unfinished("Test", training.Wish(1)) is None
    left = _set(MISSED)
    assert training._unfinished("Test", training.Wish(1))["id"] == left


def test_a_set_of_quiet_moves_has_no_position_that_a_capture_or_a_check_solves(ready, monkeypatch):
    def made(name: str, first: str, source: str) -> dict:
        game = {"id": name, "move_no": 20} if source == "mine" else None
        return {"id": name, "source": source, "kind": "tactic", "rating": None if game else 1200, "game": game,
                "themes": ["quietMove"], "opening": None, "brilliant": None, "acceptable": [],
                "solution": [{"san": first}]}  # fmt: skip

    own = [made("takes", "Bxh3", "mine"), made("checks", "Qg7+", "mine"), made("calm", "Bd7", "mine")]
    books = [made("grabs", "Nxe5", "lichess"), made("waits", "Kh1", "lichess")]
    monkeypatch.setattr(queries, "search_my_puzzles", lambda **_: [{"puzzle": p} for p in own])
    monkeypatch.setattr(queries, "search_library", lambda **_: (books, len(books)))
    monkeypatch.setattr(training.validate, "is_valid", lambda _: True)
    assert sorted(p["id"] for p in pick(5, pattern="quiet_mistake")) == ["calm", "waits"]
    # A set whose name promises nothing of the kind keeps them all.
    assert len(pick(5, pattern="lost_material")) == 5

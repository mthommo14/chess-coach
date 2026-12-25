"""What `smooth` makes of what a browser wrote down. No browser and no server."""

import copy

import pytest

from loops import book, verdict
from loops.measures import smooth


def at(board: float = 100, **more) -> dict:
    """The board 400 wide at this x, the talk right of it, and whatever else."""
    return {"board": [board, 44, 400, 400], "talk": [board + 420, 44, 300, 800]} | more


def pulled(xs: list[float], widths: list[int], step: int = 8, before: dict | None = None) -> dict:
    trail = [{"w": w, "h": 900, "at": at(x), "before": []} for x, w in zip(xs, widths, strict=True)]
    for n, frames in (before or {}).items():
        trail[n]["before"] = frames
    return {"name": "900 high", "kind": "window", "step": step, "trail": trail}


def by_kind(path: dict) -> dict[str, float]:
    out: dict[str, float] = {}
    for one in (*smooth.moved(path), *smooth.early(path)):
        out[one.kind] = out.get(one.kind, 0) + one.px
    return out


def side(path: dict | None = None) -> dict:
    cost = {
        "layouts": 500,
        "stylings": 400,
        "forced": 300,
        "styled": 90_000,
        "calls": 1_000_000,
        "went": 300,
        "most": [["z", 9]],
    }
    path = path or pulled([100, 96, 92, 88], [1440, 1432, 1424, 1416])
    return {
        "paths": [path],
        "looks": {f"look {n}": {"found": ["soft: pill"], "words": 100, "press": 40} for n in range(10)},
        "fresh": {"1440x900": [at(), at()]},
        "counts": {act: dict(cost) for act in ("window", "edge", "along", "answer")},
        "wrong": [],
    }


def changed(a: dict, b: dict) -> dict[str, str]:
    said = {name: verdict.compare(n)["said"] for name, n in smooth.judged(a, b).items()}
    return {name: one for name, one in said.items() if one != "same"}


# ---------- one thing in one stretch ----------


def test_what_follows_the_hand_is_neither_a_leap_nor_a_wobble():
    assert smooth.travel([100, 96, 92, 88], 16) == ([], 0)
    assert smooth.travel([100], 16) == ([], 0)


def test_a_leap_is_longer_than_the_step_and_a_row_of_squares():
    assert smooth.travel([100, 96, 200, 196], 16) == ([(2, 104)], 0)
    assert smooth.travel([100, 84], 16) == ([], 0)


def test_there_and_back_between_leaps_is_for_nothing():
    assert smooth.travel([100, 105, 100, 105, 100], 16) == ([], 20)
    assert smooth.travel([100, 105, 100, 300, 295, 300], 16) == ([(3, 200)], 20)


def test_going_back_the_way_one_came_is_no_wobble():
    path = pulled([100, 96, 92, 96, 100], [1440, 1432, 1424, 1432, 1440])
    assert smooth.stretches(path) == [(0, 2), (2, 4)]
    assert by_kind(path) == {}


# ---------- a path ----------


def test_a_leap_counts_for_each_edge_and_never_more_than_far():
    path = pulled([100, 96, 1096], [1440, 1432, 1424])
    leaps = smooth.moved(path)
    assert {(one.what, one.px, one.at) for one in leaps} == {
        ("board left", 200, 2), ("board right", 200, 2), ("talk left", 200, 2), ("talk right", 200, 2),
    }  # fmt: skip


def test_a_frame_that_shows_something_else_is_a_flicker():
    path = pulled([100, 96, 92], [1440, 1432, 1424], before={1: [at(100), at(300)], 2: [at(96)]})
    assert [(one.kind, one.at) for one in smooth.early(path)] == [("flicker", 1)]


def test_what_was_there_before_the_step_is_no_flicker():
    assert smooth.early(pulled([100, 96], [1440, 1432], before={1: [at(100)]})) == []


def test_what_is_on_its_way_is_no_flicker_unless_a_window_is_pulled():
    path = pulled([100, 60], [1440, 1432], step=40, before={1: [at(100), at(80)]})
    assert len(smooth.early(path)) == 1
    trail = [{"hand": [n, 0]} | step for n, step in enumerate(path["trail"])]
    hand = path | {"kind": "pull", "trail": [*trail, trail[-1] | {"hand": None, "before": []}]}
    assert smooth.early(hand) == []
    trail[1]["before"] = [at(100), at(140), at(80)]
    assert len(smooth.early(hand)) == 1


def test_a_page_is_judged_by_what_is_its_own():
    path = pulled([100, 96, 500], [1440, 1432, 1424]) | {"kind": "page"}
    assert by_kind(path) == {}
    for step, x in zip(path["trail"], (0, 0, 90), strict=True):
        step["at"]["leaf"] = [x, 0, 800, 900]
    assert by_kind(path) == {"leap": 180}


def test_a_tablet_that_is_turned_may_move_everything():
    assert by_kind(pulled([100, 500], [1024, 768]) | {"kind": "turn"}) == {}


def test_letting_go_moves_nothing():
    trail = [{"hand": [500 + n, 300], "at": at(100 + n), "before": []} for n in (0, 5, 10)]
    path = {"name": "edge", "kind": "pull", "step": 5, "trail": [*trail, {"hand": None, "at": at(110), "before": []}]}
    assert by_kind(path) == {}
    path["trail"][-1]["at"] = at(118)
    assert {one.what for one in smooth.moved(path)} == {
        f"{thing} {edge} when it is let go" for thing in ("board", "talk") for edge in ("left", "right")
    }


def test_what_opens_travels_and_does_not_jump():
    def path(xs: list[float]) -> dict:
        trail = [{"at": {"talk": [x, 44, 300, 800]}, "before": []} for x in xs]
        return {"name": "the talk goes", "kind": "panel", "step": 0, "trail": trail}

    assert by_kind(path([100, 100, 180, 240, 280, 300])) == {}
    assert by_kind(path([100, 100, 300, 300])) == {"leap": 400}  # both sides of it, all at once
    assert by_kind(path([100, 180, 260, 320, 300])) == {"wobble": 80}  # 20 too far and back, both sides


def test_nothing_on_the_table_moves_while_the_coach_writes():
    def path(boards: list[float], rows: list[float]) -> dict:
        trail = [{"at": {"board": [b, 44, 400, 400], "row 1": [600, y, 300, 60]}, "before": []}
                 for b, y in zip(boards, rows, strict=True)]  # fmt: skip
        return {"name": "answer", "kind": "answer", "step": 0, "trail": trail}

    assert by_kind(path([100, 100, 100], [500, 475, 450])) == {}  # the words go up as more come
    assert by_kind(path([100, 103, 103], [500, 475, 450])) == {"stray": 6}
    assert by_kind(path([100, 100, 100], [500, 475, 500])) == {"wobble": 50}
    assert by_kind(path([100, 100, 100], [500, 300, 300])) == {}  # and as fast as they come


# ---------- both sides ----------


def test_the_same_is_the_same():
    assert changed(side(), side()) == {}


def test_a_new_leap_is_worse_and_a_mended_one_is_better():
    leaps = side(pulled([100, 96, 392, 388], [1440, 1432, 1424, 1416]))
    assert changed(side(), leaps) == {"leaps": "worse"}
    assert changed(leaps, side()) == {"leaps": "better"}


def test_a_thing_that_is_taken_away_does_not_stand_still():
    bare = side(pulled([100, 96, 392, 388], [1440, 1432, 1424, 1416]))
    full = copy.deepcopy(bare)
    for step in bare["paths"][0]["trail"]:
        del step["at"]["talk"]
    assert changed(full, bare) == {"leaps": "better", "things on the table": "worse"}


def test_a_place_that_a_fresh_page_has_elsewhere():
    other = side()
    other["fresh"]["1440x900"] = [at(), at(104)]
    assert [(size, thing, far) for size, thing, far in smooth.elsewhere(other["fresh"])] == [
        ("1440x900", "board", 4), ("1440x900", "talk", 4),
    ]  # fmt: skip
    assert changed(side(), other) == {"places that a fresh page has elsewhere": "worse"}
    del other["fresh"]["1440x900"][1]["talk"]
    assert smooth.elsewhere(other["fresh"])[1][1] == "talk is only there when the page is opened"


def test_more_work_for_the_same_is_worse():
    dear = side()
    dear["counts"]["window"]["layouts"] = 700
    assert changed(side(), dear) == {"layouts in a pull": "worse"}


def test_one_path_that_is_missing_is_no_measure():
    other = side()
    other["paths"][0]["name"] = "another"
    with pytest.raises(RuntimeError, match="Only one side has 900 high, another"):
        smooth.judged(side(), other)


def test_time_only_stops_what_a_hand_would_feel():
    one, two = side() | {"slow": {"a pull": [400, 420, 390]}}, side() | {"slow": {"a pull": [600, 610, 640]}}
    assert changed(one, two) == {}
    assert changed(one, two | {"slow": {"a pull": [900, 910, 940]}}) == {"time that nothing moved in a pull": "worse"}


def test_the_worst_steps_are_told_once_and_with_their_place():
    path = pulled([100, 96, 392, 96, 100], [1440, 1432, 1424, 1432, 1440])
    moments = smooth.worst(side(path))
    assert [m["title"] for m in moments] == ["900 high: 1432x900 to 1424x900"]
    assert "leap board left 200" in moments[0]["said"]
    assert "1432x900 to 1424x900" in smooth.in_words(side(path), side())


def test_the_loop_can_be_read():
    loop = book.loop("smooth")
    assert loop.measure == "smooth"
    assert book.allowed("app/src/features/desktop/geometry.ts", loop.may)
    assert not book.allowed("engine/src/chess_coach/api.py", loop.may)

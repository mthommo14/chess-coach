"""What `quick` makes of the numbers it is given. No browser and no server."""

import copy
import sqlite3
from pathlib import Path

import pytest

from loops import book, verdict
from loops.measures import quick, quick_engine

SIZES = {"index.html": [9000, 2048], "_expo/a.js": [400_000, 102_400], "_expo/a.css": [9000, 1024],
         "fonts/f.woff2": [5120, 5120]}  # fmt: skip


def request(path: str, begun: float, ended: float, **more) -> dict:
    return {"method": "GET", "path": path, "kept": False, "begun": begun, "ended": ended, "status": 200} | more


def side() -> dict:
    """A small app: a page, its script and style, and two calls, of which one waits for the other."""
    first = [
        request("/", 0, 400), request("/_expo/a.js", 410, 820), request("/_expo/a.css", 410, 815),
        request("/fonts/f.woff2", 420, 830), request("/api/player", 900, 1310, bytes=512),
        request("/api/games", 1320, 1730, bytes=2048), request("/api/chats", 2000, 2500, bytes=99),
    ]  # fmt: skip
    second = [request("/", 0, 400, status=304), *({**r, "kept": True} for r in first[1:4]), *first[4:6]]
    visit = {"usable": 1800, "words": 50, "press": 10, "wrong": []}
    asked = {"statements": 10, "handed": 5, "scanned": 100, "steps": 200, "opened": 2, "bytes": 512, "said": ["a"] * 10}
    timed = {"routes": {"/api/player": 5.0, "/api/games": 9.0}, "chat": 100.0, "start": 900.0, "hosted": 1500.0}
    return {
        "sizes": copy.deepcopy(SIZES),
        "visits": {
            "first": visit | {"requests": first}, "second": visit | {"requests": second},
            "pages": {"play": visit | {"requests": first[4:]}, "games": visit | {"requests": first[4:6]}},
        },
        "counts": {
            "routes": {r: {"first": dict(asked), "again": dict(asked)} for r in ("/api/player", "/api/games")},
            "chat": {"first": dict(asked, statements=40)}, "modules": 700,
        },
        "starts": {"start": {"modules": 500}, "hosted": {"modules": 600}},
        "times": [copy.deepcopy(timed) for _ in range(3)],
    }  # fmt: skip


def said(a: dict, b: dict) -> dict[str, str]:
    return {name: verdict.compare(n)["said"] for name, n in quick.judged(a, b).items()}


def changed(a: dict, b: dict) -> dict[str, str]:
    return {name: one for name, one in said(a, b).items() if one != "same"}


def test_the_same_is_the_same():
    assert changed(side(), side()) == {}


def test_what_waits_for_what():
    first = side()["visits"]["first"]
    assert quick.trips(first["requests"], first["usable"]) == 4  # page, script, player, games; the chats come later
    assert quick.trips(first["requests"], 850) == 2
    assert quick.trips([], 100) == 0


def test_only_what_is_on_its_way_counts():
    seen = quick.visited(side()["visits"]["first"], SIZES)
    assert (seen["code"], seen["requests"], seen["trips"]) == (103, 7, 4)
    assert seen["rest"] == pytest.approx(5 + (512 + 2048 + 99) / 1024)
    again = quick.visited(side()["visits"]["second"], SIZES)
    assert (again["code"], again["requests"]) == (0, 3)
    assert again["rest"] == pytest.approx(2.5)  # the page itself is only asked about


def test_a_file_that_is_asked_for_twice_comes_once():
    visit = side()["visits"]["first"]
    more = [request("/fonts/f.woff2", 500, 830), request("/api/player", 1400, 1500, bytes=512)]
    seen, was = (quick.visited(visit | {"requests": [*visit["requests"], *some]}, SIZES) for some in (more, []))
    assert (seen["requests"], seen["rest"]) == (was["requests"] + 1, was["rest"] + 0.5)


def test_a_question_that_comes_by_the_clock_is_not_counted():
    visit = side()["visits"]["first"]
    slow = visit | {"requests": [*visit["requests"], *(request("/api/health", at, at + 9, bytes=9) for at in (1, 6e3))]}
    assert quick.visited(slow, SIZES)["requests"] == quick.visited(visit, SIZES)["requests"] + 1
    assert len(quick.calls(slow)) == len(quick.calls(visit)) + 1


def test_a_board_without_its_pieces_is_not_there_yet():
    visit = side()["visits"]["first"]
    late = visit | {"requests": [*visit["requests"], request("/pieces/a/wK.svg", 1740, 2900)]}
    assert quick.visited(late, SIZES)["trips"] == quick.visited(visit, SIZES)["trips"] + 1


def test_a_board_that_cannot_be_used_is_no_visit():
    with pytest.raises(RuntimeError, match="never became"):
        quick.visited(side()["visits"]["first"] | {"usable": None}, SIZES)


def test_a_smaller_script_is_better_and_a_larger_one_is_worse():
    small = side()
    small["sizes"]["_expo/a.js"][1] -= 5000
    assert changed(side(), small) == {
        "page, script and style of a first visit": "better", "the page and all script of the app": "better",
    }  # fmt: skip
    assert changed(small, side())["page, script and style of a first visit"] == "worse"


def test_a_statement_more_on_one_address_is_seen_even_when_the_sum_falls():
    other = side()
    other["counts"]["routes"]["/api/player"]["again"]["statements"] = 14
    other["counts"]["routes"]["/api/games"]["again"]["statements"] = 1
    other["counts"]["routes"]["/api/games"]["first"]["statements"] = 1
    assert changed(side(), other) == {
        "statements for all addresses": "better", "most statements that one address asks more": "worse",
    }  # fmt: skip
    assert quick.dearer(side()["counts"], other["counts"]) == {"/api/player": 4}


def test_an_address_that_goes_away_is_no_gain():
    less = side()
    del less["counts"]["routes"]["/api/games"]
    assert changed(side(), less) == {"addresses that went away": "worse"}


def test_loading_later_what_the_first_page_needs_is_no_gain_there():
    lazy = side()
    lazy["starts"]["start"]["modules"] = 300
    lazy["counts"]["modules"] = 720
    assert changed(side(), lazy) == {
        "modules at the start": "better", "modules once the first page is answered": "worse",
    }  # fmt: skip


def test_time_alone_only_stops_what_is_much_slower():
    slower = side()
    for n, turn in enumerate(slower["times"]):
        turn["routes"]["/api/games"] *= 1.3 + n / 100
    assert changed(side(), slower) == {}
    for n, turn in enumerate(slower["times"]):
        turn["routes"]["/api/games"] *= 3 + n / 100
    assert changed(side(), slower) == {"time of all addresses": "worse"}


def test_an_empty_page_is_no_gain():
    bare = side()
    bare["visits"]["pages"]["games"]["words"] = 5
    assert changed(side(), bare) == {"words and buttons on the pages": "worse"}


def test_sqlite_is_counted_from_outside(monkeypatch):
    monkeypatch.setattr(sqlite3, "connect", sqlite3.connect)
    import duckdb

    monkeypatch.setattr(duckdb, "connect", duckdb.connect)
    count = quick_engine.Count()
    quick_engine.counted(count)
    con = sqlite3.connect(":memory:")
    con.execute("CREATE TABLE t (x INTEGER)")
    con.executemany("INSERT INTO t VALUES (?)", [(n,) for n in range(20)])
    count.take()
    assert len(con.execute("SELECT x FROM t WHERE x > 4").fetchall()) == 15
    assert [r[0] for r in con.execute("SELECT x FROM t LIMIT 3")] == [0, 1, 2]
    told = count.take()
    assert (told["statements"], told["handed"]) == (2, 18)
    assert told["steps"] > 0

    duck = duckdb.connect(":memory:")
    duck.execute("CREATE TABLE d AS SELECT range AS x FROM range(1000)")
    count.take()
    assert duck.execute("SELECT count(*) FROM d WHERE x % 2 = 0").fetchone() == (500,)
    duck.close()
    told = count.take()
    assert (told["statements"], told["handed"], told["scanned"]) == (1, 1, 1000)
    with pytest.raises(RuntimeError, match="not counted yet"):
        _ = quick_engine.duck(duckdb.connect(":memory:"), count).sql


def test_the_loop_can_be_read():
    loop = book.loop("quick")
    assert loop.measure == "quick"
    assert (Path(book.HERE) / "measures" / f"{loop.measure}.py").exists()
    assert book.allowed("engine/src/chess_coach/desktop.py", loop.may)
    assert not book.allowed("loops/measures/quick.py", loop.may)

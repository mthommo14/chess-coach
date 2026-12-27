"""Who has a slot for a heavy command, and who is next."""

import os
import threading
import time

import pytest

from loops import heavy, places


@pytest.fixture(autouse=True)
def _own(tmp_path, monkeypatch):
    monkeypatch.setattr(places, "STATE", tmp_path)
    monkeypatch.setattr(heavy, "LOOKS", 0.01)


def ask(name: str, how_many: int, had: list[str], go_on: threading.Event) -> threading.Thread:
    def hold() -> None:
        with heavy.slots(how_many):
            had.append(name)
            go_on.wait(10)

    thread = threading.Thread(target=hold, daemon=True)
    thread.start()
    time.sleep(0.1)
    return thread


def test_two_at_once_and_no_more():
    had, end = [], threading.Event()
    threads = [ask(name, 1, had, end) for name in ("one", "two", "three")]
    assert had == ["one", "two"]
    end.set()
    for thread in threads:
        thread.join(10)
    assert had == ["one", "two", "three"]
    assert list(places.STATE.iterdir()) == []


def test_whoever_wants_both_is_not_passed_by_those_who_came_later():
    had, first, second, end = [], threading.Event(), threading.Event(), threading.Event()
    threads = [ask("one", 1, had, first), ask("two", 1, had, second), ask("both", 2, had, end)]
    threads.append(ask("later", 1, had, end))
    first.set()
    threads[0].join(10)
    time.sleep(0.1)
    assert had == ["one", "two"]  # a slot is free, and it is kept for the one who asked before
    second.set()
    threads[1].join(10)
    time.sleep(0.2)
    assert had == ["one", "two", "both"]
    end.set()
    for thread in threads:
        thread.join(10)
    assert had[-1] == "later"


def test_somebody_who_went_away_while_waiting_is_not_waited_for():
    gone = places.STATE / "heavy-wait-1-1"
    gone.touch()
    os.utime(gone, (time.time() - 2 * heavy.GONE,) * 2)
    had, end = [], threading.Event()
    thread = ask("one", 1, had, end)
    assert had == ["one"] and not gone.exists()
    end.set()
    thread.join(10)


def test_a_slot_that_somebody_else_has_by_now_is_left_alone():
    with heavy.slots(1):
        slot = places.STATE / "heavy-1.lock"
        slot.write_text("1 another command", encoding="utf-8")
    assert slot.read_text(encoding="utf-8") == "1 another command"

"""Who has a slot for a heavy command, and who is next."""

import os
import subprocess
import sys
import threading
import time

import pytest

from loops import heavy, places


@pytest.fixture(autouse=True)
def _own(tmp_path, monkeypatch):
    monkeypatch.setattr(places, "STATE", tmp_path)
    monkeypatch.setattr(heavy, "LOOKS", 0.01)


def until(what) -> None:
    end = time.monotonic() + 60
    while not what():
        assert time.monotonic() < end, "it did not happen"
        time.sleep(0.01)


def ask(name: str, how_many: int, had: list[str], go_on: threading.Event, queues: bool = False) -> threading.Thread:
    """Comes back when this one has its slots, or with `queues` when it stands in the queue for them."""

    def hold() -> None:
        with heavy.slots(how_many):
            had.append(name)
            go_on.wait(60)

    thread = threading.Thread(target=hold, daemon=True)
    waiting = set(places.STATE.glob("heavy-wait-*"))
    thread.start()
    until(lambda: name in had or (queues and set(places.STATE.glob("heavy-wait-*")) - waiting))
    return thread


def test_two_at_once_and_no_more():
    had, end = [], threading.Event()
    threads = [ask("one", 1, had, end), ask("two", 1, had, end), ask("three", 1, had, end, queues=True)]
    time.sleep(0.1)
    assert had == ["one", "two"]
    end.set()
    for thread in threads:
        thread.join(60)
    assert had == ["one", "two", "three"]
    assert list(places.STATE.iterdir()) == []


def test_whoever_wants_both_is_not_passed_by_those_who_came_later():
    had, first, second, end = [], threading.Event(), threading.Event(), threading.Event()
    threads = [ask("one", 1, had, first), ask("two", 1, had, second)]
    threads += [ask("both", 2, had, end, queues=True), ask("later", 1, had, end, queues=True)]
    first.set()
    threads[0].join(60)
    time.sleep(0.1)
    assert had == ["one", "two"]  # a slot is free, and it is kept for the one who asked before
    second.set()
    threads[1].join(60)
    until(lambda: had[2:] == ["both"])
    end.set()
    for thread in threads:
        thread.join(60)
    assert had[-1] == "later"


def test_somebody_who_went_away_while_waiting_is_not_waited_for():
    gone = places.STATE / "heavy-wait-1-1"
    gone.touch()
    os.utime(gone, (time.time() - 2 * heavy.GONE,) * 2)
    had, end = [], threading.Event()
    thread = ask("one", 1, had, end)
    assert had == ["one"] and not gone.exists()
    end.set()
    thread.join(60)


def test_a_slot_that_somebody_else_has_by_now_is_left_alone():
    with heavy.slots(1):
        slot = places.STATE / "heavy-1.lock"
        slot.write_text("1 another command", encoding="utf-8")
    assert slot.read_text(encoding="utf-8") == "1 another command"


@pytest.fixture
def ended() -> int:
    """The number of a program that is over."""
    program = subprocess.Popen([sys.executable, "-c", "import os; print(os.getpid())"], stdout=subprocess.PIPE)
    return int(program.communicate()[0])


def test_the_slot_of_a_program_that_was_stopped_is_free_at_once(ended):
    for n in range(1, heavy.SLOTS + 1):
        (places.STATE / f"heavy-{n}.lock").write_text(f"{ended} pytest -q", encoding="utf-8")
    had, end = [], threading.Event()
    thread = ask("one", heavy.SLOTS, had, end)
    end.set()
    thread.join(60)
    assert had == ["one"]


def test_a_lock_is_taken_over_from_a_program_that_is_gone_and_from_no_other(ended):
    lock = places.STATE / "build.lock"
    lock.write_text(str(ended), encoding="utf-8")
    with places.locked("build", patience=0):
        assert lock.read_text(encoding="utf-8") == str(os.getpid())
    assert not lock.exists()

    lock.write_text(str(os.getppid()), encoding="utf-8")  # one that is at work, and has been for long
    os.utime(lock, (time.time() - places.HUNG / 2,) * 2)
    before = (places._began(os.getppid()) or 0) > lock.stat().st_mtime  # did that program begin after the lock?
    if not before:
        with pytest.raises(TimeoutError), places.locked("build", patience=0):
            pass
        assert lock.exists()


def test_a_later_program_with_the_same_number_does_not_hold_the_lock():
    lock = places.STATE / "build.lock"
    lock.write_text(str(os.getpid()), encoding="utf-8")
    assert not places.left_behind(lock)
    os.utime(lock, (time.time() - 30 * 86400,) * 2)  # written before this program began
    assert places.left_behind(lock) == (os.name == "nt")


def test_whoever_took_the_lock_over_keeps_it():
    lock = places.STATE / "build.lock"
    with places.locked("build"):
        lock.write_text("1", encoding="utf-8")
    assert lock.read_text(encoding="utf-8") == "1"

"""Runs one heavy command, such as a build or all the tests, while at most one other heavy command runs beside it.

    python loops/heavy.py <command> [args ...]
    python loops/heavy.py --alone <command> [args ...]      nothing heavy beside it, for a measure of time

On Windows it also asks for the fast cores for that command and everything it starts: programs without a window get the
slow ones, which are 5 to 30 times slower.
"""

import contextlib
import os
import shutil
import subprocess
import sys
import threading
import time
from collections.abc import Iterator
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loops import places

HELD = "LOOPS_SLOTS_HELD"  # how many the command around this one has, so that a build inside of a walk does not wait
SLOTS = 2
LONGEST = 45 * 60  # seconds after which a slot counts as left behind
LOOKS = 3  # seconds between two looks for a free slot
GONE = 60  # seconds without a look, and whoever waited is not there any more


def _is_next(ticket: Path) -> bool:
    """Whether nobody asked before. Without this, whoever had a slot and wants it again takes it before the others look,
    and whoever wants both never gets the second."""
    for other in sorted(ticket.parent.glob("heavy-wait-*")):
        if other == ticket:
            return True
        with contextlib.suppress(OSError):
            if time.time() - other.stat().st_mtime < GONE:
                return False
            other.unlink()
    return True


def _give_back(slot: Path) -> None:
    """Takes the lock away, but not that of somebody else, who got the slot when it had been held for too long."""
    for _ in range(20):
        try:
            if slot.read_text(encoding="utf-8").split(" ")[0] == str(os.getpid()):
                slot.unlink()
            return
        except FileNotFoundError:
            return
        except PermissionError:  # somebody looks at it
            time.sleep(0.1)


@contextlib.contextmanager
def slots(how_many: int) -> Iterator[None]:
    """Holds so many of the slots, first come, first served. Whoever wants both waits for the first and keeps it while
    waiting for the second."""
    held: list[Path] = []
    ticket = places.STATE / f"heavy-wait-{time.time_ns()}-{os.getpid()}"
    try:
        ticket.parent.mkdir(parents=True, exist_ok=True)
        while len(held) < how_many:
            ticket.touch()
            if not _is_next(ticket):
                time.sleep(LOOKS)
                continue
            for n in range(1, SLOTS + 1):
                slot = places.STATE / f"heavy-{n}.lock"
                if slot in held:
                    continue
                with contextlib.suppress(OSError):
                    if places.left_behind(slot) or time.time() - slot.stat().st_mtime > LONGEST:
                        slot.unlink()
                with contextlib.suppress(FileExistsError, PermissionError):  # the second while it goes away
                    with slot.open("x", encoding="utf-8") as f:
                        f.write(f"{os.getpid()} {' '.join(sys.argv[1:])[:200]}")
                    held.append(slot)
                    break
            else:
                time.sleep(LOOKS)
        ticket.unlink(missing_ok=True)
        yield
    finally:
        ticket.unlink(missing_ok=True)
        for slot in held:
            _give_back(slot)


@contextlib.contextmanager
def turn() -> Iterator[None]:
    """One slot for several heavy commands after each other, so that they wait once and not each time."""
    if os.environ.get(HELD):
        yield
        return
    with slots(1):
        os.environ[HELD] = "1"
        try:
            yield
        finally:
            del os.environ[HELD]


def fast(process: subprocess.Popen, over: threading.Event) -> None:
    """Asks for full speed for the process and all it starts, until it is over. No setting of Windows is changed."""
    from chess_coach import fullspeed

    fullspeed.ask()
    fullspeed.ask_for_all(process.pid, over)


def run(command: list[str], alone: bool = False) -> int:
    command = [shutil.which(command[0]) or command[0], *command[1:]]
    want, have = SLOTS if alone else 1, int(os.environ.get(HELD, 0))
    with slots(max(0, want - have)):
        env = os.environ | {HELD: str(max(want, have))}
        process, over = subprocess.Popen(command, env=env), threading.Event()
        if os.name == "nt":
            threading.Thread(target=fast, args=(process, over), daemon=True).start()
        try:
            return process.wait()
        finally:
            over.set()


if __name__ == "__main__":
    args = sys.argv[1:]
    alone = args[:1] == ["--alone"]
    if not args[alone:]:
        sys.exit(__doc__)
    sys.exit(run(args[alone:], alone))

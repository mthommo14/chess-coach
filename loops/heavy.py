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

SLOTS = 2
LONGEST = 45 * 60  # seconds after which a slot counts as left behind


@contextlib.contextmanager
def slots(how_many: int) -> Iterator[None]:
    """Holds so many of the slots. Whoever wants both waits for the first and keeps it while waiting for the second."""
    held: list[Path] = []
    try:
        while len(held) < how_many:
            for n in range(1, SLOTS + 1):
                slot = places.STATE / f"heavy-{n}.lock"
                if slot in held:
                    continue
                slot.parent.mkdir(parents=True, exist_ok=True)
                with contextlib.suppress(OSError):
                    if time.time() - slot.stat().st_mtime > LONGEST:
                        slot.unlink()
                with contextlib.suppress(FileExistsError):
                    with slot.open("x") as f:
                        f.write(f"{os.getpid()} {' '.join(sys.argv[1:])[:200]}")
                    held.append(slot)
                    break
            else:
                time.sleep(3)
        yield
    finally:
        for slot in held:
            slot.unlink(missing_ok=True)


def family(root: int) -> set[int]:
    """The process and everything it started, from Windows' own list of processes."""
    import ctypes
    from ctypes import wintypes

    class Entry(ctypes.Structure):  # PROCESSENTRY32
        _fields_ = (
            ("size", wintypes.DWORD), ("usage", wintypes.DWORD), ("pid", wintypes.DWORD), ("heap", ctypes.c_size_t),
            ("module", wintypes.DWORD), ("threads", wintypes.DWORD), ("parent", wintypes.DWORD),
            ("priority", wintypes.LONG), ("flags", wintypes.DWORD), ("exe", ctypes.c_char * 260),
        )  # fmt: skip

    kernel = ctypes.WinDLL("kernel32")
    kernel.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
    kernel.Process32First.argtypes = kernel.Process32Next.argtypes = (wintypes.HANDLE, ctypes.POINTER(Entry))
    snapshot, entry = kernel.CreateToolhelp32Snapshot(2, 0), Entry()  # 2: the processes
    entry.size = ctypes.sizeof(Entry)
    children: dict[int, list[int]] = {}
    more = kernel.Process32First(snapshot, ctypes.byref(entry))
    while more:
        children.setdefault(entry.parent, []).append(entry.pid)
        more = kernel.Process32Next(snapshot, ctypes.byref(entry))
    kernel.CloseHandle(snapshot)
    out, todo = set(), [root]
    while todo:
        if (pid := todo.pop()) not in out:
            out.add(pid)
            todo += children.get(pid, [])
    return out


def fast(process: subprocess.Popen, over: threading.Event) -> None:
    """Asks for full speed for the process and all it starts, until it is over. No setting of Windows is changed."""
    from chess_coach import fullspeed

    fullspeed.ask()
    done: set[int] = set()
    while not over.is_set():
        for pid in family(process.pid) - done:
            fullspeed.ask(pid)
            done.add(pid)
        over.wait(1)


def run(command: list[str], alone: bool = False) -> int:
    command = [shutil.which(command[0]) or command[0], *command[1:]]
    with slots(SLOTS if alone else 1):
        process, over = subprocess.Popen(command), threading.Event()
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

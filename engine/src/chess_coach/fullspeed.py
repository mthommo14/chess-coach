"""Asking Windows to run a process at full speed, and leaving that to others.

Windows takes a process without a window for background work and keeps it on the processor's slow cores, even when the
fast ones have nothing to do. The server, its jobs and Stockfish have no window, and somebody waits for them. On the
laptop this was found on, the same search took 19 seconds like that and 0.7 after asking.

It is asked for one process at a time, ends with it, and changes no setting. A process it starts has to be asked for
again. Linux and macOS have no such rule.

The checks start many programs that do not ask for themselves, such as Jest's. `python -m chess_coach.fullspeed <pid>`
asks for a process and everything it starts, until it ends.
"""

import os
import subprocess
import sys
import threading

_POWER_THROTTLING = 4  # ProcessPowerThrottling, in PROCESS_INFORMATION_CLASS
_EXECUTION_SPEED = 1  # PROCESS_POWER_THROTTLING_EXECUTION_SPEED
_SET_INFORMATION = 0x0200  # PROCESS_SET_INFORMATION, the right to do it


def ask(pid: int | None = None) -> bool:
    """Ask for this process, or the one named. False where it cannot be asked; the process then runs as it did."""
    if sys.platform != "win32":
        return False
    import ctypes
    from ctypes import wintypes

    class State(ctypes.Structure):  # PROCESS_POWER_THROTTLING_STATE
        _fields_ = (("version", wintypes.ULONG), ("control", wintypes.ULONG), ("state", wintypes.ULONG))

    kernel = ctypes.WinDLL("kernel32")
    kernel.OpenProcess.restype = wintypes.HANDLE
    handle = wintypes.HANDLE(kernel.OpenProcess(_SET_INFORMATION, False, pid or os.getpid()))
    if not handle:
        return False
    try:
        # What `control` names is decided here and not by Windows, and a `state` of 0 says: do not slow it down.
        wanted = State(1, _EXECUTION_SPEED, 0)
        return bool(
            kernel.SetProcessInformation(handle, _POWER_THROTTLING, ctypes.byref(wanted), ctypes.sizeof(wanted))
        )
    finally:
        kernel.CloseHandle(handle)


def step_back() -> None:
    """Have this process, and all it starts from now on, get only the time that nobody else wants. That is another
    matter than the slow cores: when nobody wants any, it is as fast as before."""
    if sys.platform != "win32":
        os.nice(10)
        return
    import ctypes
    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32")
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.SetPriorityClass(wintypes.HANDLE(kernel.GetCurrentProcess()), subprocess.BELOW_NORMAL_PRIORITY_CLASS)


def ask_for_all(root: int, over: threading.Event) -> None:
    """Ask for the process and all it starts, until it has ended or `over` is set."""
    asked: set[int] = set()
    while sys.platform == "win32" and not over.is_set() and (there := family(root)):
        asked &= there  # Windows gives the number of a process that has ended to another one
        asked |= {pid for pid in there - asked if ask(pid)}
        over.wait(LOOKS)


LOOKS = 0.3  # seconds between two looks for what was started, which take some milliseconds each


def family(root: int) -> set[int]:
    """The process and everything it started, from Windows' own list. Nothing when it has ended."""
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
    there = set()
    more = kernel.Process32First(snapshot, ctypes.byref(entry))
    while more:
        there.add(entry.pid)
        children.setdefault(entry.parent, []).append(entry.pid)
        more = kernel.Process32Next(snapshot, ctypes.byref(entry))
    kernel.CloseHandle(snapshot)
    out: set[int] = set()
    todo = [root] if root in there else []
    while todo:
        if (pid := todo.pop()) not in out:
            out.add(pid)
            todo += children.get(pid, [])
    return out


if __name__ == "__main__":
    ask()
    ask_for_all(int(sys.argv[1]), threading.Event())

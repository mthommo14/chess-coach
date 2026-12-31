"""Asking Windows to run a process at full speed, and leaving that to others.

Windows takes a process without a window for background work and keeps it on the processor's slow cores, even when the
fast ones have nothing to do. The server, its jobs and Stockfish have no window, and somebody waits for them. On the
laptop this was found on, the same search took 19 seconds like that and 0.7 after asking.

It is asked for one process at a time, ends with it, and changes no setting. A process it starts has to be asked for
again. Linux and macOS have no such rule.
"""

import os
import subprocess
import sys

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

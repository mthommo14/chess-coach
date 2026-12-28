"""Windows keeps a process without a window on its slow cores unless it is asked not to."""

import subprocess
import sys

import chess
import pytest

from chess_coach import fullspeed, stockfish


def asked(pid: int) -> bool:
    """What Windows has on record for the process: that its speed is not to be managed, and is not held back."""
    import ctypes
    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32")
    kernel.OpenProcess.restype = wintypes.HANDLE
    handle = wintypes.HANDLE(kernel.OpenProcess(0x1000, False, pid))  # PROCESS_QUERY_LIMITED_INFORMATION
    state = (wintypes.ULONG * 3)(1, 0, 0)
    assert kernel.GetProcessInformation(handle, 4, ctypes.byref(state), ctypes.sizeof(state))
    kernel.CloseHandle(handle)
    return state[1] == 1 and state[2] == 0


@pytest.mark.skipif(sys.platform != "win32", reason="only Windows does this")
def test_stockfish_and_the_command_line_are_asked_for(monkeypatch):
    """Stockfish before its first word: on the slow cores the start alone can take longer than anybody waits for it."""
    greet, before = chess.engine.UciProtocol.initialize, []

    async def initialize(process):
        before.append(asked(process.transport.get_pid()))
        await greet(process)

    monkeypatch.setattr(chess.engine.UciProtocol, "initialize", initialize)
    engine = stockfish.Engine()
    try:
        engine.analyse(chess.Board(), chess.engine.Limit(depth=1))
        assert before == [True] and asked(engine._process.transport.get_pid())
    finally:
        engine.quit()
    code = "import os\nfrom chess_coach import fullspeed\nprint(fullspeed.ask(), os.getpid(), flush=True)\ninput()"
    child = subprocess.Popen([sys.executable, "-c", code], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    done, pid = child.stdout.readline().split()
    assert done == "True" and asked(int(pid))
    child.communicate("\n")


def test_a_process_that_is_gone_or_another_system_is_left_alone(monkeypatch):
    assert fullspeed.ask(2**22 + 1) is False
    monkeypatch.setattr(sys, "platform", "linux")
    assert fullspeed.ask() is False

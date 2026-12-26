"""What `tidy` puts into pytest: which lines each test runs, another order, and one planted fault.

It is loaded with `-p tidy_pytest` and told what to do by a file that TIDY names:

    {"out": FILE, "under": [folders], "record": true, "order": 7, "fault": {"file": ..., "text": ...},
     "only": [ids], "whole": [files],          without `only`, every test of the files that pytest was given
     "needs": true}                            only says which fixtures each test uses

The planted text takes the place of the file in memory. Nothing in the checkout is written, so a run that is stopped
leaves no fault behind.
"""

import ctypes
import json
import os
import random
import socket
import sys
import threading
import time
from importlib.machinery import SourceFileLoader
from pathlib import Path

import pytest

TOLD = json.loads(Path(os.environ["TIDY"]).read_text(encoding="utf-8"))
UNDER = tuple(os.path.normcase(os.path.abspath(f)) + os.sep for f in TOLD.get("under", ()))
FAULT = TOLD.get("fault") or {}
FAULTY = os.path.normcase(os.path.abspath(FAULT["file"])) if FAULT else ""

MEMORY = 3 * 2**30  # bytes that a run with a fault may hold
sleep = time.sleep  # a test may put its own in this place, and would find what is slept here

watch = sys.monitoring
hit: set[tuple[str, int]] = set()  # what ran since it was last emptied
now: dict = {}  # the test that runs
made: dict[str, set[tuple[str, int]]] = {}  # what ran while a fixture was made that several tests share
needs: dict[str, list[str]] = {}  # the fixtures of each test
out = open(TOLD["out"], "w", encoding="utf-8", buffering=1)  # noqa: SIM115  a line for each test, also when it is stopped


def _ran(code, line):
    hit.add((code.co_filename, line))
    return watch.DISABLE  # once is enough, until the next test


def _listen(code) -> None:
    watch.set_local_events(watch.COVERAGE_ID, code, watch.events.LINE)
    for inner in code.co_consts:
        if hasattr(inner, "co_code"):
            _listen(inner)


_get_code = SourceFileLoader.get_code


def get_code(self, name):
    here = os.path.normcase(os.path.abspath(self.path))
    code = compile(FAULT["text"], self.path, "exec", dont_inherit=True) if here == FAULTY else _get_code(self, name)
    if TOLD.get("record") and here.startswith(UNDER) and code is not None:
        _listen(code)
    return code


if TOLD.get("record"):
    watch.use_tool_id(watch.COVERAGE_ID, "tidy")
    watch.register_callback(watch.COVERAGE_ID, watch.events.LINE, _ran)
SourceFileLoader.get_code = get_code


_look_up = socket.getaddrinfo


def look_up(host, *args, **kw):
    """Nothing outside this computer has an address here."""
    if host in (None, "", "localhost", "127.0.0.1", "::1", b"localhost", b"127.0.0.1", "0.0.0.0", "testserver"):
        return _look_up(host, *args, **kw)
    raise socket.gaierror(11001, f"{host} is outside this computer")


socket.getaddrinfo = look_up


def _bits() -> dict[str, str]:
    """The lines that ran, for each file one number whose bits are its lines."""
    out: dict[str, int] = {}
    for file, line in list(hit):
        out[file] = out.get(file, 0) | (1 << line)
    hit.clear()
    return {file: f"{bits:x}" for file, bits in out.items()}


def pytest_collection_modifyitems(items):
    needs.update({i.nodeid: i.fixturenames for i in items})
    if TOLD.get("needs"):
        for name, fixtures in needs.items():
            _tell(test=name, needs=fixtures)
        items.clear()
    if (only := TOLD.get("only")) is not None:
        place, whole = {name: n for n, name in enumerate(only)}, set(TOLD.get("whole", ()))
        items[:] = sorted((i for i in items if i.nodeid in place or i.nodeid.split("::")[0] in whole),
                          key=lambda i: place.get(i.nodeid, -1))  # fmt: skip
    if (order := TOLD.get("order")) is not None:
        draw, files = random.Random(order), {}
        for item in items:
            files.setdefault(item.nodeid.split("::")[0], []).append(item)
        for name in (names := sorted(files)):
            draw.shuffle(files[name])
        draw.shuffle(names)
        items[:] = [item for name in names for item in files[name]]


def _spent():
    """Tells what this process and all it starts have used of the processor, in seconds. On Windows a job counts it."""
    if os.name != "nt":
        import resource

        both = resource.RUSAGE_SELF, resource.RUSAGE_CHILDREN
        return lambda: sum(u.ru_utime + u.ru_stime for u in map(resource.getrusage, both))
    kernel, told = (
        ctypes.WinDLL("kernel32"),
        (ctypes.c_int64 * 6)(),
    )  # what was used in the code and in Windows, in 100 ns
    kernel.CreateJobObjectW.restype = kernel.GetCurrentProcess.restype = ctypes.c_void_p
    kernel.AssignProcessToJobObject.argtypes = (ctypes.c_void_p, ctypes.c_void_p)
    kernel.QueryInformationJobObject.argtypes = (ctypes.c_void_p, ctypes.c_int, *[ctypes.c_void_p, ctypes.c_ulong] * 2)
    job = kernel.CreateJobObjectW(None, None)
    if not kernel.AssignProcessToJobObject(job, kernel.GetCurrentProcess()):
        return time.process_time

    def spent() -> float:
        kernel.QueryInformationJobObject(job, 1, told, ctypes.sizeof(told), None, 0)
        return (told[0] + told[1]) / 1e7

    return spent


spent = _spent()


def _tell(**told) -> None:
    out.write(json.dumps(told | ({"lines": _bits()} if TOLD.get("record") else {})) + "\n")


def pytest_collection_finish():
    _tell(test="::", said="loaded")  # what runs when the code is only loaded


def pytest_runtest_logstart(nodeid):
    now.clear()
    now.update(test=nodeid, said="passed", seconds=0.0, once=0.0, work=spent())
    if TOLD.get("record"):
        hit.clear()
        watch.restart_events()


@pytest.hookimpl(wrapper=True)
def pytest_fixture_setup(fixturedef):
    """What is made once is reached by every test that uses it, and not only by the first, which does not pay for it."""
    if fixturedef.scope == "function":
        return (yield)
    before, once, start = set(hit), now.get("once", 0.0), spent()
    hit.clear()
    if TOLD.get("record"):
        watch.restart_events()
    try:
        return (yield)
    finally:
        now["once"] = once + spent() - start
        made.setdefault(fixturedef.argname, set()).update(hit)
        hit.update(before)


def pytest_runtest_logreport(report):
    now["seconds"] += report.duration
    if report.outcome != "passed":
        now["said"] = report.outcome


def pytest_runtest_logfinish(nodeid):
    for name in needs.get(nodeid, ()):
        hit.update(made.get(name, ()))
    work = spent() - now["work"] - now["once"]
    _tell(**now | {"seconds": round(now["seconds"], 3), "work": round(work, 3), "once": round(now["once"], 3)})


@pytest.hookimpl(trylast=True)
def pytest_sessionfinish(exitstatus):
    """What a test left running, such as a Stockfish that nobody ended, does not keep this process for ever."""

    def end() -> None:
        sleep(15)
        os._exit(int(exitstatus))

    threading.Thread(target=end, daemon=True).start()


def _watch_memory() -> None:
    """A planted fault can fill the memory of the computer long before its time is up."""

    class Counters(ctypes.Structure):  # PROCESS_MEMORY_COUNTERS
        _fields_ = (("size", ctypes.c_ulong), ("faults", ctypes.c_ulong),
                    *((f"n{i}", ctypes.c_size_t) for i in range(8)))  # fmt: skip

    process = ctypes.WinDLL("kernel32").GetCurrentProcess
    process.restype = ctypes.c_void_p
    told = Counters(ctypes.sizeof(Counters))
    ask = ctypes.WinDLL("psapi").GetProcessMemoryInfo
    ask.argtypes = (ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong)
    while ask(process(), ctypes.byref(told), told.size) and told.n1 < MEMORY:  # n1: what it holds now
        sleep(0.3)
    os._exit(3)


if FAULT and os.name == "nt":
    threading.Thread(target=_watch_memory, daemon=True).start()

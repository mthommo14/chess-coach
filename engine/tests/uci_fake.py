"""A chess program that behaves as badly as it is told to. Its first argument is a folder: every start leaves a file in
`starts` there with its process number for a name, and `ways` has one line for each start: well, hang, die, deaf (it
does not even answer when it is started), slow (it takes its time and says so) or stubborn (it does not quit). After
the last one it goes on well."""

import os
import sys
import time
from pathlib import Path

folder = Path(sys.argv[1])
(folder / "starts" / str(os.getpid())).touch()  # not a line in one file: on Windows two at once can lose one
started = len(list((folder / "starts").iterdir()))
ways = (folder / "ways").read_text().split()
way = ways[started - 1] if started <= len(ways) else "well"
if way == "deaf":
    time.sleep(600)
for line in sys.stdin:
    word = line.split()[0]
    if word == "uci":
        print("id name Fake\noption name Hash type spin default 16 min 1 max 1024\n"
              "option name Skill Level type spin default 20 min 0 max 20\n"
              "option name MultiPV type spin default 1 min 1 max 256\nuciok", flush=True)  # fmt: skip
    elif word == "isready":
        print("readyok", flush=True)
    elif word == "go" and way == "hang":
        (folder / "searching").touch()
        time.sleep(600)
    elif word == "go" and way == "die":
        sys.exit(1)
    elif word == "go" and way == "slow":
        for depth in range(1, 9):
            time.sleep(0.75)
            print(f"info depth {depth} score cp 31 pv e2e4", flush=True)
        print("bestmove e2e4", flush=True)
    elif word == "go":
        print("info depth 5 score cp 31 pv e2e4\nbestmove e2e4", flush=True)
    elif word == "quit" and way == "stubborn":
        time.sleep(600)
    elif word == "quit":
        break

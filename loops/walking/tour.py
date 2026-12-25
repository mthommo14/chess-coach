"""The same short walk through every page each time, to see whether a change broke something beside what it mended.

    python -m loops.walking.ground loops.walking.tour <checkout> [--times 2] [--port 8130]

It meets every page at the desk and on a phone, plays, goes back, reloads, opens a game, a lesson and a puzzle, and goes
through the checks of the walker at every step. What it meets is counted by its weight.
"""

import argparse
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from loops import places
from loops.walking import checks, ground, kinds
from loops.walking.steps import Step, do

PAGES = ("play", "games", "puzzles", "lessons", "encyclopedia", "progress", "ai", "you")


def _steps(*lines: tuple) -> list[Step]:
    return [Step(verb, args) for verb, *args in lines]


# A game that was reviewed, the first puzzle of the course and a lesson, by what the made-up player's pages have.
PLAYS = _steps(
    ("opens", ""), ("moves", "e2e4", "drag"), ("waits", 2), ("moves_any", 5, "press"), ("waits", 2), ("reloads",),
    ("goes_back",), ("opens", ""), ("presses", "Menu and search"), ("types", "fork"), ("waits", 2), ("comes_home",),
)  # fmt: skip
READS = _steps(
    ("opens", "games"), ("presses", "sparring_partner"), ("waits", 9), ("reloads",), ("goes_back",),
    ("opens", "lessons"), ("scrolls", 900), ("opens", "encyclopedia"), ("scrolls", 900), ("comes_home",),
)  # fmt: skip
SEES = _steps(*[step for page in PAGES for step in (("opens", page), ("waits", 9))], ("comes_home",))
KEYS = _steps(
    ("opens", ""), ("moves", "d2d4", "keys"), ("waits", 2), ("key", "ArrowLeft"), ("key", "ArrowRight"),
    ("key", "Tab", "Tab", "Tab", "Enter"), ("key", "Escape"), ("opens", "puzzles"), ("key", "Tab", "Tab", "Enter"),
    ("waits", 3), ("comes_home",),
)  # fmt: skip
TOUR = (
    ("desk", False, SEES), ("small phone", True, SEES), ("tablet", False, SEES), ("desk", True, PLAYS),
    ("phone", False, PLAYS), ("half", False, READS), ("phone", True, READS), ("laptop", False, KEYS),
)  # fmt: skip


def go(browser, on: ground.Ground) -> dict:
    """The faults that the whole tour meets, and the steps that were not possible."""
    from loops.walking.player import Player

    faults, cannot = {}, []
    for device, dark, steps in TOUR:
        on.fresh()
        player = Player(browser, on.url, device, dark, patience=6)
        try:
            for n, step in enumerate(steps):
                if not do(player, step):
                    cannot.append(f"{device}, step {n}: {step.verb} {step.args}")
                player._note(checks.of_log(on.said()))
        finally:
            player._close()
        for fault in player.found:
            faults.setdefault(": ".join(fault.key), f"{device}: {fault.says}")
    return {"faults": faults, "cannot": cannot}


def weight(faults: dict[str, str]) -> int:
    return sum(kinds.weight(key.split(": ")[0]) for key in faults)


def ask(checkout: Path, times: int = 1) -> list[dict]:
    """The same for a program without Playwright."""
    folder = places.HOME / "tmp"
    folder.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="tour-", dir=folder) as here:
        out, log = Path(here) / "out.json", folder / "tour.log"
        with log.open("w", encoding="utf-8") as words:
            ground.run("loops.walking.tour", str(checkout), "--times", str(times), "--out", str(out), stdout=words,
                       stderr=subprocess.STDOUT)  # fmt: skip
        if not out.exists():
            raise RuntimeError(f"The tour stopped: {log.read_text(encoding='utf-8')[-600:]}")
        return json.loads(out.read_text(encoding="utf-8"))


def main() -> None:
    from loops.walking.player import chrome

    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("checkout", type=Path)
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--times", type=int, default=1)
    ap.add_argument("--out", type=Path)
    args = ap.parse_args()
    out = []
    with ground.standing_on(args.checkout.resolve(), args.port) as on:
        for _ in range(args.times):
            began = time.monotonic()
            with chrome() as browser:
                out.append(go(browser, on))
            print(
                f"{len(out[-1]['faults'])} faults, {len(out[-1]['cannot'])} steps not possible, {time.monotonic() - began:.0f} s"  # noqa: E501
            )
            print(
                "\n".join(
                    [
                        *(f"  {k} | {v}" for k, v in out[-1]["faults"].items()),
                        *(f"  not possible: {c}" for c in out[-1]["cannot"]),
                    ]
                ),
                flush=True,
            )
    if args.out:
        places.write(args.out, json.dumps(out, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()

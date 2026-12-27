"""Runs proofs against a checkout: each in a browser that has never been here, over data as good as new.

    python -m loops.walking.ground loops.walking.proving <checkout> [open] [mended] [<name or file> ...] [--port 8130] [--times 3]

`open` and `mended` are the two halves of the list in `loops/proofs`. For each run it says one of three things: the page
is right, the page is wrong (only what the proof itself calls wrong), or the proof did not get to the place. The last
one is never taken for a bug: a page that did not load, a button with a new name or a fault of the script is no proof.
"""  # noqa: E501

import argparse
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from loops import places
from loops.walking import ground, listed
from loops.walking.listed import Proof
from loops.walking.steps import WrongError


def once(browser, on: ground.Ground, proof: Proof) -> dict:
    from loops.walking.player import Player

    on.fresh()
    began, code = time.monotonic(), {}
    player = Player(browser, on.url, proof.device, proof.dark)
    how, says = "right", ""
    try:
        exec(compile(proof.text, f"{proof.name}.py", "exec"), code)  # `listed.complaints` has read it
        code["proof"](player)
    except WrongError as wrong:
        how, says = "wrong", str(wrong)
    except Exception as error:  # whatever else stops it, it did not get to the place
        how, says = "lost", f"{type(error).__name__}: {error}".splitlines()[0]
    finally:
        player._close()
    met = [": ".join(f.key) for f in player.found]
    return {"how": how, "says": says, "held": player.held, "met": met, "seconds": round(time.monotonic() - began, 1)}


def several(checkout: Path, port: int, proofs: list[Proof], times: int, tell=lambda *_: None) -> dict[str, list[dict]]:
    from loops.walking.player import chrome

    out: dict[str, list[dict]] = {p.name: [] for p in proofs}
    with ground.standing_on(checkout, port) as on:
        for turn in range(times):
            with chrome() as browser:
                for proof in proofs:
                    run = once(browser, on, proof)
                    out[proof.name].append(run)
                    tell(turn, proof, run)
    return out


def ask(checkout: Path, proofs: list[Proof], times: int = listed.TIMES) -> dict[str, list[dict]]:
    """The same for a program without Playwright, such as the judge."""
    if not proofs:
        return {}
    folder = places.HOME / "tmp"
    folder.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="proofs-", dir=folder) as here:
        files = []
        for proof in proofs:
            files.append(Path(here) / f"{proof.name}.py")
            places.write(files[-1], proof.text)
        out, log = Path(here) / "out.json", folder / "proving.log"
        with log.open("w", encoding="utf-8") as words:
            ground.run("loops.walking.proving", str(checkout), *map(str, files), "--times", str(times), "--out", str(out),  # noqa: E501
                       stdout=words, stderr=subprocess.STDOUT)  # fmt: skip
        if not out.exists():
            raise RuntimeError(f"The proofs did not run: {log.read_text(encoding='utf-8')[-600:]}")
        return json.loads(out.read_text(encoding="utf-8"))


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("checkout", type=Path)
    ap.add_argument("which", nargs="+", help="open, mended, the name of a bug on the list, or a file")
    ap.add_argument("--port", type=int, default=0, help="any free one when it is not said")
    ap.add_argument("--times", type=int, default=listed.TIMES)
    ap.add_argument("--out", type=Path, help="a file for what came of it, as JSON")
    args = ap.parse_args()
    known = {p.name: p for state in ("open", "mended") for p in listed.those(state)}
    proofs: list[Proof] = []
    for which in args.which:
        if which in ("open", "mended"):
            proofs += listed.those(which)
        elif which in known:
            proofs.append(known[which])
        else:
            file = Path(which)
            proofs.append(listed.read(file.read_text(encoding="utf-8"), file.stem))
    refused = 0
    for proof in proofs:
        for why in listed.complaints(proof.text):
            print(f"{proof.name}: {why}")
            refused += 1
    if refused:
        return 2

    def tell(turn: int, proof: Proof, run: dict) -> None:
        print(f"{turn + 1}. {proof.name}: {run['how']} {run['says']} ({run['seconds']} s)", flush=True)

    out = several(args.checkout.resolve(), args.port, proofs, args.times, tell)
    if args.out:
        places.write(args.out, json.dumps(out, indent=1, ensure_ascii=False))
    shown = [name for name, runs in out.items() if any(run["how"] == "wrong" for run in runs)]
    lost = [name for name, runs in out.items() if any(run["how"] == "lost" for run in runs)]
    print(f"{len(proofs)} proofs: {len(shown)} show their bug, {len(lost)} did not get to the place.")
    return 1 if shown else 2 if lost else 0


if __name__ == "__main__":
    sys.exit(main())

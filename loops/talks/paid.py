"""A last look with the paid model that coaches in production, before something goes live. It is off, and no loop calls
it: it costs money, so it needs the owner's word.

    python -m loops.talks.paid <checkout before> <checkout after>

It only starts when both of these are there, and it makes neither of them:

- `.scratch_loops/PAID`, written by the owner: the dollars that all paid runs together, ever, may have cost.
  A number above `NEVER_MORE` is refused.
- `CHESSBRAIN_OPENROUTER_API_KEY` in the environment of the one who starts it.

The asking is `evals.run` of the main checkout with `--budget`, because the total of everything that was ever paid is
there (`evals/money.py`): it says before it starts what it can cost at the most, and does not start when that is over.
"""

import argparse
import os
import shutil
import statistics
import subprocess
import sys
from pathlib import Path

from loops import places
from loops.talks import marks
from loops.talks.ask import Stand

WORD = places.HOME / "PAID"
KEY = "CHESSBRAIN_OPENROUTER_API_KEY"
NEVER_MORE = 4.5  # dollars; the limit is 5 for everyone together, ever
MODEL = "deepseek/deepseek-v4.1-flash-1214"


class OffError(SystemExit):
    """There is no word of the owner, or no key. Nothing was asked."""


def budget() -> float:
    if not WORD.exists():
        raise OffError(f"Paid runs are off. Only the owner turns them on, with a number of dollars in {WORD}.")
    try:
        most = float(WORD.read_text(encoding="utf-8").strip())
    except ValueError:
        raise OffError(f"{WORD} holds no number of dollars.") from None
    if not 0 < most <= NEVER_MORE:
        raise OffError(f"{WORD} says {most}, and no more than {NEVER_MORE} dollars may ever be paid in all.")
    if not os.environ.get(KEY):
        raise OffError(f"{KEY} is not set. This program never looks for a key by itself.")
    return most


def command(name: str, most: float) -> list[str]:
    return [places.python(places.MAIN), "-m", "evals.run", "--door", "app", "--part", "threads", "--name", name,
            "--model", MODEL, "--budget", str(most), "--workers", "4"]  # fmt: skip


def _asked(checkout: Path, name: str, most: float) -> Stand:
    paths = [checkout / "engine" / "src", places.MAIN / "engine"]
    env = places.environment(checkout, PYTHONPATH=os.pathsep.join(map(str, paths)), OPENROUTER_API_KEY=os.environ[KEY])
    subprocess.run(command(name, most), cwd=places.MAIN / "engine", env=env, check=True)
    stand = Stand(checkout, places.HOME / "paid" / name)
    stand.talks.mkdir(parents=True, exist_ok=True)
    for file in (places.MAIN / ".scratch_evals" / name).glob("*.1.json"):
        shutil.copy(file, stand.talks)
    return stand


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("before", type=Path)
    ap.add_argument("after", type=Path)
    args = ap.parse_args()
    most, found = budget(), []
    for checkout in (args.before, args.after):
        name = f"loops-{places.git('rev-parse', '--short', 'HEAD', at=checkout)}"
        stand = _asked(checkout.resolve(), name, most)
        asks = [(f.stem.rpartition(".")[0], 1) for f in sorted(stand.talks.glob("*.1.json"))]
        found.append({one[0]: m["mark"] for one, m in marks.mark(stand, asks).items()})
    both = sorted(found[0].keys() & found[1].keys())
    gains = [found[1][n] - found[0][n] for n in both]
    luck = 1.96 * statistics.stdev(gains) / len(gains) ** 0.5
    before, after = (statistics.fmean(side[n] for n in both) for side in found)
    print(f"With the paid model: {before:.3f} before, {after:.3f} after, {statistics.fmean(gains):+.3f} give or take "
          f"{luck:.3f} over {len(both)} conversations.")  # fmt: skip


if __name__ == "__main__":
    main()

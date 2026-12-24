"""Two runs of the same questions side by side.

    uv run python -m evals.compare <before> <after>

Only the questions both runs asked are counted. A model does not answer the same way twice, so the share comes with
the range it could be by luck, and a change with how likely luck alone would give one as large.
When the judge marked them in two ways, with other words or as another model, it says so and stops (`ruler.py`).
"""

import json
import math
import statistics
import sys

from evals import money, ruler
from evals.judge import MARKS


def _load(name: str) -> dict[tuple[str, int], dict]:
    folder = money.OUT / name
    again = folder / "rescored.json"  # with today's checks (`rescore.py`)
    scores = again if again.exists() else folder / "scores.json"
    rows = json.loads(scores.read_text(encoding="utf-8"))["rows"]
    judged = folder / "judged.json"
    marks = json.loads(judged.read_text(encoding="utf-8")) if judged.exists() else {}
    return {(r["case"], r["n"]): r | {"marks": marks.get(f"{r['case']}.{r['n']}")} for r in rows}


def by_luck(good: int, of: int) -> tuple[int, int]:
    """The 95% range of a share, in percent (Wilson)."""
    z, p = 1.96, good / of
    mid, half = p + z * z / (2 * of), z * math.sqrt(p * (1 - p) / of + z * z / (4 * of * of))
    return round(100 * (mid - half) / (1 + z * z / of)), round(100 * (mid + half) / (1 + z * z / of))


def chance(better: int, worse: int) -> float:
    """How likely luck alone splits the questions that changed at least this unevenly (sign test)."""
    n, most = better + worse, max(better, worse)
    return min(1.0, 2 * sum(math.comb(n, k) for k in range(most, n + 1)) / 2**n) if n else 1.0


def _line(title: str, pairs: list[tuple[bool, bool]]) -> str:
    n = len(pairs)
    before, after = sum(a for a, _ in pairs), sum(b for _, b in pairs)
    better, worse = sum(b and not a for a, b in pairs), sum(a and not b for a, b in pairs)

    def cell(good: int) -> str:
        low, high = by_luck(good, n)
        return f"{good} of {n} ({100 * good / n:.0f}%, {low} to {high})"

    return f"| {title} | {cell(before)} | {cell(after)} | {better} | {worse} | {chance(better, worse):.2f} |"


def report(before: str, after: str) -> str:
    a, b = _load(before), _load(after)
    both = [k for k in a if k in b]
    out = [f"| | {before} | {after} | Better | Worse | By luck |", "|---|---|---|---|---|---|",
           _line("Every check by code held", [(not a[k]["failed"], not b[k]["failed"]) for k in both])]  # fmt: skip
    judged = [k for k in both if a[k]["marks"] and b[k]["marks"]]
    if judged:
        warning = ruler.hold(before, after, "judged")
        out.append(_line("All five marks of the judge", [
            tuple(all(x[k]["marks"][m] for m in MARKS) for x in (a, b)) for k in judged]))  # fmt: skip
        out += [_line(f"Judge: {m}", [(a[k]["marks"][m], b[k]["marks"][m]) for k in judged]) for m in MARKS]
        out += [f"| {warning} | | | | | |"] * bool(warning)
    for title, of in (("Seconds", "seconds"), ("Words", "words"), ("Tool calls", "calls")):
        middle = [statistics.median(x[k][of] for k in both) for x in (a, b)]
        out.append(f"| {title}, median | {middle[0]:.0f} | {middle[1]:.0f} | | | |")
    cost = [1000 * sum(x[k]["usd"] for k in both) / len(both) for x in (a, b)]
    out.append(f"| Dollars for 1,000 conversations | {cost[0]:.2f} | {cost[1]:.2f} | | | |")
    for title, better in (("Better", True), ("Worse", False)):
        changed = [k for k in both if bool(a[k]["failed"]) == better and bool(b[k]["failed"]) != better]
        lost = [f"{k[0]}: {'; '.join((a if better else b)[k]['failed'].values())}" for k in changed]
        out += ["", f"{title} by code:", *[f"- {x}" for x in lost or ["none"]]]
    return "\n".join(out)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    sys.stdout.reconfigure(encoding="utf-8")
    print(report(*sys.argv[1:]))

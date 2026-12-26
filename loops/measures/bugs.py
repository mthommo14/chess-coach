"""What the loop `bugs` watches: whether the bugs on the list still show, whether one that was mended has come back, and
whether a short tour of every page meets anything new. That the round's own bug is gone is proven before this, in
`verdict.proof`; here the rest of the app has to be as good as it was.
"""

import json
import random
from pathlib import Path

from loops import heavy, places
from loops.walking import listed, proving, tour
from loops.walking.listed import Proof

OPEN, MENDED = 12, 40  # so many of the list run each time: a few seconds each, on both sides


def _both(a: Path, b: Path, proofs: list[Proof]) -> tuple[dict, dict]:
    """How each proof ends on either side. Where the sides differ, it has to end the same three times to count."""
    ends = []
    for side in (a, b):
        ends.append({name: runs[0] for name, runs in proving.ask(side, proofs, times=1).items()})
    differ = [p for p in proofs if ends[0][p.name]["how"] != ends[1][p.name]["how"]]
    for side, end in zip((a, b), ends, strict=True):
        for name, runs in proving.ask(side, differ, times=listed.TIMES - 1).items():
            hows = {run["how"] for run in [end[name], *runs]}
            end[name]["how"] = hows.pop() if len(hows) == 1 else "now and then"
    return ends[0], ends[1]


def count(proofs: list[Proof], ends: dict, how: str, other: dict | None = None) -> list[str]:
    """The proofs that end so. One that ends so only now and then, on either side, is left out on both."""
    unsure = {name for end in (ends, other or {}) for name, run in end.items() if run["how"] == "now and then"}
    return [p.name for p in proofs if ends[p.name]["how"] == how and p.name not in unsure]


def run(a: Path, b: Path, work: Path) -> dict:
    mended = listed.those("mended")
    if len(mended) > MENDED:  # others each time, the same for one state of the code
        mended = random.Random(places.git("rev-parse", "HEAD", at=b)).sample(mended, MENDED)
    worst = listed.those("open")[:OPEN]
    proofs = [*mended, *worst]
    weights = {p.name: p.weight for p in proofs}
    with heavy.turn():
        left, right = _both(a, b, proofs)
        tours = {side: tour.ask(where, times=2) for side, where in (("a", a), ("b", b))}
    places.write(work / "bugs.json", json.dumps({"a": left, "b": right, "tours": tours}, indent=1, ensure_ascii=False))

    def pair(role: str, real: float, take, **more) -> dict:
        return {
            "a": [take(left, right)],
            "b": [take(right, left)],
            "better": "less",
            "role": role,
            "real": real,
            "absolute": True,
        } | more

    return {
        "bugs of the list that show, by weight": pair("goal", 1, lambda e, o: sum(weights[n] for n in count(proofs, e, "wrong", o))),  # noqa: E501
        "mended bugs that are back": pair("guard", 1, lambda e, o: len(count(mended, e, "wrong", o))),
        "proofs that do not get to their place": pair("guard", 1, lambda e, o: len(count(proofs, e, "lost", o))),
        "what a tour of all pages meets, by weight": {
            side: [tour.weight(one["faults"]) for one in tours[side]] for side in ("a", "b")
        } | {"better": "less", "role": "guard", "real": 1, "absolute": True},
        "steps of the tour that cannot be done": {
            side: [len(one["cannot"]) for one in tours[side]] for side in ("a", "b")
        } | {"better": "less", "role": "guard", "real": 1, "absolute": True},
    }  # fmt: skip

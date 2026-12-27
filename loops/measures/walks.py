"""What the loop `walks` is worth: the bugs that a round put on the list and that a fresh browser meets three times in a
row on the checkout as it is, by how bad they are for a player. A script that shows nothing, and a bug that is on the
list already, count against it.
"""

import json
from pathlib import Path

from loops import places
from loops.walking import listed, proving
from loops.walking.listed import Proof


def sort(new: list[Proof], known: list[Proof], runs: dict[str, list[dict]]) -> dict[str, dict[str, str]]:
    """Each new script as `shown`, `twice` or `nothing`, with the reason."""
    out: dict[str, dict[str, str]] = {"shown": {}, "twice": {}, "nothing": {}}
    seen = list(known)
    for proof in new:
        if wrong := listed.complaints(proof.text):
            out["nothing"][proof.name] = wrong[0]
        elif same := listed.twins(proof, seen):
            out["twice"][proof.name] = f"it is {same[0]} again"
        elif why := listed.shows(runs.get(proof.name, [])):
            out["nothing"][proof.name] = why
        else:
            out["shown"][proof.name] = proof.says
            seen.append(proof)
    return out


def run(a: Path, b: Path, work: Path) -> dict:
    known = {state: listed.those(state, a) for state in ("open", "mended")}
    names = {p.name for p in known["open"]}
    new = [p for p in listed.those("open", b) if p.name not in names]
    runs = proving.ask(a, [p for p in new if not listed.complaints(p.text)])
    said = sort(new, [*known["open"], *known["mended"]], runs)
    gone = sorted(names - {p.name for p in listed.those("open", b)})
    places.write(work / "walks.json", json.dumps(said | {"gone": gone, "runs": runs}, indent=1, ensure_ascii=False))
    weights = {p.name: p.weight for p in new}

    def count(found: int, role: str, better: str) -> dict:
        return {"a": [0], "b": [found], "better": better, "role": role, "real": 1, "absolute": True}

    return {
        "new bugs that show, by weight": count(sum(weights[name] for name in said["shown"]), "goal", "more"),
        "scripts that show nothing": count(len(said["nothing"]), "guard", "less"),
        "bugs that were on the list": count(len(said["twice"]), "guard", "less"),
        "bugs taken off the list": count(len(gone), "guard", "less"),
    }

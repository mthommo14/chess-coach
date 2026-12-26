"""Which tests of the engine find something that none of the others beside them finds, before a round of `tidy` takes
any away:

    python -m loops.measures.tidy_spare <checkout> <how their names begin> [<how many faults>]

    python -m loops.measures.tidy_spare . tests/test_shown.py::test_a_question_about_the_position

Small faults are planted, most of them in what these tests name, and each time all of them run. The table says how many
faults each test found, and how many it found alone; then come the fewest tests that together find as much as all of
them. The others may go when what they ask is asked by one that stays, which a person has to read and no table knows. A
case that has to be a no seldom finds a fault.
"""

import random
import sys
from itertools import islice
from pathlib import Path

from chess_coach import fullspeed

from loops import places
from loops.measures import tidy, tidy_code, tidy_runs

LONGEST = 600.0


def fewest(found: dict[int, set[str]]) -> list[str]:
    """The fewest tests, or nearly, that find every fault that any of them finds: always the one that finds the most of
    what is left."""
    left, out = dict(found), []
    while left:
        names = sorted({n for by in left.values() for n in by})
        best = max(names, key=lambda n: sum(n in by for by in left.values()))
        out.append(best)
        left = {fault: by for fault, by in left.items() if best not in by}
    return out


def main() -> None:
    fullspeed.ask()
    folder, begins = Path(sys.argv[1]).resolve(), sys.argv[2]
    how_many = int(sys.argv[3]) if len(sys.argv) > 3 else 120
    work = tidy_runs.KEPT / "spare"
    every = tidy.read(folder, "engine", tidy_runs.files(folder, "engine"))
    codes = {n: c for n, c in every.items() if not tidy_runs.beside_tests(n)}
    tests = tidy_runs.record(folder, "engine", work).real()
    mine = [n for n, t in tests.items() if n.startswith(begins) and t.said == "passed"]
    asking = {(tidy_runs.file_of("engine", n), n.split("::")[-1].split("[")[0]) for n in mine}
    named = [(every[file], every[file].words_of(f)) for file, name in sorted(asking)
             for f in every[file].functions if f[0] == name]  # fmt: skip
    order = tidy.near_first(random.Random(begins), codes, tidy.shares(tests, mine, codes),
                            tidy_code.near(named, codes), how_many * 3 // 4)  # fmt: skip
    faults = list(islice(order, how_many))
    jobs = []
    for n, fault in enumerate(faults):
        source = (folder / fault.file).read_text(encoding="utf-8")
        told = {"only": mine, "every": True, "fault": {"file": str(folder / fault.file), "text": fault.text(source)}}
        names = list(dict.fromkeys(t.split("::")[0] for t in mine))
        jobs.append(tidy_runs.pytest(folder, names, told, work, f"fault-{n}"))
    tidy_runs.together(jobs, LONGEST)
    rows = {n: {row["test"]: row["said"] for row in tidy_runs.said(work, f"fault-{n}")} for n in range(len(faults))}
    found = {n: {t for t in mine if row.get(t) == "failed"} for n, row in rows.items() if any(t in row for t in mine)}
    broken, found = len(faults) - len(found), {n: by for n, by in found.items() if by}
    keep = fewest(found)
    out = [f"{len(faults)} faults, of which {len(found)} are found by {len(mine)} tests, and {broken} let none run.",
           f"{len(keep)} tests find as much as all of them.", "",
           "| Test | Finds | Alone | One of the fewest |", "|---|---|---|---|"]  # fmt: skip
    for t in sorted(mine, key=lambda t: -sum(t in by for by in found.values())):
        finds, alone = sum(t in by for by in found.values()), sum(by == {t} for by in found.values())
        out.append(f"| {t.split('::', 1)[1].replace('|', '/')} | {finds} | {alone} | {'yes' if t in keep else ''} |")
    out += ["", "## The faults that were found, and by how many", ""]
    out += [f"- {faults[n].file}:{faults[n].line} {faults[n].kind}: {len(by)}" for n, by in found.items()]
    places.write(work / "spare.md", "\n".join(out) + "\n")
    print("\n".join(out[: len(mine) + 6]))
    print(f"See {(work / 'spare.md').as_posix()}")


if __name__ == "__main__":
    main()

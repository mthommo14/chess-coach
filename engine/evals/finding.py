"""Does the search find the passage that answers? Only then can anybody choose it.

    python -m evals.finding                    # the shelf in the data folder, each way by itself and joined
    python -m evals.finding --notes <folder>   # over other notes than today's, to compare two versions of the search
    python -m evals.finding --misses 40        # the questions whose passage is not among the first 40

`finding.jsonl` has the questions, in the words of people and not in those of the notes, with every passage that would
do: `note:<id>`, or the question of a checked answer. Those with `bank` are questions of the bank's tuning part, whose
answers were in view when some of the notes were written, so they are easier and are counted apart.

By meaning it only looks with CHESS_COACH_MEANING=1 and an OPENROUTER_API_KEY, which costs far less than a cent.
"""

import argparse
import json
import statistics
import time
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

import chess

from chess_coach import knowledge, openings
from chess_coach.shelf import finding, passages, store, vectors
from evals import bank_cases

HERE = Path(__file__).with_suffix(".jsonl")
FIRST = (5, 10, 20, 40)
NOTES = ("note", "answer")
PATIENCE = 20.0  # seconds for the numbers of a question, so that a slow minute does not look like a bad search


@dataclass(frozen=True)
class Asked:
    text: str
    wants: tuple[str, ...]
    group: str  # bank, new or goes on
    level: str
    before: tuple[str, str] | None = None
    key: str | None = None


def questions() -> list[Asked]:
    bank = {row["id"]: row for row in bank_cases.rows("tuning")}
    with HERE.open(encoding="utf-8") as lines:
        return [_asked(json.loads(line), bank) for line in lines]


def _asked(row: dict, bank: dict[str, dict]) -> Asked:
    wants = tuple(row["wants"])
    if "bank" not in row:
        before = tuple(row["before"]) if "before" in row else None
        return Asked(row["q"], wants, "goes on" if before else "new", row["level"], before)
    known = bank[row["bank"]]
    *earlier, last = known["turns"]
    key = None
    if known["board"]:
        board = chess.Board(known["board"]["start_fen"])
        for uci in known["board"]["moves"]:
            board.push_uci(uci)
        key = openings.key(board)
    return Asked(last, wants, "bank", known["level"], (earlier[-1], "") if earlier else None, key)


def right(asked: Asked) -> set[str]:
    """The ids of the passages that would do."""
    by_title = {p.title: p.id for p in passages.of_notes().values() if p.kind == "answer"}
    out: set[str] = set()
    for want in asked.wants:
        if want.startswith("note:"):
            out |= {p.id for p in passages.by_note()[want.removeprefix("note:")] if p.kind == "note"}
        else:
            out.add(by_title[want])
    return out


def place(ids: list[str], wanted: set[str]) -> int | None:
    """Where the first of the wanted ones stands, from 1."""
    return next((n for n, i in enumerate(ids, 1) if i in wanted), None)


def run(misses: int | None = None) -> dict:
    on = store.store()
    if on is None:
        print("Nobody has built the shelf, so only today's search of the notes is measured.")
    wait, vectors.PATIENCE = vectors.PATIENCE, PATIENCE
    places: dict[tuple[str, str], list[int | None]] = defaultdict(list)
    seconds, missed, books = [], [], []
    for asked in questions():
        began = time.perf_counter()
        ways = finding.look(on, asked.text, asked.before, asked.key, NOTES)
        lists = ways | {"joined": finding.order(finding.weigh(ways))}
        seconds.append(time.perf_counter() - began)
        lists["with books"] = finding.order(finding.weigh(finding.look(on, asked.text, asked.before, asked.key, ())))
        books.append(sum(i not in passages.of_notes() for i in lists["with books"][: FIRST[-1]]))
        wanted = right(asked)
        for name, ids in lists.items():
            for group in (asked.group, "all"):
                places[name, group].append(place(ids, wanted))
        if misses and not (0 < (place(lists["joined"], wanted) or 0) <= misses):
            missed.append(asked)
    _print(places)
    print(f"\nSeconds for a question: {statistics.median(seconds):.2f}, the slowest tenth from "
          f"{statistics.quantiles(seconds, n=10)[-1]:.2f}. {sum(s > wait for s in seconds)} of {len(seconds)} took "
          f"longer than the {wait:g} that a player waits, and would have gone by words alone.")  # fmt: skip
    print(f"Books among the first {FIRST[-1]} with books: {statistics.mean(books):.1f}")
    for asked in missed:
        print(f"  missed: {asked.text}  ->  {', '.join(asked.wants)}")
    return places


def _print(places: dict[tuple[str, str], list[int | None]]) -> None:
    print(f"{'':12s}{'questions':>20s}" + "".join(f"{f'first {n}':>10s}" for n in FIRST))
    for (name, group), found in sorted(places.items(), key=lambda one: one[0][1] != "all"):
        shares = (sum(p is not None and p <= n for p in found) / len(found) for n in FIRST)
        print(f"{name:12s}{f'{group} {len(found)}':>20s}" + "".join(f"{share:>10.1%}" for share in shares))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--notes", type=Path, help="a folder of notes in place of today's")
    ap.add_argument("--misses", type=int, help="also list the questions whose passage is not among the first so many")
    args = ap.parse_args()
    if args.notes:
        knowledge.ROOT = args.notes
    run(args.misses)

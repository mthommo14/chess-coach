"""Looks at the shelf of one checkout, with that checkout's own code: what is on it, whether code can prove it, and what
the search finds for each question. `shelf.py` starts it once for each side.

    python loops/measures/shelf_look.py <asked.json> <seen.json>

It asks no model. The search goes by words, because the numbers for the meaning cost money.
"""

import hashlib
import json
import re
import sys
import time
from collections import defaultdict
from pathlib import Path

from chess_coach import fullspeed, knowledge, stockfish
from chess_coach.shelf import build, fetch, finding, passages, stems
from chess_coach.shelf.store import Local

DEEP = 40  # places of a list that are kept
FREE = (  # the licences that a source on the shelf may have
    "public domain", "CC0", "AGPL-3.0", "Creative Commons Attribution 4.0",
    "Creative Commons Attribution-ShareAlike 4.0",
)  # fmt: skip
PROVEN_BY = ("python-chess", "stockfish", "book", "source")
OWN_WORDS = 12  # words in a row that a note may not share with the page that proves it
FACTS = "facts.jsonl"  # beside the notes: what proves their words about rules, people and the past


def key(*parts: object) -> str:
    return hashlib.sha256(json.dumps(parts, ensure_ascii=False).encode()).hexdigest()[:24]


# ---------- what is on it ----------


def entries() -> list[dict]:
    """One entry is what somebody can look up and read by itself: a note, a question with its checked answer, or a
    passage chosen from a book or an article."""
    out: dict[str, dict] = {}
    for p in build.everything():
        name = p.id.rpartition("#")[0] if p.kind == "note" else p.id
        if name in out:  # a long note is cut in two for the search
            out[name] |= {"text": f"{out[name]['text']}\n{p.text}", "pieces": out[name]["pieces"] + 1}
            continue
        out[name] = {"id": name, "kind": p.kind, "note": p.note, "folder": p.note.split("/")[0] if p.note else p.kind,
                     "source": p.source, "title": p.title, "level": p.level, "text": p.text, "pieces": 1}  # fmt: skip
    found = list(out.values())
    for entry in found:
        entry["stems"] = []
    for at, stem, _ in stems.count(([f"{e['title']} {e['text']}"] for e in found), 1):
        found[at]["stems"].append(stem)
    return found


def facts() -> dict[str, list[dict]]:
    """What is written down as proven for each note, in the form of the bank (engine/evals/bank/README.md)."""
    file, out = knowledge.ROOT / FACTS, defaultdict(list)
    for line in file.read_text(encoding="utf-8").splitlines() if file.exists() else []:
        row = json.loads(line)
        out[row["note"]].append({"fact": row["fact"], "proof": row["proof"]})
    return out


# ---------- can code prove it? ----------


class Proofs:
    """What was proven before is kept by its content, so that a round only waits for what it changed. `kept` maps each
    proof to what is wrong with it, or to nothing."""

    def __init__(self, kept: dict[str, str]):
        self.kept, self.new, self._engine = kept, {}, None

    def of(self, name: str, prove) -> str:
        if name not in self.kept:
            self.kept[name] = self.new[name] = prove() or ""
        return self.kept[name]

    @property
    def engine(self) -> stockfish.Engine:
        self._engine = self._engine or stockfish.Engine()
        return self._engine

    def close(self) -> None:
        if self._engine:
            self._engine.quit()


def wrong_with(note: knowledge.Note, own: list[dict], proofs: Proofs) -> list[str]:
    """Why code does not take a note as proven: its form, its boards, or a fact that its proof does not bear out."""
    if out := knowledge.problems(note):
        return out

    def told(name: str, what: str, prove) -> list[str]:
        try:
            said = proofs.of(name, prove)
        except OSError as err:  # the page or the tablebase did not answer: not proven today, and asked again next time
            said = f"nobody answered who could prove it: {err}"
        return [f"{what}{said}"] if said else []

    if claims := [(b.start, b.claim, b.moves) for b in note.boards if b.claim]:
        out += told(key("boards", claims), "", lambda: "; ".join(knowledge.check(proofs.engine, note)))
    for fact in own:
        name = key("fact", fact["proof"], note.body)
        out += told(name, f"{fact['fact']}: ", lambda proof=fact["proof"]: disproved(proof, note))
    return out


def disproved(proof: dict, note: knowledge.Note) -> str | None:
    from evals.bank import prove

    if proof["how"] not in PROVEN_BY:
        return f"{proof['how']} proves nothing here"
    if why := prove.PROVE[proof["how"]](proof):
        return why
    if proof["how"] == "source" and (same := shared(note.body, prove._page(proof["url"]))):
        return f"the note has these words from the page: {same}"
    return None


def shared(text: str, page: str) -> str | None:
    """The first words in a row that a text has from a page, when they are more than anybody writes by chance."""
    mine, theirs = (re.findall(r"[a-z0-9]+", t.lower()) for t in (text, page))
    there = {tuple(theirs[i : i + OWN_WORDS]) for i in range(len(theirs) - OWN_WORDS + 1)}
    for i in range(len(mine) - OWN_WORDS + 1):
        if tuple(mine[i : i + OWN_WORDS]) in there:
            return " ".join(mine[i : i + OWN_WORDS])
    return None


def faults(found: list[dict], kept: dict[str, str]) -> dict[str, str]:
    """Writes into each entry what code has against it, and returns the proofs that are new."""
    proofs, known = Proofs(kept), facts()
    wrong = {}
    try:
        for note in knowledge.notes().values():
            wrong[note.id] = wrong_with(note, known.get(note.id, []), proofs)
    finally:
        proofs.close()
    stray = sorted(set(known) - set(wrong))
    if stray:
        raise SystemExit(f"{FACTS} proves notes that are not there: {', '.join(stray)}")
    for entry in found:
        if entry["note"]:
            entry["faults"] = list(wrong[entry["note"]])
            entry["facts"] = known.get(entry["note"], [])
            entry["boards"] = _boards(entry["note"]) if entry["kind"] == "note" else []
        else:
            licence = fetch.sources()[entry["source"]].licence
            entry["faults"] = [] if licence in FREE else [f"may not be used: {licence}"]
        if entry["pieces"] > 1:
            entry["faults"].append(f"longer than the {passages.MOST_WORDS} words that are read at once")
    return proofs.new


def _boards(note: str) -> list[str]:
    return [f"{b.start} | {b.claim or 'the moves'} | {' '.join(b.moves)} | {' '.join(t for _, t in b.says)} {b.text}"
            for b in knowledge.notes()[note].boards]  # fmt: skip


# ---------- what the search finds ----------


def found_for(asked: dict) -> dict[str, dict]:
    """For each question the first passages, best first. Those of `evals/finding.jsonl` come with what they want."""
    on = Local()
    out = {q["id"]: {"found": _find(on, q["q"], None, None)} for q in asked["questions"]}
    if asked["finding"]:
        from evals import finding as known

        titles = {p.title: p.id for p in passages.of_notes().values() if p.kind == "answer"}
        for n, one in enumerate(known.questions()):
            wants = [i for want in one.wants for i in _wanted(want, titles)]
            out[f"finding-{n}"] = {"q": one.text, "before": one.before[0] if one.before else "", "wants": wants,
                                   "found": _find(on, one.text, one.before, one.key)}  # fmt: skip
    return out


def _find(on: Local, text: str, before: tuple[str, str] | None, board: str | None) -> list[str]:
    return finding.order(finding.weigh(finding.look(on, text, before, board, ())))[:DEEP]


def _wanted(want: str, titles: dict[str, str]) -> list[str]:
    """A note or an answer that is gone, or has another name now, cannot be found any more."""
    if want.startswith("note:"):
        return [p.id for p in passages.by_note().get(want.removeprefix("note:"), []) if p.kind == "note"]
    return [titles[want]] if want in titles else []


def main() -> None:
    if not Path(knowledge.__file__).resolve().is_relative_to(Path.cwd().resolve()):
        raise SystemExit(f"This would look at {knowledge.__file__}, which is not of the checkout {Path.cwd()}.")
    fullspeed.ask()
    asked = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    began = time.time()
    found = entries()
    new = faults(found, asked["proofs"])
    proven = time.time()
    build.run()
    seen = {"entries": found, "proofs": new, "questions": found_for(asked),
            "seconds": {"proofs": round(proven - began), "search": round(time.time() - proven)}}  # fmt: skip
    Path(sys.argv[2]).write_text(json.dumps(seen, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()

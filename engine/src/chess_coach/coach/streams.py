"""What the coach is given to read for a question, found before it answers.

The search over the shelf looks widely and brings back what is right along with what only sounds like it. Jev, a small
model that decides (`jev.py`), then says of each passage whether it answers the question, and one or two go in. The rest
stays out, because a passage that is near and does not answer leads a model astray. That no note answers is a result as
well, and the coach is told so.

There is one stream so far, the coach's own notes. Three places use it: the coach on a paid model before it speaks
(`openrouter.py`), the coach on Claude beside the question (`chat.py`), and the tool `search_knowledge` for both of them
and for other programs.

`jev.enabled()` turns it on. When Jev does not answer in time the best of the search go in, and the coach is told that
nobody chose them. When the search itself fails there is no `Context`, and the coach looks things up as it does without
all this.
"""

import asyncio
import functools
import logging
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass

import httpx

from chess_coach import knowledge, level, shelf
from chess_coach.coach import jev, trace
from chess_coach.shelf.passages import Passage

log = logging.getLogger("chess_coach.streams")

# ---------- the wording and the numbers ----------

# Measured on 46 questions with 28 candidates each, 1,269 pairs that were marked before Jev saw them. The two best of
# those over SURE were right for 38 of the 41 questions that have an answer, with 6 useless passages among 76. The two
# best of the search alone: 33 of 41, with 31 useless among 92. Other wordings and a second question gained nothing.
ANSWERS = "Does this passage answer the player's question?"
SURE = 0.5  # how likely a yes has to be
CANDIDATES = 28  # of what the search finds, for Jev
WIDELY = 300  # that the search finds: where only some notes may be looked in, theirs can be far down
WORDS = 120  # of a passage that Jev reads
MOST = 2  # passages that go in; a third was useless as often as not

KINDS = ("note", "answer")  # the passages of the coach's own notes
CHOSEN = "These answer it. `read_knowledge` with a note's id has the rest of the note and its boards."
UNCHOSEN = "These came closest, and nobody has checked that they answer it. Use only what fits the question."
NOTHING = "No note answers this."
BESIDE = "Looked up for this question in your checked notes, as `search_knowledge` would."


# ---------- what goes in ----------


@dataclass(frozen=True)
class Asked:
    question: str
    before: tuple[str, str] | None = None  # the question and the answer before it
    key: str | None = None  # the position on the board (`openings.key`)


@dataclass(frozen=True)
class Item:
    passage: Passage
    ranks: dict[str, int | None]  # its place by each way of searching
    jev: float | None  # how sure it was that this answers, or None when it was not heard
    why: str  # it was left out; empty when it was taken

    @property
    def taken(self) -> bool:
        return not self.why


@dataclass(frozen=True)
class Context:
    items: tuple[Item, ...]  # every candidate, in the order of the search
    chosen: bool  # by Jev, and not by the search alone

    @property
    def passages(self) -> list[Passage]:
        return [i.passage for i in sorted(self.items, key=lambda i: -(i.jev or 0)) if i.taken]

    @property
    def about(self) -> str:
        return NOTHING if not self.passages else CHOSEN if self.chosen else UNCHOSEN

    def result(self) -> dict:
        """As the tool `search_knowledge` returns it."""
        told = [{"note": p.note, "title": p.title, "text": p.text} | _boards(p) for p in self.passages]
        summary = f"Found {len(told)} passage{'s' * (len(told) > 1)}" if told else "No note on that"
        return {"passages": told, "about": self.about, "summary": summary}

    @property
    def text(self) -> str:
        """As it stands in a prompt."""
        told = [f"{p.title} (note {p.note})\n{p.text}" for p in self.passages]
        return "\n\n".join([f"[{BESIDE} {self.about}", *told]) + "]"

    def given(self) -> None:
        """For the trace: this is what the coach got to read."""
        trace.note("context", text=self.text, words=sum(len(p.text.split()) for p in self.passages))


def _boards(passage: Passage) -> dict:
    boards = len(knowledge.notes()[passage.note].boards)
    return {"boards": boards} if boards else {}


# ---------- finding and choosing ----------


async def gather(
    asked: Asked, *, http: httpx.AsyncClient | None = None, fits: Callable[[knowledge.Note], bool] | None = None
) -> Context | None:
    """What answers a question, or None when it is turned off or went wrong, and the coach goes on without it. `http` is
    an open connection to OpenRouter (`jev.decide`), and `fits` says which notes may be looked in."""
    if not jev.enabled():
        return None
    try:
        return await _notes(asked, http, fits)
    except Exception:  # nothing here may cost the player their answer
        log.exception("could not look up what answers the question")
        return None


async def _notes(asked: Asked, http: httpx.AsyncClient | None, fits: Callable | None) -> Context:
    began = time.monotonic()
    look = functools.partial(shelf.find, before=asked.before, key=asked.key, kinds=KINDS, limit=WIDELY)
    found = await asyncio.to_thread(look, asked.question)
    found = [f for f in found if fits is None or fits(knowledge.notes()[f.passage.note])][:CANDIDATES]
    seconds = time.monotonic() - began
    trace.note("search", stream="notes", query=asked.question, found=len(found), seconds=seconds)
    questions = {f.passage.id: jev.question(ANSWERS, passage=_short(f.passage)) for f in found}
    about = _about(asked, await asyncio.to_thread(level.current))
    told = await jev.decide(about, questions, what="which notes answer the question", http=http)
    context = Context(tuple(_choose(found, None if told.failed else told.yes)), chosen=not told.failed)
    trace.note("items", stream="notes", items=[_noted(i) for i in context.items])
    return context


def _about(asked: Asked, plays: level.Level) -> dict:
    about = {"said_before": {"player": asked.before[0], "coach": asked.before[1]}} if asked.before else {}
    return about | {"player_wrote": asked.question, "player_level": plays.name}


def _short(passage: Passage) -> dict:
    return {"title": passage.title, "text": " ".join(passage.text.split()[:WORDS])}


def _choose(found: list[shelf.Found], yes: Mapping[str, float] | None) -> list[Item]:
    """Each candidate with what became of it. Without Jev the first ones of the search are taken."""
    if yes is None:
        return [Item(f.passage, f.ranks, None, "" if n < MOST else "too far down") for n, f in enumerate(found)]
    sure = sorted((f for f in found if yes[f.passage.id] >= SURE), key=lambda f: -yes[f.passage.id])
    best = {f.passage.id for f in sure[:MOST]}
    out = []
    for f in found:
        likely = yes[f.passage.id]
        why = "" if f.passage.id in best else "does not answer" if likely < SURE else "others answer better"
        out.append(Item(f.passage, f.ranks, likely, why))
    return out


def _noted(item: Item) -> dict:
    p = item.passage
    return {
        "id": p.id, "title": p.title, "ranks": item.ranks, "jev": item.jev and round(item.jev, 3),
        "taken": item.taken, "why": item.why, "words": len(p.text.split()),
    }  # fmt: skip

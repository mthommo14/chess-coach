"""Does it help the coach to have the right text before it, and which way of finding that text is the best one?

Every version is the cheap coach of the app, with the same model, tools, notes and checks. They differ in one thing:
what of the notes stands before the model when it answers. Each question is put to all of them, one right after the
other, and they are compared question by question.

    python -m evals.ladder ask <name> --first 10 --share 0.25 --budget 3.5    # ten questions to every version
    python -m evals.ladder ask <name> --first 60 --share 0.35 --budget 3.5 --versions today jev by_hand
    python -m evals.judge <name>/<version>                                    # for each, on the Claude login
    python -m evals.ladder report <name>

`ask` goes on where it stopped, so the ten questions of a first run are the first ten of a longer one.
Until an answer is back it counts against `--share` and `--budget` with the most it may cost, 5 cents
(`money.MOST_A_TALK`). So a share of 20 cents and what was paid keeps four going at once, and one below 5 asks nothing.
A version is a function from what was asked to the passages that go in. To try another, write one and name it in
VERSIONS.

The checked answers in the notes were written with the bank's tuning questions in view, so on these questions the app
knows more than it will on a new one. `ask --unwritten` takes that away: for each question the answers that were written
for it are hidden from every version, and the text of the note stays. Only questions whose note answers them by itself
are asked then.

What counts was fixed before the first run: an answer is right when the judge says both that it is true and that it
answers what was asked. The rest is there to understand it.
"""

import argparse
import asyncio
import collections
import contextlib
import dataclasses
import functools
import hashlib
import json
import math
import multiprocessing
import os
import shutil
import statistics
import sys
from collections.abc import Awaitable, Callable, Iterator, Sequence
from concurrent.futures import FIRST_COMPLETED, Future, ProcessPoolExecutor, wait
from dataclasses import dataclass
from pathlib import Path

import chess
import httpx

from chess_coach import knowledge, notesearch, openings, shelf
from chess_coach.coach import board as practice
from chess_coach.coach import chat, first, jev, known, openrouter, tools, trace
from chess_coach.shelf import build, passages
from chess_coach.shelf.passages import Passage
from evals import bank_cases, client, money, run, world
from evals.compare import by_luck, chance
from evals.finding import HERE as RIGHT
from evals.judge import MARKS

# The wording and the numbers of the steps that are tried here.
ANSWERS = "Does this passage answer the player's question?"
A_PART = "Does this passage give a part of the answer to the player's question?"  # only when nothing passed the first
OPEN_IT = "Is this one of the notes to open to answer the player's question?"  # of a note's title and first sentence
SURE = 0.5  # how likely a yes has to be
CANDIDATES = 40  # that the search finds for Jev
MOST = 2  # passages that go in after a choice
UNCHOSEN = 3  # and without one
WORDS = 120  # of a passage that Jev reads
AT_ONCE = 160  # notes of the map in one request
MAP_PATIENCE = 6.0  # seconds for the map, which is eight times as long as forty passages
READ_THEM = """# The notes

Everything the coach's checked notes say. When one of them answers the player, say what it says: they are right where your memory may not be."""  # noqa: E501

SEARCH = "search_knowledge"
NOTES = ("note", "answer")  # the kinds of passage that come from the notes
BASE = "today"


# ---------- the versions ----------


@dataclass(frozen=True)
class Asked:
    question: str
    before: tuple[str, str] | None  # the question and the answer before it
    row: dict  # the question of the bank, for the board. Only `by_hand` may look at the rest of it
    http: httpx.AsyncClient | None = None

    @property
    def last(self) -> bool:
        return self.question == self.row["turns"][-1]


Pick = Callable[[Asked], Awaitable[list[Passage]]]


async def nothing(asked: Asked) -> list[Passage]:
    return []


async def best_three(asked: Asked) -> list[Passage]:
    return (await _candidates(asked, NOTES))[:UNCHOSEN]


async def chosen_by_jev(asked: Asked) -> list[Passage]:
    return await _choose(asked, await _candidates(asked, NOTES))


async def with_books(asked: Asked) -> list[Passage]:
    """A passage of a book only when no note passed."""
    return await chosen_by_jev(asked) or await _choose(asked, await _candidates(asked, ("book", "wiki")))


async def by_the_map(asked: Asked) -> list[Passage]:
    """No search: Jev goes through the list of all notes, and the ones it opens go in whole."""
    notes = list(knowledge.notes().values())
    lines = [Passage(n.id, passages.NOTES, "note", n.title, n.topic, n.about) for n in notes]
    parts = [lines[at : at + AT_ONCE] for at in range(0, len(lines), AT_ONCE)]
    found = await asyncio.gather(*(_yes(asked, OPEN_IT, part, MAP_PATIENCE) for part in parts))
    sure = sorted((one for part in found for one in part or []), key=lambda one: -one[1])
    return [_whole(knowledge.notes()[p.id]) for p, _ in sure[:MOST]]


async def by_hand(asked: Asked) -> list[Passage]:
    """What a person would put in: the ceiling. Before the last question of a conversation it is what the search has."""
    if not asked.last:
        return (await _candidates(asked, NOTES))[:MOST]
    return wanted(asked.row["id"])[:MOST]


@dataclass(frozen=True)
class Version:
    about: str
    pick: Pick | None = None
    reads_all: bool = False  # every note stands in the fixed part of the prompt
    route: str = ""  # the providers to ask, where the usual ones would cost too much
    switch: bool = False  # the app's own use of Jev, CHESS_COACH_JEV


VERSIONS = {
    BASE: Version("As the app does it today: a checked answer word for word, or the best note by words"),
    "app_jev": Version("The app with CHESS_COACH_JEV=1: Jev chooses when no checked answer fits", switch=True),
    "nothing": Version("Nothing put in: the model has only its tools", nothing),
    "best_three": Version("The best 3 passages of the joined search", best_three),
    "jev": Version("40 candidates of the joined search, of which Jev takes at most 2", chosen_by_jev),
    "books": Version("The same, and a passage of a book when no note passes", with_books),
    # For what it has read before, the usual provider takes two thirds of the price. This one takes a twentieth.
    "all_notes": Version("Every note in the fixed part of the prompt", reads_all=True, route="morph/fp8"),
    "by_hand": Version("The right note put in by hand: the ceiling", by_hand),
    "map": Version("No search: Jev reads the list of all notes and opens at most 2", by_the_map),
}


async def _candidates(asked: Asked, kinds: Sequence[str]) -> list[Passage]:
    key = openings.key(chess.Board(shown["fen"])) if (shown := bank_cases._board(asked.row["board"])) else None
    look = functools.partial(shelf.find, before=asked.before, key=key, kinds=kinds, limit=CANDIDATES)
    return [f.passage for f in await asyncio.to_thread(look, asked.question)]


async def _choose(asked: Asked, found: list[Passage]) -> list[Passage]:
    """The passages that answer, or when there are none those that give a part of it. When Jev is silent the search
    decides."""
    for asks in (ANSWERS, A_PART):
        sure = await _yes(asked, asks, found, jev.PATIENCE)
        if sure is None:
            return found[:MOST]
        if sure:
            return [p for p, _ in sure[:MOST]]
    return []


async def _yes(asked: Asked, asks: str, found: list[Passage], patience: float) -> list[tuple[Passage, float]] | None:
    """The passages that Jev says yes to, the surest first, and how sure it is. None when it does not answer."""
    about: dict = {"player_wrote": asked.question}
    if asked.before:
        about = {"before_that": {"player_wrote": asked.before[0], "coach_said": asked.before[1]}} | about
    questions = {
        p.id: jev.question(asks, passage={"title": p.title, "text": " ".join(p.text.split()[:WORDS])}) for p in found
    }
    told = await jev.decide(about, questions, what=asks, http=asked.http, patience=patience)
    if told.failed:
        return None
    sure = sorted(((p, told.yes[p.id]) for p in found if told.yes[p.id] >= SURE), key=lambda one: -one[1])
    trace.note("items", stream="notes", items=[
        {"id": p.id, "title": p.title, "ranks": {}, "jev": round(told.yes[p.id], 3), "taken": told.yes[p.id] >= SURE,
         "why": "", "words": len(p.text.split())} for p in found])  # fmt: skip
    return sure


def _whole(note: knowledge.Note) -> Passage:
    """A note with what people ask about it, as one passage."""
    text = "\n".join([
        *(p.text for p in passages.by_note()[note.id] if p.kind == "note"), *(f"{q} {a}" for q, a in note.asked)
    ])  # fmt: skip
    return Passage(f"note:{note.id}", passages.NOTES, "note", note.title, note.topic, text)


@functools.cache
def _right() -> dict[str, list[str]]:
    rows = (json.loads(line) for line in RIGHT.read_text(encoding="utf-8").splitlines())
    return {row["bank"]: row["wants"] for row in rows if "bank" in row}


def written_for(question: str) -> set[str]:
    """The checked answers to a question of the bank, by the questions they stand under."""
    return {want for want in _right().get(question, []) if not want.startswith("note:")}


def wanted(question: str) -> list[Passage]:
    """The passages that answer a question of the bank, the best first (`finding.jsonl`). None when no note does."""
    answers = {p.title: p for p in passages.of_notes().values() if p.kind == "answer"}
    out: list[Passage] = []
    for want in _right().get(question, []):
        note = want.removeprefix("note:")
        out += (
            ([answers[want]] if want in answers else [])
            if note == want
            else [p for p in passages.by_note()[note] if p.kind == "note"]
        )
    return out


# ---------- the coach with a version in it ----------


@functools.cache
def all_notes() -> str:
    parts = (_whole(note) for note in knowledge.notes().values())
    return "\n\n".join([READ_THEM, *(f"## {p.title}\n{p.text}" for p in parts)])


class Handed(openrouter.OpenRouterClient):
    """The cheap coach, who gets the passages of a version in the place of what the app finds for it today: the checked
    answer that is said word for word (`known.py`) and the notes that are looked up first (`first.py`). They come as
    the result of its own tool, so everything that checks an answer works as it always does."""

    def __init__(self, session_id: str, version: Version, row: dict, **more):
        system = chat.system_prompt()
        super().__init__(session_id, f"{all_notes()}\n\n{system}" if version.reads_all else system, **more)
        self._version, self._row = version, row
        self._passages: list[Passage] | None = None

    async def query(self, prompt, question, first, opening, *, general=False, **more) -> None:
        looks = general or any(f.tool == SEARCH for f in first) or self._version.pick is by_hand
        first = [f for f in first if f.tool != SEARCH]
        looks = looks and self._version.pick is not None
        await super().query(prompt, question, first, opening, general=looks, **more)

    async def _known(self) -> str:
        self._passages = await self._version.pick(Asked(self._question, self._before(), self._row, self._http))
        self._first = [*self._first, first.First(SEARCH, {"query": self._question})]
        return ""

    async def _run(self, name: str, args: dict, problem: str | None) -> tuple[dict, bool]:
        if name != SEARCH or self._passages is None:
            return await super()._run(name, args, problem)
        told, self._passages = _told(self._passages), None
        spec = dataclasses.replace(next(s for s in tools.specs("app") if s.name == SEARCH), run=lambda *_: told)
        return await asyncio.to_thread(tools.call, spec, args, self.session_id, board=True)

    def _proof(self, text: str, *, last: bool) -> tuple[str, str | None]:
        if not self._version.reads_all:
            return super()._proof(text, last=last)
        kept = self._new
        self._new = [*kept, {"role": "system", "content": all_notes()}]  # what it has read proves what it says
        try:
            return super()._proof(text, last=last)
        finally:
            self._new = kept


def _told(found: list[Passage]) -> dict:
    if not found:
        return {"passages": [], "about": "No note answers this.", "summary": "No note on that"}
    told = [
        {"note": p.note, "title": p.title, "text": p.text}
        if p.note
        else {"book": p.path, "title": p.title, "text": p.text, "credit": p.credit}
        for p in found
    ]
    return {"passages": told, "summary": f"Found {len(told)} passages"}


@contextlib.contextmanager
def _without(answers: set[str]) -> Iterator[None]:
    """These checked answers are in none of the notes, for as long as this lasts. The passages keep their ids, so the
    shelf that was built with them still fits: what it finds and nobody has is left out (`shelf/finding.py`)."""
    before = known.questions, passages.of_notes, notesearch._questions
    kept = tuple(k for k in known.questions() if k.question not in answers)
    others = {i: p for i, p in passages.of_notes().items() if p.kind != "answer" or p.title not in answers}
    made_of_them = known.instructions, passages.by_note, notesearch._index
    known.questions, passages.of_notes = lambda: kept, lambda: others
    notesearch._questions = lambda note: [q for q, _ in note.asked if q not in answers]
    for made in made_of_them:
        made.cache_clear()
    _warm()
    try:
        yield
    finally:
        known.questions, passages.of_notes, notesearch._questions = before
        for made in made_of_them:
            made.cache_clear()


@contextlib.contextmanager
def _as(version: Version, row: dict) -> Iterator[None]:
    """The app's coach is this version, for one conversation."""
    client_of_the_app, every = chat.new_client, run.EVERY
    outside = {
        name: os.environ.get(name, "") for name in ("CHESS_COACH_JEV", "CHESS_COACH_MEANING", "CHESS_COACH_ROUTE")
    }
    os.environ["CHESS_COACH_JEV"] = "1" if version.switch else ""
    os.environ["CHESS_COACH_MEANING"] = "1"
    os.environ["CHESS_COACH_ROUTE"] = version.route or outside["CHESS_COACH_ROUTE"]
    if version.pick or version.reads_all:
        chat.new_client = lambda session_id, *_: Handed(session_id, version, row)
    if version.reads_all:
        read = client.Call("read_knowledge", {}, 1, text=all_notes())
        run.EVERY = {
            name: lambda talk, check=check: check(dataclasses.replace(talk, calls=[*talk.calls, read]))
            for name, check in every.items()
        }
    try:
        yield
    finally:
        chat.new_client, run.EVERY = client_of_the_app, every
        os.environ.update(outside)


# ---------- asking ----------


def questions() -> list[dict]:
    """The bank's tuning questions that the coach looks into its notes for, or should: four with a note that answers
    them for one without, as it is among all of them. The order is by chance and always the same."""
    rows = sorted(bank_cases.rows("tuning"), key=lambda row: hashlib.sha256(row["id"].encode()).hexdigest())
    has = [row for row in rows if row["id"] in _right()]
    has_none = [row for row in rows if row["id"] not in _right() and _looks(row)]
    out: list[dict] = []
    while has and has_none:
        out += [*has[:4], has_none.pop(0)]
        has = has[4:]
    return out


def _looks(row: dict) -> bool:
    shown = bank_cases._board(row["board"])
    ready = first.ready_for(row["turns"][-1], practice.parse_state(shown) if shown else None)
    return ready["general"] or any(f.tool == SEARCH for f in ready["first"])


def _world(folder: Path, books: Path | None) -> Path:
    """The made-up player's data with a shelf in it, made once, so that every version searches the same one."""
    made, making = folder / "world", folder / "shelf"
    if made.exists():
        return made
    (making / "shelf").mkdir(parents=True, exist_ok=True)
    for path in books.glob("*.jsonl") if books else ():
        shutil.copy(path, making / "shelf")
    world.use(making)
    os.environ["CHESS_COACH_MEANING"] = "1"
    build.run()
    money.pay(money.paid_here())
    shutil.copytree(money.OUT / "world", made)
    shutil.copytree(making / "shelf", made / "shelf")
    return made


def _warm() -> None:
    """What the app has done long before anybody asks."""
    notesearch.search("pin")
    known.instructions()
    all_notes()


def _one(version: str, name: str, unwritten: bool, template: Path, folder: Path, price: money.Price) -> dict:
    case = next(c for c in bank_cases.cases("tuning") if c.name == name)
    hidden = _without(written_for(name)) if unwritten else contextlib.nullcontext()
    with hidden, _as(VERSIONS[version], case.about):
        return asyncio.run(run.run_case(case, template, folder, "app", openrouter.DEFAULT_MODEL, None, price, 1))


def _rows(folder: Path) -> list[dict]:
    """What a version has answered so far. A question that ended in an error is asked again."""
    kept = folder / "scores.json"
    rows = json.loads(kept.read_text(encoding="utf-8"))["rows"] if kept.exists() else []
    return [row for row in rows if "ran" not in row["failed"]]


def ask(args: argparse.Namespace) -> None:
    folder = money.OUT / args.name
    folder.mkdir(parents=True, exist_ok=True)
    template = _world(folder, args.books)
    world.use(template)
    rows = {version: _rows(folder / version) for version in args.versions}
    done = {(version, row["case"]) for version, found in rows.items() for row in found}
    chosen = (
        args.only
        or [
            row["id"]
            for row in questions()
            if not args.unwritten or len(_right().get(row["id"], [])) > len(written_for(row["id"]))
        ][: args.first]
    )
    todo = collections.deque(
        (version, name)
        for n, name in enumerate(chosen)
        for version in [*args.versions[n % len(args.versions) :], *args.versions[: n % len(args.versions)]]
        if (version, name) not in done
    )
    price, paid = money.price(openrouter.DEFAULT_MODEL), 0.0
    print(f"{len(todo)} answers to go. All paid runs so far: ${money.spent():.4f}.", flush=True)
    running: dict[Future, tuple[str, str]] = {}  # each with its version and what is set aside for it
    context = multiprocessing.get_context("spawn")
    with ProcessPoolExecutor(args.workers, context, initializer=_warm, max_tasks_per_child=25) as pool:
        while todo or running:
            while todo and len(running) < args.workers:
                within = paid + money.MOST_A_TALK * (len(running) + 1) <= args.share
                if not (within and (aside := money.set_aside(args.budget))):
                    print(f"Stopped with {len(todo)} to go: the next one could go over what it may cost.", flush=True)
                    todo.clear()
                    break
                version, name = todo.popleft()
                (folder / version).mkdir(exist_ok=True)
                asked = pool.submit(_one, version, name, args.unwritten, template, folder / version, price)
                running[asked] = version, aside
            for ended in wait(running, return_when=FIRST_COMPLETED)[0]:
                (version, aside), row = running.pop(ended), ended.result()
                money.settle(aside, row["usd"])
                paid += row["usd"]
                rows[version].append(row)
                kept = {"door": "app", "model": openrouter.DEFAULT_MODEL, "part": "tuning", "unwritten": args.unwritten,
                        "summary": run.summary(rows[version]), "rows": rows[version]}  # fmt: skip
                (folder / version / "scores.json").write_text(json.dumps(kept, indent=1), encoding="utf-8")
                print(f"{'NO ' if row['failed'] else 'ok '} {version:10s} {row['case']} {row['seconds']}s "
                      f"{100 * row['usd']:.3f} cents " + "; ".join(row["failed"].values()), flush=True)  # fmt: skip
    print(f"This cost ${paid:.4f}. All paid runs so far: ${money.spent():.4f}.")


# ---------- the report ----------


def _load(folder: Path) -> dict[str, dict]:
    """Every question a version has answered, with the judge's marks and the notes it was given and found."""
    judged = folder / "judged.json"
    marks = json.loads(judged.read_text(encoding="utf-8")) if judged.exists() else {}
    out = {}
    for row in _rows(folder):
        talk = json.loads((folder / f"{row['case']}.{row['n']}.json").read_text(encoding="utf-8"))
        judge = marks.get(f"{row['case']}.{row['n']}")
        out[row["case"]] = row | {"marks": judge, "notes": notes_read(talk), "handed": notes_handed(talk)}
    return out


def notes_handed(talk: dict) -> set[str] | None:
    """The ids of the notes whose passages stood before the model when it began its last answer. None when the version
    hands over no passages. The app of today looks notes up in other ways, and those only `notes_read` can count."""
    last = (c["result"] for c in talk["calls"] if c["turn"] == len(talk["turns"]) and not c["failed"])
    told = next((result["passages"] for result in last if "passages" in result), None)
    return None if told is None else {p.get("note") or p["book"] for p in told}


def notes_read(talk: dict) -> set[str]:
    """The ids of the notes that the model had in the last turn, whoever looked them up."""
    out: set[str] = set()
    for call in talk["calls"]:
        if call["turn"] == len(talk["turns"]) and not call["failed"]:
            told = call["result"]
            out |= {p.get("note") or p["book"] for p in told.get("passages") or []}
            out |= {told["best"]["id"]} if "best" in told else set()
            out |= {told["id"]} if call["name"] == "read_knowledge" else set()
    return out


def difference(pairs: Sequence[tuple[bool, bool]]) -> tuple[float, float, float]:
    """How much larger the second share is than the first, in points, and its 95% range (Agresti and Min, 2005: half a
    question is added to each corner of the table, which keeps the range honest for few questions)."""
    n = len(pairs) + 2
    better, worse = sum(b and not a for a, b in pairs) + 0.5, sum(a and not b for a, b in pairs) + 0.5
    mid = (better - worse) / n
    half = 1.96 * math.sqrt(better + worse - (better - worse) ** 2 / n) / n
    exact = sum(b - a for a, b in pairs) / len(pairs)
    return 100 * exact, 100 * (mid - half), 100 * (mid + half)


def in_a_word(luck: float) -> str:
    return "not luck" if luck < 0.01 else "hardly luck" if luck < 0.05 else "may be luck"


SHARES: dict[str, Callable[[dict], bool]] = {
    "Right: true and answers": lambda row: row["marks"]["true"] and row["marks"]["answers"],
    "All five": lambda row: all(row["marks"][m] for m in MARKS),
    **{m.capitalize(): lambda row, m=m: row["marks"][m] for m in MARKS},
    "Every check by code": lambda row: not row["failed"],
}


def report(name: str, against: str = BASE) -> str:
    folder = money.OUT / name
    found = {v: _load(folder / v) for v in VERSIONS if (folder / v / "scores.json").exists()}
    out = ["| Version | Questions | " + " | ".join(SHARES) + " | Seconds, median | The slowest tenth from | Cents |",
           "|---|---|" + "---|" * (len(SHARES) + 3)]  # fmt: skip
    for version, rows in found.items():
        judged = [r for r in rows.values() if r["marks"]]
        cells = [_share([told(r) for r in judged]) for told in SHARES.values()] if judged else ["-"] * len(SHARES)
        seconds = [r["seconds"] for r in rows.values()]
        slow = statistics.quantiles(seconds, n=10, method="inclusive")[-1] if len(seconds) > 1 else seconds[0]
        cents = 100 * statistics.mean(r["usd"] for r in rows.values())
        out.append(f"| {version} | {len(judged)} of {len(rows)} | " + " | ".join(cells)
                   + f" | {statistics.median(seconds):.1f} | {slow:.1f} | {cents:.3f} |")  # fmt: skip
    base = found.get(against, {})
    out += ["", f"Against `{against}`, question by question: points, the 95% range, better and worse, and how likely "
            "luck alone gives as much.", "", "| Version | Pairs | " + " | ".join(SHARES) + " | Seconds |",
            "|---|---|" + "---|" * (len(SHARES) + 1)]  # fmt: skip
    for version, rows in found.items():
        if version == against:
            continue
        both = [k for k in rows if k in base and rows[k]["marks"] and base[k]["marks"]]
        if both:
            cells = [_change([(told(base[k]), told(rows[k])) for k in both]) for told in SHARES.values()]
            slower = statistics.median(rows[k]["seconds"] - base[k]["seconds"] for k in both)
            out.append(f"| {version} | {len(both)} | " + " | ".join(cells) + f" | {slower:+.1f} |")
    out += [
        "",
        "| Version | Was handed the right note, where there is one | Had read it by the end, also by its own look-up "
        "| Was handed a note where none answers | Had read one by the end |",
        "|---|---|---|---|---|",
    ]
    for version, rows in found.items():
        if VERSIONS[version].reads_all:
            continue
        cells = []
        for there_is_one in (True, False):
            asked = {k: r for k, r in rows.items() if (k in _right()) == there_is_one}
            right = {k: {p.note for p in wanted(k)} if there_is_one else r["notes"] for k, r in asked.items()}
            handed = {k: r["handed"] for k, r in asked.items() if r["handed"] is not None}
            cells += [_share([bool(notes & right[k]) for k, notes in handed.items()]),
                      _share([bool(r["notes"] & right[k]) for k, r in asked.items()])]  # fmt: skip
        out.append(f"| {version} | " + " | ".join(cells) + " |")
    return "\n".join([*out, "", *(f"- `{v}`: {VERSIONS[v].about}." for v in found)])


def _share(held: Sequence[bool]) -> str:
    if not held:
        return "-"
    low, high = by_luck(sum(held), len(held))
    return f"{100 * sum(held) / len(held):.0f}% ({low} to {high})"


def _change(pairs: Sequence[tuple[bool, bool]]) -> str:
    more, low, high = difference(pairs)
    better, worse = sum(b and not a for a, b in pairs), sum(a and not b for a, b in pairs)
    luck = chance(better, worse)
    return f"{more:+.0f} ({low:+.0f} to {high:+.0f}), {better} and {worse}, {luck:.2f} {in_a_word(luck)}"


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    todo = ap.add_subparsers(dest="what", required=True)
    asking = todo.add_parser("ask", help="put the questions to the versions")
    asking.add_argument("name")
    asking.add_argument("--versions", nargs="+", choices=VERSIONS, default=[v for v in VERSIONS if v != "books"])
    which = asking.add_mutually_exclusive_group(required=True)
    which.add_argument("--first", type=int, help="how many questions, from the first")
    which.add_argument("--only", nargs="+", help="these questions, by their names in the bank")
    asking.add_argument("--unwritten", action="store_true", help="hide the answers that were written for a question")
    asking.add_argument("--workers", type=int, default=4, help="conversations at the same time")
    asking.add_argument("--share", type=float, required=True, help="dollars: the most that this call may cost")
    asking.add_argument("--budget", type=float, required=True, help="dollars: the most all paid runs may have cost")
    asking.add_argument("--books", type=Path, help="a folder with passages of books, for a ladder that is new")
    reading = todo.add_parser("report", help="the versions side by side")
    reading.add_argument("name")
    reading.add_argument("--against", choices=VERSIONS, default=BASE, help="the version the others are held against")
    args = ap.parse_args()
    if args.what == "ask":
        ask(args)
    else:
        print(report(args.name, args.against))


if __name__ == "__main__":
    main()

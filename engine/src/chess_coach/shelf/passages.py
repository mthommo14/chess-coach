"""What the shelf is made of: passages, each one thought that can be read by itself.

The coach's own notes are cut here: the note itself, and each question of its `## Asked` with the answer. Books and
other free texts come as files, `<data>/shelf/<source id>.jsonl` with one passage a line, and those are git-ignored.
"""

import dataclasses
import json
import re
from collections.abc import Iterator
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from chess_coach import config, harness, openings
from chess_coach.knowledge import TOPICS, Note, notes

KINDS = ("note", "answer", "book", "wiki", "opening", "game")
CHECKED = ("notes", "lines", "words")
NOTES = "notes"  # the source of the coach's own
MOST_WORDS = harness.step("find").count("longest")
_NEW_THOUGHT = re.compile(r"\n(?=- |\n)")  # a list or a new paragraph; inside one, each sentence has its line


@dataclass(frozen=True)
class Passage:
    id: str  # "note:tactics/fork#0", "answer:rules/castling#3", "book:capablanca-fundamentals/12#4"
    source: str  # NOTES, or the id of a source in shelf/sources.json
    kind: str  # one of KINDS
    title: str  # of an answer it is the question
    path: str  # "Chess Fundamentals > First principles > Pawn promotion"
    text: str  # what the model may read, whole sentences, at most MOST_WORDS
    level: str | None = None  # one of knowledge.LEVELS
    key: str | None = None  # the position it is about, as `openings.key` writes it
    checked: str = "words"  # "notes", "lines" (its moves were played through and Stockfish agrees), "words" (no moves)
    credit: str = ""  # who wrote it and under what licence, one line; empty for the notes

    @property
    def note(self) -> str | None:
        """The id of the note it is from."""
        return self.id.partition(":")[2].partition("#")[0] if self.source == NOTES else None


def folder() -> Path:
    """Where the books and the store are. They are the same for every player."""
    return config.shared_dir() / "shelf"


def _prose(text: str) -> str:
    """The notes have a line for each sentence. A reader gets paragraphs and lists."""
    return "\n".join(" ".join(part.split()) for part in _NEW_THOUGHT.split(text) if part.strip())


def _pieces(text: str) -> list[str]:
    """The text whole, or cut between its paragraphs where it is too long for one passage."""
    out: list[str] = []
    for part in text.split("\n"):
        if out and len(f"{out[-1]} {part}".split()) <= MOST_WORDS:
            out[-1] += f"\n{part}"
        else:
            out.append(part)
    return out


def _of_note(note: Note) -> Iterator[Passage]:
    path = f"{TOPICS[note.topic][0]} > {note.title}"
    text = _prose(note.text)
    if note.opening and note.moves:
        text = f"{openings.numbered_san(note.moves)}\n{text}"
    for name, more in (("Remember", note.remember), ("Practise", note.practise)):
        if more:
            text += f"\n{name}: {' '.join(more.split())}"
    for i, piece in enumerate(_pieces(text)):
        yield Passage(f"note:{note.id}#{i}", NOTES, "note", note.title, path, piece, note.level, _about(note), "notes")
    for i, (question, answer) in enumerate(note.asked):
        yield Passage(f"answer:{note.id}#{i}", NOTES, "answer", question, path, answer, note.level, None, "notes")


def _about(note: Note) -> str | None:
    """The position a note is about: an opening's after its moves, and else the first one it shows. A game is about more
    than one."""
    if note.game or not note.boards:
        return None
    first = note.boards[0]
    found = openings.key(first.positions[-1] if note.opening else first.positions[0])
    return None if found == openings.START_KEY else found


@lru_cache(maxsize=1)
def of_notes() -> dict[str, Passage]:
    """Every passage of the notes by id, in the notes' order."""
    return {p.id: p for note in notes().values() for p in _of_note(note)}


@lru_cache(maxsize=1)
def by_note() -> dict[str, list[Passage]]:
    """The passages of each note by the note's id."""
    out: dict[str, list[Passage]] = {}
    for p in of_notes().values():
        out.setdefault(p.note, []).append(p)
    return out


def read(path: Path) -> Iterator[Passage]:
    """The passages of one file. A line that is no passage is an error, with its number."""
    with path.open(encoding="utf-8") as lines:
        for number, line in enumerate(lines, 1):
            if not line.strip():
                continue
            try:
                found = Passage(**json.loads(line))
            except (TypeError, ValueError) as err:
                raise ValueError(f"{path.name}, line {number}: {err}") from err
            if wrong := problem(found):
                raise ValueError(f"{path.name}, line {number}: {wrong}")
            yield found


def problem(passage: Passage) -> str | None:
    """What is wrong with a passage from outside, or None."""
    if not all((passage.id, passage.source, passage.title, passage.path, passage.text.strip(), passage.credit)):
        return "a passage needs an id, a source, a title, a path, a text and a credit"
    if passage.kind not in KINDS or passage.checked not in CHECKED:
        return f"unknown kind or check: {passage.kind}, {passage.checked}"
    if passage.source == NOTES or passage.checked == "notes":
        return "only the coach's own notes are notes"
    if len(passage.text.split()) > MOST_WORDS:
        return f"{len(passage.text.split())} words, and {MOST_WORDS} is the most"
    return None


def of_files() -> Iterator[Passage]:
    """The passages of every book and other text in the folder."""
    for path in sorted(folder().glob("*.jsonl")):
        yield from read(path)


def write(path: Path, passages: list[Passage]) -> None:
    """One passage a line, as `read` takes them."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "".join(json.dumps(dataclasses.asdict(p), ensure_ascii=False) + "\n" for p in passages),
        encoding="utf-8",
        newline="\n",
    )

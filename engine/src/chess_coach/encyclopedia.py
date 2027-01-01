"""The chess notes for the app: browse them by topic, search them, and read one with what goes with it.

The notes are `knowledge.py`'s and the search is `notesearch.py`'s, the ones the coach uses. The shapes are in
docs/api.md.
"""

import contextlib
import functools
from pathlib import Path
from typing import Literal

import chess
import duckdb
from fastapi import APIRouter, Query

from chess_coach import config, db, knowledge, notesearch, openings, pictures, state, training
from chess_coach.knowledge import Board, Note

Topic = Literal[tuple(knowledge.TOPICS)]
Level = Literal[knowledge.LEVELS]
MAX_OPENINGS = 3
ENOUGH = 100  # puzzles


def summary(note: Note) -> dict:
    return {"id": note.id, "topic": note.topic, "title": note.title, "about": note.about, "level": note.level,
            "has_board": bool(note.boards), "board": _picture(note)}  # fmt: skip


def _picture(note: Note) -> dict | None:
    """The position that stands for a note in a list. What begins as every game does is shown where its moves lead,
    and so is every opening. Of anything else it is the first position, which gives no answer away."""
    if not note.boards:
        return None
    board = note.boards[0]
    if (note.topic in ("openings", "games") or board.start == chess.STARTING_FEN) and board.line:
        return pictures.picture(board.positions[-1].fen(), note.orientation, board.line[-1])
    return pictures.picture(board.start, note.orientation)


def topics() -> dict:
    notes = knowledge.notes().values()
    return {"count": len(notes), "topics": [
        {"id": t, "title": title, "about": about, "notes": [summary(n) for n in notes if n.topic == t]}
        for t, (title, about) in knowledge.TOPICS.items()
    ]}  # fmt: skip


def search(text: str, topic: str | None = None, level: str | None = None, limit: int = 8) -> dict:
    found = notesearch.search(text, topic=topic, level=level, limit=limit)
    lines = notesearch.openings_named(text, MAX_OPENINGS) if topic in (None, "openings") else []
    return {"notes": [summary(n) for n in found], "openings": [
        {"name": o.name, "eco": o.eco, "moves": [{"uci": u, "san": s} for u, s in zip(o.uci, o.san, strict=True)]}
        for o in lines
    ]}  # fmt: skip


def read(note: Note) -> dict:
    return summary(note) | {
        "text": note.text,
        "practise": note.practise,
        "boards": [_board(b, note.orientation) for b in note.boards],
        "game": note.game,
        "opening": _opening(note),
        "related": [summary(knowledge.notes()[i]) for i in note.related],
        "puzzles": _puzzles(note),
        "lessons": _lessons(note),
    }


def _board(board: Board, orientation: str) -> dict:
    return {"start_fen": board.start, "moves": board.line, "orientation": orientation, "verdict": board.verdict,
            "answer": board.answer, "as_good": board.as_good, "name": board.name, "question": board.ask,
            "text": board.text}  # fmt: skip


def _opening(note: Note) -> dict | None:
    if not note.opening:
        return None
    with contextlib.suppress(openings.BookMissingError):
        if found := openings.book().by_name(note.opening):
            return {"name": found.name, "eco": found.eco}
    return {"name": note.opening, "eco": None}


@functools.lru_cache(maxsize=2)
def _counts(library: Path, changed: int) -> tuple[dict[str, int], dict[str, int]]:
    """How many puzzles the library has by theme and by opening. It is counted once for each version of the file."""
    with contextlib.closing(duckdb.connect(str(library), read_only=True)) as con:
        themes = dict(con.execute("SELECT theme, puzzles FROM themes").fetchall())
        return themes, dict(con.execute("SELECT tag, puzzles FROM openings").fetchall())


def _puzzles(note: Note) -> list[dict]:
    """The sets of the puzzle library that train a note, with how many puzzles each has. Empty ones are left out."""
    if not db.library_ready():
        return []
    variations, families = openings.library_tags(note.opening) if note.opening else ([], [])
    library = config.library_db()
    themes, tags = _counts(library, library.stat().st_mtime_ns)
    out = []
    # The variation when the library has enough of it for a few sets, and else the whole opening.
    known = [t for t in variations if tags.get(t, 0) >= ENOUGH] or [t for t in families if t in tags]
    if tag := next(iter(known), None):
        name = tag.replace("_", " ")
        out.append({"title": name, "theme": None, "opening": name, "count": tags[tag]})
    return out + [
        {"title": training.theme_name(t), "theme": t, "opening": None, "count": themes[t]}
        for t in note.themes if t in themes
    ]  # fmt: skip


def _lessons(note: Note) -> list[dict]:
    """The player's lessons on the note's opening or a line of it."""
    if not note.opening:
        return []
    name = openings.norm(note.opening)
    return [ls for ls in state.list_lessons() if openings.norm(ls["opening"]["name"] or "").startswith(name)]


def router() -> APIRouter:
    from chess_coach.api import ApiError

    r = APIRouter()

    @r.get("/encyclopedia")
    def all_topics() -> dict:
        return topics()

    @r.get("/encyclopedia/search")
    def find(
        q: str = Query(min_length=1, max_length=300), topic: Topic | None = None, level: Level | None = None,
        limit: int = Query(8, ge=1, le=20),
    ) -> dict:  # fmt: skip
        return search(q, topic, level, limit)

    @r.get("/encyclopedia/{topic}/{name}")
    def one(topic: str, name: str) -> dict:
        note = knowledge.notes().get(f"{topic}/{name}")
        if note is None:
            raise ApiError(404, "not_found", "There is no such note.")
        return read(note)

    return r

"""The coach's chess knowledge: short notes in `knowledge/<topic>/<note>.md`, searched on demand.

One idea per note, so the coach loads what the question needs and nothing else. Each note starts with a small header
(`title`, `keywords`, `patterns` from classify.PATTERNS, `themes` in Lichess's names). A `## Position` section holds
lines of the form `- `FEN` | claim | text`, where the claim is `best <SAN>`, `win`, `draw` or `loss` for the side to
move, and `openings` notes may name their `Moves:`. `check()` proves every claim with Stockfish; the notes are
original writing, listed in NOTICE.md.
"""

import re
import sqlite3
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import chess
import chess.engine

ROOT = Path(__file__).with_name("knowledge")
TOPICS = {
    "tactics": "Tactical patterns: how pieces win material or give mate.",
    "endgames": "Endgame technique and the positions worth knowing by heart.",
    "strategy": "What to do when nothing is forced.",
    "time": "Using the clock.",
    "openings": "Opening ideas. For exact lines use find_openings and draft_opening_lesson.",
    "training": "Habits, routines and how to study.",
}
_POSITION = re.compile(r"^- `([^`]+)` \| (best \S+|win|draw|loss) \| (.+)$", re.M)
_MOVES = re.compile(r"^Moves: (.+)$", re.M)
_WORD = re.compile(r"[a-z0-9]+")
_STOP = frozenset(
    [
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "by",
        "do",
        "for",
        "from",
        "how",
        "i",
        "in",
        "is",
        "it",
        "my",
        "of",
        "on",
        "or",
        "the",
        "this",
        "to",
        "what",
        "when",
        "why",
        "with",
        "you",
    ]
)


@dataclass(frozen=True)
class Note:
    id: str  # "<topic>/<file name>"
    topic: str
    title: str
    keywords: str
    patterns: tuple[str, ...]
    themes: tuple[str, ...]
    body: str

    @property
    def positions(self) -> list[tuple[str, str, str]]:
        return _POSITION.findall(self.body)

    @property
    def moves(self) -> str | None:
        found = _MOVES.search(self.body)
        return found.group(1).strip() if found else None

    @property
    def first_line(self) -> str:
        return next(ln for ln in self.body.splitlines() if ln and not ln.startswith(("#", "-", "Moves:")))


def _split(text: str) -> tuple[str, ...]:
    return tuple(t.strip() for t in text.split(",") if t.strip())


def _read(path: Path) -> Note:
    _, header, body = path.read_text(encoding="utf-8").split("---\n", 2)
    fields = dict(line.split(": ", 1) for line in header.strip().splitlines() if ": " in line)
    topic = path.parent.name
    return Note(f"{topic}/{path.stem}", topic, fields["title"], fields.get("keywords", ""),
                _split(fields.get("patterns", "")), _split(fields.get("themes", "")), body.strip())  # fmt: skip


@lru_cache(maxsize=1)
def notes() -> dict[str, Note]:
    return {n.id: n for n in map(_read, sorted(ROOT.glob("*/*.md")))}


def index() -> dict[str, list[dict]]:
    """Every topic with its notes, to choose from without reading them."""
    return {t: [{"id": n.id, "title": n.title} for n in notes().values() if n.topic == t] for t in TOPICS}


def _query(text: str) -> str | None:
    """An FTS5 query matching any of the words, by their start, so "fork" finds "forks" and "forking"."""
    words = [w for w in _WORD.findall(text.lower()) if w not in _STOP]
    return " OR ".join(f'"{w}"*' for w in dict.fromkeys(words)) or None


def search(text: str = "", topic: str | None = None, pattern: str | None = None, limit: int = 5) -> list[Note]:
    """The best notes for a question, optionally within a topic or for one of the mistake patterns."""
    pool = [n for n in notes().values() if (not topic or n.topic == topic) and (not pattern or pattern in n.patterns)]
    query = _query(text)
    if query is None:
        return pool[:limit]
    con = sqlite3.connect(":memory:")
    try:
        con.execute(
            "CREATE VIRTUAL TABLE t USING fts5(id UNINDEXED, title, keywords, body, tokenize='porter unicode61')"
        )
        con.executemany("INSERT INTO t VALUES (?, ?, ?, ?)", [(n.id, n.title, n.keywords, n.body) for n in pool])
        hits = con.execute("SELECT id FROM t WHERE t MATCH ? ORDER BY bm25(t, 0, 8, 5, 1), id LIMIT ?",
                           (query, limit)).fetchall()  # fmt: skip
    finally:
        con.close()
    return [notes()[h[0]] for h in hits]


# ---------- proving the notes ----------

WIN_CP, DRAW_CP = 300, 60


def problems(note: Note) -> list[str]:
    """What is wrong with a note without asking the engine: names, legality, and moves that cannot be played."""
    from chess_coach.classify import PATTERNS

    out = [f"unknown pattern {p}" for p in note.patterns if p not in PATTERNS]
    if note.topic not in TOPICS:
        out.append(f"unknown topic {note.topic}")
    if not note.title or not note.body:
        out.append("no title or text")
    for fen, claim, _ in note.positions:
        try:
            board = chess.Board(fen)
            if not board.is_valid():
                out.append(f"{fen} is not legal")
            elif claim.startswith("best "):
                board.parse_san(claim.removeprefix("best "))
        except ValueError as err:
            out.append(f"{fen}: {err}")
    if note.moves:
        from chess_coach.openings import parse_pgn_moves

        try:
            parse_pgn_moves(note.moves)
        except ValueError as err:
            out.append(f"moves: {err}")
    return out


def check(engine: chess.engine.SimpleEngine, note: Note, depth: int = 22) -> list[str]:
    """What Stockfish disagrees with in a note's positions."""
    out = []
    for fen, claim, _ in note.positions:
        board = chess.Board(fen)
        info = engine.analyse(board, chess.engine.Limit(depth=depth), game=object())
        cp = info["score"].pov(board.turn).score(mate_score=10_000)
        if claim.startswith("best "):
            want = board.parse_san(claim.removeprefix("best "))
            ok = info["pv"][0] == want
            got = f"best is {board.san(info['pv'][0])}"
        else:
            ok = {"win": cp >= WIN_CP, "loss": cp <= -WIN_CP, "draw": abs(cp) <= DRAW_CP}[claim]
            got = f"score {cp / 100:+.2f}"
        if not ok:
            out.append(f"{note.id}: {fen} claims {claim}, but {got}")
    return out


def run() -> None:
    """`chess-coach knowledge`: check every note, with Stockfish for the positions."""
    from chess_coach import stockfish

    bad = [f"{n.id}: {p}" for n in notes().values() for p in problems(n)]
    engine = stockfish.open_engine()
    try:
        for n in notes().values():
            bad += check(engine, n)
    finally:
        engine.quit()
    total = sum(len(n.positions) for n in notes().values())
    print(f"{len(notes())} notes, {total} positions checked, {len(bad)} problems")
    for line in bad:
        print(f"  {line}")
    if bad:
        raise SystemExit(1)

"""Where the shelf is kept so that it can be searched. There are two of them, with the same tables and the same answers:
`<data>/shelf/shelf.sqlite` on this computer, and Postgres with pgvector (`store_postgres.py`) for the hosted copy.

`chess-coach shelf build` writes the whole of it anew, from the notes and the books beside it. How well a word fits a
passage is worked out then, by BM25, and kept as a whole number: finding is a sum, which is the same in both.
Vectors are compared one by one with no index, which takes a few milliseconds for some thousands of them.
"""

import contextlib
import hashlib
import math
import sqlite3
import struct
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import astuple, fields

from chess_coach import config
from chess_coach.shelf import passages, stems, vectors
from chess_coach.shelf.passages import Passage

TITLE, PATH, TEXT = 3, 1, 1  # what a word counts for there
FULL, LENGTH = 1.2, 0.5  # BM25: how soon more of a word stops counting, and how much a long passage loses
WHOLE = 1000  # a weight is kept in thousandths
TABLES = """
CREATE TABLE IF NOT EXISTS passages (
    number   INTEGER PRIMARY KEY,
    id       TEXT NOT NULL UNIQUE,
    source   TEXT NOT NULL,
    kind     TEXT NOT NULL,
    title    TEXT NOT NULL,
    path     TEXT NOT NULL,
    text     TEXT NOT NULL,
    level    TEXT,
    key      TEXT,
    checked  TEXT NOT NULL,
    credit   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS passages_key ON passages(key);
CREATE TABLE IF NOT EXISTS passage_words (
    word     TEXT NOT NULL,
    passage  INTEGER NOT NULL,
    weight   INTEGER NOT NULL,
    PRIMARY KEY (word, passage)
);
CREATE TABLE IF NOT EXISTS passage_vectors (
    passage   INTEGER PRIMARY KEY,
    made_from TEXT NOT NULL,              -- a hash of the model and the text, so that no vector is paid for twice
    vector    VECTOR NOT NULL
);
CREATE TABLE IF NOT EXISTS about (
    name   TEXT PRIMARY KEY,              -- model, made_at and made, which is another one after each build
    value  TEXT NOT NULL
);
"""
_COLUMNS = ", ".join(f.name for f in fields(Passage))
_NAMES = ("passages", "passage_words", "passage_vectors", "about")


def context(passage: Passage) -> str:
    """What its vector is made from: where it stands comes first, and costs nothing."""
    return f"{passage.path}\n{passage.title}\n{passage.text}"


def made_from(passage: Passage) -> str:
    return hashlib.sha256(f"{vectors.NAME}\n{context(passage)}".encode()).hexdigest()[:32]


def weights(found: Sequence[Passage]) -> Iterator[tuple[str, int, int]]:
    """For each word of each passage: the word, the passage's number, and how well they fit (BM25)."""
    counted = [
        (number, word, title * TITLE + path * PATH + text * TEXT)
        for number, word, (title, path, text) in stems.count(((p.title, p.path, p.text) for p in found), 3)
    ]
    has: dict[str, int] = {}
    length = [0] * len(found)
    for number, word, times in counted:
        has[word] = has.get(word, 0) + 1
        length[number] += times
    usual = sum(length) / max(len(found), 1)
    for number, word, times in counted:
        rare = math.log(1 + (len(found) - has[word] + 0.5) / (has[word] + 0.5))
        fits = times * (FULL + 1) / (times + FULL * (1 - LENGTH + LENGTH * length[number] / usual))
        yield word, number, round(WHOLE * rare * fits)


def _marks(values: Sequence) -> str:
    return ", ".join("?" * len(values))


class Store:
    """What both stores do in the same words. `connect` gives a connection, in one transaction, that takes `?`."""

    def __init__(self, connect: Callable[[], contextlib.AbstractContextManager]):
        self._connect = connect

    def about(self) -> dict[str, str]:
        with self._connect() as con:
            return dict(tuple(row) for row in con.execute("SELECT name, value FROM about"))

    def has_vectors(self) -> bool:
        """Whether the passages have vectors of the model that the questions get theirs from."""
        return self.about().get("model") == vectors.NAME

    def by_words(self, words: Sequence[str], kinds: Sequence[str], limit: int) -> list[str]:
        """The passages with any of these words (`stems.of_question`), best first."""
        if not words:
            return []
        with self._connect() as con:
            return [row[0] for row in con.execute(
                f"SELECT p.id, sum(w.weight) AS fits FROM passage_words w JOIN passages p ON p.number = w.passage "
                f"WHERE w.word IN ({_marks(words)}){_only(kinds)} GROUP BY p.id ORDER BY fits DESC, p.id LIMIT ?",
                (*words, *kinds, limit),
            )]  # fmt: skip

    def by_position(self, key: str, kinds: Sequence[str], limit: int) -> list[str]:
        with self._connect() as con:
            return [row[0] for row in con.execute(
                f"SELECT p.id FROM passages p WHERE p.key = ?{_only(kinds)} ORDER BY p.number LIMIT ?",
                (key, *kinds, limit),
            )]  # fmt: skip

    def by_meaning(self, vector: Sequence[float], kinds: Sequence[str], limit: int) -> list[str]:
        raise NotImplementedError

    def get(self, ids: Sequence[str]) -> dict[str, Passage]:
        with self._connect() as con:
            rows = con.execute(f"SELECT {_COLUMNS} FROM passages WHERE id IN ({_marks(ids)})", tuple(ids)).fetchall()
        return {row[0]: Passage(*row) for row in rows}

    def vectors(self) -> dict[str, bytes]:
        """Every vector that is there, packed, by what it was made from."""
        raise NotImplementedError

    def replace(self, found: Sequence[Passage], made: Mapping[str, bytes], about: Mapping[str, str]) -> None:
        """Put these in place of everything that is there, in one step: who searches meanwhile finds the old ones.
        `made` has the packed vectors by `made_from`; a passage without one is found by its words."""
        with self._connect() as con:
            self._make_tables(con)
            for name in _NAMES:
                con.execute(f"DELETE FROM {name}")
            con.executemany(
                f"INSERT INTO passages (number, {_COLUMNS}) VALUES (?, {_marks(fields(Passage))})",
                [(number, *astuple(p)) for number, p in enumerate(found)],
            )
            con.executemany("INSERT INTO passage_words (word, passage, weight) VALUES (?, ?, ?)", list(weights(found)))
            hashes = ((number, made_from(p)) for number, p in enumerate(found))
            con.executemany(
                f"INSERT INTO passage_vectors (passage, made_from, vector) VALUES (?, ?, {self._vector_mark})",
                [(number, name, self._as_kept(made[name])) for number, name in hashes if name in made],
            )
            con.executemany("INSERT INTO about (name, value) VALUES (?, ?)", list(about.items()))

    _vector_mark = "?"

    def _make_tables(self, con) -> None:
        raise NotImplementedError

    def _as_kept(self, packed: bytes):
        raise NotImplementedError


def _only(kinds: Sequence[str]) -> str:
    return f" AND p.kind IN ({_marks(kinds)})" if kinds else ""


def pack(vector: Iterable[float]) -> bytes:
    """As half-precision numbers, which find the same and take a quarter of the room."""
    values = tuple(vector)
    return struct.pack(f"<{len(values)}e", *values)


def unpack(packed: bytes) -> tuple[float, ...]:
    return struct.unpack(f"<{len(packed) // 2}e", packed)


class Local(Store):
    """The shelf in a file of SQLite, with the vectors in memory."""

    def __init__(self) -> None:
        super().__init__(self._open)
        self._path = passages.folder() / "shelf.sqlite"
        self._loaded: tuple | None = None

    def there(self) -> bool:
        return self._path.exists()

    @contextlib.contextmanager
    def _open(self) -> Iterator[sqlite3.Connection]:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        con = sqlite3.connect(self._path, timeout=10)
        try:
            with con:
                yield con
        finally:
            con.close()

    def _make_tables(self, con: sqlite3.Connection) -> None:
        for statement in filter(str.strip, TABLES.replace("VECTOR", "BLOB").split(";\n")):
            con.execute(statement)

    def _as_kept(self, packed: bytes) -> bytes:
        return packed

    def vectors(self) -> dict[str, bytes]:
        with self._open() as con:
            return dict(con.execute("SELECT made_from, vector FROM passage_vectors"))

    def _matrix(self):
        """The ids and the kinds of the passages in the order of their ids, and their vectors as a matrix."""
        import numpy as np  # the hosted copy has none, and never comes here

        with self._open() as con:
            stamp = con.execute("SELECT value FROM about WHERE name = 'made'").fetchone()
            if self._loaded is None or self._loaded[0] != stamp:
                rows = con.execute(
                    "SELECT p.id, p.kind, v.vector FROM passage_vectors v JOIN passages p ON p.number = v.passage "
                    "ORDER BY p.id"
                ).fetchall()
                matrix = np.frombuffer(b"".join(r[2] for r in rows), "<f2").astype("f4").reshape(len(rows), -1)
                length = np.linalg.norm(matrix, axis=1, keepdims=True)
                self._loaded = stamp, np.array([r[0] for r in rows]), np.array([r[1] for r in rows]), matrix / length
        return self._loaded[1:]

    def by_meaning(self, vector: Sequence[float], kinds: Sequence[str], limit: int) -> list[str]:
        import numpy as np

        ids, kind, matrix = self._matrix()
        if kinds:
            wanted = np.isin(kind, kinds)
            ids, matrix = ids[wanted], matrix[wanted]
        close = matrix @ np.array(vector, "f4")
        return [str(i) for i in ids[np.argsort(-close, kind="stable")[:limit]]]


_local: dict[str, Local] = {}


def store() -> Store | None:
    """The store of this copy, or None when nobody has built it: then the notes are searched as they are."""
    if config.shared_state():
        from chess_coach.shelf import store_postgres

        return store_postgres.store()
    where = str(passages.folder())
    if where not in _local:
        _local[where] = Local()
    return _local[where] if _local[where].there() else None

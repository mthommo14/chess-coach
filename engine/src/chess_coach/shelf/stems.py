"""The words of a text as the shelf keeps them: in the notes' own words ("horse" is a knight), without those that say
nothing, and by their stem ("losing" is "lose"). SQLite cuts the stems, for both stores, so that both find the same."""

import sqlite3
from collections.abc import Iterable, Iterator, Sequence

from chess_coach import notesearch


def count(texts: Iterable[Sequence[str]], columns: int) -> Iterator[tuple[int, str, tuple[int, ...]]]:
    """For each text (its place, from 0) and each stem in it, how often the stem stands in each of its columns."""
    names = [f"c{i}" for i in range(columns)]
    con = sqlite3.connect(":memory:")
    try:
        con.execute(f"CREATE VIRTUAL TABLE t USING fts5({', '.join(names)}, tokenize='porter unicode61')")
        con.executemany(
            f"INSERT INTO t (rowid, {', '.join(names)}) VALUES (?{', ?' * columns})",
            ((i, *(" ".join(notesearch.words(part)) for part in text)) for i, text in enumerate(texts)),
        )
        con.execute("CREATE VIRTUAL TABLE v USING fts5vocab(t, 'instance')")
        per_column = ", ".join(f"sum(col = '{name}')" for name in names)
        for doc, term, *counts in con.execute(f"SELECT doc, term, {per_column} FROM v GROUP BY doc, term"):
            yield doc, term, tuple(counts)
    finally:
        con.close()


def of_question(text: str) -> list[str]:
    """The stems of a question, with its misspelt words put right."""
    return sorted({stem for _, stem, _ in count([[" ".join(notesearch.meant(text))]], 1)})

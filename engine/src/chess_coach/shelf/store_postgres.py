"""The shelf in Postgres with pgvector, for the hosted copy: the same tables, questions and answers as `store.Local`.

It has a schema of its own beside those of the players, because it is the same for all of them, and like theirs it is
closed to Supabase's public API. Only `chess-coach shelf push` makes it, which nothing runs by itself. A hosted copy
whose database has none goes by the words of its notes, so nothing waits for this. `UNDO` takes all of it away again.
"""

import contextlib
from collections.abc import Iterator, Sequence

from chess_coach import postgres
from chess_coach.shelf.store import TABLES, Store, only, unpack

SCHEMA = "chess_shelf"
EXTENSIONS = "extensions"  # where Supabase keeps pgvector. It may stand in `public` too, if somebody put it there
UNDO = f"DROP SCHEMA {SCHEMA} CASCADE"


class Hosted(Store):
    def __init__(self) -> None:
        super().__init__(self._open)
        self._seen = False

    @contextlib.contextmanager
    def _open(self) -> Iterator[postgres.Connection]:
        with postgres.inside(f"{SCHEMA}, {EXTENSIONS}, public") as con:
            yield con

    def there(self) -> bool:
        if not self._seen:
            with self._open() as con:
                self._seen = con.execute("SELECT to_regclass(?)", (f"{SCHEMA}.about",)).fetchone()[0] is not None
        return self._seen

    def _make_tables(self, con: postgres.Connection) -> None:
        for name in (EXTENSIONS, SCHEMA):
            con.execute(f"CREATE SCHEMA IF NOT EXISTS {name}")
        con.execute(f"CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA {EXTENSIONS}")
        con.execute(postgres.from_sqlite(TABLES))
        con.execute(postgres.private(SCHEMA))

    def _as_kept(self, packed: bytes) -> str:
        return _written(unpack(packed))

    def by_meaning(self, vector: Sequence[float], kinds: Sequence[str], limit: int) -> list[str]:
        with self._open() as con:
            return [row[0] for row in con.execute(
                f"SELECT p.id FROM passage_vectors v JOIN passages p ON p.number = v.passage WHERE true{only(kinds)} "
                "ORDER BY v.vector <=> ?::vector, p.id LIMIT ?",
                (*kinds, _written(vector), limit),
            )]  # fmt: skip


def _written(vector: Sequence[float]) -> str:
    return f"[{','.join(map(repr, vector))}]"


_hosted = Hosted()


def store() -> Hosted | None:
    return _hosted if _hosted.there() else None

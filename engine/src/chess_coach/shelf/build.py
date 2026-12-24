"""`chess-coach shelf build`: the notes and the books, made ready to be searched. `chess-coach shelf push` puts the same
into the Postgres of the hosted copy, and nobody runs it but the owner."""

from chess_coach import state
from chess_coach.shelf import passages, vectors
from chess_coach.shelf.passages import Passage
from chess_coach.shelf.store import Local, context, made_from, pack


def everything() -> list[Passage]:
    """The notes first, then the books. Two passages with one id are an error."""
    found = [*passages.of_notes().values(), *passages.of_files()]
    ids: set[str] = set()
    for p in found:
        if p.id in ids:
            raise ValueError(f"two passages are called {p.id}")
        ids.add(p.id)
    return found


def run() -> None:
    """Without a key, or with CHESS_COACH_MEANING off, the new passages have no vectors and are found by their words."""
    store, found = Local(), everything()
    made = store.vectors() if store.there() else {}
    new = {made_from(p): context(p) for p in found if made_from(p) not in made}
    usd = 0.0
    if new and vectors.enabled():
        got, usd = vectors.of_passages(list(new.values()))
        made |= {name: pack(vector) for name, vector in zip(new, got, strict=True)}
    without = sum(made_from(p) not in made for p in found)
    about = {"made_at": state.now_iso(), "made": state.new_id("shelf")}
    store.replace(found, made, about | ({"model": vectors.NAME} if without < len(found) else {}))
    sources = {p.source for p in found}
    print(f"{len(found)} passages from {len(sources)} sources are on the shelf.")
    print(f"{len(found) - without} have a vector, {len(new) - without} of them new, for {usd:.4f} dollars.")
    if without:
        print(f"{without} have none. CHESS_COACH_MEANING=1 with an OPENROUTER_API_KEY makes them.")


def push() -> None:
    """Put what was built in place of what the hosted copy has. No vector is made for it, so it costs nothing."""
    from chess_coach.shelf import store_postgres

    here, found = Local(), everything()
    made = here.vectors() if here.there() else {}
    if missing := sum(made_from(p) not in made for p in found):
        raise SystemExit(f"{missing} passages have no vector yet. Run `chess-coach shelf build` first.")
    store_postgres.Hosted().replace(found, made, here.about())
    print(f"{len(found)} passages are on the hosted copy's shelf. To take it away again: {store_postgres.UNDO};")

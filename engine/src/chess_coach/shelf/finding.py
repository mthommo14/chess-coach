"""The one search over the shelf. It looks widely: a wrong passage among forty does no harm, because whoever asks
chooses from them afterwards, and one that is missing cannot be chosen.

Three ways look by themselves, and the places they give are added up (`_join`):

- words: the search over the notes that the app has (`notesearch.py`), and the words of every passage in the store.
- meaning: the vectors of the passages that are nearest to the question's (`vectors.py`).
- position: what is about the very position on the board.

A question that goes on from the last one ("and if he takes?") is looked for twice, alone and with that one in front.
Without a store the notes are searched by their words, and without vectors so are the books.
"""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field

from chess_coach import notesearch
from chess_coach.shelf import passages, stems, vectors
from chess_coach.shelf.passages import Passage
from chess_coach.shelf.store import Store, store

WAYS = ("words", "meaning", "position")
SMOOTH = 60  # in 1 / (SMOOTH + place): how little the first places of one way count for more than the next ones
PER_NOTE = 3  # passages of one note that the search over the notes brings in
DEEP = 100  # places that each way gives


@dataclass(frozen=True)
class Found:
    passage: Passage
    score: float
    ranks: dict[str, int | None] = field(default_factory=dict)  # its place by each of WAYS, from 1


def find(
    query: str,
    *,
    before: tuple[str, str] | None = None,
    key: str | None = None,
    kinds: Sequence[str] = (),
    limit: int = 40,
) -> list[Found]:
    """The passages that may help with a question, best first. `before` is the question and the answer that came before
    it, `key` the position on the board (`openings.key`), and `kinds` some of `passages.KINDS`, or all of them."""
    asked = [query, f"{before[0]}\n{query}"] if before else [query]
    on = store()
    ways = {
        "words": _order(_join(found for text in asked for found in _by_words(on, text, kinds))),
        "meaning": _order(_join(_by_meaning(on, asked, kinds))),
        "position": _by_position(on, key, kinds) if key else [],
    }
    scores = _join(ways.values())
    best = _order(scores)[:limit]
    texts = _texts(on, best)
    places = {name: {i: place for place, i in enumerate(ids, 1)} for name, ids in ways.items()}
    return [Found(texts[i], scores[i], {name: places[name].get(i) for name in WAYS}) for i in best if i in texts]


def _join(lists: Iterable[Sequence[str]]) -> dict[str, float]:
    """Reciprocal rank fusion: a passage gets more the nearer to the top it stands, and the more lists it is in."""
    scores: dict[str, float] = {}
    for found in lists:
        for place, i in enumerate(found, 1):
            scores[i] = scores.get(i, 0) + 1 / (SMOOTH + place)
    return scores


def _order(scores: dict[str, float]) -> list[str]:
    return sorted(scores, key=lambda i: (-scores[i], i))


def _fits(passage: Passage, kinds: Sequence[str]) -> bool:
    return not kinds or passage.kind in kinds


def _by_words(on: Store | None, text: str, kinds: Sequence[str]) -> list[list[str]]:
    """The passages of the notes that the app's own search finds, and those of the store."""
    own = passages.by_note()
    notes = [
        p.id for n in notesearch.search(text, limit=DEEP) for p in own[n.id][:PER_NOTE] if _fits(p, kinds)
    ]  # fmt: skip
    return [notes[:DEEP]] + ([on.by_words(stems.of_question(text), kinds, DEEP)] if on else [])


def _by_meaning(on: Store | None, asked: list[str], kinds: Sequence[str]) -> list[list[str]]:
    if on is None or not on.has_vectors():
        return []
    return [on.by_meaning(vector, kinds, DEEP) for vector in vectors.of_questions(asked) or []]


def _by_position(on: Store | None, key: str, kinds: Sequence[str]) -> list[str]:
    if on:
        return on.by_position(key, kinds, DEEP)
    return [p.id for p in passages.of_notes().values() if p.key == key and _fits(p, kinds)]


def _texts(on: Store | None, ids: list[str]) -> dict[str, Passage]:
    """The notes come from the notes themselves: a store that was built before they were changed has the old words."""
    own = passages.of_notes()
    others = [i for i in ids if i not in own]
    found = {i: p for i, p in on.get(others).items() if p.source != passages.NOTES} if on and others else {}
    return found | {i: own[i] for i in ids if i in own}

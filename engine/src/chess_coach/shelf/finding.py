"""The one search over the shelf. It looks widely: a wrong passage among forty does no harm, because whoever asks
chooses from them afterwards, and one that is missing cannot be chosen.

Three ways look by themselves, and the places they give are added up (`join`), with the numbers of harness/1-find.md:

- words: the search over the notes that the app has (`notesearch.py`), each note with those of its answers that fit the
  question best, and the words of every passage in the store.
- meaning: the vectors of the passages that are nearest to the question's (`vectors.py`).
- position: what is about the very position on the board.

A question that goes on from the last one ("and if he takes?") is looked for twice, alone and with that one in front.
Without a store the notes are searched by their words, and without vectors so are the books.
"""

import itertools
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from functools import lru_cache

from chess_coach import harness, notesearch
from chess_coach.shelf import passages, stems, vectors
from chess_coach.shelf.passages import Passage
from chess_coach.shelf.store import Store, store, weights

FIND = harness.step("find")
WAYS = {  # what a place counts for in each of them
    "words": FIND.number("words"),
    "meaning": FIND.number("meaning"),
    "position": FIND.number("position"),
}
SMOOTH = FIND.count("smooth")
PER_NOTE = FIND.count("of one note")
DEEP = FIND.count("deep")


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
    on = store()
    ways = look(on, query, before, key, kinds)
    scores = weigh(ways)
    best = order(scores)[:limit]
    texts = _texts(on, best)
    places = {name: {i: place for place, i in enumerate(ids, 1)} for name, ids in ways.items()}
    return [Found(texts[i], scores[i], {name: places[name].get(i) for name in WAYS}) for i in best if i in texts]


def look(
    on: Store | None, query: str, before: tuple[str, str] | None, key: str | None, kinds: Sequence[str]
) -> dict[str, list[str]]:
    """What each of WAYS finds by itself, best first."""
    asked = [query, f"{before[0]}\n{query}"] if before else [query]
    return {
        "words": order(join(found for text in asked for found in _by_words(on, text, kinds))),
        "meaning": order(join(_by_meaning(on, asked, kinds))),
        "position": _by_position(on, key, kinds) if key else [],
    }


def weigh(ways: Mapping[str, Sequence[str]]) -> dict[str, float]:
    """What each passage gets from all WAYS together."""
    return join((ways[name] for name in WAYS), WAYS.values())


def join(lists: Iterable[Sequence[str]], counts: Iterable[float] = itertools.repeat(1)) -> dict[str, float]:
    """Reciprocal rank fusion: a passage gets more the nearer to the top it stands, and the more lists it is in."""
    scores: dict[str, float] = {}
    for found, much in zip(lists, counts, strict=False):
        for place, i in enumerate(found, 1):
            scores[i] = scores.get(i, 0) + much / (SMOOTH + place)
    return scores


def order(scores: dict[str, float]) -> list[str]:
    return sorted(scores, key=lambda i: (-scores[i], i))


def _fits(passage: Passage, kinds: Sequence[str]) -> bool:
    return not kinds or passage.kind in kinds


def _by_words(on: Store | None, text: str, kinds: Sequence[str]) -> list[list[str]]:
    """The passages of the notes that the app's own search finds, and those of the store."""
    words, own = stems.of_question(text), passages.by_note()
    fits = _fitting(words)
    notes = [p.id for n in notesearch.search(text, limit=DEEP) for p in _best_of(own[n.id], fits) if _fits(p, kinds)]
    return [notes[:DEEP]] + ([on.by_words(words, kinds, DEEP)] if on else [])


def _best_of(note: list[Passage], fits: Mapping[str, int]) -> list[Passage]:
    """What one note brings in: how it begins, then what fits the question, wherever in the note it stands, and then
    the rest as it stands there."""
    begins, *others = note
    return [begins, *sorted(others, key=lambda p: -fits.get(p.id, 0))][:PER_NOTE]


def _fitting(words: Sequence[str]) -> dict[str, int]:
    """The passages of the notes with more than half of these words, and how well each one fits them. One with
    fewer stays where it stands in its note: brought forward, it takes the place of a better answer."""
    has: Counter[str] = Counter()
    fits: Counter[str] = Counter()
    for word in words:
        with_it = _in_notes().get(word, {})
        has.update(with_it.keys())
        fits.update(with_it)
    return {i: fits[i] for i, times in has.items() if times > len(words) / 2}


@lru_cache(maxsize=1)
def _in_notes() -> dict[str, dict[str, int]]:
    """For each word the passages of the notes with it, by id, and how well it fits them. The store has that too, but
    there may be none, or one from before the notes were changed."""
    own = list(passages.of_notes().values())
    out: dict[str, dict[str, int]] = {}
    for word, number, fits in weights(own):
        out.setdefault(word, {})[own[number].id] = fits
    return out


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

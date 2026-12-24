"""The one search over the shelf. It looks widely: a wrong passage among forty does no harm, because whoever asks
chooses from them afterwards, and one that is missing cannot be chosen."""

from collections.abc import Sequence
from dataclasses import dataclass, field

from chess_coach import notesearch
from chess_coach.shelf import passages
from chess_coach.shelf.passages import Passage

WAYS = ("words", "meaning", "position")
SMOOTH = 60  # in 1 / (SMOOTH + rank): how little the first places of one way count for more than the next ones
PER_NOTE = 3  # passages of one note that the words bring in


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
    ways = {
        "words": _by_words(query, before),
        "meaning": [],
        "position": _by_position(key) if key else [],
    }
    everything = passages.of_notes()
    wanted = {name: [i for i in ids if not kinds or everything[i].kind in kinds] for name, ids in ways.items()}
    places = {name: {i: place for place, i in enumerate(ids, 1)} for name, ids in wanted.items()}
    scores: dict[str, float] = {}
    for found in places.values():
        for i, place in found.items():
            scores[i] = scores.get(i, 0) + 1 / (SMOOTH + place)
    best = sorted(scores, key=lambda i: (-scores[i], i))[:limit]
    return [Found(everything[i], scores[i], {name: places[name].get(i) for name in WAYS}) for i in best]


def _by_words(query: str, before: tuple[str, str] | None) -> list[str]:
    """The passages of the notes that the words find, a note's own before those of the next."""
    found = [n.id for n in notesearch.search(query, limit=40)]
    if before:
        found += [n.id for n in notesearch.search(f"{before[0]} {query}", limit=40)]
    out: list[str] = []
    for note in dict.fromkeys(found):
        out += [i for i, p in passages.of_notes().items() if p.note == note][:PER_NOTE]
    return out


def _by_position(key: str) -> list[str]:
    return [i for i, p in passages.of_notes().items() if p.key == key]

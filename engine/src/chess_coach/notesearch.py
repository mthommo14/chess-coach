"""Finding the note a question is about, the way people ask: "horse", "sicillian", "when he takes sideways".

Four steps, all in memory and without a model:

1. A question that is opening moves ("1.e4 c6") finds the note of the longest opening it goes through.
2. Everyday words become the ones the notes use (`_SAID`), and words that say nothing are dropped (`_STOP`).
3. A word that is in no note is taken as the start of one ("zugz"), or as a misspelling of one from a title, the
   keywords or an opening's name.
4. SQLite's full-text search ranks the notes by those words and by the pairs that stand together, a title before
   keywords before the text. A note with one title, keyword phrase or question people ask (`## Asked`) that says the
   whole question comes before one that has the words here and there.
"""

import difflib
import itertools
import re
import sqlite3
import threading
from collections.abc import Callable
from functools import lru_cache

import chess

from chess_coach import openings
from chess_coach.knowledge import Note, notes
from chess_coach.openings import Opening

_WORD = re.compile(r"[a-z0-9]+")
_MOVE_NUMBER = re.compile(r"\b\d+\.+\s*")
_SCORE = re.compile(r"(?<!\w)[+-]\d+(\.\d+)?")  # what the engine says: "+1.5"
_WEIGHTS = "0, 10, 6, 1"  # id, title, keywords, text
_PHRASE = 3  # what the best single phrase counts for, beside the words of the whole note
ENOUGH = 0.5  # of the words that say something: with less than that in it, a note is about something else
_LIKE = 0.75  # how alike a misspelling must be
MOST_WORDS = 60  # that are looked for, which is more than a question has and less than a pasted article
MOST_READINGS = 2000  # of a question's words as words of opening names, before it is taken to name no opening

_STOP = frozenset(_WORD.findall(
    "a about all also am an and any anyone are as at be because been being but by can cant chess could did do "
    "does doesnt doing dont ever every everyone explain for from game games get gets getting give go goes going "
    "good got had happens has have having he help her him his how i if im in into is isnt it its just know "
    "let like lot make makes making me mean meaning means more most much my need no not now of off on one or "
    "our out over people please really s say says she should show so some someone something stuff t teach "
    "tell than that thats the their them then there these they thing things this those to too understand up "
    "us use used using very want was way we were what whats when where which who whos why will with work "
    "works would you your"
))  # fmt: skip

# What people say, as the notes say it. A phrase is replaced whole, so the longer ones come first.
_SAID = [
    (r"horse(y|ie|s)?", "knight"),
    (r"(the|a|my|his|her) castles?( worth)?", r"rook\2"),
    (r"(two|2|both) castles", "two rooks"),
    (r"pointy (one|piece|hat)", "bishop"),
    (r"check ?mate", "checkmate"),
    (r"stale ?mate", "stalemate"),
    (r"check mated", "checkmate"),
    (r"defen[cs]e", "defence"),
    (r"colou?r(ed)?", "colour"),
    (r"cent(er|re)", "centre"),
    (r"practi[cs]e", "practise"),
    (r"anali[sz]e|analy[sz]e", "analyse"),
    (r"vs?|versus", "against"),
    (r"mid ?game", "middlegame"),
    (r"end ?game", "endgame"),
    (r"horsies", "knights"),
    (r"swap(s|ped|ping)?", "trade"),
    (r"(last|first|back) (row|rank)", "back rank"),
    (r"rows?", "rank"),
    (r"go(ing)? over", "review"),
    (r"g[ia]v(e|ing) up", "resign"),
    (r"(turns?|becomes?|changes?) into", "promote"),
    (r"cheat(s|ed|er|ers)?", "cheating"),
]
_SAID = [(re.compile(rf"\b(?:{said})\b"), meant) for said, meant in _SAID]


def plain(text: str) -> str:
    """Lower case, without accents, apostrophes or the numbers of moves, in the notes' own words."""
    text = openings.strip_accents(text).lower().replace("'", "").replace("\u2019", "")
    text = _SCORE.sub(" evaluation ", text)
    text = " ".join(_WORD.findall(_MOVE_NUMBER.sub(" ", text)))
    for said, meant in _SAID:
        text = said.sub(meant, text)
    return text


class _Index:
    """The notes in SQLite's full-text search. One connection for all threads, one question at a time.

    `stems` matches a word in any form ("losing" finds "lose"), and `exact` puts the notes with the very word first, so
    that "opposition" is not "opposite". Both hold the notes without the words that say nothing, so that "lose queen" is
    a pair in "losing my queen". `phrases` has a row for each title, keyword phrase, opening and question people ask.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._con = sqlite3.connect(":memory:", check_same_thread=False)
        rows = [
            (n.id, *(" ".join(words(part)) for part in (n.title, _keywords(n), " ".join([n.text, *_questions(n)]))))
            for n in notes().values()
        ]
        for table, tokenizer in (("stems", "porter unicode61"), ("exact", "unicode61")):
            self._con.execute(
                f"CREATE VIRTUAL TABLE {table} USING fts5(id UNINDEXED, title, keywords, body, tokenize='{tokenizer}')"
            )
            self._con.executemany(f"INSERT INTO {table} VALUES (?, ?, ?, ?)", rows)
        self._con.execute("CREATE VIRTUAL TABLE phrases USING fts5(id UNINDEXED, words, tokenize='porter unicode61')")
        self._con.executemany(
            "INSERT INTO phrases VALUES (?, ?)",
            [
                (n.id, " ".join(words(p)))
                for n in notes().values()
                for p in (n.title, *_keywords(n).split(","), *_questions(n))
            ],
        )
        # What a misspelt word may have been meant as.
        self._names = sorted({w for r in rows for w in f"{r[1]} {r[2]}".split() if len(w) > 3})

    def _scores(self, query: str) -> dict[str, float]:
        """How well each note fits: `stems` finds it, and `exact` adds to it."""
        found, exact = (
            dict(self._con.execute(f"SELECT id, -bm25({table}, {_WEIGHTS}) FROM {table}(?)", (query,)))
            for table in ("stems", "exact")
        )
        return {i: score + exact.get(i, 0) for i, score in found.items()}

    def _best_phrase(self, queries: list[str]) -> dict[str, float]:
        """For each note the score of its phrase that says most of the question, times the share it says."""
        note: dict[int, str] = {}
        scores: dict[int, list[float]] = {}
        for query in queries:
            for row, i, score in self._con.execute("SELECT rowid, id, -bm25(phrases) FROM phrases(?)", (query,)):
                note[row] = i
                scores.setdefault(row, []).append(score)
        best: dict[str, float] = {}
        for row, found in scores.items():
            best[note[row]] = max(best.get(note[row], 0), sum(found) * len(found) / len(queries))
        return best

    def _term(self, word: str) -> tuple[str, str, dict[str, float]] | None:
        """The word as the notes have it, how to ask for it, and the notes that do. None when no note has its like."""
        close = difflib.get_close_matches(word, self._names, n=1, cutoff=_LIKE) if len(word) > 3 else []
        tries = [
            (word, f'"{word}"'),
            *([(word, f'"{word}"*')] if len(word) > 2 else []),
            *((w, f'"{w}"') for w in close),
        ]
        return next(((w, query, found) for w, query in tries if (found := self._scores(query))), None)

    def share(self, note: str, text: str) -> float:
        """How much of what a question is about is in this note: 1 when all of its words are."""
        with self._lock:
            found = [self._term(word) for word in _asked(text)]
        return sum(term is not None and note in term[2] for term in found) / len(found) if found else 0.0

    def meant(self, text: str) -> list[str]:
        with self._lock:
            found = [(word, self._term(word)) for word in _asked(text)]
        return list(dict.fromkeys(w for word, term in found for w in (word, term[0] if term else word)))

    def search(self, text: str) -> list[str]:
        """The ids of the notes with any of the words, best first."""
        with self._lock:
            terms = {word: rest for word, *rest in filter(None, map(self._term, _asked(text)))}
            pairs = [self._scores(f'"{a} {b}"') for a, b in itertools.pairwise(terms)]
            phrase = self._best_phrase([query for query, _ in terms.values()])
        single = [found for _, found in terms.values()]
        total: dict[str, float] = {}
        for i in {i for found in single for i in found}:
            # A note with most of the words is a better answer than one that is full of a single rare word.
            has = sum(i in found for found in single) / len(single)
            total[i] = has * sum(found.get(i, 0) for found in [*single, *pairs]) + _PHRASE * phrase.get(i, 0)
        return sorted(total, key=lambda i: (-total[i], i))


def words(text: str) -> list[str]:
    """The words that say something, as the notes have them."""
    return [w for w in plain(text).split() if w not in _STOP]


def _asked(text: str) -> list[str]:
    """What is looked for: each word once, and of a long text its beginning, because one search at a time goes through
    the notes for everybody."""
    return list(dict.fromkeys(words(text)))[:MOST_WORDS]


def meant(text: str) -> list[str]:
    """The same for a question that is asked of more than the notes: beside a word that they do not have stands the one
    it may be a misspelling of."""
    return _index().meant(text)


def _keywords(note: Note) -> str:
    return f"{note.keywords}, {note.opening or ''}"


def _questions(note: Note) -> list[str]:
    return [question for question, _ in note.asked]


@lru_cache(maxsize=1)
def _index() -> _Index:
    return _Index()


def moves_in(text: str) -> tuple[list[str], list[str]]:
    """The moves from the start that a question holds, as (SAN, UCI): "what is 1.e4 c6" -> e4, c6."""
    board, san, uci = chess.Board(), [], []
    for token in _MOVE_NUMBER.sub(" ", text).replace(",", " ").split():
        try:
            move = board.parse_san(token.strip(".?!"))
            if not move:  # "--" is read as a pass, which is no move
                raise ValueError(token)
        except ValueError:
            if san:
                break
            continue
        san.append(board.san(move))
        uci.append(move.uci())
        board.push(move)
    return san, uci


def _by_moves(text: str) -> Note | None:
    """The opening note for the moves in a question, when it holds any from the start.

    That is the longest opening the moves go through. When they stop just short of one ("1.d4 Nf6 2.c4 g6"), it is the
    nearest one ahead.
    """
    played = tuple(moves_in(text)[0])
    if len(played) < 2:
        return None
    lines = [n for n in notes().values() if n.opening and n.moves]
    through = [n for n in lines if played[: len(n.moves)] == n.moves]
    ahead = [n for n in lines if n.moves[: len(played)] == played]
    return max(through, key=lambda n: len(n.moves), default=None) or min(
        ahead, key=lambda n: (len(n.moves), n.id), default=None
    )


# Words that may stand beside an opening's name in a question without being part of it.
_AROUND = frozenset(_WORD.findall(
    "against answer beat beginner best black defeat idea learn line main meet move play refute reply respond sound "
    "stop theory trap variation white win"
))  # fmt: skip
# Words of opening names that are chess words first: "knight" alone is not the Two Knights.
_COMMON = frozenset(_WORD.findall("attack bishop defence game gambit king knight opening pawn queen rook system"))


def openings_named(text: str, limit: int) -> list[Opening]:
    """The lines of the opening book that a question names, by name or by moves. Empty without the book."""
    try:
        book = openings.book()
    except openings.BookMissingError:
        return []
    uci = moves_in(text)[1]
    if len(uci) >= 2:
        found = book.deepest_name(uci)
        return [found] if found else []
    wanted = list(dict.fromkeys(w for w in map(_singular, words(text)) if w not in _AROUND))
    if not wanted or (len(wanted) == 1 and wanted[0] in _COMMON):
        return []
    found = _names(book).first_reading([_name_words_like(w) for w in wanted])
    if found is None:
        return []
    meant, named = found
    return sorted(named, key=lambda o: (_place(o.name, meant), len(o.uci), len(o.name), o.name))[:limit]


class _Names:
    """The names of an opening book by the words in them, so that a question is not looked for in every name."""

    def __init__(self, book: openings.Book):
        self.book = book
        self.names = book.unique_names()
        self.with_word: dict[str, set[int]] = {}
        for i, opening in enumerate(self.names):
            for word in _name_words(opening.name):
                self.with_word.setdefault(word, set()).add(i)

    def first_reading(self, like: list[list[str]]) -> tuple[tuple[str, ...], list[Opening]] | None:
        """The first way to read the words that some name holds whole, and the names that do. `like` has for each word
        what it may be, the word as it is first: "kan" is a Sicilian, but not after "caro". The readings come in the
        order of `itertools.product`, and one whose start is in no name is not gone on with. After MOST_READINGS
        starts the question names no opening."""
        tried, dead = 0, set()

        def go(at: int, meant: tuple[str, ...], names: set[int]) -> tuple[tuple[str, ...], set[int]] | None:
            nonlocal tried
            if at == len(like):
                return meant, names
            for word in like[at]:
                tried += 1
                start = at, frozenset((*meant, word))
                left = names & self.with_word.get(word, set())
                if not left or start in dead or tried > MOST_READINGS:
                    continue
                if found := go(at + 1, (*meant, word), left):
                    return found
                dead.add(start)
            return None

        found = go(0, (), set(range(len(self.names))))
        return found and (found[0], [self.names[i] for i in sorted(found[1])])


_names_lock = threading.Lock()
_names_of: _Names | None = None


def _names(book: openings.Book) -> _Names:
    global _names_of
    with _names_lock:
        if _names_of is None or _names_of.book is not book:
            _names_of = _Names(book)
        return _names_of


def _place(name: str, meant: tuple[str, ...]) -> int:
    """How far on in an opening's name the wanted part starts: "dragon" opens "Dragon Variation", not "Anti-Dragon"."""
    parts = [_name_words(part) for part in re.split(r"[:,]", name)]
    for i, words in enumerate(parts):
        if tuple(words[: len(meant)]) == meant or (i and words[:1] == [meant[-1]]):
            return i
    return 99


def _singular(word: str) -> str:
    return word.removesuffix("s") if len(word) > 3 else word


def _name_words(name: str) -> list[str]:
    return [_singular(w) for w in plain(name).replace("defense", "defence").split()]


def _name_words_like(word: str) -> list[str]:
    """The words of opening names that a word may be, the likeliest first."""
    known = _opening_words()
    close = difflib.get_close_matches(
        word, known, n=4, cutoff=_LIKE if len(word) > 4 else 0.85
    )  # a fork is not New York
    return list(dict.fromkeys([word] * (word in known) + close))


@lru_cache(maxsize=1)
def _opening_words() -> frozenset[str]:
    return frozenset(w for o in openings.book().unique_names() for w in _name_words(o.name))


def fitting(topic: str | None, pattern: str | None, level: str | None) -> Callable[[Note], bool]:
    """Whether a note is one of those that were asked for. None leaves it open."""

    def fits(n: Note) -> bool:
        wanted = (topic, n.topic), (level, n.level)
        return all(not want or want == has for want, has in wanted) and (not pattern or pattern in n.patterns)

    return fits


def search(
    text: str = "", topic: str | None = None, pattern: str | None = None, limit: int = 5, level: str | None = None
) -> list[Note]:
    """The best notes for a question, optionally within a topic, a level or for one of the mistake patterns."""
    fits = fitting(topic, pattern, level)
    if not text.strip():
        return [n for n in notes().values() if fits(n)][:limit]
    opening = _by_moves(text)
    found = dict.fromkeys(([opening.id] if opening else []) + _index().search(text))
    return [n for n in map(notes().get, found) if fits(n)][:limit]


def about(text: str) -> Note | None:
    """The best note for a question, when the question names it or at least half of what it asks about is in it."""
    best = next(iter(search(text, limit=1)), None)
    if best is None:
        return None
    named = {_singular(w) for w in words(best.title)} <= {_singular(w) for w in words(text)}
    return best if named or _index().share(best.id, text) >= ENOUGH else None

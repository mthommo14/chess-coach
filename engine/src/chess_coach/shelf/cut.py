"""`chess-coach shelf cut`: the passages that were chosen from the free texts, checked and written for the search.

`chosen.json` lists them: where each begins and ends, by its first and last words, a title in plain words and a level.
Somebody read every one of them, because a passage that is near a question and does not answer it does harm. This
file finds them again in the originals and turns the moves of the old books into today's.

A passage with moves names the position it starts from: a diagram (`diagrams.json` has what the pictures show) or the
start of a game. Its moves are played from there, and Stockfish looks at each of them: a move that throws away
MOST_LOST must be one that the book itself calls wrong (`bad`), and the end must be what the book says of it
(`verdict`). Anything else stops the command, so that no contradiction gets on the shelf.
"""

import html
import html.parser
import json
import re
import string
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from functools import cache, lru_cache
from pathlib import Path

import chess
import chess.engine

from chess_coach import openings, stockfish
from chess_coach.shelf import fetch, moves, passages
from chess_coach.shelf.fetch import Source
from chess_coach.shelf.passages import Passage

CHOSEN = Path(__file__).with_name("chosen.json")
DIAGRAMS = Path(__file__).with_name("diagrams.json")
DEPTH, DEEPER = 16, 24  # the second is for a move that the first finds wrong
MOST_LOST = 12.0  # of the mover's 100 of win chance, by a move that the book does not call bad
LEAST_LOST = 6.0  # by a move that it does. Between the two either word will do: a search is never twice the same
WON, LOST = 80.0, 20.0  # of White's 100: what a book may call won, and between them a draw or a game
FEWEST_WORDS = 40


@dataclass
class Text:
    """A source as one text, with where its headings and diagrams stand in it."""

    text: str = ""
    heads: list[tuple[int, str]] = field(default_factory=list)  # place, words
    diagrams: dict[str, int] = field(default_factory=dict)  # name, place

    def add(self, words: str) -> None:
        self.text += f"{words}\n"

    def head(self, words: str) -> None:
        self.heads.append((len(self.text), words))

    def head_of(self, place: int) -> tuple[int, str]:
        """The heading that a place stands under, and which one it is."""
        above = [words for at, words in self.heads if at <= place]
        return len(above), above[-1] if above else ""


# ---------- the originals ----------


class _Page(html.parser.HTMLParser):
    """A book of Project Gutenberg: paragraphs, headings, tables of moves and pictures of positions."""

    BLOCKS = ("p", "h1", "h2", "h3", "h4", "h5", "tr", "blockquote", "li")

    def __init__(self) -> None:
        super().__init__()
        self.out = Text()
        self.words = ""
        self.skipping = 0  # inside a page number, a footnote or its mark
        self.stack: list[tuple[str, bool]] = []
        self.centred = False

    def handle_starttag(self, tag, attrs):
        given = dict(attrs)
        name = given.get("class") or ""
        if tag == "img":
            self.out.diagrams[Path(given.get("src") or "").stem] = len(self.out.text)
        if tag in ("img", "br", "hr", "meta", "link"):
            self.words += " "
            return
        skip = tag in ("style", "sup", "title") or name in ("pagenum", "footnotes", "footnote", "note")
        self.stack.append((tag, skip))
        self.skipping += skip
        if tag in self.BLOCKS:
            self._end()
            self.centred = "cen" in name

    def handle_endtag(self, tag):
        if tag not in [t for t, _ in self.stack]:
            return
        while True:
            closed, skip = self.stack.pop()
            self.skipping -= skip
            if closed == tag:
                break
        if tag in self.BLOCKS:
            self._end(tag)

    def handle_data(self, data):
        if not self.skipping:
            self.words += data

    def _end(self, tag: str = "p") -> None:
        words, self.words = " ".join(self.words.replace("\N{MULTIPLICATION SIGN}", " x ").split()), ""
        words = re.sub(r"(\d+)\. \.{4,}", r"\1...", words)  # Black's half of a row
        if not words:
            return
        numbered = re.match(r"\d+\. [A-Z]{3}|GAME \d", words)
        under_a_chapter = self.out.heads and self.out.heads[-1][1].startswith("Chapter")
        if re.fullmatch(r"h\d", tag) or (self.centred and (numbered or under_a_chapter)):
            self.out.head(_title(words))
        self.out.add(words)


def _title(words: str) -> str:
    """A heading in capitals, written as a person would."""
    if words.isupper():
        words = string.capwords(words)
        words = re.sub(r"(?<=[^.]\s)(?:A|An|And|At|For|From|In|Is|Of|On|The|To|With)\b", lambda m: m[0].lower(), words)
    return words.rstrip(".,")


def _gutenberg(files: list[bytes]) -> Text:
    (body,) = files
    coding = re.search(rb"charset=[\"']?([\w-]+)", body)
    page = _Page()
    page.feed(body.decode(coding[1].decode() if coding else "utf-8"))
    return page.out


def _typed(files: list[bytes], headings: bool = True) -> Text:
    """A text without marks: a blank line ends a paragraph, unless the sentence goes on after it, as at the end of a
    page. A number alone is the number of a page, and a few words in capitals are a heading."""
    out = Text()
    begun = ""  # a paragraph that has not come to its end
    for block in re.split(r"\n\s*\n", b"\n\n".join(files).decode("utf-8").replace("\r", "").replace("\f", "\n\n")):
        words = " ".join(block.split())
        if not words or re.fullmatch(r"\W*\d+\W*", words):
            continue
        if begun and words[0].islower():
            words = f"{begun} {words}"
        elif begun:
            out.add(begun)
        words = re.sub(r"(?<=[a-z])- (?=[a-z])", "", words)  # a word that was broken at the end of a line
        begun = ""
        if headings and words.isupper() and 6 < len(words) < 80 and not re.search(r"\d", words):
            out.head(_title(words))
        if re.search(r"[.!?:;\"')]$", words) or words.isupper():
            out.add(words)
        else:
            begun = words
    out.add(begun)
    return out


def _scan(files: list[bytes]) -> Text:
    """What a machine read off the pages of a book. Its capitals are as often stains as headings, its moves have a
    long dash, and an R in small capitals looks like an E."""
    text = b"\n\n".join(files).decode("utf-8")
    text = re.sub(r"(?<=\b[KQRBP])\s*\N{EM DASH}\s*(?=[KQRB])|(?<=\bKt)\s*\N{EM DASH}\s*(?=[KQRB])", "-", text)
    text = re.sub(r"(?<=[a-z)]) +([;:!?])", r"\1", text)
    text = re.sub(r"\N{NOT SIGN}\s*", "", text)  # a word that was broken at the end of a line
    text = re.sub(r"[\N{LEFT DOUBLE QUOTATION MARK}]\s*|\s*[\N{RIGHT DOUBLE QUOTATION MARK}]", '"', text)
    text = text.replace("Eook", "Rook")
    return _typed([text.encode()], headings=False)


_LINK = re.compile(r"\[\[(?:[^\[\]|]*\|)?([^\[\]|]*)\]\]")
_PICTURE = re.compile(r"\[\[(?:File|Image|Category):(?:[^\[\]]|\[\[[^\[\]]*\]\])*\]\]", re.IGNORECASE)


def _template(found: re.Match) -> str:
    """What a reader sees of a {{template}}: nothing, except where it only holds words."""
    name, *given = [part.strip() for part in found[1].split("|")]
    name = name.lower()
    if name in ("circa", "c."):
        return f"about {given[0]}" if given else "about"
    if name == "convert" and len(given) > 1:
        return f"{given[0]} {given[1]}"
    if name in ("ill", "interlanguage link", "langx") and given:
        return given[0] if name != "langx" else given[-1]
    if name in ("lang", "transl", "transliteration", "nowrap", "chessgloss", "chessprobgloss") and given:
        return given[-1]
    return {"snd": " - ", "spnd": " - ", "spaced ndash": " - ", "nbsp": " "}.get(name, "")


def _wiki(files: list[bytes]) -> Text:
    """The words of a Wikipedia page, without notes, tables, pictures and boxes."""
    text = b"\n\n".join(files).decode("utf-8")
    text = re.sub(r"<!--.*?-->|<ref[^>/]*/>|<ref[^>]*>.*?</ref>|<gallery.*?</gallery>", "", text, flags=re.DOTALL)
    while (less := re.sub(r"\{\{([^{}]*)\}\}", _template, text)) != text:
        text = less
    while (less := re.sub(r"\{\|(?:(?!\{\|).)*?\|\}", "", text, flags=re.DOTALL)) != text:
        text = less
    text = _LINK.sub(r"\1", _PICTURE.sub("", text))
    text = re.sub(r"\[https?://\S+ ([^\]]*)\]", r"\1", text)
    text = html.unescape(re.sub(r"'{2,}|</?[a-zA-Z][^>]*>", "", text))
    out = Text()
    for line in text.splitlines():
        line = line.lstrip(":; ")
        words = " ".join(re.sub(r"\(\W*\)", "", line).split())
        if heading := re.fullmatch(r"=+ ?(.*?) ?=+", words):
            out.head(heading[1])
        elif words:
            out.add(words)
    return out


READERS: dict[str, Callable[[list[bytes]], Text]] = {
    "gutenberg": _gutenberg,
    "typed": _typed,
    "scan": _scan,
    "wiki": _wiki,
}


@cache
def original(source: Source) -> Text:
    paths = [fetch.folder(source) / f.name for f in source.files]
    if missing := [p.name for p in paths if not p.exists()]:
        raise SystemExit(f"{source.id}: {', '.join(missing)} is not here. Run `chess-coach shelf fetch` first.")
    return READERS[source.reader]([p.read_bytes() for p in paths])


# ---------- one passage ----------


class WrongError(ValueError):
    """A chosen passage that cannot go on the shelf as it is."""


@dataclass(frozen=True)
class Choice:
    begins: str
    ends: str
    title: str
    level: str
    board: str | None = None  # "Fig7 w": a diagram and who moves, or "start"
    since: str | None = None  # with "start": the words the game begins at
    say: tuple[tuple[str, str], ...] = ()  # words of the book to be put another way before it is read
    bad: tuple[str, ...] = ()  # moves that the book gives as mistakes, as today writes them
    verdict: str | None = None  # what the end of the last line is: white, black or draw


@lru_cache(maxsize=1)
def chosen() -> dict[str, list[Choice]]:
    found = json.loads(CHOSEN.read_text(encoding="utf-8"))
    return {
        source: [
            Choice(**{k: tuple(map(tuple, v)) if k == "say" else tuple(v) if k == "bad" else v for k, v in c.items()})
            for c in choices
        ]
        for source, choices in found.items()
    }


_TODAYS = re.compile(r"\b\d+\.(?:\.\.)? ?(?:[KQRBN]?[a-h]?x?[a-h][1-8]|O-O|0-0)")  # a move as we write it


def _place(text: str, words: str, start: int = 0) -> int:
    place = text.find(words, start)
    if place < 0:
        raise WrongError(f"the words {words!r} are not there")
    return place


def _say(choice: Choice, text: str) -> str:
    for old, new in choice.say:
        if old not in text:
            raise WrongError(f"there is no {old!r} to put another way")
        text = text.replace(old, new)
    return text


def cut(source: Source, choice: Choice, name: str, look: "Look | None") -> Passage:
    """The passage as it goes on the shelf, or WrongError. Without `look` Stockfish is not asked."""
    whole = original(source)
    begin = _place(whole.text, choice.begins)
    if whole.text.count(choice.begins) > 1 and not choice.since:
        raise WrongError(f"{choice.begins!r} is there more than once")
    end = _place(whole.text, choice.ends, begin) + len(choice.ends)
    number, head = whole.head_of(begin)
    text = whole.text[begin:end]
    key, checked = None, "words"
    if choice.board:
        board, since = _start(source, choice, whole, begin)
        try:
            before = whole.text[since:begin]
            told = moves.words(moves.retell(before + _say(choice, text), board, len(before)))
        except moves.Unplayable as err:
            raise WrongError(str(err)) from err
        if not told.played:
            raise WrongError("it has a board and no moves")
        first = told.played[0].before
        if look:
            _agree(choice, told, look)
        key, checked, text = openings.key(first), "lines", told.text
        if key != openings.START_KEY:
            text = f"Position: {first.fen()}\n{text}"
    else:
        text = moves.names(_say(choice, text))
        if left := moves.MOVE.search(text) or moves.LEFT.search(text) or _TODAYS.search(text):
            raise WrongError(f"it has moves and no board: {left[0]!r}")
    text = _tidy(text)
    if len(text.split()) < FEWEST_WORDS:
        raise WrongError(f"only {len(text.split())} words")
    path = " > ".join(dict.fromkeys(filter(None, (source.title, head))))
    made = Passage(f"{source.kind}:{source.id}/{number}#{name}", source.id, source.kind, choice.title, path, text,
                   choice.level, key, checked, source.credit)  # fmt: skip
    if wrong := passages.problem(made):
        raise WrongError(wrong)
    return made


def _start(source: Source, choice: Choice, whole: Text, begin: int) -> tuple[chess.Board, int]:
    """The board a passage starts from, and where in the text that is."""
    if choice.board == "start":
        return chess.Board(), whole.text.rindex(choice.since, 0, begin + len(choice.since))
    picture, side = choice.board.split()
    board = chess.Board(f"{diagrams()[source.id][picture]} {side} - - 0 1")
    since = whole.diagrams[picture]
    return board, min(since, begin)


@lru_cache(maxsize=1)
def diagrams() -> dict[str, dict[str, str]]:
    return json.loads(DIAGRAMS.read_text(encoding="utf-8"))


def _tidy(text: str) -> str:
    text = text.replace("_", "").replace("\N{EM DASH}", " - ").replace("\N{EN DASH}", "-")
    text = re.sub(r"\[(?:\d{1,3}|[A-Z])\]", "", text)  # the mark of a footnote
    return "\n".join(
        " ".join(line.split()) for line in text.splitlines() if not re.fullmatch(r"\s*(?:[IVXL]+\.)?\s*", line)
    )


# ---------- Stockfish ----------

Look = Callable[[chess.Board, int], float]  # White's chance to win, 0 to 100, at a depth


def _agree(choice: Choice, told: moves.Told, look: Look) -> None:
    """Raises WrongError where Stockfish does not agree with the book."""
    seen = set()
    for played in told.played:
        after = played.before.copy()
        after.push(played.move)
        allowed = LEAST_LOST if played.san in choice.bad else MOST_LOST
        for depth in (DEPTH, DEEPER):
            was, now = look(played.before, depth), look(after, depth)
            lost = was - now if played.before.turn else now - was
            if lost <= allowed or min(was, now) >= WON or max(was, now) <= LOST:
                break
        else:
            seen.add(played.san)
            if played.san not in choice.bad:
                number = f"{played.before.fullmove_number}{'.' if played.before.turn else '...'}"
                raise WrongError(f"{number}{played.san} loses {lost:.0f} of 100, from {was:.0f} to {now:.0f}")
    if unseen := set(choice.bad) - seen:
        raise WrongError(f"{', '.join(unseen)} is called bad, and Stockfish finds it good enough")
    if choice.verdict:
        last = [p for p in told.played if not p.aside][-1]
        end = last.before.copy()
        end.push(last.move)
        for depth in (DEPTH, DEEPER):
            now = look(end, depth)
            if choice.verdict == ("white" if now >= WON else "black" if now <= LOST else "draw"):
                return
        raise WrongError(f"the book says {choice.verdict}, and White has {now:.0f} of 100")


def _looking(engine: stockfish.Engine) -> Look:
    def look(board: chess.Board, depth: int) -> float:
        if board.is_game_over():
            result = board.result()
            return {"1-0": 100.0, "0-1": 0.0}.get(result, 50.0)
        (info, *_) = engine.analyse(board, chess.engine.Limit(depth=depth), multipv=1)
        return stockfish.win_pct(stockfish.score_cp(info["score"], chess.WHITE))

    return look


# ---------- the command ----------


def run(only: str = "") -> None:
    engine = stockfish.Engine()
    failed = 0
    try:
        for source in fetch.sources().values():
            if not source.id.startswith(only):
                continue
            made: list[Passage] = []
            numbers: Counter[int] = Counter()
            for choice in chosen().get(source.id, []):
                try:
                    number, _ = original(source).head_of(_place(original(source).text, choice.begins))
                    numbers[number] += 1
                    made.append(cut(source, choice, str(numbers[number] - 1), _looking(engine)))
                except WrongError as err:
                    failed += 1
                    print(f"{source.id}, {choice.title!r}: {err}")
            passages.write(passages.folder() / f"{source.id}.jsonl", made)
            kinds = Counter(p.checked for p in made)
            print(f"{source.id}: {len(made)} passages, {kinds['lines']} with moves and {kinds['words']} without")
    finally:
        engine.quit()
    if failed:
        raise SystemExit(f"{failed} chosen passages were left out.")

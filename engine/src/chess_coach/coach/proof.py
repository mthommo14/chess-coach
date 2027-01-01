"""Reads the coach's answer before the player does.

The facts come from the tools, but a small model still slips when it puts them in its own words: a move nobody
returned, a piece given to the wrong side, a percentage from nowhere. Those can be checked by code. An answer with one
of them goes back to the model once, with what is wrong; what is still wrong after that is cut out by the sentence.
"""

import contextlib
import json
import re
from dataclasses import dataclass, field

import chess

from chess_coach import exchange, harness

MOVE = re.compile(
    r"(?<![A-Za-z0-9])(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][18]=[QRBN])"
)
NUMBERED_PAWN = re.compile(r"\d+\.(?:\.\.)?\s?([a-h][1-8])\b")
SQUARE = re.compile(r"\b[a-h][1-8]\b")
PERCENT = re.compile(r"(?<![\d.])(\d+(?:\.\d+)?)\s?(?:%|percent\b|per cent\b)")
NUMBER = re.compile(r"-?\d+(?:\.\d+)?")
# "Point your bishop at f7" is about where it looks, and not where it stands.
_AIMED = re.compile(r"\b(?:point|aim)(?:s|ed|ing)? (?:your|their|white's|black's) \w+ at [a-h][1-8]\b", re.I)
PIECE_ON = re.compile(
    r"\b(your|their|white's|black's) (king|queen|rook|bishop|knight|pawn) (?:on|at) ([a-h][1-8])\b", re.I
)
TAKES = re.compile(
    r"\b(your|their|white's|black's) (king|queen|rook|bishop|knight|pawn) (?:takes?|captures?|grabs?|wins?) "
    r"(your|their|white's|black's|the|a) (queen|rook|bishop|knight|pawn)\b", re.I
)  # fmt: skip
_SAN = MOVE.pattern.removeprefix("(?<![A-Za-z0-9])")
# "taking the knight back with 9.Nxd4": the piece, and the move that is said to take it.
TAKES_WITH = re.compile(
    r"\b(?:tak(?:e|es|ing|en)|captur(?:e|es|ing|ed)|recaptur(?:e|es|ing|ed)) (?:back )?"
    r"(?:your|their|white's|black's|the|a) (?P<piece>queen|rook|bishop|knight|pawn)(?: back)?(?: on [a-h][1-8])? with "
    rf"(?:\d+\.+\s?)?{_SAN}", re.I
)  # fmt: skip
FALL = re.compile(r"\bfrom (\d+)\s?% (?:down )?to (\d+)\s?%")
# "You have 62%", "38% for Black", "your win chance falls from 62% to 7%": how likely who is to win.
CHANCE = re.compile(
    r"\b(?P<has>you|they|white|black)(?:'ve| have| has| had)(?: a| an| about| around| roughly| only| just| still| now)*"
    r" (?P<n>\d+)\s?%(?! of\b| accura)"
    r"|\b(?P<m>\d+)\s?%(?: (?:win(?:ning)? )?chance)? for (?P<gets>you|them|white|black)\b"
    r"|\b(?P<whose>your|their|white's|black's) (?:win(?:ning)? )?chances?\b[^.\d]*(?P<k>\d+)\s?%"
    r"(?: to (?P<to>\d+)\s?%)?", re.I
)  # fmt: skip
IN_PAWNS = re.compile(r"(?<![\w.,])[+\u2212-]\d{1,2}\.\d{1,2}(?![\d%]|\.\d)")  # "+1.3", as other sites have it
INSIDE = re.compile(r"\b(FEN|centipawns?|ply|cluster|game_id|puzzle_id|expected points|tool|the block)\b")
OFFER = re.compile(
    r"\b(want me to|let me know|shall i|would you like|do you want me|if you(?:'d| would)? (?:like|want),? i)\b", re.I
)
_SIDE = r"\b(?P<side>you|they|white|black)(?:(?:'re| are| is| were| was| stay| stays| remain| come out| end up)\b)"
_COUNTS = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
           "nine": 9}  # fmt: skip
_N = r"(?:\d+|" + "|".join(_COUNTS) + ")"
# "You are winning a pawn" says what is won, and not who is better.
BETTER = re.compile(
    _SIDE + r"(?: still| now| only| just| already| even)*"
    r" (?P<much>a little better|slightly better|a bit better|clearly better|much better"
    rf"|winning(?! (?:back|material|(?:the|your|their|{_N}) (?!game\b|endgame\b|ending\b))))\b", re.I
)  # fmt: skip
POINTS = re.compile(rf"\b(?P<n>{_N}) points?\b", re.I)
_VALUES = {"queen": 9, "rook": 5, "bishop": 3, "knight": 3, "piece": 3, "pawn": 1}
_VALUED = re.compile(rf"\b({'|'.join(_VALUES)})s?\b[^.!?]*?\bworth\b", re.I)
_THING = rf"{_N} (?:extra )?(?:{'|'.join(_VALUES)})s?"
_THINGS = rf"(?P<{{}}>{_THING}(?: and {_THING})?)"
_WAY = r"(?:down|up|ahead|behind)"
# "a knight and a pawn down", "up a rook": who has more, told in pieces.
AHEAD_BY = re.compile(
    rf"(?<!bring )(?<!move )(?<!push )(?<!line )(?<!set )\b{_THINGS.format('before')} {_WAY}\b(?! to)"
    rf"|(?<!gave )(?<!give )(?<!gives )(?<!given )(?<!giving )\b{_WAY} {_THINGS.format('after')}\b", re.I
)  # fmt: skip
_ONE_THING = re.compile(rf"({_N}) (?:extra )?({'|'.join(_VALUES)})", re.I)
# "a rook for a bishop": what was traded for what.
TRADE = re.compile(
    rf"\b(?P<won>{_THING}(?: and {_THING})?) for (?:just |only )?(?P<paid>{_THING}(?: and {_THING})?)\b", re.I
)
EVEN = re.compile(
    r"\bneither (?:side|of you) has more\b|\bmaterial (?:is |stays |remains )?(?:even|level|equal)\b"
    r"|\b(?:even|level|equal) (?:in |on )?(?:material|points)\b|\b(?:the )?same material\b"
    r"|\bpoints (?:are|stay) (?:even|level|equal)\b", re.I
)  # fmt: skip
# What a note of a lesson says besides: whose lead it is, and that nobody is better.
SUBJECT = re.compile(r"\b(you|they|white|black)\b", re.I)
BEHIND = re.compile(r"\b(?:down|behind)\b", re.I)
POINTS_AHEAD = re.compile(rf"\b(?P<n>{_N}) points? {_WAY}\b", re.I)
ABOUT_LEVEL = re.compile(
    r"\b(?:it|this|that|position|game|line|chances|everything)(?:'s| is| are| stays?| remains?)?"
    r"(?: still| now| all| about| roughly| nearly| dead)* (?:level|equal|even)\b(?! (?:in|on) )", re.I
)  # fmt: skip
# "The line is on your board now." and nothing more.
STAGE = re.compile(
    r"(?:(?:the|that|this) (?:line|board|version)\b[^,:;]*\b(?:board|shows?|plays?|playing)\b"
    r"|it(?:'s| is) playing (?:out )?(?:now |on )|step through |watch (?:it|the line)\b)[^,:;]*", re.I
)  # fmt: skip
_LEVELS = {"a little better": 1, "slightly better": 1, "a bit better": 1, "clearly better": 2, "much better": 2}
# The end of a sentence. "3. Qxe5" and "3...Nxe5" are move numbers, not ends.
END = re.compile(r"(?<!\d\.)(?<=[.!?])[\"')*]*\s+|(?<=\d\.)\s+(?![KQRBNO]|[a-h][x1-8])|\n+")

_ENDED = re.compile(r"(?<!\d)(?<!\d\.\.)[.!?][\"')*]*$")  # "3." and "3..." may be half of a move

CHECK = harness.step("check")
MOST_WORDS = CHECK.count("most words")
EMPTY = CHECK.words("empty")
BROKE_OFF = CHECK.words("broke off")
SENT_BACK = CHECK.words("sent back", "faults")
TOO_LONG = CHECK.words("too long", "words", "fewer")
# What is wrong with an answer, a sentence for each fault. `said` is what the answer says.
NO_SUCH_MOVE = CHECK.words("a move from nowhere", "move")
NO_SUCH_NUMBER = CHECK.words("a percentage from nowhere", "number")
NOT_THEIRS = CHECK.words("the other side's chance", "said")
NOT_IN_PAWNS = CHECK.words("a score in pawns", "said")
NOT_THERE = CHECK.words("a piece that is not there", "said")
TAKES_ITS_OWN = CHECK.words("a side takes its own piece", "said")
TAKES_ANOTHER = CHECK.words("a move takes something else", "said", "move", "piece")
ANOTHER_MOVE = CHECK.words("another move did it", "said", "move")
NOT_BETTER = CHECK.words("who is better", "said")
NOT_THE_POINTS = CHECK.words("points", "said")
NOT_THE_TRADE = CHECK.words("a trade", "said")
NOT_THE_LEAD = CHECK.words("who has more", "said")
NOT_EVEN = CHECK.words("not even", "said")
NOT_A_WORD = CHECK.words("a word from inside the app", "said")


@dataclass
class Seen:
    """Everything an answer may repeat: what the tools and the app said, and what the player wrote."""

    text: str = ""
    boards: list[chess.Board] = field(default_factory=list)
    ends: list[tuple[int, int]] = field(default_factory=list)  # White's lead before each line and at its end
    side: chess.Color | None = None
    falls: list[tuple[str, int, int]] = field(default_factory=list)  # a move, and the win chance before and after it

    def add(self, text: str) -> None:
        self.text += "\n" + text
        self.falls += _falls(text)
        for start, line in _lines(text):
            self.boards += line
            self.ends.append((exchange.balance(start, chess.WHITE), exchange.balance(line[-1], chess.WHITE)))

    def leads(self) -> set[int]:
        """Every lead in points at the end of a line, and what each line changed, without whose it is."""
        return {n for start, end in self.ends for n in (abs(end), abs(end - start)) if n or not end}


_POSITION = re.compile(r"(?:[1-8pnbrqkPNBRQK]+/){7}[1-8pnbrqkPNBRQK]+ [wb] \S+ \S+(?: \d+ \d+)?")


def _lines(text: str) -> list[tuple[chess.Board, list[chess.Board]]]:
    """The positions a tool result is about: every FEN in it, and the ones along the lines it tells, each line with
    the position it starts from."""
    out = []
    for fen in dict.fromkeys(_POSITION.findall(text)):
        try:
            out.append((chess.Board(fen), [chess.Board(fen)]))
        except ValueError:
            continue
    try:
        payload = json.loads(text)
    except ValueError:
        return out
    for told in _told(payload):
        for start in {b.fen(): b for b, _ in out}.values():
            boards, b = [], start.copy(stack=False)
            for step in told:
                m = re.match(r"\d+\.(?:\.\.)?(\S+?):", step)
                try:
                    b.push_san(m[1])  # type: ignore[index]
                except (TypeError, ValueError):
                    break
                boards.append(b.copy(stack=False))
            if boards:
                out.append((start, boards))
    if not isinstance(payload, dict):
        return out
    # What `show_line` was asked to play on the board. It tells no more of it than the moves.
    shown = [(payload["fen"], payload["line"])] if payload.get("fen") and isinstance(payload.get("line"), list) else []
    for fen, moves in [*shown, *analysed(payload)]:
        boards = []
        with contextlib.suppress(ValueError):
            b = chess.Board(str(fen))
            for move in moves:
                b.push_san(str(move))
                boards.append(b.copy(stack=False))
        if boards:
            out.append((chess.Board(fen), boards))
    return out


def analysed(told: dict) -> list[tuple[str, list[str]]]:
    """The lines that `analyse_position` tells, each as the FEN it starts from and its moves."""
    fen, lines = told.get("fen"), told.get("lines")
    if not fen or not isinstance(lines, list):
        return []
    return [
        (fen, re.sub(r"\d+\.+\s?", "", one["line"]).split())
        for one in lines
        if isinstance(one, dict) and isinstance(one.get("line"), str)
    ]


def _falls(text: str) -> list[tuple[str, int, int]]:
    """What each explained move did to the win chance."""

    def find(value) -> list[tuple[str, int, int]]:
        if not isinstance(value, dict):
            return []
        own = value.get("move"), value.get("win_chance_before"), value.get("win_chance_after")
        inner = [f for v in value.values() for f in find(v)]
        return inner if None in own else [(own[0].split(".")[-1].rstrip("+#"), *own[1:]), *inner]

    try:
        return find(json.loads(text))
    except ValueError:
        return []


def _told(value) -> list[list[str]]:
    if isinstance(value, dict):
        own = [value["what_follows"]] if isinstance(value.get("what_follows"), list) else []
        return own + [t for v in value.values() for t in _told(v)]
    return []


def _owner(word: str, side: chess.Color | None) -> chess.Color | None:
    word = word.lower()
    if word.startswith(("white", "black")):
        return word.startswith("white")
    if side is None or not word.startswith(("you", "the")):
        return None
    return side if word.startswith("you") else not side


def _chances(text: str, side: chess.Color | None) -> set[tuple[chess.Color, int]]:
    """Whose chance is told, and how much it is: (White, 62) for "62% for White"."""
    out = set()
    for m in CHANCE.finditer(text):
        owner = _owner(m["has"] or m["gets"] or m["whose"], side)
        if owner is not None:
            out |= {(owner, int(n)) for n in (m["n"], m["m"], m["k"], m["to"]) if n}
    return out


def _claims(text: str) -> set[tuple[str, int]]:
    """Who is called better, and how much: ("you", 2) for "you are clearly better"."""
    return {(m["side"].lower(), _LEVELS.get(m["much"].lower(), 3)) for m in BETTER.finditer(text)}


def _sided(claims: set[tuple[str, int]], side: chess.Color | None) -> set[tuple[chess.Color | str, int]]:
    """The same with the colour of who is called better: to who has White, "White is winning" is "you are winning"."""
    return {(who if (owner := _owner(who, side)) is None else owner, much) for who, much in claims}


def _n(word: str) -> int:
    return _COUNTS.get(word.lower()) or int(word)


def _points(text: str) -> set[int]:
    return {_n(m["n"]) for m in POINTS.finditer(text)}


def _is_a_value(text: str, points: re.Match) -> bool:
    """ "A bishop is worth 3 points" is the rules, and no count of who has more."""
    named = _VALUED.findall(re.split(r"[.!?]", text[: points.start()])[-1])
    return bool(named) and _n(points["n"]) == _VALUES[named[-1].lower()]


def _worth(things: str) -> int:
    """ "a knight and a pawn" is 4 points."""
    return sum(_n(n) * _VALUES[thing.lower()] for n, thing in _ONE_THING.findall(things))


def _trades(text: str) -> set[tuple[int, int]]:
    """Every trade that is named, as what each half of it is worth: a rook for a bishop is (5, 3)."""
    return {(_worth(m["won"]), _worth(m["paid"])) for m in TRADE.finditer(text)}


def _wrong_claims(text: str, seen: Seen) -> list[tuple[str, str]]:
    """Who is better and who has more, where a tool has said it: the model likes to round both up."""
    out: list[tuple[str, str]] = []
    if better := _sided(_claims(seen.text), seen.side):
        for m in BETTER.finditer(text):
            if not _sided(_claims(m[0]), seen.side) <= better:
                out.append((m[0], harness.fill(NOT_BETTER, said=m[0])))
    if points := _points(seen.text):
        for m in POINTS.finditer(text):
            if _n(m["n"]) not in points and not _is_a_value(text, m):
                out.append((m[0], harness.fill(NOT_THE_POINTS, said=m[0])))
    if trades := _trades(seen.text):
        for m in TRADE.finditer(text):
            if not _trades(m[0]) <= trades:
                out.append((m[0], harness.fill(NOT_THE_TRADE, said=m[0])))
    if leads := seen.leads():
        for m in AHEAD_BY.finditer(text):
            if _worth(m["before"] or m["after"]) not in leads:
                out.append((m[0], harness.fill(NOT_THE_LEAD, said=m[0])))
        if 0 not in leads:
            for m in EVEN.finditer(text):
                out.append((m[0], harness.fill(NOT_EVEN, said=m[0])))
    return out


def untrue(text: str, boards: list[chess.Board], standings: list[str], me: chess.Color) -> list[str]:
    """The words of a note about who has more and who is better that hold in none of these positions. `standings` is
    what `facts.standing` says about them."""

    def color(word: str) -> chess.Color:
        word = word.lower()
        return word == "white" if word in ("white", "black") else (word == "you") == me

    leads = {exchange.balance(b, me) for b in boards}
    claims = [_claims(s) for s in standings]
    better = {(color(side), much) for c in claims for side, much in c}
    out = []
    for said in sentences(text):
        for m in [*AHEAD_BY.finditer(said), *POINTS_AHEAD.finditer(said)]:
            named = m.groupdict()
            lead = _n(named["n"]) if "n" in named else _worth(m["before"] or m["after"])
            lead = -lead if BEHIND.search(m[0]) else lead
            of = SUBJECT.findall(said[: m.start()])
            if not leads & ({lead if color(of[-1]) == me else -lead} if of else {lead, -lead}):
                out.append(m[0])
        out += [m[0] for m in EVEN.finditer(said) if 0 not in leads]
        out += [m[0] for m in BETTER.finditer(said) if not {(color(s), n) for s, n in _claims(m[0])} <= better]
        out += [m[0] for m in ABOUT_LEVEL.finditer(said) if all(claims)]
    return out


def _misplaced(text: str, seen: Seen) -> list[tuple[str, str]]:
    """True words tied to the wrong move: a piece it does not take, or a fall that another move caused."""
    out = []
    for m in TAKES_WITH.finditer(text):
        kinds = {b.piece_type_at(move.to_square) for b in seen.boards if (move := _legal(b, m[2]))}
        if kinds and chess.PIECE_NAMES.index(m["piece"].lower()) not in kinds:
            out.append((m[0], harness.fill(TAKES_ANOTHER, said=m[0], move=m[2], piece=m["piece"].lower())))
    at = 0
    for sentence in sentences(text):
        for m in FALL.finditer(sentence):
            by = {move for move, before, after in seen.falls if (before, after) == (int(m[1]), int(m[2]))}
            named = MOVE.findall(text[: at + m.start()]) + NUMBERED_PAWN.findall(text[: at + m.start()])
            here = set(MOVE.findall(sentence) + NUMBERED_PAWN.findall(sentence))
            if by and not by & {*named[-1:], *here}:
                move = " or ".join(sorted(by))
                out.append((m[0], harness.fill(ANOTHER_MOVE, said=m[0], move=move)))
        at += len(sentence)
    return out


def _legal(board: chess.Board, san: str) -> chess.Move | None:
    try:
        return board.parse_san(san)
    except ValueError:
        return None


def _comes(boards: list[chess.Board], owner: chess.Color, kind: int, to: chess.Square, known: set[str]) -> bool:
    """Whether a move that was told brings such a piece there: "put your knight on d5" after a word about Nd5."""
    return any(
        b.san(move).rstrip("+#") in known
        for b in boards if b.turn == owner
        for move in b.generate_legal_moves(b.pieces_mask(kind, owner), chess.BB_SQUARES[to])
    )  # fmt: skip


def wrong(text: str, seen: Seen) -> list[tuple[str, str]]:
    """What in `text` cannot be right: the words, and what is wrong with them in a line for the model."""
    out: list[tuple[str, str]] = []
    known_text = seen.text.replace("+", "").replace("#", "")
    known = set(MOVE.findall(known_text)) | set(SQUARE.findall(known_text))
    for move in dict.fromkeys(MOVE.findall(text) + NUMBERED_PAWN.findall(text)):
        if move not in known:
            out.append((move, harness.fill(NO_SUCH_MOVE, move=move)))
    numbers = {abs(float(n)) for n in NUMBER.findall(known_text)}
    allowed = {round(n) for n in numbers} | {round(100 - n) for n in numbers if n <= 100}
    allowed |= {round(100 * n) for n in numbers if n <= 1}
    for p in dict.fromkeys(PERCENT.findall(text)):
        if round(float(p)) not in allowed:
            out.append((p, harness.fill(NO_SUCH_NUMBER, number=p)))
    told = _chances(seen.text, seen.side)
    told |= {(not owner, 100 - n) for owner, n in told}
    for m in CHANCE.finditer(text):
        if any((owner, n) not in told and (not owner, n) in told for owner, n in _chances(m[0], seen.side)):
            out.append((m[0], harness.fill(NOT_THEIRS, said=m[0])))
    for m in IN_PAWNS.finditer(text):
        if m[0] not in seen.text:
            out.append((m[0], harness.fill(NOT_IN_PAWNS, said=m[0])))
    if seen.boards:
        for m in PIECE_ON.finditer(_AIMED.sub("", text)):
            owner, kind = _owner(m[1], seen.side), chess.PIECE_NAMES.index(m[2].lower())
            at = chess.parse_square(m[3].lower())
            there = {(p.color, p.piece_type) for b in seen.boards if (p := b.piece_at(at))}
            if owner is not None and (owner, kind) not in there and not _comes(seen.boards, owner, kind, at, known):
                out.append((m[0], harness.fill(NOT_THERE, said=m[0])))
    if seen.boards and seen.side is not None:
        for m in TAKES.finditer(text):
            if m[1].lower() == m[3].lower():
                out.append((m[0], harness.fill(TAKES_ITS_OWN, said=m[0])))
    out += _wrong_claims(text, seen) + _misplaced(text, seen)
    for m in INSIDE.finditer(text):
        out.append((m[0], harness.fill(NOT_A_WORD, said=m[0])))
    return out


def names(text: str, move: str) -> str | None:
    """How `text` gives a move away, as written or in words: "Nf3", "knight to f3"."""
    if not move:
        return None
    square = move.partition("=")[0][-2:]
    to = rf"|\bto {square}\b" if re.fullmatch("[a-h][1-8]", square) else ""
    found = re.search(rf"(?<![\w-]){re.escape(move)}(?![\w-]){to}", text)
    return found and found[0]


def sentences(text: str) -> list[str]:
    """`text` in its sentences, each with the space after it, so that they join up to the same text again."""
    out, at = [], 0
    for m in END.finditer(text):
        out.append(text[at : m.end()])
        at = m.end()
    return [*out, text[at:]] if at < len(text) else out


def whole(text: str) -> str:
    """`text` without the sentence that it breaks off in, for an answer that was cut off."""
    parts = sentences(text.strip())
    if parts and not _ENDED.search(parts[-1]):
        parts.pop()
    return "".join(parts).strip()


def cut(text: str, bad: list[tuple[str, str]]) -> str:
    """`text` without the sentences that hold something wrong. Empty when nothing is left."""
    return "".join(s for s in sentences(text) if not any(words in s for words, _ in bad)).strip()


def results(messages: list[dict]) -> list[dict]:
    """What the tools returned, in order."""
    out = []
    for m in messages:
        with contextlib.suppress(ValueError):
            told = json.loads(m["content"]) if m["role"] == "tool" else None
            if isinstance(told, dict):
                out.append(told)
    return out


def explained(messages: list[dict]) -> list[dict]:
    """The moves `explain_move` told about, as it told them, the latest last."""
    out = []
    for told in results(messages):
        if "why_it_was_so_bad" in told:
            told = {"answer": told.get("answer"), **told["why_it_was_so_bad"]}
        if told.get("move") and "what_follows" in told:
            out.append(told)
    return out


def plainly(messages: list[dict]) -> str:
    """The answer in the words of the last move explained, for when none of the model's own could stand."""
    told = next(reversed(explained(messages)), {})
    return told.get("answer") or (f"{told['move']}: {told['why']}" if told.get("why") else "")


def tidy(text: str) -> str:
    """Without what a model writes out of habit: the long dash, and a heading for the answer it was asked to redo."""
    text = re.sub(r"\s*\u2014\s*", " - ", text)
    return re.sub(r"^\W*(?:rephrased?|rewritten|revised|corrected)(?: answer)?\W*:\W*", "", text, flags=re.I)


def without_offer(text: str) -> str:
    """The answer without what only talks about the board they are looking at, and without an offer at its end."""
    parts = [s for s in sentences(text.strip()) if not _only_stage(s)] or sentences(text.strip())
    while len(parts) > 1 and (OFFER.search(parts[-1]) or not parts[-1].strip()):
        parts.pop()
    return "".join(parts).strip()


def _only_stage(sentence: str) -> bool:
    """ "The line is on your board now." says nothing they do not see, and is wrong when it is another line."""
    return bool(STAGE.fullmatch(sentence.strip())) and not SQUARE.search(sentence)


def note(bad: list[tuple[str, str]], words: int, most: int) -> str:
    """What the model is told when its answer has to be written again."""
    faults = [why for _, why in bad]
    if words > most:
        faults.append(harness.fill(TOO_LONG, words=words, fewer=most // 2))
    return harness.fill(SENT_BACK, faults="\n".join(f"- {fault}" for fault in faults))

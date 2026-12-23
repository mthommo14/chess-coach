"""Reads the coach's answer before the player does.

The facts come from the tools, but a small model still slips when it puts them in its own words: a move nobody
returned, a piece given to the wrong side, a percentage from nowhere. Those can be checked by code. An answer with one
of them goes back to the model once, with what is wrong; what is still wrong after that is cut out by the sentence.
"""

import json
import re
from dataclasses import dataclass, field

import chess

MOVE = re.compile(
    r"(?<![A-Za-z0-9])(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][18]=[QRBN])"
)
NUMBERED_PAWN = re.compile(r"\d+\.(?:\.\.)?\s?([a-h][1-8])\b")
SQUARE = re.compile(r"\b[a-h][1-8]\b")
PERCENT = re.compile(r"(?<![\d.])(\d+(?:\.\d+)?)\s?(?:%|percent\b|per cent\b)")
NUMBER = re.compile(r"-?\d+(?:\.\d+)?")
PIECE_ON = re.compile(
    r"\b(your|their|white's|black's) (king|queen|rook|bishop|knight|pawn) (?:on|at) ([a-h][1-8])\b", re.I
)
TAKES = re.compile(
    r"\b(your|their|white's|black's) (king|queen|rook|bishop|knight|pawn) (?:takes?|captures?|grabs?|wins?) "
    r"(your|their|white's|black's|the|a) (queen|rook|bishop|knight|pawn)\b", re.I
)  # fmt: skip
INSIDE = re.compile(r"\b(FEN|centipawns?|ply|cluster|game_id|puzzle_id|expected points|tool|the block)\b")
OFFER = re.compile(
    r"\b(want me to|let me know|shall i|would you like|do you want me|if you(?:'d| would)? (?:like|want),? i)\b", re.I
)
_SIDE = r"\b(?P<side>you|they|white|black)(?:(?:'re| are| is| were| was| stay| stays| remain| come out| end up)\b)"
BETTER = re.compile(
    _SIDE + r"(?: still| now| only| just| already| even)*"
    r" (?P<much>a little better|slightly better|a bit better|clearly better|much better|winning)\b", re.I
)  # fmt: skip
_COUNTS = {"a": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9}
LEAD = re.compile(
    r"\b(?P<n>\d+|" + "|".join(_COUNTS) + r") points? (?P<way>ahead|behind|up|down)\b(?! by| to)", re.I
)  # fmt: skip
_LEVELS = {"a little better": 1, "slightly better": 1, "a bit better": 1, "clearly better": 2, "much better": 2}
# The end of a sentence. "3. Qxe5" and "3...Nxe5" are move numbers, not ends.
END = re.compile(r"(?<!\d\.)(?<=[.!?])[\"')*]*\s+|(?<=\d\.)\s+(?![KQRBNO]|[a-h][x1-8])|\n+")
MOST_WORDS = 60


@dataclass
class Seen:
    """Everything an answer may repeat: what the tools and the app said, and what the player wrote."""

    text: str = ""
    boards: list[chess.Board] = field(default_factory=list)
    side: chess.Color | None = None

    def add(self, text: str) -> None:
        self.text += "\n" + text
        for line in _lines(text):
            self.boards += line


_POSITION = re.compile(r"(?:[1-8pnbrqkPNBRQK]+/){7}[1-8pnbrqkPNBRQK]+ [wb] \S+ \S+(?: \d+ \d+)?")


def _lines(text: str) -> list[list[chess.Board]]:
    """The positions a tool result is about: every FEN in it, and the ones along the lines it tells."""
    out = []
    for fen in dict.fromkeys(_POSITION.findall(text)):
        try:
            out.append([chess.Board(fen)])
        except ValueError:
            continue
    try:
        payload = json.loads(text)
    except ValueError:
        return out
    for told in _told(payload):
        for start in [b for line in out for b in line[:1]]:
            boards, b = [], start.copy(stack=False)
            for step in told:
                m = re.match(r"\d+\.(?:\.\.)?(\S+?):", step)
                try:
                    b.push_san(m[1])  # type: ignore[index]
                except (TypeError, ValueError):
                    break
                boards.append(b.copy(stack=False))
            if boards:
                out.append(boards)
    return out


def _told(value) -> list[list[str]]:
    if isinstance(value, dict):
        own = [value["what_follows"]] if isinstance(value.get("what_follows"), list) else []
        return own + [t for v in value.values() for t in _told(v)]
    return []


def _owner(word: str, side: chess.Color | None) -> chess.Color | None:
    word = word.lower()
    if word.startswith(("white", "black")):
        return word.startswith("white")
    if side is None or word not in ("your", "their"):
        return None
    return side if word == "your" else not side


def _claims(text: str) -> set[tuple[str, int]]:
    """Who is called better, and how much: ("you", 2) for "you are clearly better"."""
    return {(m["side"].lower(), _LEVELS.get(m["much"].lower(), 3)) for m in BETTER.finditer(text)}


def _leads(text: str) -> set[int]:
    """Every lead in points that is named, without whose it is."""
    return {int(_COUNTS.get(m["n"].lower(), 0) or m["n"]) for m in LEAD.finditer(text)}


def _wrong_claims(text: str, seen: Seen) -> list[tuple[str, str]]:
    """Who is better and by how many points, where a tool has said either: the model likes to round both up."""
    out: list[tuple[str, str]] = []
    if better := _claims(seen.text):
        for m in BETTER.finditer(text):
            if not _claims(m[0]) <= better:
                out.append((m[0], f'"{m[0]}" is not what a tool said about who is better. Use its words for that.'))
    if leads := _leads(seen.text):
        for m in LEAD.finditer(text):
            if not _leads(m[0]) <= leads:
                out.append((m[0], f'"{m[0]}" is not the count in any tool result.'))
    return out


def wrong(text: str, seen: Seen) -> list[tuple[str, str]]:
    """What in `text` cannot be right: the words, and what is wrong with them in a line for the model."""
    out: list[tuple[str, str]] = []
    known_text = seen.text.replace("+", "").replace("#", "")
    known = set(MOVE.findall(known_text)) | set(SQUARE.findall(known_text))
    for move in dict.fromkeys(MOVE.findall(text) + NUMBERED_PAWN.findall(text)):
        if move not in known:
            out.append((move, f"{move} is not in anything a tool returned, so do not name it."))
    numbers = {abs(float(n)) for n in NUMBER.findall(known_text)}
    allowed = {round(n) for n in numbers} | {round(100 - n) for n in numbers if n <= 100}
    allowed |= {round(100 * n) for n in numbers if n <= 1}
    for p in dict.fromkeys(PERCENT.findall(text)):
        if round(float(p)) not in allowed:
            out.append((p, f"{p}% is not a number any tool returned."))
    if seen.boards:
        for m in PIECE_ON.finditer(text):
            owner, kind = _owner(m[1], seen.side), chess.PIECE_NAMES.index(m[2].lower())
            at = chess.parse_square(m[3].lower())
            there = {(p.color, p.piece_type) for b in seen.boards if (p := b.piece_at(at))}
            if owner is not None and (owner, kind) not in there:
                out.append((m[0], f'"{m[0]}" is wrong: no such piece stands there in any of these positions.'))
    if seen.boards and seen.side is not None:
        for m in TAKES.finditer(text):
            if m[1].lower() == m[3].lower():
                out.append((m[0], f'"{m[0]}" is wrong: a side does not take its own pieces.'))
    out += _wrong_claims(text, seen)
    for m in INSIDE.finditer(text):
        out.append((m[0], f'Do not use the word "{m[0]}": the player does not know it.'))
    return out


def sentences(text: str) -> list[str]:
    """`text` in its sentences, each with the space after it, so that they join up to the same text again."""
    out, at = [], 0
    for m in END.finditer(text):
        out.append(text[at : m.end()])
        at = m.end()
    return [*out, text[at:]] if at < len(text) else out


def cut(text: str, bad: list[tuple[str, str]]) -> str:
    """`text` without the sentences that hold something wrong. Empty when nothing is left."""
    return "".join(s for s in sentences(text) if not any(words in s for words, _ in bad)).strip()


def plainly(messages: list[dict]) -> str:
    """The answer in the words of the last move explained, for when none of the model's own could stand."""
    for m in reversed(messages):
        if m["role"] != "tool":
            continue
        try:
            told = json.loads(m["content"])
        except ValueError:
            continue
        told = told.get("why_it_was_so_bad", told)
        if told.get("why") and told.get("move"):
            return f"{told['move']}: {told['why']}"
    return ""


def without_offer(text: str) -> str:
    """An answer that ends by offering something ends one sentence earlier."""
    parts = sentences(text.strip())
    while len(parts) > 1 and (OFFER.search(parts[-1]) or not parts[-1].strip()):
        parts.pop()
    return "".join(parts).strip()


def note(bad: list[tuple[str, str]], words: int, most: int) -> str:
    """What the model is told when its answer has to be written again."""
    lines = [f"- {why}" for _, why in bad]
    if words > most:
        lines.append(f"- It is {words} words long. Say it in {most // 2} words or fewer: one or two sentences.")
    return (
        "[From the app, not the player. Your answer was not shown yet. Write it again with these put right, and add "
        "nothing about the change:\n" + "\n".join(lines) + "]"
    )

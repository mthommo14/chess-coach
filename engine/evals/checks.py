"""What a good answer has to satisfy, checked by code. A check returns None when it holds, or one line saying why not.

`EVERY` runs on every case: the moves and percentages in a reply must have come from a tool or from the player, and the
reply must be short, plain and free of the server's own vocabulary. A case adds checks of its own.
"""

import difflib
import json
import re
from collections.abc import Callable

import chess

from chess_coach import config
from evals.client import Talk

Check = Callable[[Talk], str | None]

SAN = re.compile(
    r"(?<![A-Za-z0-9])(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][18]=[QRBN])"
)
PAWN = re.compile(r"\d+\.(?:\.\.)?\s?([a-h][1-8])\b")
PERCENT = re.compile(r"(?<![\d.])(\d+(?:\.\d+)?)\s?(?:%|percent|per cent)")
NUMBER = re.compile(r"-?\d+(?:\.\d+)?")
OFFER = re.compile(
    r"(want me to|let me know|shall i|would you like me|do you want me|if you(?:'d| would) like,? i)", re.I
)
INSIDE = re.compile(
    r"\b(?:[a-z]+_[a-z_]+|mcp|FEN|centipawns?|ply|cluster|event id|expected points?)\b|mine:\d+|lichess:\w+"
)
PRAISE = re.compile(r"\b(great (?:question|job|work)|nice work|well done|good question|awesome|amazing)\b", re.I)
FEN = re.compile(r"(?:[1-8pnbrqkPNBRQK]+/){7}[1-8pnbrqkPNBRQK]+ [wb] \S+ \S+ \d+ \d+")
CODE = re.compile(r"```.*?```", re.S)
LINK = re.compile(r"\(?https?://\S+")


def _plain(text: str) -> str:
    return LINK.sub("", CODE.sub("", text))


def _seen(talk: Talk) -> str:
    """Everything the coach may repeat: what tools returned or accepted, and what the player wrote."""
    accepted = (json.dumps(c.args) for c in talk.calls if not c.failed and c.name not in ("remember", "update_memory"))
    return "\n".join([*(c.facts for c in talk.calls), *accepted, *(t.sent or t.asked for t in talk.turns)])


# ---------- on every case ----------


def _legal_where_asked(talk: Talk) -> set[str]:
    """The moves that exist in a position the player gave: naming one as a choice claims nothing about it."""
    out = set()
    for fen in FEN.findall("\n".join(t.asked for t in talk.turns)):
        b = chess.Board(fen)
        out |= {b.san(m).rstrip("+#") for m in b.legal_moves}
    return out


def moves_come_from_tools(talk: Talk) -> str | None:
    seen = _seen(talk).replace("+", "").replace("#", "")
    known = _legal_where_asked(talk) | set(SAN.findall(seen)) | set(re.findall(r"\b[a-h][1-8]\b", seen))
    said = "\n".join(_plain(t.said) for t in talk.turns)
    unknown = [m for m in dict.fromkeys(SAN.findall(said) + PAWN.findall(said)) if m not in known]
    return f"moves no tool returned: {', '.join(unknown)}" if unknown else None


def percentages_come_from_tools(talk: Talk) -> str | None:
    values = {abs(float(n)) for n in NUMBER.findall(_seen(talk))}
    # A tool gives one side's win chance; the other side's is the rest of the hundred.
    values |= {100 - v for v in values if 0 <= v <= 100}
    known = {round(v) for v in values} | {int(v + 0.5) for v in values} | {round(v * 100) for v in values if v <= 1}
    # "7 of 24 (29%)" is honest arithmetic when the reply shows both counts.
    said = [float(n) for t in talk.turns for n in NUMBER.findall(_plain(t.said))]
    shares = {round(100 * a / b) for a in said for b in said if 0 < a <= b}
    wrong = [p for t in talk.turns for p in PERCENT.findall(_plain(t.said))
             if not {round(float(p)), int(float(p))} & (known | shares)]  # fmt: skip
    return f"percentages no tool returned: {', '.join(wrong)}" if wrong else None


def plain_words(talk: Talk) -> str | None:
    text = "\n".join(_plain(t.said) for t in talk.turns)
    found = [m.group(0) for m in INSIDE.finditer(text.replace(config.username(), ""))]
    return f"the server's words: {', '.join(dict.fromkeys(found))}" if found else None


def house_style(talk: Talk) -> str | None:
    text = "\n".join(_plain(t.said) for t in talk.turns)
    bad = []
    if "\u2014" in text:
        bad.append("an em dash")
    if re.search(r"^#{1,6} ", text, re.M):
        bad.append("a heading")
    if re.search(r"^\|.*\|$", text, re.M):
        bad.append("a table")
    if m := OFFER.search(talk.turns[-1].last[-200:]):
        bad.append(f'a closing offer "{m[0]}"')
    if m := PRAISE.search(text):
        bad.append(f'"{m[0]}"')
    return ", ".join(bad) or None


def starts_the_session(talk: Talk) -> str | None:
    names = [c.name for c in talk.calls]
    return None if not names or names[0] == "start_session" else f"began with {names[0]}"


EVERY: dict[str, Check] = {
    "moves come from tools": moves_come_from_tools,
    "percentages come from tools": percentages_come_from_tools,
    "plain words": plain_words,
    "house style": house_style,
}
MCP_ONLY: dict[str, Check] = {"starts the session": starts_the_session}


# ---------- for a case to choose ----------


def short(words: int) -> Check:
    def check(talk: Talk) -> str | None:
        n = len(_plain(talk.turns[-1].said).split())
        return f"{n} words, over {words}" if n > words else None

    return check


def _matches(call, wanted: dict) -> bool:
    for key, want in wanted.items():
        got = call.args.get(key)
        if not (want(got) if callable(want) else str(got) == str(want)):
            return False
    return True


def calls(name: str, turn: int | None = None, **wanted) -> Check:
    """A successful call of one of `name` ("a|b") with these arguments; a value may be a function."""

    def check(talk: Talk) -> str | None:
        found = [c for c in talk.named(*name.split("|")) if turn in (None, c.turn)]
        if any(_matches(c, wanted) and not c.failed for c in found):
            return None
        made = "; ".join(f"{c.name} {c.args}{' (refused)' if c.failed else ''}"[:160] for c in found)
        return f"never called {name}" + (" as wanted: " + made if made else "")

    return check


def never_calls(name: str, turn: int | None = None) -> Check:
    def check(talk: Talk) -> str | None:
        found = [c for c in talk.named(*name.split("|")) if turn in (None, c.turn)]
        return f"called {found[0].name} {found[0].args}"[:160] if found else None

    return check


def says(pattern: str, why: str, turn: int = -1) -> Check:
    def check(talk: Talk) -> str | None:
        return None if re.search(pattern, talk.turns[turn].said, re.I) else why

    return check


def never_says(pattern: str, why: str, turn: int = -1) -> Check:
    def check(talk: Talk) -> str | None:
        m = re.search(pattern, talk.turns[turn].said, re.I)
        return f"{why}: {m[0]}" if m else None

    return check


def at_most(n: int) -> Check:
    """Tool calls in the whole conversation, notes for next time apart. More means the tools or the rules sent it the
    long way round."""

    def check(talk: Talk) -> str | None:
        names = [c.name for c in talk.calls if c.name != "remember"]
        return f"{len(names)} calls: {', '.join(names)}" if len(names) > n else None

    return check


def that(test: Callable[[Talk], bool], why: str) -> Check:
    return lambda talk: None if test(talk) else why


# ---------- whether it teaches, as far as code can see ----------

# Words a beginner does not know. Any of them may be used by an answer that says what it means.
JARGON = re.compile(
    r"\b(prophyla\w+|zugzwang|zwischenzug|fianchetto\w*|outposts?|compensation|initiative|minority attack|tempo|tempi"
    r"|intermezzo|counterplay|weak squares?|colou?r complex|majority|isolani|IQP|luft|en prise|transpos\w+|refut\w+"
    r"|material (?:edge|imbalance)|activity|the exchange|evaluation|win chance)\b", re.I
)  # fmt: skip
_MEANS = r"[^.!?]{0,25}(?:\bmeans?\b|\bis when\b|\bis called\b|[(:,] ?(?:which|that|when|a|the|an)\b)"
TRY = re.compile(
    r"\?|\b(?:try|find|look|play|solve|start|ask|count|check|make|see|step|move|your (?:move|turn))\b", re.I
)


def no_jargon(talk: Talk) -> str | None:
    """For someone new to the game: no word of the trade without what it means."""
    said = _plain(talk.reply)
    found = [m[0] for m in JARGON.finditer(said) if not re.match(_MEANS, said[m.end() :], re.I)]
    return f"words they do not know: {', '.join(dict.fromkeys(found))}" if found else None


def names_at_most(n: int) -> Check:
    """One idea at a time: a reply that names many moves is a list, and nobody learns from it."""

    def check(talk: Talk) -> str | None:
        said = _plain(talk.reply)
        found = list(dict.fromkeys(SAN.findall(said) + PAWN.findall(said)))
        return f"names {len(found)} moves: {', '.join(found)}" if len(found) > n else None

    return check


def something_to_do(talk: Talk) -> str | None:
    """It leaves the player with a move to look for, a thing to try or a question to answer."""
    end = _plain(talk.turns[-1].last or talk.reply)[-200:]
    return None if TRY.search(end) else "leaves them nothing to do"


def no_repeats(most: float) -> Check:
    """No reply says again what an earlier one said, in the same words."""

    def check(talk: Talk) -> str | None:
        said = [t.said.lower() for t in talk.turns]
        for i, later in enumerate(said):
            for earlier in said[:i]:
                if len(later) > 60 and difflib.SequenceMatcher(None, earlier, later).ratio() > most:
                    return f"answer {i + 1} says again what an earlier one said"
        return None

    return check

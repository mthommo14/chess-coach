"""Chess facts in the words a club coach uses: move lists with numbers, how a game stands, Chess.com's move labels
and the ideas behind Lichess themes. Used by the puzzle explanations for both sources."""

import re
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

import chess

from chess_coach.stockfish import MATE_CP

# They turn the words after them around, or are no letters at all. Joiners stay: some scripts write names with them.
_NO_LETTER = r"[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]"
_NOT_WRITTEN = re.compile(f"{_NO_LETTER}+")
_NOT_PRINTED = re.compile(rf"(?:(?![\n\t]){_NO_LETTER})+")


def one_name(text: str) -> str:
    """A name as it can stand among other words, whoever wrote it."""
    return " ".join(_NOT_WRITTEN.sub("", " ".join(text.split())).split())


def printable(text: str) -> str:
    """Text of many lines as a terminal can show it, whoever wrote it: nothing in it moves the cursor, changes what was
    printed before or reaches the clipboard. Line breaks and tabs stay."""
    return _NOT_PRINTED.sub("", "\n".join(text.splitlines()))


def short(name: str, most: int = 40) -> str:
    """A name that somebody else wrote, such as in the headers of a pasted game, cut where it is no name any more."""
    return name if len(name) <= most else f"{name[: most - 3].rstrip()}..."


def day_and_clock(at: datetime, zone: ZoneInfo, now: datetime | None = None) -> tuple[str, str]:
    """A time that is still to come, by the clock of whoever reads it: the day, which is "" for today, and "8:00 am"."""
    at = at.astimezone(zone)
    days = (at.date() - (now or datetime.now(UTC)).astimezone(zone).date()).days
    day = "" if days <= 0 else "tomorrow" if days == 1 else f"{at:%A}" if days < 7 else f"{at.day} {at:%B}"
    return day, f"{at.hour % 12 or 12}:{at:%M} {'am' if at.hour < 12 else 'pm'}"


def moment(at: datetime, zone: ZoneInfo) -> str:
    """The same in a sentence: "at 8:00 am", "tomorrow at 8:00 am" or "on 14 January at 8:00 am"."""
    day, clock = day_and_clock(at, zone)
    return f"{day if day in ('', 'tomorrow') else f'on {day}'} at {clock}".strip()


def numbered(fen: str, ucis: list[str]) -> str:
    """Moves in SAN with move numbers, as a club player writes them: '13.Nf6', '18...Qxc6 19.Ne7+ Kh7'."""
    board = chess.Board(fen)
    out = []
    for i, u in enumerate(ucis):
        move = chess.Move.from_uci(u)
        if board.turn == chess.WHITE:
            out.append(f"{board.fullmove_number}.{board.san(move)}")
        else:
            out.append(f"{board.fullmove_number}...{board.san(move)}" if i == 0 else board.san(move))
        board.push(move)
    return " ".join(out)


def standing(cp: int) -> str:
    """How the game stands for whoever `cp` is given for, in the words a club coach uses."""
    if cp >= MATE_CP - 1000:
        return "winning"
    if cp <= -(MATE_CP - 1000):
        return "lost"
    if cp >= 200:
        return "winning"
    if cp >= 70:
        return "better"
    if cp > -70:
        return "about level"
    if cp > -200:
        return "worse"
    return "losing"


def severity(loss: float) -> str:
    """Chess.com's label for a move that lost `loss` expected points (only Mistake and Blunder reach puzzles)."""
    return "blunder" if loss >= 0.20 else "mistake" if loss >= 0.10 else "inaccuracy"


# Lichess theme names as a club coach would say them, in the order they are worth mentioning.
IDEAS = {
    "doubleCheck": "a double check", "smotheredMate": "a smothered mate", "backRankMate": "a back-rank mate",
    "fork": "a fork", "pin": "a pin", "skewer": "a skewer", "discoveredAttack": "a discovered attack",
    "trappedPiece": "a trapped piece", "hangingPiece": "a loose piece", "capturingDefender": "taking the defender",
    "deflection": "a deflection", "attraction": "luring a piece onto a bad square", "intermezzo": "an in-between move",
    "interference": "cutting a line", "clearance": "clearing a line", "xRayAttack": "an x-ray",
    "sacrifice": "a sacrifice",
    "zugzwang": "zugzwang", "exposedKing": "an exposed king", "promotion": "promoting a pawn",
    "advancedPawn": "an advanced pawn", "quietMove": "a quiet move", "defensiveMove": "a defensive move",
}  # fmt: skip


# The tactical motifs among those: what a line does to the pieces, as opposed to its style (quiet, defensive, a
# sacrifice) or the board (an exposed king). Tags found in the engine's line after a puzzle's solution only count when
# they are motifs, because the opponent's best defence there can make a plain move look quiet or a sacrifice.
# Clearing and cutting lines and luring pieces are left out too: over the first analysed games those tags sat on lines
# that won nothing.
MOTIFS = frozenset(IDEAS) - {
    "quietMove",
    "defensiveMove",
    "sacrifice",
    "exposedKing",
    "advancedPawn",
    "clearance",
    "interference",
    "attraction",
}


def ideas(themes: list[str], limit: int = 2, motifs_only: bool = False) -> str | None:
    """'a fork and a pin' from Lichess themes, or None when none of them names an idea. A piece that hangs is not the
    idea of a mate."""
    names = [t for t in IDEAS if t in themes and (not motifs_only or t in MOTIFS)]
    names = [t for t in names if t != "hangingPiece" or "mate" not in themes]
    found = [IDEAS[t] for t in names][:limit]
    return " and ".join(found) if found else None

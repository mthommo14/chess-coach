"""What the player pastes into a message: a position (FEN), or a game or a line of moves (PGN).

Everything in it is read and checked here, so that "analyse this" starts from facts, and its positions may go on the
board. The question around it is kept apart from the moves, which are not what the player asks about.
"""

import contextlib
import re
from dataclasses import dataclass

import chess

from chess_coach import config, level, pasted
from chess_coach.coach import board as practice
from chess_coach.coach import facts
from chess_coach.coach.proof import IN_PAWNS
from chess_coach.stockfish import chance, whole
from chess_coach.words import numbered

WORTH_A_LOOK = 10  # moves by both sides together: a shorter line has no move that cost the most
MOST_POSITIONS = 2  # told with what Stockfish says, because the player is waiting
MOST_SCORES = 3

# The same as in the app (`store/fen.ts`): what comes after the pieces can be left out.
_FEN = re.compile(
    r"(?<![\w/])((?:[1-8pnbrqk]{1,8}/){7}[1-8pnbrqk]{1,8})(?![\w/])"
    r"(?: ([wb])(?![\w-])(?: (-|[KQkq]{1,4})(?![\w-])(?: (-|[a-h][36])(?!\w)(?: (\d+) (\d+))?)?)?)?",
    re.I,
)
_LEFT_OUT = ("", "w", "-", "-", "0", "1")
_MOVE = r"(?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8]|O-O|0-0)[+#!?]*\s*(?:\{[^}]*\}\s*)?"
# A header, or at least two moves by White: "why is 1.e4 good" names a move and is no game.
_BEGINS = re.compile(rf'^[ \t]*\[\w+ "|(?<![\w.])1\s?\.\s?{_MOVE}(?:1\s?\.\.\.\s?)?{_MOVE}2\s?\.', re.M)
_RESULT = r"(?:1-0|0-1|1/2-1/2|\*)(?![\w\"/-])"
# A game as it is written, which is all that is read as one: its headers, then move numbers, moves, comments, marks and
# side lines, and the result when it has one. A word ends it, or the letters in it that make a move would be played.
_SIGN = r"\+/-|-/\+|\+-|-\+|\+=|=\+|="  # who stands better, as an annotated game says it after a move
_PLAYED = r"(?:[KQRBN]?[a-h]?[1-8]?[-x]?[a-h][1-8](?:=?[QRBNqrbn])?|O-O(?:-O)?|0-0(?:-0)?|--|Z0)[+#!?]*"
_NUMBER = r"\d{1,3}\s?(?:\.{1,3}|\u2026)"
# The rest of a line after a semicolon is a comment when the game goes on under it: with a move or a comment, also at
# the start of a side line, with the end of one, a mark or the result. After the last move it is what the player says:
# "6.Nxf7; why is that good?"
_GOES_ON = rf"\(?\s*(?:(?:{_NUMBER}\s*)?{_PLAYED}(?![\w'])|\{{[^}}]*\}})|\)|\$\d|{_RESULT}"
_ASIDE = rf";[^\n]*\n(?=(?:\s*;[^\n]*\n)*\s*(?:{_GOES_ON}))"
_WRITTEN = re.compile(
    rf"(?:\s*\[[^\n]*(?:\n|$))*\s*"
    rf"(?:(?:{_NUMBER}|{_PLAYED}|\{{[^}}]*\}}|{_ASIDE}|\$\d+|{_SIGN}|[()])\s*)*(?:{_RESULT})?"
)


@dataclass(frozen=True)
class Game:
    board: chess.Board  # at the end, with the moves that led there
    title: str
    yours: str | None  # the player's colour, when the names say it
    asked: str  # the message without the game

    def positions(self) -> list[chess.Board]:
        """The start and the position after every move."""
        b = self.board.root()
        out = [b.copy(stack=False)]
        for move in self.board.move_stack:
            b.push(move)
            out.append(b.copy(stack=False))
        return out


def positions(message: str) -> list[chess.Board]:
    """The legal positions in a message."""
    out = []
    for parts in _FEN.findall(message):
        with contextlib.suppress(ValueError):
            out.append(chess.Board(" ".join(part or other for part, other in zip(parts, _LEFT_OUT, strict=True))))
    return [b for b in out if b.is_valid()]


def in_words(message: str) -> str:
    """The message without the letters of a position in it, which say nothing to a reader. One that is nothing else is
    "A position, White to move"."""
    found = positions(message)
    if not found:
        return message
    words = re.sub(r"\s+", " ", _FEN.sub(" ", message)).strip(" :,;-")
    return words or f"A position, {'White' if found[0].turn else 'Black'} to move"


def game(message: str) -> Game | None:
    """The game or line in a message, or None. Raises `pasted.PastedError` when its moves cannot be played."""
    begins = _BEGINS.search(message)
    if begins is None:
        return None
    before, text = message[: begins.start()], message[begins.start() :]
    ends = _WRITTEN.match(text).end()
    try:
        found = pasted.read(text[:ends])
    except config.PlayerNotSetError:  # only to see which side is theirs
        return None
    b = chess.Board(found["start_fen"])
    for move in found["moves"]:
        b.push_uci(move["uci"])
    names = " against ".join(found[side] or "somebody" for side in ("white", "black"))
    title = f"{names}, {found['result'] or 'no result'}" if found["white"] or found["black"] else ""
    return Game(b, title, found["yours"], f"{before} {text[ends:]}".strip())


def costliest(played: Game) -> dict[str, dict]:
    """The move of each side to talk about first, the player's alone when it is known which side they had."""
    from chess_coach import verdict

    if len(played.board.move_stack) < WORTH_A_LOOK:
        return {}
    sides = [played.yours] if played.yours else ["white", "black"]
    found = {side: verdict.to_look_at(played.board, side) for side in sides}
    return {side: worst for side, worst in found.items() if worst}


def describe(message: str, session_id: str | None, *, check: bool) -> str:
    """The position, the game or the scores in the message as the coach reads them, or "" when it has none. Without
    `check` nothing is said of who is better, for a game that may still be going on."""
    try:
        played = game(message)
    except pasted.PastedError as err:
        return f"[The player pasted a game that cannot be read: {err} Tell them that.]"
    if played:
        practice.remember(session_id, played.positions())
        return _game(played, check)
    found = positions(message)
    practice.remember(session_id, found)
    if not found:
        return _as_chances(message)
    told = " ".join(_position(b, check) for b in found[:MOST_POSITIONS])
    return "\n\n".join(said for said in (
        f"[The player pasted a position. {told} `show_position` with that FEN puts it on their board.]",
        _as_chances(message),
    ) if said)  # fmt: skip


def _as_chances(message: str) -> str:
    """What another site's scores come to here, because no model can work that out."""
    scores = list(dict.fromkeys(IN_PAWNS.findall(message)))[:MOST_SCORES]
    said = ", ".join(f"{s} is {chance(round(100 * float(s.replace('\u2212', '-'))))}% for White" for s in scores)
    return f"[Other sites give White's score in pawns. This app says it as a chance to win: {said}.]" if said else ""


def _position(b: chess.Board, check: bool) -> str:
    from chess_coach.coach import explain

    voice = facts.Voice(None, by_number=level.reads_numbers())
    better = explain.standing(b, voice) if check else None
    return f"{b.fen()}, {voice.turn(b)}. {facts.count(b, voice)}." + (f" Stockfish: {better}." if better else "")


def _game(played: Game, check: bool) -> str:
    start, moves = played.board.root(), [m.uci() for m in played.board.move_stack]
    said = [
        f"The player pasted {'a game: ' + played.title if played.title else 'moves'}. They are all legal: "
        f"{numbered(start.fen(), moves)}.",
        f"The player had {played.yours.capitalize()}." if played.yours else "",
        f"It ends in {_position(played.board, check)}",
    ]
    for side, worst in (costliest(played) if check else {}).items():
        said.append(f"{side.capitalize()}'s move that cost the most is {worst['move']}, {worst['label'].lower()}: it "
                    f"took {side.capitalize()}'s win chance from {whole(worst['win_before'])}% to "
                    f"{whole(worst['win_after'])}%. It was played in "
                    f"{worst['fen']}.")  # fmt: skip
    begin = "`moves` from the start" if start.fen() == chess.STARTING_FEN else f"`fen` {start.fen()} and `moves`"
    said.append(f"Name a position of it by {begin} up to there. `show_position` puts it on their board.")
    return f"[{' '.join(s for s in said if s)}]"

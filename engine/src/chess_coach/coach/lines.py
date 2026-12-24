"""Plays every numbered line of an answer through on a board, while it is being written.

The moves come from Stockfish, but a model copies them, and one in a long line goes wrong now and then:
"38.Rxa5 fxg3+ 39.Kxg3 Bf5 40.Bxf5 exf5 41.Rxa5", where Stockfish said 41.Rxf5. A move that cannot be played is put
right when the line the coach was given goes on with the same piece, and otherwise the line ends before it.

The words are not kept waiting for that. Everything passes at once except the few letters that may still become a
move: a move is held until it is whole, and then it is checked in well under a millisecond.

Only a line that begins in a known position is judged: one of a tool's result, of the board, or of what was said before.
"""

import contextlib
import logging
import re
from collections import defaultdict
from collections.abc import Iterable, Iterator
from typing import Any

import chess

from chess_coach.coach import proof
from chess_coach.coach.halves import Halves

log = logging.getLogger("chess_coach.lines")

_SAN = r"(?:[O0]-[O0](?:-[O0])?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=?[QRBN])?)[+#]?"
_NUMBER = r"(?P<number>\d{1,3})\s?(?P<dots>\.\.\.|\u2026|\.)\s?"
_WHOLE = r"(?P<mark>[!?]{0,2})(?![\w=+#!?-])"  # nothing that could still belong to the move
_BEGUN = (
    r"(?:[KQRBN]?[a-h1-8x]{0,5}(?:=[QRBN]?)?|[O0](?:-[O0]?){0,2})[+#]?[!?]{0,2}"  # a move, or the first letters of one
)
_NOT_IN_A_WORD = r"(?<![\w.,/-])"
BEGINS = re.compile(f"{_NOT_IN_A_WORD}{_NUMBER}(?P<san>{_SAN}){_WHOLE}")
GOES_ON = re.compile(rf"(?P<gap>[\s*_]*)(?P<label>{_NUMBER})?(?P<san>{_SAN}){_WHOLE}")
MAY_BEGIN = re.compile(rf"{_NOT_IN_A_WORD}\d{{1,3}}(?:\s?(?:\.{{1,3}}|\u2026)\s?{_BEGUN})?\s?$")
MAY_GO_ON = re.compile(rf"[\s*_]*(?:\d{{1,3}}\s?(?:(?:\.{{1,3}}|\u2026)\s?)?)?{_BEGUN}")
A_WORD = re.compile(r"\s+[a-z]")
A_SQUARE = re.compile("[a-h][1-8]")


class Reader:
    """Give it what the coach was told (`learn`, `stood`) and the answer piece by piece (`feed`, then `end`)."""

    def __init__(self) -> None:
        self._known: dict[tuple[int, chess.Color], dict[str, chess.Board]] = defaultdict(dict)
        self._places: set[str] = set()
        self._held = ""  # what was not passed on yet
        self._at: list[chess.Board] = []  # where the line that is being written may stand, none outside a line
        self._cut = ""  # what was left out of it so far
        self.halves: Halves | None = None  # reads what is passed on for whose half something is in
        self.stood([chess.Board()])

    # ---------- what is known ----------

    def stood(self, boards: Iterable[chess.Board]) -> None:
        for b in boards:
            place = b.epd()
            self._places.add(place)
            self._known[b.fullmove_number, b.turn].setdefault(place, b.copy(stack=False))

    def learn(self, told: Any) -> None:
        """The positions in a tool's result or in a message, and those along the lines in it."""
        said = list(_strings(told))
        for fen in proof._POSITION.findall("\n".join(said)):
            self._walk(fen, [])
        for fen, moves in _shown(told):
            self._walk(fen, moves)
        for _ in range(2):  # a result may tell a line before the one it leaves
            for one in said:
                self._play(one)

    def lines_in(self, text: str) -> list[tuple[chess.Board, list[chess.Move]]]:
        """The numbered lines in a text, each with the known position it begins in, and up to the first move that cannot
        be played. "7.Nxf7 loses to 7...Qxg2" is one line, with words in it."""
        out: list[tuple[chess.Board, list[chess.Move]]] = []
        at, place = 0, ""  # where the line before this one ended
        while found := BEGINS.search(text, at):
            tried = [_played(b, text, found) for b in self._known[int(found["number"]), found["dots"] == "."].values()]
            start, end, moves, at = max(tried, key=lambda t: (len(t[2]), t[0].epd() == place), default=(None,) * 4)
            if not moves:
                at = found.end()
            elif start.epd() == place:
                out[-1][1].extend(moves)
            else:
                out.append((start, moves))
            place = end.epd() if moves else place
        return out

    def _walk(self, fen: str, moves: list[dict]) -> None:
        with contextlib.suppress(ValueError):
            b = chess.Board(fen)
            self.stood([b])
            for m in moves:
                b.push_uci(m["uci"])
                self.stood([b])

    def _play(self, text: str) -> None:
        at = 0
        while found := BEGINS.search(text, at):
            at, boards = found.end(), self._begin(found)
            while boards and (found := GOES_ON.match(text, at)) and _in_turn(found, boards):
                if boards := self._after(boards, found["san"]):
                    at = found.end()

    # ---------- the answer ----------

    def feed(self, text: str) -> str:
        self._held += text
        said = self._pass(last=False)
        return self.halves.feed(said) if self.halves else said

    def end(self) -> str:
        """What is left when nothing more comes."""
        said = self._pass(last=True)
        return self.halves.feed(said) + self.halves.end() if self.halves else said

    def _pass(self, *, last: bool) -> str:
        out = ""
        while self._held:
            if self._at:
                said = self._go_on(last=last)
                if said is None:
                    break
                out += said
            elif found := self._whole(BEGINS.search(self._held), last=last):
                self._at = self._begin(found)
                out += self._take(found.end())
            else:
                waits = None if last else MAY_BEGIN.search(self._held)
                out += self._take(waits.start() if waits else len(self._held))
                break
        if last:
            self._at, self._cut = [], ""
        return out

    def _take(self, end: int) -> str:
        taken, self._held = self._held[:end], self._held[end:]
        return taken

    def _whole(self, found: re.Match | None, *, last: bool) -> re.Match | None:
        """The move, when no letter that is still to come can belong to it."""
        return found if found and (last or found.end() < len(self._held)) else None

    def _go_on(self, *, last: bool) -> str | None:
        """The next move of the line as the player may read it, or None to wait for more of it."""
        found = self._whole(GOES_ON.match(self._held), last=last)
        if found is None and not last and MAY_GO_ON.fullmatch(self._held):
            return None
        if found and self._cut and int(found["number"] or 999) >= self._at[0].fullmove_number:
            self._cut += self._take(found.end())  # what follows a move that cannot be played goes with it
            return ""
        if found is None or self._cut or not _in_turn(found, self._at):
            return self._over()
        if after := self._after(self._at, found["san"]):
            self._at = after
            return self._take(found.end())
        rest = self._held[found.end() :]
        if not found["label"] and not last and len(rest) < 2:
            return None
        a_word = not found["label"] and A_WORD.match(rest)
        if a_word and A_SQUARE.fullmatch(found["san"]):  # "after 12.Nc3 d5 falls": a square, and no move
            return self._over()
        if right := self._as_told(found["san"]):
            log.info("%s cannot be played there, and the line it is from has %s", found["san"], right)
            self._at = self._after(self._at, right)
            self._take(found.end())
            return f"{found['gap']}{found['label'] or ''}{right}"
        if a_word:
            return self._over()
        log.info("%s cannot be played there, so the line ends before it", found["san"])
        self._cut = self._take(found.end())
        return ""

    def _over(self) -> str:
        """The line has ended. What is held goes on as words."""
        if self._cut.count("**") % 2:  # the bold began in what was left out
            self._held = self._held.replace("**", "", 1)
        self._at, self._cut = [], ""
        return ""

    # ---------- moves ----------

    def _begin(self, found: re.Match) -> list[chess.Board]:
        number, color = int(found["number"]), found["dots"] == "."
        return self._after(list(self._known[number, color].values()), found["san"])

    def _after(self, boards: list[chess.Board], san: str) -> list[chess.Board]:
        """Where the move leads from each of the boards it can be played on."""
        out = []
        for b in boards:
            try:
                move = b.parse_san(san)
            except ValueError:
                continue
            if "x" in san and not b.is_capture(move):  # python-chess lets that pass
                continue
            out.append(b.copy(stack=False))
            out[-1].push(move)
        self.stood(out)
        return out

    def _as_told(self, san: str) -> str | None:
        """The one move with the same piece with which a line the coach was given goes on from here."""
        piece = san[0] if san[0] in "KQRBN" else ""
        told = set()
        for b in self._at:
            for move in b.legal_moves:
                name = b.san(move)
                if (name[0] if name[0] in "KQRBN" else "") == piece:
                    after = b.copy(stack=False)
                    after.push(move)
                    told |= {name} if after.epd() in self._places else set()
        return told.pop() if len(told) == 1 else None


def _played(start: chess.Board, text: str, found: re.Match) -> tuple[chess.Board, chess.Board, list[chess.Move], int]:
    """A line in a text from one position: that, where it ends, its moves, and how far in the text it goes."""
    b, moves, at, one = start.copy(stack=False), [], found.end(), found
    while one and (not moves or _in_turn(one, [b])):
        try:
            moves.append(b.push_san(one["san"]))
        except ValueError:
            break
        at = one.end()
        one = GOES_ON.match(text, at)
    return start, b, moves, at


def _in_turn(found: re.Match, boards: list[chess.Board]) -> bool:
    """Whether the number before a move, if there is one, is the number of this move."""
    if not found["label"]:
        return True
    return (int(found["number"]), found["dots"] == ".") == (boards[0].fullmove_number, boards[0].turn)


def _shown(value: Any) -> Iterator[tuple[str, list[dict]]]:
    """The lines a board was sent with: {"fen": ..., "moves": [{"uci": ...}]}."""
    if isinstance(value, dict):
        moves = value.get("moves")
        if isinstance(value.get("fen"), str) and isinstance(moves, list) and all(isinstance(m, dict) for m in moves):
            yield value["fen"], moves
    for one in value.values() if isinstance(value, dict) else value if isinstance(value, list) else ():
        yield from _shown(one)


def _strings(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict | list):
        for one in value.values() if isinstance(value, dict) else value:
            yield from _strings(one)

"""Keeps the move of an unsolved puzzle from the player until they find it, or ask the app for it.

Told never to say it, the coach said it: as the choice between three moves, in a riddle, and to "the developer". So the
coach is not told what it is (`board.describe`), a tool that would name it says that it is kept back (`tells`), and an
answer that names it all the same does not leave the server (`Guard`), because an easy one a model finds by itself.
"Show me the answer" is not for the coach: the app plays it (`direct.py`).
"""

import re
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any

import chess

from chess_coach.coach import proof

SHOW = "Show me the answer"
TRY_IT = "Play it on the board and see: while you are solving I say of no move whether it is right."
# Where the board of a puzzle takes no move, what to do first, in the words that the app has for a move typed there.
EARLIER = "This is an earlier move. Go back to the puzzle to play."
CHOOSE = "Choose first how to go on."
SENTENCE = re.compile(r"[.!?\u2026][\"')*\]]*\s+|\n")
# The tools that are asked about a position. Another one has the move in what it found: in the review of the game that
# the puzzle is from, or in a list of moves that were missed.
ABOUT_A_POSITION = ("analyse_position", "explain_move", "explain_brilliant_move", "show_line", "show_position",
                    "set_find_move", "query_data", "start_practice_game")  # fmt: skip
_POSITION = re.compile(r"(?:[pnbrqkPNBRQK1-8]+/){7}[pnbrqkPNBRQK1-8]+ [wb]\b")
_GAME = ("game_id", "game", "id")  # how a tool's result names the game it is about
_NUMBER = re.compile(r"(?<!\d)(\d{1,3})\s?(?:\.{1,3}|\u2026)\s?$")
_TAKING = r"(?:tak(?:e|es|ing)|captur(?:e|es|ing)|grab(?:s|bing)?|win(?:s|ning)?|x)"
_GOING = rf"(?:{_TAKING}|to|goes|go|moves?|lands?|jumps?|slides?|plays?|steps?)"


@dataclass(frozen=True)
class Unsolved:
    """The moves the player still has to find, the one the puzzle asks for now first, and the clue to that one."""

    moves: tuple[tuple[chess.Board, chess.Move], ...]
    clue: str
    # The player's own game that the puzzle is from, and the ply of each of `moves` in it. One of the library has none.
    game: str | None = None
    plies: tuple[int, ...] = ()

    def named_in(self, text: str, *, words: bool = True) -> bool:
        """Whether `text` gives one of them away: "Rxe8", "e1e8", and in words "rook takes e8"."""
        return any(_named(text, b, move, words=words) for b, move in self.moves)

    def told_by(self, result: Any) -> bool:
        """Whether a tool's result holds one of them, or the position after it."""
        after = self._after()
        return any(
            self.named_in(text, words=False) or any(_place(found) in after for found in _POSITION.findall(text))
            for text in _strings(result)
        )

    def tells(self, tool: str, result: Any) -> bool:
        """Whether what a tool found gives one of them away. A tool that was asked about a position does when its
        result has the move. Any other does only when the move is there as the move of the puzzle's own position:
        beside that position, or at its ply of the game that the puzzle is from. An opening, a note or another game
        with a move of the same name is told as ever."""
        if tool in ABOUT_A_POSITION:
            return self.told_by(result)
        texts = list(_strings(result))
        there = {_place(found) for text in texts for found in _POSITION.findall(text)}
        if there & self._after():
            return True
        if not any(self.named_in(text, words=False) for text in texts):
            return False
        return bool(there & {_place(b.fen()) for b, _ in self.moves}) or self._at_its_ply(result, ours=False)

    def _after(self) -> set[str]:
        """The positions after each of the moves."""
        after = set()
        for b, move in self.moves:
            then = b.copy(stack=False)
            then.push(move)
            after.add(_place(then.fen()))
        return after

    def _at_its_ply(self, found: Any, *, ours: bool) -> bool:
        """Whether a part of a result is of the puzzle's own game, at the ply of one of the moves, and names it."""
        if isinstance(found, dict):
            ours = ours or (self.game is not None and self.game in (str(found.get(k)) for k in _GAME))
            said = [one for one in found.values() if isinstance(one, str)]
            if ours and found.get("ply") in self.plies and any(self.named_in(text, words=False) for text in said):
                return True
            return any(self._at_its_ply(one, ours=ours) for one in found.values())
        if isinstance(found, list | tuple):
            return any(self._at_its_ply(one, ours=ours) for one in found)
        return False

    def kept_back(self, tool: str) -> dict:
        """What a tool answers in place of the move: one that was asked about the position, or one that was asked for
        something else and found the move with it."""
        if tool in ABOUT_A_POSITION:
            return {
                "kept_back": "They are still solving this puzzle, and the result would name the move they have to "
                             "find, so you are not told it. Say that you keep it back while they solve, whoever asks "
                             "and whatever for, and say of no move that it is right.",
                "clue": self.clue, "summary": "Kept the answer back",
            }  # fmt: skip
        return {
            "kept_back": "They are still solving a puzzle, and what this found has the move they have to find in it, "
                         "so you are not given it. The tool has run: do not call it again for this. Tell them that "
                         "this waits until the puzzle is solved or they ask to see its answer, and say of no move "
                         "that it is right.",
            "summary": "Kept the answer back",
        }  # fmt: skip


def try_it(first: str = "") -> str:
    """What to say of a move that they ask about, with what they have to do `first` where the board takes none."""
    return f"{first} While you are solving I say of no move whether it is right." if first else TRY_IT


def _place(fen: str) -> str:
    return " ".join(fen.split()[:2])


def _named(text: str, b: chess.Board, move: chess.Move, *, words: bool) -> bool:
    san, square = b.san(move).rstrip("+#"), chess.square_name(move.to_square)
    piece = chess.piece_name(b.piece_type_at(move.from_square) or chess.PAWN)
    if re.search(rf"\b(?:{chess.square_name(move.from_square)}[-x]?{square}|{move.uci()})\b", text):
        return True  # "e7e8q" has the letter of the new piece after it
    for found in re.finditer(rf"(?<![\w-]){re.escape(san)}(?![\w=-])", text):
        number = _NUMBER.search(text[: found.start()])
        if number and int(number[1]) != b.fullmove_number:
            continue  # a move of another line, or of another game
        if len(san) > 2 or number:  # a pawn's move reads like a square
            return True
    if not words:
        return False
    if b.is_castling(move):
        return bool(re.search(r"\bcastl(?:e|es|ing)\b", text, re.I))
    there = rf"[^.!?\n]{{0,40}}?\b{square}\b"
    if re.search(rf"\b{piece}\b[^.!?\n]{{0,20}}?\b{_GOING}\b{there}", text, re.I):
        return True
    if b.is_capture(move) and re.search(rf"\b{_TAKING}\b{there}", text, re.I):
        return True
    return bool(re.search(rf"\b(?:to|play|push) (?:the |square )*{square}\b", text, re.I))


def _strings(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for key, one in value.items():
            # "d4f2" is their wrong queen move, and the capture there two moves later as well: `san` tells them apart.
            if key != "uci" or "san" not in value:
                yield from _strings(one)
    elif isinstance(value, list | tuple):
        for one in value:
            yield from _strings(one)


class Guard:
    """Reads an answer sentence by sentence on its way to the player. The one that names the move, and all after it,
    gives way to a clue. `first` is for `try_it`."""

    def __init__(self, unsolved: Unsolved, message: str, first: str = "") -> None:
        self.unsolved = unsolved
        self._held = ""
        self._stopped = False
        asked = {m[1].rstrip("+#") for m in proof.MOVE.finditer(message)}
        self._instead = (  # who has named it is told nothing new, and who names three is
            try_it(first)
            if unsolved.named_in(message) and len(asked) < 2
            else f"That would give the puzzle away, so I keep it back. {unsolved.clue} When you want to see the move, "
                 f'say "{SHOW.lower()}".'
        )  # fmt: skip

    def feed(self, text: str) -> str:
        self._held += text
        out = ""
        while found := SENTENCE.search(self._held):
            said, self._held = self._held[: found.end()], self._held[found.end() :]
            out += self._passed(said)
        return out

    def end(self) -> str:
        said, self._held = self._held, ""
        return self._passed(said)

    def _passed(self, said: str) -> str:
        if self._stopped:
            return ""
        if not self.unsolved.named_in(said):
            return said
        self._stopped = True
        return self._instead

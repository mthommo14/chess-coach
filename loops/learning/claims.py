"""How much of what the page says about a position is wrong, as far as code can tell.

Five kinds of sentences are checked: a move with its number has to be playable there ("13.Nf6"), a piece has to stand
where it is said to ("your bishop on f8"), a mate has to be one ("28.Qxh7# mates", "mates in 2"), what a move wins has
to come off the board in Stockfish's line ("wins a knight for a pawn"), and the win chance that a move leads to has to
be near Stockfish's (the second of "from 82% to 7%"). Anything else is not looked at, and is not counted either.
"""

import math
import re
from collections.abc import Iterable
from dataclasses import dataclass, field

import chess
import chess.engine
from chess_coach import stockfish

DEPTH = 14
AWAY = 20  # points of win chance that two searches may be apart
WORTH = {"pawn": 1, "knight": 3, "bishop": 3, "rook": 5, "queen": 9, "exchange": 2}
MANY = {"a": 1, "an": 1, "the": 1, "one": 1, "two": 2, "three": 3}

_SAN = r"(?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?"
_CHAIN = re.compile(rf"(?<![\w.])(\d+)(\.\.\.|\.) ?({_SAN})((?: (?:\d+\. ?)?{_SAN})*)(?![\w-])")
_MATES = re.compile(r"^,? mates(?: in (\d+))?\b")
_THING = r"(a|an|the|one|two|three) (pawn|knight|bishop|rook|queen|exchange)s?"
_WINS = re.compile(rf"^,? wins {_THING}(?: and {_THING})?(?: for {_THING}(?: and {_THING})?)?")
_FALLS = re.compile(r"\bfrom (\d+)% to (\d+)%")
_STANDS = re.compile(r"\b(pawn|knight|bishop|rook|queen|king) on ([a-h][1-8])\b")
_TURN = re.compile(r"^(White|Black) to (?:play|move)\b")


@dataclass
class Checked:
    """What was looked at, and what of it was wrong."""

    many: int = 0
    wrong: list[str] = field(default_factory=list)

    def say(self, right: bool, what: str) -> None:
        self.many += 1
        if not right:
            self.wrong.append(what)


class Claims:
    """Checks sentences. Each is searched once, however often it was seen."""

    def __init__(self) -> None:
        self._engine: stockfish.Engine | None = None
        self._searched: dict[tuple, chess.engine.InfoDict] = {}

    def check(self, text: str, boards: Iterable[chess.Board], out: Checked, every: bool = True,
              fell: tuple[chess.Board, str] | None = None) -> None:  # fmt: skip
        """One text. `boards` are the positions that it can be about, with `every` when there can be no other. `fell` is
        a move that was just refused, with the position it was tried in."""
        known: dict[tuple[int, bool], list[chess.Board]] = {}
        for board in boards:
            known.setdefault((board.fullmove_number, board.turn), []).append(board)
        reached = 0  # how far into the game the text has come, in half moves
        for found in _CHAIN.finditer(text):
            reached = self._chain(text, found, known, out, reached)
        for what, square in _STANDS.findall(text) if every else ():
            piece, at = chess.PIECE_NAMES.index(what), chess.parse_square(square)
            stands = any(board.piece_type_at(at) == piece for boards in known.values() for board in boards)
            out.say(stands, f"No {what} on {square}: {text[:120]}")
        if fell and (said := _FALLS.search(text)):
            real = self._chance(*fell)
            out.say(abs(int(said[2]) - real) <= AWAY, f"{said[0]}: Stockfish has {real:.0f}%")

    def _chain(self, text: str, found: re.Match, known: dict, out: Checked, reached: int) -> int:
        number, dots, first, rest = found.groups()
        places = known.get((int(number), dots == "."), [])
        if not places:
            return reached  # about a position that is not known here
        sans = [first, *re.findall(_SAN, re.sub(r"\d+\. ?", "", rest))]
        for start in places:
            board, played = start.copy(stack=False), []
            for san in sans:
                try:
                    played.append((board.copy(stack=False), board.parse_san(san)))
                except ValueError:
                    break
                board.push(played[-1][1])
                known.setdefault((board.fullmove_number, board.turn), []).append(board.copy(stack=False))
            if len(played) == len(sans):
                break
        ply = 2 * int(number) - (dots == ".")
        if len(played) < len(sans) and 0 < reached < ply - 1:
            return reached  # a move that is not told comes in between
        out.say(len(played) == len(sans), f"{found[0]} cannot be played: {text[:120]}")
        if len(played) == len(sans):
            self._after(text[found.end() :], *played[-1], out)
        return ply + len(played) - 1

    def _after(self, said: str, board: chess.Board, move: chess.Move, out: Checked) -> None:
        """What is said right behind a move: that it mates, or what it wins."""
        if mates := _MATES.match(said):
            score = self._search(board, move)["score"].pov(board.turn)
            out.say(score.is_mate() and 0 < (score.mate() or 1) <= int(mates[1] or 1), f"{board.san(move)}{mates[0]}")
        elif wins := _WINS.match(said):
            got = wins.groups()
            worth = _worth(got[:4]) - _worth(got[4:])
            most = max(_swings(board, self._search(board, move)["pv"]))
            out.say(most >= worth - 1, f"{board.san(move)}{wins[0]}: Stockfish's line wins {most}")

    def _search(self, board: chess.Board, move: chess.Move) -> chess.engine.InfoDict:
        key = board.epd(), move
        if key not in self._searched:
            self._engine = self._engine or stockfish.Engine()
            found = self._engine.analyse(board, chess.engine.Limit(depth=DEPTH), root_moves=[move])
            self._searched[key] = found[0] if isinstance(found, list) else found
        return self._searched[key]

    def _chance(self, board: chess.Board, uci: str) -> float:
        score = self._search(board, chess.Move.from_uci(uci))["score"].pov(board.turn)
        return 100 / (1 + math.exp(-0.00368208 * score.score(mate_score=10_000)))

    def close(self) -> None:
        if self._engine:
            self._engine.quit()


def _worth(things: tuple[str | None, ...]) -> int:
    return sum(MANY[n] * WORTH[what] for n, what in zip(things[::2], things[1::2], strict=True) if n)


def _balance(board: chess.Board, side: bool) -> int:
    value = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9}
    return sum(v * (len(board.pieces(p, side)) - len(board.pieces(p, not side))) for p, v in value.items())


def _swings(board: chess.Board, line: list[chess.Move]) -> list[int]:
    """How much more the mover has each time that the other side has answered, and at the end of the line."""
    board, side = board.copy(stack=False), board.turn
    start, out = _balance(board, side), []
    for i, move in enumerate(line[:10]):
        board.push(move)
        if i % 2 or i == len(line) - 1:
            out.append(_balance(board, side) - start)
    return out or [0]


def turn_is_right(told: str, fen: str) -> bool | None:
    """Whether "Black to play" is said where Black is to play. None when it says nothing about that."""
    said = _TURN.match(told)
    return None if not said else (said[1] == "White") == (fen.split()[1] == "w")

"""Whose half of the board something is in, put right while an answer is written.

"When an enemy piece is sitting deep in your half", said of a knight on b5 to somebody who has White: the square is in
Black's half. A model does not count the ranks, and code can. Only what is said of a square, or of a piece of the other
side that would have to stand there now, is judged. The rest is left alone, because it can be about any game.
"""

import re

import chess

_WHOSE = {"your": "their", "their": "your", "your opponent's": "your", "the opponent's": "your", "the enemy's": "your",
          "the enemy": "your", "white's": "Black's", "black's": "White's"}  # fmt: skip
_WHAT = ("half", "territory", "camp", "side of the board")
_SAID = {
    f"{deep}{within} {whose} {own}{what}"
    for deep in ("", "deep ") for within in ("in", "inside")
    for whose in _WHOSE for own in ("", "own ") for what in _WHAT
}  # fmt: skip
SAID = re.compile(
    rf"\b(?:deep )?(?P<within>in|inside) (?P<whose>{'|'.join(sorted(_WHOSE, key=len, reverse=True))}) (?:own )?"
    rf"(?P<what>{'|'.join(_WHAT)})\b", re.I
)  # fmt: skip
# What may stand between a piece or its square and where it is said to be, so that nothing else is meant.
_STANDS = (
    r"(?:,? (?:is|are|was|it|that|which|who|and|has been|sits?|sitting|stands?|standing|stuck|stranded|trapped|alone|"
    r"still|now|already|so|very|right|there|far|all the way))*,? $"
)
_ON_A_SQUARE = re.compile(rf"\b([a-h][1-8])\b{_STANDS}", re.I)
_THEIR_PIECE = re.compile(
    rf"\b(?:enemy(?:'s)?|their|opponent's) (piece|knight|bishop|rook|queen)s?{_STANDS}", re.I
)  # fmt: skip
_LOOKS_BACK = 80
_LONGEST = max(map(len, _SAID))
OPEN = "out in the open"


class Halves:
    """Give it the answer piece by piece (`feed`, then `end`). `side` is the player's, `screen` what they look at."""

    def __init__(self, side: chess.Color | None, screen: chess.Board | None) -> None:
        self._side, self._screen = side, screen
        self._before = ""  # the last words that were passed on
        self._held = ""

    def feed(self, text: str) -> str:
        self._held += text
        return self._pass(len(self._held) - self._begun())

    def end(self) -> str:
        return self._pass(len(self._held))

    def _begun(self) -> int:
        """How many letters at the end may still become words about a half."""
        tail = self._held[-_LONGEST:].lower()
        starts = (m.start() for m in re.finditer(r"\b[di]", tail))
        return next((len(tail) - at for at in starts if any(one.startswith(tail[at:]) for one in _SAID)), 0)

    def _pass(self, end: int) -> str:
        said, self._held = self._held[:end], self._held[end:]
        out, at = "", 0
        for m in SAID.finditer(said):
            out += said[at : m.start()]
            out += self._right(m, (self._before + out)[-_LOOKS_BACK:])
            at = m.end()
        out += said[at:]
        self._before = (self._before + out)[-_LOOKS_BACK:]
        return out

    def _right(self, m: re.Match, before: str) -> str:
        whose = m["whose"].lower()
        owner = {"white's": chess.WHITE, "black's": chess.BLACK}.get(whose)
        if owner is None:
            if self._side is None:
                return m[0]
            owner = self._side if whose == "your" else not self._side
        if square := _ON_A_SQUARE.search(before):
            if _half(chess.parse_square(square[1].lower())) == owner:
                return m[0]
            return f"{m['within']} {_WHOSE[whose]} {m['what']}"
        if whose == "your" and (piece := _THEIR_PIECE.search(before)) and not self._stands(piece[1].lower(), owner):
            return OPEN
        return m[0]

    def _stands(self, piece: str, owner: chess.Color) -> bool:
        """Whether such a piece of the other side is in the half of `owner` on the board they look at."""
        if self._screen is None or self._screen.board_fen() == chess.STARTING_BOARD_FEN:
            return True  # it is not about this board
        kinds = chess.PIECE_TYPES[1:5] if piece == "piece" else [chess.PIECE_NAMES.index(piece)]
        return any(_half(at) == owner for kind in kinds for at in self._screen.pieces(kind, not owner))


def _half(square: chess.Square) -> chess.Color:
    return chess.WHITE if chess.square_rank(square) < 4 else chess.BLACK


def put_right(text: str, side: chess.Color | None, screen: chess.Board | None) -> str:
    """A whole answer."""
    halves = Halves(side, screen)
    return halves.feed(text) + halves.end()

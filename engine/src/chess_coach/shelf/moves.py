"""Moves as the old books wrote them ("Kt - K B 3", "P x P ch"), played on a board and written as today ("Nf3").

A move of that kind names squares from the side of whoever moves, and leaves out what the board makes clear, so it can
only be read by playing it. `retell` goes through a text with a board beside it: the line itself, the variations that
branch off by their move numbers, and the moves that are only mentioned. What cannot be played, or can be read in two
ways, raises Unplayable: nothing is guessed.
"""

import re
from dataclasses import dataclass, field

import chess

_FILES = {"R": "ah", "Kt": "bg", "B": "cf", "Q": "d", "K": "e",
          "QR": "a", "QKt": "b", "QB": "c", "KB": "f", "KKt": "g", "KR": "h"}  # fmt: skip
_PIECES = {"K": chess.KING, "Q": chess.QUEEN, "R": chess.ROOK, "B": chess.BISHOP, "Kt": chess.KNIGHT, "P": chess.PAWN}

_FILE = r"(?:[QK]\s?)?(?:Kt|R|B)|Q|K"
_SQUARE = rf"(?:{_FILE})\s?[1-8]"
_PIECE = rf"(?:{_FILE})\s?P|(?:[QK]\s?)?(?:Kt|R|B)|P|Q|K"
MOVE = re.compile(
    rf"(?:(?<![\w-])(?P<number>\d{{1,3}})\s?(?P<dots>\.*)\s*)?"
    rf"(?:(?P<castle>O\s?-\s?O(?:\s?-\s?O)?)"
    rf"|(?<![\w-])(?P<piece>{_PIECE})(?:\s?\((?P<origin>{_SQUARE})\))?\s?"
    rf"(?:-\s?(?P<to>{_SQUARE})|x\s?(?P<takes>{_PIECE})(?:\s?\(?(?:at\s)?(?P<at>{_SQUARE})\)?)?))"
    rf"(?![\w-])(?:\s?\((?P<queens>Q|R|B|Kt)\))?"
    rf"(?P<sign>(?:,?\s(?:dis\.?\s|dbl\.?\s)?(?:ch|mate)\b(?:\.(?=\s?[,;a-z(]))?)?)(?P<mark>\s?[!?]+)?"
)
_BESIDE = re.compile(r"[ ,;:]*(?:and|then|and then|followed by)?[ ,]*")  # between two moves of one line
_INSTEAD = re.compile(r"\b(?:[Ii]f|[Nn]ot|instead of|rather than)[ ,.]*$")  # what follows is another move than the last
_SIDE = re.compile(r"\b(White|Black)\b")
LEFT = re.compile(r"\b(?:Kt|ch|[QK] ?[RB]|[QKRB] P|(?:Q|K|R|B) [1-8])\b")  # letters that were not understood
_NAMES = {"Kt": "knight", "R": "rook", "B": "bishop", "Q": "queen", "P": "pawn", "K": "king"}


class Unplayable(ValueError):
    """A move of the text fits no position it could belong to, or more than one move fits it."""


@dataclass(frozen=True)
class Played:
    before: chess.Board
    move: chess.Move
    aside: bool  # only mentioned, and not part of a line with numbers

    @property
    def san(self) -> str:
        return self.before.san(self.move)


@dataclass
class _Line:
    boards: dict[int, chess.Board]  # the position before each ply
    aside: bool = False

    @property
    def tip(self) -> int:
        return max(self.boards)


@dataclass
class Told:
    text: str
    played: list[Played] = field(default_factory=list)
    squares: list[str] = field(default_factory=list)  # squares named outside a move, whose side the words had to tell


def _square(name: str, side: chess.Color) -> chess.SquareSet:
    """'K B 3' for White is f3, for Black f6; 'B 3' is c3 or f3."""
    name = re.sub(r"\s", "", name)
    rank = int(name[-1]) - 1 if side else 8 - int(name[-1])
    return chess.SquareSet(chess.square(ord(f) - ord("a"), rank) for f in _FILES[name[:-1]])


def _is(board: chess.Board, square: int, name: str) -> bool:
    """Whether the piece on a square can be called this: 'B P' is a pawn of a bishop's file, 'Q R' any rook."""
    name = re.sub(r"\s", "", name)
    piece = board.piece_type_at(square)
    if name.endswith("P") and name != "P":
        return piece == chess.PAWN and chess.square_name(square)[0] in _FILES[name[:-1]]
    return piece == _PIECES[name if name in _PIECES else name[1:]]


def fitting(board: chess.Board, found: re.Match) -> chess.Move | None:
    """The one legal move that is meant, or None. Raises Unplayable when there are several."""
    if found["castle"]:
        long = found["castle"].count("O") == 3
        return next((m for m in board.legal_moves if board.is_castling(m) and board.is_queenside_castling(m) == long),
                    None)  # fmt: skip
    queens = _PIECES[found["queens"] or "Q"]
    fits = []
    for move in board.legal_moves:
        if not _is(board, move.from_square, found["piece"]) or board.is_castling(move):
            continue
        if move.promotion not in (None, queens) or bool(found["takes"]) != board.is_capture(move):
            continue
        if found["origin"] and move.from_square not in _square(found["origin"], board.turn):
            continue
        if found["to"] and move.to_square not in _square(found["to"], board.turn):
            continue
        if found["takes"]:
            taken = move.to_square
            if board.is_en_passant(move):
                taken += -8 if board.turn else 8
            if not _is(board, taken, found["takes"]):
                continue
            if found["at"] and move.to_square not in _square(found["at"], board.turn):
                continue
        fits.append(move)
    if len(fits) > 1:
        fits = _the_named_one(fits, re.sub(r"\s", "", found["piece"]))
    if len(fits) > 1:  # the books say when a move gives check
        fits = [m for m in fits if board.gives_check(m) == bool(found["sign"])]
    if len(fits) > 1:
        raise Unplayable(f"{found[0].strip()} can be {' or '.join(board.san(m) for m in fits)}")
    return fits[0] if fits else None


def _the_named_one(fits: list[chess.Move], name: str) -> list[chess.Move]:
    """'Q R' of two rooks is the one nearer to the queen's side."""
    if len(name) < 2 or name == "Kt" or name.endswith("P"):
        return fits
    files = sorted({chess.square_file(m.from_square) for m in fits})
    wanted = files[0] if name[0] == "Q" else files[-1]
    return [m for m in fits if chess.square_file(m.from_square) == wanted] if len(files) > 1 else fits


class _Walk:
    """Where the text is: every line it has gone down, the newest last."""

    def __init__(self, board: chess.Board):
        self.lines = [_Line({board.ply(): board})]
        self.played: list[Played] = []

    def numbered(self, ply: int, found: re.Match) -> Played:
        """The move with this number carries on a line that has come so far, or else branches off one."""
        there = [ln for ln in reversed(self.lines) if ply in ln.boards and not ln.aside]
        there.sort(key=lambda ln: ln.tip != ply)
        for line in there:
            if move := fitting(line.boards[ply], found):
                return self._play(line, ply, move, aside=False)
        raise Unplayable(f"{found[0].strip()} cannot be played")

    def next(self, found: re.Match) -> Played:
        line = self.lines[-1]
        move = fitting(line.boards[line.tip], found)
        if not move:
            raise Unplayable(f"{found[0].strip()} cannot be played after {self.played[-1].san}")
        return self._play(line, line.tip, move, line.aside)

    def mentioned(self, found: re.Match, side: chess.Color | None, instead: bool) -> Played:
        """A move in a sentence: the next one, another one in place of the last, or what a side threatens."""
        newest = self.lines[-1]
        main = next(ln for ln in reversed(self.lines) if not ln.aside)
        places = [(ln, p) for ln in ([newest, main] if newest.aside else [main])
                  for p in (ln.tip, ln.tip - 1) if p in ln.boards]  # fmt: skip
        if instead:
            before_the_last = [(ln, p) for ln, p in places if p != ln.tip]
            places = [(ln, p) for ln, p in before_the_last if self._fits(ln, p, found)] or places
        fits = {}
        for line, ply in places:
            if move := fitting(line.boards[ply], found):
                fits.setdefault((line.boards[ply].san(move), line.boards[ply].turn), (line, ply, move))
        if not fits:
            threat = main.boards[main.tip].copy()
            if not threat.is_check():
                threat.push(chess.Move.null())
                if move := fitting(threat, found):
                    line = _Line({threat.ply(): threat}, aside=True)
                    fits[threat.san(move), threat.turn] = (line, threat.ply(), move)
        if len(fits) > 1 and side is not None:
            fits = {name: f for name, f in fits.items() if name[1] == side}
        if len(fits) != 1:
            raise Unplayable(f"{found[0].strip()} is {' or '.join(san for san, _ in fits) or 'no move here'}")
        return self._play(*next(iter(fits.values())), aside=True)

    @staticmethod
    def _fits(line: _Line, ply: int, found: re.Match) -> bool:
        return fitting(line.boards[ply], found) is not None

    def _play(self, line: _Line, ply: int, move: chess.Move, aside: bool) -> Played:
        before = line.boards[ply]
        after = before.copy()
        after.push(move)
        if ply != line.tip or aside != line.aside or line not in self.lines:
            line = _Line({p: b for p, b in line.boards.items() if p <= ply}, aside)
            self.lines.append(line)
        elif line is not self.lines[-1]:
            self.lines.remove(line)
            self.lines.append(line)
        line.boards[ply + 1] = after
        self.played.append(Played(before, move, aside))
        return self.played[-1]


def retell(text: str, board: chess.Board, tell_from: int = 0) -> Told:
    """The text with today's moves, from the position it starts with. `tell_from` is where the wanted part begins: what
    stands before it is played too, so that the board is right, and left out."""
    walk, out, last, parts = _Walk(board), [], 0, []
    first_told = None
    after_move = 0  # where the move before ended, if nothing but a comma may stand between
    for found in MOVE.finditer(text):
        between = text[last : found.start()]
        for sign in re.findall(r"[()]", between):
            if sign == "(":
                parts.append(list(walk.lines))
            elif parts:
                walk.lines = parts.pop()
        if found["number"]:
            white = not (found["dots"] or "").startswith("..")
            played = walk.numbered(2 * (int(found["number"]) - 1) + (not white), found)
        elif (
            walk.played
            and after_move
            and _BESIDE.fullmatch(re.sub(r"\([^()]*\)", "", text[after_move : found.start()]))
        ):
            played = walk.next(found)
        else:
            sentence = re.split(r"(?<=[a-z)])[.!?:]\s", text[: found.start()])[-1]
            said = _SIDE.findall(sentence)
            played = walk.mentioned(found, said[-1] == "White" if said else None, bool(_INSTEAD.search(sentence)))
        if found.start() >= tell_from:
            if first_told is None:
                first_told, last = len(walk.played) - 1, max(last, tell_from)
                between = text[last : found.start()]
            number = ""
            if found["number"]:
                number = f"{played.before.fullmove_number}{'.' if played.before.turn else '...'}"
            if after_move and last == after_move and re.fullmatch(r"\s*[,;]?\s*", between):
                between = " "  # one line, written as today
            out += [between, number, played.san, (found["mark"] or "").strip()]
        last = after_move = found.end()
    out.append(text[max(last, tell_from) :])
    return Told("".join(out), walk.played[first_told:] if first_told is not None else [])


def words(told: Told) -> Told:
    """The squares and pieces that are named outside a move: 'the Pawn at K 5', 'the Q B P'. Whose K 5 it is, the last
    side that the sentence names says; without one it is Unplayable."""

    def square(found: re.Match) -> str:
        sentence = re.split(r"(?<=[a-z)])[.!?]\s", told.text[: found.start()])[-1]
        said = _SIDE.findall(sentence)
        if not said:
            raise Unplayable(f"whose square is {found[0]}?")
        squares = _square(found[0], said[-1] == "White")
        if len(squares) > 1:
            raise Unplayable(f"which square is {found[0]}?")
        name = chess.square_name(squares.pop())
        told.squares.append(f"{found[0]} = {name}")
        return name

    text = re.sub(rf"(?<![\w-])(?:{_SQUARE})(?!\w)", square, told.text)
    told.text = text = names(text)
    if left := LEFT.search(text):
        raise Unplayable(f"{left[0]} was not understood: {text[max(0, left.start() - 30) : left.end() + 20]!r}")
    return told


def names(text: str) -> str:
    """The letters of the old books as words: 'the Q B P' is the c-pawn."""

    def pawn(found: re.Match) -> str:
        files = _FILES[re.sub(r"\s", "", found[1])]
        return f"{files}-pawn{found[2]}" if len(files) == 1 else f"{_NAMES[found[1]]}'s pawn{found[2]}"

    text = re.sub(rf"\b({_FILE})\s?P('?s?)\b", pawn, text)
    text = re.sub(r"\b([QK])\s?(Kt|R|B)\b", lambda m: f"{_NAMES[m[1]]}'s {_NAMES[m[2]]}", text)
    text = re.sub(r"\bKt('?s?)\b", r"knight\1", text)
    one = r"\b([Aa]|[Tt]he|[Hh]is|[Oo]ne|two|both|each|with|other|for|either|only) (Q|R|B|P|K)('?s?)(?![\w-])"
    return re.sub(one, lambda m: f"{m[1]} {_NAMES[m[2]]}{m[3]}", text)

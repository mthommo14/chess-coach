"""Every claim that the words under a move make, held against python-chess over the repository's own lines.

The sentences of `captions.py` and `coach/ideas.py` are read back here, and each thing they say (takes, gives check,
attacks, protects, pins, has won) is looked for on the board. A sentence that no rule here can read fails too, so a
new way of saying something brings its own check.
"""

import csv
import io
import itertools
import json
import re
from collections import Counter
from pathlib import Path

import chess
import zstandard

from chess_coach import captions, exchange, knowledge
from chess_coach.coach import ideas
from evals import world

NAMES = "pawn|knight|bishop|rook|queen|king"
KINDS = {chess.piece_name(k): k for k in chess.PIECE_TYPES}
AMOUNT = rf"(?:a|two|three|four) (?:{NAMES})s?"
AMOUNTS = rf"{AMOUNT}(?: and {AMOUNT})*"
OWNER = r"(?:your|their|the|Black's|White's)"
SIDE = r"(?:You|They|White|Black)"
MOVER = rf"(?:Your|The|One) (?P<mover>{NAMES})"
SQUARE = "[a-h][1-8]"
AI_GAMES = Path(__file__).resolve().parents[2] / "ai-games"
# All the lines of the notes take a while on a busy computer. These, spread over each kind, take some seconds.
PUZZLES = 300  # of the made-up player's library
EVERY = 3  # of the notes' lines, which are lessons, openings and whole games


class _Move:
    """A move of a line with the position before and after it, and what the sentences about it can be held against."""

    def __init__(self, boards: list[chess.Board], moves: list[chess.Move], at: int, you: chess.Color | None):
        self.before, self.after, self.move, self.start, self.you = boards[at], boards[at + 1], moves[at], boards[0], you
        self.me, self.to = self.before.turn, self.move.to_square
        self.taken = None
        if self.before.is_capture(self.move):
            self.taken = chess.PAWN if self.before.is_en_passant(self.move) else self.before.piece_type_at(self.to)
        first = at
        while first and moves[first - 1].to_square == self.to and boards[first - 1].is_capture(moves[first - 1]):
            first -= 1
        self.trade = boards[first]  # the position before the first of the captures on this square
        self.made = bool(self.after.promoted)  # a piece stands there that was a pawn when the line began

    def piece(self, square: str | chess.Square, color: chess.Color, name: str, board=None) -> bool:
        board = board or self.after
        square = chess.parse_square(square) if isinstance(square, str) else square
        return board.piece_at(square) == chess.Piece(KINDS[name], color)

    def moved(self, name: str) -> bool:
        """The piece that the sentence names is the one that stands on the square the move goes to."""
        return self.after.piece_type_at(self.to) == KINDS[name]


def _counts(words: str) -> Counter:
    """'two rooks and a pawn' -> {ROOK: 2, PAWN: 1}. 'your bishop' is one bishop."""
    out = Counter()
    for part in words.split(" and "):
        count, name = part.split()
        out[KINDS[name.removesuffix("s")]] += {"two": 2, "three": 3, "four": 4}.get(count, 1)
    return out


def _gone(start: chess.Board, end: chess.Board, me: chess.Color, kinds=chess.PIECE_TYPES) -> tuple[Counter, Counter]:
    """What `me` has more of and less of than the other side since `start`, piece by piece."""
    net = {
        k: (len(start.pieces(k, not me)) - len(end.pieces(k, not me)))
        - (len(start.pieces(k, me)) - len(end.pieces(k, me)))
        for k in kinds
    }
    return Counter({k: n for k, n in net.items() if n > 0}), Counter({k: -n for k, n in net.items() if n < 0})


def _mates(board: chess.Board) -> bool:
    for move in list(board.legal_moves):
        board.push(move)
        mate = board.is_checkmate()
        board.pop()
        if mate:
            return True
    return False


def _passed(board: chess.Board) -> chess.Board:
    other = board.copy(stack=False)
    other.turn, other.ep_square = not board.turn, None
    return other


def _takes(m: _Move, found: re.Match) -> bool:
    """`Your pawn takes their new queen on e8`"""
    return (
        m.taken == KINDS[found["taken"]]
        and m.before.piece_type_at(m.move.from_square) == KINDS[found["mover"]]
        and (not found["to"] or chess.parse_square(found["to"]) == m.to)
        and (not found["becomes"] or m.move.promotion == KINDS[found["becomes"]])
    )


def _gets(m: _Move, found: re.Match) -> bool:
    """`You get a knight and a pawn for your bishop`: so it is, counted from where the trade on the square began."""
    got, paid = _gone(m.trade, m.after, m.me)
    said = _counts(found["won"]), _counts(re.sub(rf"^{OWNER} ", "a ", found["paid"]))
    return m.taken is not None and said == (got, paid)


def _has_won(m: _Move, found: re.Match) -> bool:
    """`They have won a queen for a knight`: counted from where the line is counted from, and nothing is about to
    happen that would make the count worth nothing. A piece that was a pawn can stand in for one that was lost."""
    side = found["side"]
    winner = m.you if side == "You" else not m.you if side == "They" else side == "White"
    won, paid = _gone(m.start, m.after, winner, (chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT))
    return (
        exchange.balance(m.after, winner) - exchange.balance(m.start, winner) >= 2
        and not m.made
        and (_counts(found["won"]), _counts(found["paid"]) if found["paid"] else Counter()) == (won, paid)
        and not m.after.is_check()
        and exchange.offered(m.after) == 0
        and not _mates(m.after.copy(stack=False))
        and not _mates(_passed(m.after))
    )


def _check(m: _Move, found: re.Match) -> bool:
    """`Your knight gives check` or `You castle, and your rook gives check`: the one named does, and it is the moved
    piece only when the sentence is about one piece."""
    checker = KINDS[found["checker"]]
    at = [s for s in m.after.checkers() if m.after.piece_type_at(s) == checker]
    if not found["moved"]:
        return m.to in at and m.moved(found["checker"])
    return bool(at) and m.to not in m.after.checkers()


def _attacks_two(m: _Move, found: re.Match) -> bool:
    """A fork: `attacks their king and queen`, `attacks your two rooks`."""
    two = found["two"]
    named = Counter({KINDS[two]: 2} if two else [KINDS[found["one"]], KINDS[found["other"]]])
    there = Counter(m.after.piece_type_at(s) for s in m.after.attacks(m.to) if m.after.color_at(s) == (not m.me))
    return not named - there


def _fork(m: _Move, found: re.Match) -> bool:
    """The moved piece is named as it was only while it still is that: a pawn that has become a knight attacks
    nothing as a pawn."""
    becomes = found["becomes"] or found["become"]
    if becomes:
        mover = m.move.promotion == KINDS[becomes] and m.before.piece_type_at(m.move.from_square) == chess.PAWN
    else:
        mover = m.moved(found["mover"])
    taken = found["taken"]
    return mover and (m.taken == (KINDS[taken] if taken else None)) and _attacks_two(m, found)


def _attacks_on(m: _Move, found: re.Match) -> bool:
    named = re.findall(rf"({NAMES}) on ({SQUARE})", found["named"])
    return m.moved(found["mover"]) and all(
        m.piece(at, not m.me, name) and chess.parse_square(at) in m.after.attacks(m.to) for name, at in named
    )


def _protects(m: _Move, found: re.Match) -> bool:
    at = chess.parse_square(found["at"])
    return (
        m.piece(at, m.me, found["piece"])
        and exchange.gain(_passed(m.before), at) > 0
        and exchange.gain(m.after.copy(stack=False), at) == 0
    )


def _out_of_danger(m: _Move, found: re.Match) -> bool:
    return (
        m.moved(found["piece"])
        and exchange.gain(_passed(m.before), m.move.from_square) > 0
        and exchange.gain(m.after.copy(stack=False), m.to) == 0
    )


def _pins(m: _Move, found: re.Match) -> bool:
    at = chess.parse_square(found["at"])
    without = m.after.copy(stack=False)
    without.remove_piece_at(at)
    behind = without.attacks(m.to) - m.after.attacks(m.to)
    return (
        m.piece(at, not m.me, found["pinned"])
        and at in m.after.attacks(m.to)
        and any(without.piece_at(s) == chess.Piece(KINDS[found["behind"]], not m.me) for s in behind)
    )


def _looks(m: _Move, found: re.Match) -> bool:
    aimed = m.after.attacks(m.to)
    return all(chess.parse_square(s) in aimed for s in re.findall(SQUARE, found["at"]))


def _pawn_at(m: _Move, found: re.Match) -> bool:
    at = chess.parse_square(found["at"])
    return m.piece(found["to"], m.me, "pawn") and at in m.after.attacks(m.to) and m.piece(at, not m.me, "pawn")


def _sacrifice(m: _Move, found: re.Match) -> bool:
    """`You give your knight for their pawn on f7.`: the moved piece can be taken, and it cost more than it took."""
    worth = exchange.VALUES
    got = worth[m.taken] if m.taken else 0
    return (
        m.moved(found["piece"])
        and chess.parse_square(found["to"]) == m.to
        and exchange.gain(m.after.copy(stack=False), m.to) > got
        and (m.taken == KINDS[found["taken"]] if found.groupdict().get("taken") else not m.taken)
    )


def _open_file(m: _Move, found: re.Match) -> bool:
    file = chess.FILE_NAMES.index(found["file"])
    return (
        m.moved("rook")
        and chess.square_file(m.to) == file
        and not m.after.pieces_mask(chess.PAWN, m.me) & (chess.BB_FILES[file])
    )


def _pawn_is_back(m: _Move, found: re.Match) -> bool:
    return m.taken is not None and exchange.balance(m.before, m.me) == -1 and exchange.balance(m.after, m.me) >= 0


WITH_CHECK = r"(?P<check>, with check)?"
CLAIMS = [
    (r"Checkmate\. You win\.|That is checkmate\.", lambda m, f: m.after.is_checkmate()),
    (rf"{MOVER} gives check\.()", lambda m, f: m.to in m.after.checkers() and m.moved(f["mover"])),
    (
        rf"(?P<moved>(?:You|They|White|Black) castles?|(?:Your|The) (?:{NAMES}) moves), and (?:your|the) "
        rf"(?P<checker>{NAMES}) gives check\.",
        _check,
    ),
    (
        rf"{MOVER} takes {OWNER} (?:new )?(?P<taken>{NAMES}) and becomes a (?P<becomes>{NAMES})(?P<to>){WITH_CHECK}\.",
        _takes,
    ),
    (
        rf"{MOVER} takes {OWNER} (?:new )?(?P<taken>{NAMES}) on (?P<to>{SQUARE})(?P<becomes>){WITH_CHECK}\.",
        _takes,
    ),
    (rf"{SIDE} takes? back on (?P<to>{SQUARE}){WITH_CHECK}\.",
     lambda m, f: m.taken is not None and m.trade is not m.before and chess.parse_square(f["to"]) == m.to),
    (rf"{SIDE} gets? (?P<won>{AMOUNTS}) for (?P<paid>{OWNER} (?:{NAMES})|{AMOUNTS}){WITH_CHECK}\.", _gets),
    (rf"(?P<side>{SIDE}) (?:have|has) won (?P<won>{AMOUNTS})(?: for (?P<paid>{AMOUNTS}))?\.", _has_won),
    (
        rf"(?:{MOVER}) (?:takes {OWNER} (?:new )?(?P<taken>{NAMES})(?:, becomes a (?P<becomes>{NAMES}))? and |"
        rf"becomes a (?P<become>{NAMES}) and )?attacks {OWNER} "
        rf"(?:two (?P<two>{NAMES})s|(?P<one>{NAMES}) and (?P<other>{NAMES}))\.",
        _fork,
    ),
    (rf"{MOVER} becomes a (?P<becomes>{NAMES})(?P<check>, with check)?\.",
     lambda m, f: m.move.promotion == KINDS[f["becomes"]] and not m.taken
     and bool(f["check"]) == m.after.is_check()),
    (rf"{SIDE} (?:have|has) to answer the check first\.", lambda m, f: m.before.is_check()),
    (rf"{SIDE} threatens? mate\.", lambda m, f: _mates(_passed(m.after))),
    (rf"{MOVER} attacks {OWNER} (?P<named>(?:{NAMES}) on {SQUARE}(?: and (?:{NAMES}) on {SQUARE})?)\.",
     _attacks_on),
    (rf"{SIDE} moves? (?:your|the) (?P<piece>{NAMES}) out of danger\.", _out_of_danger),
    (rf"{SIDE} protects? (?:your|the) (?P<piece>{NAMES}) on (?P<at>{SQUARE})\.", _protects),
    (r"(?:You|They) castle\.|(?:White|Black) castles\.", lambda m, f: m.before.is_castling(m.move)),
    (rf"{SIDE} plays? (?:your|the) (?P<piece>{NAMES}) to (?P<to>{SQUARE})\.",
     lambda m, f: m.moved(f["piece"]) and chess.parse_square(f["to"]) == m.to and not m.taken),
    # What only a lesson says, about what a move is for.
    (r"(?:You have your|They have their) pawn back\.", _pawn_is_back),
    (rf"(?:You|They) offer (?:your|their) (?P<piece>{NAMES}) on (?P<to>{SQUARE}){WITH_CHECK}\.", _sacrifice),
    (rf"(?:You|They) give (?:your|their) (?P<piece>{NAMES}) for (?:your|their) (?P<taken>{NAMES}) on "
     rf"(?P<to>{SQUARE})\.(?: If (?:your|their) king takes, it can never castle\.)?", _sacrifice),
    (r"(?:You|They) castle: (?:your|their) king is safer, and (?:your|their) rook comes to the middle\.",
     lambda m, f: m.before.is_castling(m.move)),
    (rf"(?:Your|Their) (?P<mover>{NAMES}) (?:comes out|goes to {SQUARE}) and pins (?:your|their) "
     rf"(?P<pinned>{NAMES}) on (?P<at>{SQUARE}): behind it stands the (?P<behind>king|queen)\.", _pins),
    (rf"(?:Your|Their) (?P<mover>{NAMES}) (?:comes out|goes to {SQUARE}) and looks at (?P<at>{SQUARE}), beside "
     r"(?:your|their) king\.", _looks),
    (rf"(?:Your|Their) (?P<mover>{NAMES}) (?:comes out|goes to {SQUARE}) and looks at "
     rf"(?P<at>{SQUARE}(?: and {SQUARE})?)\.", _looks),
    (r"(?:Your|Their) (?P<mover>knight|bishop) comes out, and (?:your|their) king has room to castle\.",
     lambda m, f: m.moved(f["mover"]) and any(_passed(m.after).generate_castling_moves())),
    (r"(?:Your|Their) rook goes to the (?P<file>[a-h]) file, where none of (?:your|their) pawns is in its way\.",
     _open_file),
    (rf"(?:Your|Their) pawn on (?P<to>{SQUARE}) challenges (?:your|their) pawn on (?P<at>{SQUARE})\.", _pawn_at),
    (rf"(?:Your|Their) pawn goes to {SQUARE}(?:,| and) takes space in the middle"
     r"(?: and lets the (?:bishop|queen)(?: and (?:bishop|queen))* out)?\.", lambda m, f: m.moved("pawn")),
    (rf"(?:Your|Their) pawn on (?P<to>{SQUARE}) keeps an eye on (?P<at>{SQUARE})\.",
     lambda m, f: m.moved("pawn") and _looks(m, f)),
]  # fmt: skip
CLAIMS = [(re.compile(pattern), holds) for pattern, holds in CLAIMS]


def false_claims(fen: str, ucis: list[str], you: chess.Color | None) -> list[str]:
    """The sentences about this line, as a review and as a lesson tell it, that the board does not bear out."""
    boards, moves = [chess.Board(fen)], [chess.Move.from_uci(uci) for uci in ucis]
    for move in moves:
        boards.append(boards[-1].copy(stack=False))
        boards[-1].push(move)
    said = [[c["says"] for c in captions.captions(fen, ucis, you)]]
    if you is not None:
        said.append([idea.says for idea in ideas.line(fen, ucis, you)])
    out = []
    for i in range(len(moves)):
        m = _Move(boards, moves, i, you)
        for says in {one[i] for one in said}:
            # A trade that ends in a check is said with it, and the board has to have one.
            found = [(f, holds) for pattern, holds in CLAIMS if (f := pattern.fullmatch(says))]
            checked = ", with check" not in says or m.after.is_check()
            if not found or not (checked and found[0][1](m, found[0][0])):
                line = chess.Board(fen).variation_san(moves[: i + 1])
                out.append(f"{'unread' if not found else 'false'}: {says!r} after {line} from {fen} (you={you})")
    return out


def _notes():
    for note in knowledge.notes().values():
        for board in note.boards:
            if board.moves:
                b = chess.Board(board.start)
                yield board.start, [b.push_san(san).uci() for san in board.moves]


def _puzzles():
    text = zstandard.ZstdDecompressor().stream_reader(world.LIBRARY.read_bytes())
    rows = list(csv.DictReader(io.TextIOWrapper(text, encoding="utf-8")))
    for row in rows[:: len(rows) // PUZZLES]:
        yield row["FEN"], row["Moves"].split()


def _ai_games():
    for path in sorted(AI_GAMES.glob("*.json")):
        yield chess.STARTING_FEN, [m["uci"] for m in json.loads(path.read_text(encoding="utf-8"))["moves"]]


def test_what_is_said_of_the_repositorys_own_lines_is_so():
    wrong = []
    for lines in (itertools.islice(_notes(), 0, None, EVERY), _puzzles(), _ai_games()):
        for i, (fen, ucis) in enumerate(lines):
            wrong += false_claims(fen, ucis, (chess.WHITE, chess.BLACK, None)[i % 3])
    assert not wrong, f"{len(wrong)} of them:\n" + "\n".join(wrong[:20])


def test_a_sum_that_counts_a_new_queen_as_one_that_was_won_does_not_hold(monkeypatch):
    """The queens come off and a pawn becomes another, so that only one queen seems to have gone."""
    fen, ucis = "3qk3/1P4pp/8/8/8/8/5PPP/3Q2K1 w - - 0 1", ["d1d8", "e8d8", "b7b8q", "d8e7", "h2h3"]
    assert false_claims(fen, ucis, chess.WHITE) == []
    said = [*captions.captions(fen, ucis, chess.WHITE)[:-1], {"says": "You have won a queen.", "attacks": []}]
    monkeypatch.setattr(captions, "captions", lambda *_: said)
    assert false_claims(fen, ucis, chess.WHITE)[0].startswith("false: 'You have won a queen.'")

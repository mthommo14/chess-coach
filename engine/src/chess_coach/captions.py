"""One short sentence for each move of a line, said to the player: "The knight takes your queen on d4."

The app shows them one at a time under the board while it plays the line, so every move has one. Fixed rules over the
position alone: nothing is searched, and nothing is claimed that cannot be seen on the board.
"""

from collections import Counter
from collections.abc import Iterable

import chess

from chess_coach import commentary, exchange

WORTH_COUNTING = 2  # a line that ends this many pawns apart is summed up on its last quiet move


class _Step:
    """A move, the position it is played in, and the words for both sides. Without a `you` they are White and Black.

    `made` are the squares of the pieces that a pawn has become earlier in the line."""

    def __init__(self, board: chess.Board, move: chess.Move, you: chess.Color | None, made: set[chess.Square]):
        self.board, self.move = board, move
        self.new = move.to_square in made  # what it takes was a pawn a few moves ago
        self.after = board.copy(stack=False)
        self.after.push(move)
        self.mine = board.turn == you
        self.who = "You" if self.mine else "They"
        self.their = "their" if self.mine else "your"  # whose the pieces are that the move is aimed at
        self.own = "your" if self.mine else "the"
        self.one = you is None  # its verbs end in an s
        if self.one:
            self.who, self.their = ("White", "Black's") if board.turn else ("Black", "White's")
        self.piece = commentary.PIECES[board.piece_type_at(move.from_square) or chess.PAWN]
        self.to = chess.square_name(move.to_square)
        self.taken = None
        if board.is_capture(move):
            kind = chess.PAWN if board.is_en_passant(move) else board.piece_type_at(move.to_square)
            self.taken = kind or chess.PAWN

    @property
    def prey(self) -> str:
        """What it takes, and that this is not a piece of the board as it was when a pawn has become it."""
        return f"{'new ' if self.new else ''}{commentary.PIECES[self.taken or chess.PAWN]}"

    @property
    def mover(self) -> str:
        return f"{'Your' if self.mine else 'The'} {self.piece}"

    def do(self, verb: str) -> str:
        """The side that moves, with what it does: `They take`, `White takes`."""
        return f"{self.who} {'has' if verb == 'have' and self.one else verb + 's' * self.one}"


def _fork(s: _Step) -> tuple[str, list[str]] | None:
    """The two dearest pieces a move attacks at once: a third would only be more to read."""
    kinds = exchange.forks(s.board, s.move)[:2]
    if not kinds:
        return None
    aimed = [q for q in s.after.attacks(s.move.to_square) if s.after.color_at(q) == s.after.turn]
    first = next(q for q in aimed if s.after.piece_type_at(q) == kinds[0])
    squares = [first, next(q for q in aimed if q != first and s.after.piece_type_at(q) == kinds[1])]
    one, two = (commentary.PIECES[k] for k in kinds)
    both = f"{one} and {two}" if one != two else f"two {one}s"
    takes = f"takes {s.their} {s.prey}" if s.taken else ""
    if s.move.promotion:  # it is the new piece that attacks: a pawn on the last rank is none
        becomes = f"becomes a {commentary.PIECES[s.move.promotion]}"
        said = f"{s.mover} {f'{takes}, ' if takes else ''}{becomes} and attacks {s.their} {both}."
    elif takes:
        said = f"{s.mover} {takes} and attacks {s.their} {both}."
    else:
        said = f"{'Your' if s.mine else 'The' if s.one else 'One'} {s.piece} attacks {s.their} {both}."
    return said, [chess.square_name(square) for square in squares]


def _takes(s: _Step, trade: list[_Step]) -> str:
    """`trade` are the captures on the same square that led up to this one, one after the other. What the side has got
    and paid is counted over all of them: the last two alone can make a good trade look like a bad one. Once a new
    queen has gone in it, nothing is counted: "a bishop for your pawn" would be true and would not be understood."""
    taken = commentary.PIECES[s.taken or chess.PAWN]
    check = ", with check" if s.after.is_check() else ""
    if s.move.promotion:
        return f"{s.mover} takes {s.their} {s.prey} and becomes a {commentary.PIECES[s.move.promotion]}{check}."
    if s.new:  # a pawn is all that it has cost, so this is no trade of a rook for a queen
        return f"{s.mover} takes {s.their} {s.prey} on {s.to}{check}."
    if trade and not any(t.new for t in trade):
        got = Counter(t.taken for t in [s, *trade] if t.board.turn == s.board.turn)
        paid = Counter(t.taken for t in trade if t.board.turn != s.board.turn)
        if _worth(got) == _worth(paid):
            return f"{s.do('take')} back on {s.to}{check}."
        got, paid = got - paid, paid - got  # a queen for a queen is no news
        if paid:
            kinds = sorted(paid.elements(), reverse=True)
            one = f"{'your' if s.mine else 'their'} {commentary.PIECES[kinds[0]]}"
            price = one if len(kinds) == 1 else _list(kinds)
            return f"{s.do('get')} {_list(sorted(got.elements(), reverse=True))} for {price}{check}."
    return f"{s.mover} takes {s.their} {taken} on {s.to}{check}."


def _check(s: _Step) -> str:
    """Who gives it. That is the moved piece, unless a rook does as the king castles or a piece is uncovered."""
    checkers = s.after.checkers()
    if s.move.to_square in checkers:
        return f"{s.mover} gives check."
    checker = commentary.PIECES[s.after.piece_type_at(checkers.pop()) or chess.PAWN]
    moved = s.do("castle") if s.board.is_castling(s.move) else f"{s.mover} moves"
    return f"{moved}, and {s.own} {checker} gives check."


def _worth(pieces: Counter) -> int:
    return sum(exchange.VALUES[kind] * n for kind, n in pieces.items())


def _quiet(s: _Step) -> tuple[str, list[str]] | None:
    """A threat, or a piece brought to safety, when the move does either."""
    does = commentary.what_it_does(s.board, s.move)
    if does is None:
        return None
    if does == "threatens mate":
        return f"{s.do('threaten')} mate.", []
    if does.startswith("attacks"):
        squares = exchange.threats(s.board, s.move)[:2]
        named = " and ".join(
            f"{commentary.PIECES[s.after.piece_type_at(q) or chess.PAWN]} on {chess.square_name(q)}" for q in squares
        )
        return f"{s.mover} attacks {s.their} {named}.", [chess.square_name(q) for q in squares]
    if does.startswith("moves"):
        return f"{s.do('move')} {s.own} {s.piece} out of danger.", []
    return f"{s.do('protect')} {does.removeprefix('protects ').replace('the ', f'{s.own} ', 1)}.", []


def _sum(start: chess.Board, s: _Step) -> str | None:
    """What the line has cost by its end: "They have a queen for a knight." """
    you = s.board.turn if s.mine else not s.board.turn
    net = exchange.balance(s.after, you) - exchange.balance(start, you)
    if (
        abs(net) < WORTH_COUNTING
        or s.after.is_check()
        or exchange.offered(s.after) > 0
        or exchange.mate_at_hand(s.after)
    ):
        return None
    winner = you if net > 0 else not you
    won, paid = _traded(start, s.after, winner)
    if not won or len(won) > 2 or len(paid) > 2:
        return None
    price = f" for {_list(paid)}" if paid else ""
    if s.one:
        return f"{'White' if winner else 'Black'} has won {_list(won)}{price}."
    return f"{'You' if net > 0 else 'They'} have won {_list(won)}{price}."


def _traded(start: chess.Board, end: chess.Board, color: chess.Color) -> tuple[list, list]:
    """The pieces `color` has won and has paid, dearest first, without the even trades, which are no news. Pawns are
    left out: the board shows them, and pieces decide. Nothing when there is a piece that a pawn has become, which
    this count would leave out."""
    won, paid = [], []
    for kind in (chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT):
        theirs, ours = (len(start.pieces(kind, c)) - len(end.pieces(kind, c)) for c in (not color, color))
        if theirs < 0 or ours < 0:
            return [], []
        net = theirs - ours
        won += [kind] * net
        paid += [kind] * -net
    return won, paid


def _list(kinds: list[chess.PieceType]) -> str:
    """'a rook and a pawn', 'two knights'."""
    return " and ".join(
        f"a {commentary.PIECES[k]}" if n == 1 else f"{exchange.COUNT.get(n, n)} {commentary.PIECES[k]}s"
        for k, n in Counter(kinds).items()
    )


def _caption(start: chess.Board, s: _Step, trade: list[_Step], last: bool) -> tuple[str, list[str]]:
    if s.after.is_checkmate():
        return ("Checkmate. You win." if s.mine else "That is checkmate."), []
    if fork := _fork(s):
        return fork
    if s.taken:
        return _takes(s, trade), []
    if s.move.promotion:
        check = ", with check" if s.after.is_check() else ""
        return f"{s.mover} becomes a {commentary.PIECES[s.move.promotion]}{check}.", []
    if s.after.is_check():
        return _check(s), []
    if s.board.is_check():
        return f"{s.do('have')} to answer the check first.", []
    if last and (total := _sum(start, s)):
        return total, []
    if quiet := _quiet(s):
        return quiet
    if s.board.is_castling(s.move):
        return f"{s.do('castle')}.", []
    return f"{s.do('play')} {s.own} {s.piece} to {s.to}.", []


def led_up(fen: str, first: str, earlier: Iterable[tuple[str, str]]) -> tuple[str, list[str]]:
    """Where to begin telling a line whose first move is `first`, played in `fen`, and the moves that come before it
    from there: the captures on its square that led up to it. Told without them, a recapture counts as a piece that
    was won, and the end of a trade as all of it.

    `earlier` are the moves before, the latest first, each as the position it was played in and the move."""
    square, led = chess.Move.from_uci(first).to_square, []
    for before, uci in earlier:
        move = chess.Move.from_uci(uci)
        if move.to_square != square or not chess.Board(before).is_capture(move):
            break
        fen, led = before, [uci, *led]
    return fen, led


def captions(fen: str, ucis: list[str], you: chess.Color | None) -> list[dict]:
    """A sentence for each move of a line, and the squares the moved piece now attacks when that is its point. Without a
    `you` it is a game of others, told of White and Black.

    What the line has cost is counted from `fen`. So a line that follows a move is given with that move, and its
    sentence is left out."""
    board, out = chess.Board(fen), []
    counted = chess.Board(fen)
    made: set[chess.Square] = set()
    trade: list[_Step] = []
    for i, uci in enumerate(ucis):
        step = _Step(board.copy(stack=False), chess.Move.from_uci(uci), you, made)
        if trade and trade[-1].move.to_square != step.move.to_square:
            trade = []
        says, attacks = _caption(counted, step, trade, i == len(ucis) - 1)
        out.append({"says": says, "attacks": attacks})
        board.push(step.move)
        trade = [*trade, step] if step.taken else []
        becomes = step.move.promotion or step.move.from_square in made
        made -= {step.move.from_square, step.move.to_square}
        if becomes:
            made.add(step.move.to_square)
    return out

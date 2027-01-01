"""The label of every move of a game, close to the one Chess.com gives, and the reason for it in words.

The labels of `analyse.classify` go by one number, the win chance that a move lost. These also ask what the other side
had just done, how the move compares with the next best one and what material it lost, and they know two labels more:
Miss and Great. Fixed rules decide all of it, so the same game always gets the same labels.

1. Stockfish's score is turned into a guess of Chess.com's, and that into a win chance. What a move loses is the win
   chance before it less the one after it.
2. Chess.com's own loss is that one with an error. From about 6, 9 and 18 points on a move is an Inaccuracy, a Mistake,
   a Blunder. A Blunder needs more when little material is lost.
3. In a lost position the loss says little, and a bad move there is mostly called a Mistake.
4. A Mistake or Blunder is a Miss when it only gives back what the other side had just given, or lets a won game go, and
   loses nothing of the player's own.
5. A good move is Great when it is Stockfish's first choice, not an obvious one, leaves the player in the game, and is
   the only good move or the answer to an error.
6. Of the other good moves, Best is the one that the app shows as the best (`Position.best`), so that Best never stands
   beside a better move. A checkmate is Best too, unless it is Great, and so is the only legal move.

Two searches of every position are needed, each with every depth from 1 to 18 (`depths`): one line by the small
Stockfish and two lines by the full-size one. A game that lacks some of it is refused (`RefusedError`).

The numbers in rules_two.json were chosen once and are fixed. The labels aim to feel like the ones players know from
Chess.com, which does not publish its rules, so nothing may say that a move would be called the same there.

**The win chance here is not the app's.** It is steeper than `stockfish.win_pct`, it mixes the two searches, and in one
move of nine it is more than 5 points away from what the app shows. Nothing outside this module may show its numbers.
The reasons have them too, so they are for the table and the log, and not for the player.
"""

import json
import math
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from functools import lru_cache
from itertools import pairwise
from pathlib import Path
from statistics import NormalDist

import chess

from chess_coach.exchange import VALUES, balance
from chess_coach.stockfish import Depths, Line

RULES = 1  # raise it when a rule or a number changes, and every game gets its labels again
DEPTH = 18  # how deep both searches go

FINE = ("Best", "Excellent", "Good")
MARKS = ("Fine", "Inaccuracy", "Mistake", "Blunder", "Miss", "Great")  # what the rules decide between
LABELS = ("Great", *FINE, "Inaccuracy", "Mistake", "Miss", "Blunder")

# ---------- what is not in rules_two.json ----------

CURVE = 0.85 * 0.368208  # Chess.com's win curve for a score in pawns: .85 as steep as Lichess's
REACH = 3.0  # pawns over which "close to level" fades
PIECE = 3  # points of material at which the border of a Blunder stands where the number says
MOST = 4.0  # points of material that are counted at most; being mated counts as this much
LOST_BLUR = 4.0  # blur of "lost", in points of win chance
OWN_BLUR = 0.7  # blur of "own material lost", in points of material
BLUR = 5.0  # blur of the win chances that Miss and Great ask for
WON = 70.0  # win chance of a won game
LOOSE = 2  # points a move wins at once to be an obvious one
CAP = 12.0  # pawns at which a score is cut off; a mate counts as this much
DEEP = range(14, DEPTH + 1)  # the depths whose scores are averaged
WIDE = range(10, DEPTH + 1)  # the depths over which "is it the first choice" is counted
GLANCE = range(1, 9)  # the same for a first look
NORMAL = NormalDist()

Numbers = dict[str, float]


@lru_cache(maxsize=1)
def numbers() -> Numbers:
    """Those of rules_two.json. The file says what each means."""
    found = json.loads(Path(__file__).with_name("rules_two.json").read_text(encoding="utf-8"))
    return {name: number["value"] for name, number in found.items()}


# ---------- what goes in and what comes out ----------


@dataclass(frozen=True)
class Position:
    """A position of the game, what was played there, and what Stockfish said about it."""

    fen: str
    move: str | None = None  # None in the last position
    best: str | None = None  # the move that the app shows as the best one; without it that of `one`
    one: Depths = field(default_factory=dict)  # one line by the small Stockfish, at every depth
    two: Depths = field(default_factory=dict)  # two lines by the full-size one


@dataclass(frozen=True)
class Labelled:
    """A move with its label."""

    ply: int  # 1 is the first move of the game, whoever began
    label: str  # one of LABELS
    reason: str  # why, as half a sentence: "lost 14 points of win chance and a knight"
    sure: float  # the chance, 0 to 1, that Chess.com says the same. Best, Excellent and Good count as one


class RefusedError(ValueError):
    """The rules cannot judge the game with what is there. The words say what is missing."""


def is_over(board: chess.Board) -> bool:
    """Whether nothing can change any more, so that Stockfish has nothing to say."""
    return board.is_checkmate() or board.is_stalemate() or board.is_insufficient_material()


def judge(game: Sequence[Position]) -> list[Labelled]:
    """The label of every move of a game. `game` has every position, from the first to the one after the last move."""
    seen = read(game)
    out, last = [], None
    for f, (here, there) in zip(facts(seen), pairwise(seen), strict=True):
        q = view(f, last)
        p, why = chances(f, q)
        label = max(MARKS, key=p.get)
        if label == "Fine":
            label = "Best" if f.best else "Excellent" if q.loss <= numbers()["good"] else "Good"
        if f.mates and label != "Great":  # nothing is better than checkmate, whatever the numbers say
            label = "Best"
        sure = p["Fine" if label in FINE else label]
        if f.legal == 1 and not f.mates:
            label, sure = "Best", 1.0
        out.append(Labelled(f.ply, label, _reason(label, f, q, why, here, there), sure))
        last = q
    return out


# ---------- reading the game ----------


@dataclass(frozen=True)
class Seen:
    """One position of the game, checked."""

    board: chess.Board
    move: chess.Move | None  # None in the last position
    best: str | None
    searches: tuple[Depths, ...]  # the one with one line and the one with two, or none when the game is over here
    ending: str = ""  # how the game is over here: a key of ENDINGS or "checkmate"
    repeats: bool = False  # the side to move can bring about a draw by repetition with its next move


ENDINGS = {
    "stalemate": "it is stalemate, a draw",
    "dead": "nobody can give mate any more, a draw",
    "repetition": "the position is there for the third time, a draw",
    "fifty": "fifty moves without a capture or a pawn move, a draw",
}


def read(game: Sequence[Position]) -> list[Seen]:
    """The positions of a game, or a `RefusedError` when something is missing that the rules cannot do without."""
    out: list[Seen] = []
    times: Counter[str] = Counter()
    for i, here in enumerate(game):
        at, last = f"position {i + 1} of the game", i + 1 == len(game)
        board, move = chess.Board(here.fen), None
        if not last:
            move = chess.Move.from_uci(here.move) if here.move else None
            if move is None or move not in board.legal_moves:
                raise RefusedError(f"{here.move or 'No move'} cannot be played in {at}.")
        if out and not _follows(out[-1], board):
            raise RefusedError(f"The move before {at} does not lead to it.")
        times[_same(board)] += 1
        ending = _ending(board, times[_same(board)], last)
        searches = () if ending else (_needed(here.one, last, "small", at), _needed(here.two, last, "full-size", at))
        out.append(Seen(board, move, here.best, searches, ending, not ending and _can_repeat(board, times)))
    return out


def lacks(search: Depths, last: bool) -> list[int]:
    """The depths that the rules need of a search and that it has not. `last` is whether the position is the one after
    the last move, of which less is needed."""
    return [depth for depth in (DEEP if last else (*GLANCE, *WIDE)) if not search.get(depth)]


def _needed(search: Depths, last: bool, which: str, at: str) -> Depths:
    if lacking := lacks(search, last):
        raise RefusedError(f"The search of {at} by the {which} Stockfish lacks depth {', '.join(map(str, lacking))}.")
    return search


def _follows(before: Seen, board: chess.Board) -> bool:
    after = before.board.copy(stack=False)
    after.push(before.move)
    return after.board_fen() == board.board_fen() and after.turn == board.turn


def _same(board: chess.Board) -> str:
    """A position as the rule of repetition sees it, without the counts of moves."""
    return board.epd()


def _ending(board: chess.Board, times: int, last: bool) -> str:
    """How the game is over. A repetition and the fifty moves only end it when nobody plays on."""
    if is_over(board):
        return "checkmate" if board.is_checkmate() else "stalemate" if board.is_stalemate() else "dead"
    if last and times >= 3:
        return "repetition"
    return "fifty" if last and board.is_fifty_moves() else ""


def _can_repeat(board: chess.Board, times: Counter[str]) -> bool:
    if max(times.values()) < 2:
        return False  # nearly always, and quicker
    for move in board.legal_moves:
        after = board.copy(stack=False)
        after.push(move)
        if times[_same(after)] >= 2:
            return True
    return False


# ---------- reading Stockfish ----------


def _pawns(line: Line) -> float:
    """The score of one line in pawns for the side to move, cut off at CAP."""
    if line["mate"] is not None:
        return CAP if line["mate"] > 0 else -CAP
    return max(-CAP, min(CAP, line["cp"] / 100))


def _scores(here: Seen) -> list[list[float]]:
    """For each search, the scores of a position for the side to move at the depths that are averaged. A position that
    is over has only one, and nobody who can have a draw is worse off than that."""
    if here.ending:
        return [[-CAP if here.ending == "checkmate" else 0.0]] * 2
    found = [[_pawns(search[depth][0]) for depth in DEEP] for search in here.searches]
    return [[max(0.0, score) for score in scores] for scores in found] if here.repeats else found


def _last(search: Depths) -> Line:
    """The best line at the last depth."""
    return search[max(search)][0]


def _rescued(here: Seen) -> bool:
    """Whether the side to move stands worse and can still have a draw by repeating the position."""
    return here.repeats and all(_pawns(_last(search)) < 0 for search in here.searches)


def _mated(here: Seen, side: int) -> bool:
    """Whether a search ends in a mate given by the side to move (side 1) or by the other (side -1)."""
    return any((_last(search)["mate"] or 0) * side > 0 for search in here.searches)


# ---------- material, as the numbers count it ----------

# The captures are counted as they were when the numbers were chosen. `exchange.gain` counts a pawn that takes and
# becomes a queen as well, which would give some moves another label.


def _exchange(board: chess.Board, square: chess.Square) -> int:
    """What the side to move wins at most by taking on this square, both sides free to stop."""
    there = board.piece_type_at(square)
    if there is None:
        return 0
    best = 0
    for move in board.generate_legal_captures(to_mask=chess.BB_SQUARES[square]):
        if move.promotion in (None, chess.QUEEN):
            board.push(move)
            best = max(best, VALUES[there] - _exchange(board, square))
            board.pop()
    return best


def _to_win(board: chess.Board) -> int:
    """The most the side to move wins by taking on one square."""
    theirs = chess.SquareSet(board.occupied_co[not board.turn] & ~board.kings)
    return max((_exchange(board, square) for square in theirs), default=0)


def _swing(board: chess.Board, line: Sequence[str]) -> int:
    """How the mover's material balance changes along a line, with what can be taken at its end."""
    me = board.turn
    end = board.copy(stack=False)
    for uci in line:
        move = chess.Move.from_uci(uci)
        if move not in end.legal_moves:
            break
        end.push(move)
    loose = _to_win(end)
    return balance(end, me) + (loose if end.turn == me else -loose) - balance(board, me)


def _material(board: chess.Board, lines: list[list[str]]) -> float:
    """The mean of `_swing` over the lines and over their first 3, 5 and 7 plies. A mean says how likely a loss is and
    not what is lost, so the reasons do not use it: see `lost_for_good`."""
    parts = [tuple(line[:plies]) for line in lines for plies in (3, 5, 7)]
    known = {part: _swing(board, part) for part in dict.fromkeys(parts)}
    return _mean(known[part] for part in parts)


# ---------- material, as the reasons speak of it ----------


@dataclass(frozen=True)
class Lost:
    """What a move loses for good. Nothing is 0 points."""

    points: int  # its worth in pawns
    name: str = ""  # "a knight", when that and nothing else is down in the end

    def __str__(self) -> str:
        worth = "a pawn's" if self.points == 1 else f"{self.points} pawns'"
        return self.name or f"about {worth} worth of material"


COUNTED = {2: "two", 3: "three", 4: "four"}
Pieces = tuple[int, int, int, int, int]  # pawns, knights, bishops, rooks, queens


@dataclass(frozen=True)
class Rest:
    """Where a line has come to rest: what the side to move has then, against what it had before the line."""

    low: int  # its balance in points, by the worst and by the best count
    high: int
    pieces: tuple[Pieces, ...]  # the balance of each kind of piece, wherever it was counted


def lost_for_good(here: Seen, there: Seen) -> Lost | None:
    """The material a move loses and does not win back, or None when Stockfish's lines do not tell.

    Both searches have their say. Each has a line that starts with the move and goes on with the best answer, and one
    that starts with the best move. Both are followed until nobody can win anything more by taking. The loss is how far
    the player is down at the end of the first, and no more than what the best move would have kept. The searches have
    to agree to within a pawn."""
    if there.ending:
        return None
    found: list[tuple[Rest, Rest]] = []
    for before, after in zip(here.searches, there.searches, strict=True):
        played = _rest(here.board, [here.move.uci(), *_last(after)["pv"]], played=True)
        kept = _kept(here.board, before)
        if played is None or kept is None:
            return None
        found.append((played, kept))
    if all(played.low >= 0 and kept.high <= 0 for played, kept in found):
        return Lost(0)
    least = min(min(-played.high, kept.low - played.high) for played, kept in found)
    most = max(min(-played.low, kept.high - played.low) for played, kept in found)
    if least < 1 or most > least + 1:
        return None
    names = {_name(pieces, least) for played, _ in found for pieces in played.pieces}
    return Lost(least, names.pop() if least == most and len(names) == 1 else "")


def _kept(board: chess.Board, search: Depths) -> Rest | None:
    """What the best move keeps. Its line may be cut off in the middle of a trade: then the same move two depths up."""
    best = _last(search)["pv"][0]
    for depth in sorted(search, reverse=True)[:3]:
        line = search[depth][0]["pv"]
        if line[0] == best and (rest := _rest(board, line)):
            return rest
    return None


def _rest(board: chess.Board, line: Sequence[str], played: bool = False) -> Rest | None:
    """Where a line comes to rest, or None when it is too short for that. A line in which a pawn becomes a piece says
    nothing either: that is no trade.

    It is counted twice: at the last quiet position of the line, and at its end after everything that can still be
    taken there. In the line of the move that was played a quiet position comes after the answer at the earliest, and
    one at least two plies before the end is counted as well, because at its end Stockfish has looked least."""
    after, moves = board.copy(stack=False), [chess.Move.from_uci(uci) for uci in line]
    me, start = board.turn, _pieces(board, board.turn)
    quiet: list[tuple[int, Pieces]] = []

    def change() -> Pieces:
        return tuple(x - y for x, y in zip(_pieces(after, me), start, strict=True))

    for ply, move in enumerate(moves, 1):
        if move.promotion or move not in after.legal_moves:
            return None
        after.push(move)
        trade_goes_on = ply < len(moves) and after.is_capture(moves[ply])
        if ply >= 1 + played and not (after.is_check() or trade_goes_on or _to_win(after)):
            quiet.append((ply, change()))
    if not quiet or _in_danger(after) > 1:
        return None  # two pieces in danger: one move does not save both
    pieces = [quiet[-1][1]]
    counts = [_worth(pieces[0]), _settle(after) * (1 if after.turn == me else -1) - _worth(start)]
    if _worth(change()) == counts[1]:
        pieces.append(change())  # nothing more to win at the end either
    if played:
        early = [_worth(then) for ply, then in quiet if ply <= len(moves) - 2]
        if not early:
            return None
        counts.append(early[-1])
    return Rest(min(counts), max(counts), tuple(pieces))


def _pieces(board: chess.Board, colour: chess.Color) -> Pieces:
    """How many more of each piece a side has than the other."""
    return tuple(len(board.pieces(p, colour)) - len(board.pieces(p, not colour)) for p in chess.PIECE_TYPES[:5])


def _worth(pieces: Pieces) -> int:
    return sum(number * VALUES[piece] for number, piece in zip(pieces, chess.PIECE_TYPES[:5], strict=True))


def _in_danger(board: chess.Board) -> int:
    """How many things the side to move would lose if it did nothing. In check it has to do something: 0."""
    if board.is_check():
        return 0
    theirs = board.copy(stack=False)
    theirs.push(chess.Move.null())
    mine = chess.SquareSet(board.occupied_co[board.turn] & ~board.kings)
    return sum(_exchange(theirs, square) > 0 for square in mine)


def _settle(board: chess.Board, low: int = -99, high: int = 99, deep: int = 12) -> int:
    """The balance of the side to move when both sides take what they can and stop when they like."""
    if board.is_checkmate():
        return -99
    now = balance(board, board.turn)
    if deep == 0:
        return now
    if board.is_check():  # which has to be answered
        best, moves = -99, list(board.legal_moves)
    else:
        best = now
        moves = [m for m in board.legal_moves if board.is_capture(m) or m.promotion == chess.QUEEN]
    for move in sorted(moves, key=lambda m: -VALUES[board.piece_type_at(m.to_square) or chess.PAWN]):
        if best >= high:
            break
        board.push(move)
        best = max(best, -_settle(board, -high, -max(low, best), deep - 1))
        board.pop()
    return best


def _name(pieces: Pieces, points: int) -> str:
    """The one kind of piece that is down, "a rook" or "two pawns", when it is worth these points and nothing was won
    for it; else "". A knight for a bishop is an even trade."""
    pawn, knight, bishop, rook, queen = pieces
    if knight * bishop < 0:
        even = min(abs(knight), abs(bishop))
        knight, bishop = (knight - even, bishop + even) if knight > 0 else (knight + even, bishop - even)
    down = [(n, piece) for piece, n in enumerate((pawn, knight, bishop, rook, queen), 1) if n]
    if len(down) != 1 or -down[0][0] * VALUES[down[0][1]] != points:
        return ""
    number, name = -down[0][0], chess.piece_name(down[0][1])
    return f"a {name}" if number == 1 else f"{COUNTED.get(number, number)} {name}s"


# ---------- what is known about each move before any number comes in ----------


@dataclass(frozen=True)
class Facts:
    """What the board and Stockfish's lines say about one move. Scores are in pawns, for the player."""

    ply: int
    legal: int  # how many legal moves there were
    best: bool  # it is the move that the app shows as the best one, or nothing can be better in a dead draw
    mates: bool  # it gives checkmate
    dead: bool  # the game was a draw already, whatever is played
    back: bool  # it takes back
    loose: int  # points it wins at once
    missed_mate: bool  # there was a mate in one, and this is not it
    mated: bool  # Stockfish sees a mate against the player after the move and not before it
    before: tuple[float, float]  # the score before the move, by the search with one line and by the one with two
    after: tuple[float, float]
    first: float  # share of the depths 10 to 18 at which it is the first choice
    glance: float  # the same for the depths 1 to 8
    other: float | None  # the best move that was not played; None when there is no other
    second: float | None  # the second line of the search with two lines
    pieces: float  # how the material changes, as the numbers count it


def facts(seen: Sequence[Seen]) -> list[Facts]:
    """One `Facts` for each move of a game that `read` has checked."""
    out: list[Facts] = []
    taken_on: chess.Square | None = None  # where the move before took something
    for ply, (here, there) in enumerate(pairwise(seen), 1):
        board, move = here.board, here.move
        piece = board.piece_type_at(move.to_square)
        took = VALUES[piece] if piece else int(board.is_en_passant(move))
        mates = there.ending == "checkmate"
        other, second = _others(here)
        before, after = _scores(here), _scores(there)
        out.append(
            Facts(
                ply=ply,
                legal=board.legal_moves.count(),
                best=bool(here.ending) or move.uci() == (here.best or _last(here.searches[0])["pv"][0]),
                mates=mates,
                dead=bool(here.ending),
                back=took > 0 and move.to_square == taken_on,
                loose=max(0, took - _exchange(there.board.copy(stack=False), move.to_square)),
                missed_mate=not mates and _mate_in_one(board),
                mated=not there.ending and _mated(there, 1) and not _mated(here, -1),
                before=(_mean(before[0]), _mean(before[1])),
                after=(-_mean(after[0]), -_mean(after[1])),
                first=_choice(here, WIDE),
                glance=_choice(here, GLANCE),
                other=other,
                second=second,
                pieces=float(took) if there.ending else _material(board, _lines(move, there)),
            )
        )
        taken_on = move.to_square if took else None
    return out


def _mean(values: Iterable[float]) -> float:
    values = list(values)
    return sum(values) / len(values)


def _choice(here: Seen, depths: range) -> float:
    """The share of these depths at which the move is the first choice, the mean of the searches. In a dead draw every
    move is as good as the best."""
    if here.ending:
        return 1.0
    return _mean(
        _mean(search[depth][0]["pv"][0] == here.move.uci() for depth in depths if depth in search)
        for search in here.searches
    )


def _others(here: Seen) -> tuple[float | None, float | None]:
    """The scores of the best move that was not played and of the second line. With one legal move there is neither."""
    other, second = [], []
    for depth in DEEP if here.searches else ():
        lines = here.searches[1][depth]
        if len(lines) > 1:
            other.append(_pawns(next(line for line in lines if line["pv"][0] != here.move.uci())))
            second.append(_pawns(lines[1]))
    return (_mean(other), _mean(second)) if second else (None, None)


def _lines(move: chess.Move, there: Seen) -> list[list[str]]:
    """The move with the best answers to it, at the depths that are averaged."""
    return [[move.uci(), *search[depth][0]["pv"]] for search in there.searches for depth in DEEP]


def _mate_in_one(board: chess.Board) -> bool:
    for move in board.legal_moves:
        board.push(move)
        mate = board.is_checkmate()
        board.pop()
        if mate:
            return True
    return False


# ---------- the rules ----------


def _under(x: float) -> float:
    """The share of a normal error that lies under x."""
    return 0.5 * math.erfc(-x / math.sqrt(2))


def _win(score: float) -> float:
    """Our score in pawns as Chess.com's win chance, 0 to 100. Not the one the app shows."""
    r = numbers()
    bent = 1 - r["shrink"] * math.exp(-abs(score) / REACH)
    return 100 / (1 + math.exp(-CURVE * r["stretch"] * score * bent))


@dataclass(frozen=True)
class View:
    """The numbers the rules speak about, for one move. Win chances are in points, 0 to 100."""

    before: float
    after: float
    loss: float
    gift: float  # what the other side had lost with the move before
    gap: float  # how far the best move that was not played is behind the best
    next: float  # the win chance that this other move would have left
    gap_best: float  # how far the second best move is behind the best
    pawns: float  # what the move loses by Stockfish's score
    material: float  # points of material it loses, as the numbers count them; being mated is MOST
    easy: bool  # it takes back, or takes something loose


def view(f: Facts, last: View | None) -> View:
    """`last` is the view of the move before."""
    (b1, b2), (a1, a2), w = f.before, f.after, numbers()["second"]

    def behind(score: float | None) -> float:
        return max(0.0, _win(b2) - _win(score if score is not None else b2))

    before, after = _win((1 - w) * b1 + w * b2), _win((1 - w) * a1 + w * a2)
    return View(
        before=before,
        after=after,
        loss=before - after,
        gift=max(0.0, last.loss) if last else 0.0,
        gap=behind(f.other),
        next=_win(b2 if f.other is None else f.other),
        gap_best=behind(f.second),
        pawns=min(15.0, max(0.0, (b1 - a1 + b2 - a2) / 2)),
        material=min(MOST, max(0.0, MOST if f.mated else -f.pieces)),
        easy=f.back or f.loose >= LOOSE,
    )


@dataclass(frozen=True)
class Why:
    """What the reasons need to know of how the chances came about."""

    lost: bool  # the position was lost already
    returned: float  # how surely a Miss only gives back what the other side had just given
    let_go: float  # how surely it lets a won game go
    only: float  # how surely a Great is the only good move
    answer: float  # how surely it is the answer to an error


def chances(f: Facts, q: View) -> tuple[dict[str, float], Why]:
    """The chance of each of MARKS that Chess.com gives it, together 1, and why."""
    r = numbers()
    new, loss = 1 - f.first, q.loss
    # how much was lost: one error for all borders
    blur = math.hypot(r["blur"], r["blur_share"] * loss)

    def past(border: float) -> float:
        return (1 - r["surprise"]) * _under((loss - border) / blur)

    far = max(r["mistake"], r["blunder"] + r["unhurt"] * (PIECE - q.material))
    bad = past(r["bad"]) + r["surprise"] * new
    mistake = past(r["mistake"]) + r["surprise"] * new / 2
    blunder = past(far)
    # a lost position
    lost = _under((r["lost"] - q.before) / LOST_BLUR)
    steps = r["lost_base"] + r["lost_choice"] * new + r["lost_glance"] * (1 - f.glance)
    steps += r["lost_pawns"] * math.log2(1 + q.pawns) + r["lost_pieces"] * q.material
    lost_bad = _under(steps)
    # Miss
    erred = _under((q.gift - r["error"]) / r["error_blur"])
    kept = _under((r["own"] - q.material) / OWN_BLUR)
    returned = erred * _under((q.gift + r["back"] - loss) / BLUR)
    let_go = (1 - returned) * _under((q.before - WON) / BLUR) * _under((q.after - r["level"]) / BLUR)
    reason = kept * (returned * r["miss_after"] + let_go * r["miss_won"])
    miss = min(1 - 1e-6, max(1e-6, reason + (1 - reason) * r["miss_else"]))
    miss = _under(NORMAL.inv_cdf(miss) + r["miss_only"] * (min(q.gap_best, 30) - 10) / 10)
    # Great
    first = _under((f.first - r["first_even"]) / r["first_blur"])
    only = r["great_only"] * _under((q.gap - r["gap"]) / r["gap_blur"])
    answer = r["great_answer"] * erred
    great = first * (1 - (1 - only) * (1 - answer)) * _under((q.after - r["alive"]) / BLUR)
    great *= (r["obvious"] if q.easy else 1) * (f.legal > 1)
    # together
    going, mate = 1 - lost, r["miss_mate"] if f.missed_mate else 0
    p = {
        "Inaccuracy": going * (bad - mistake) + lost * lost_bad * (1 - r["lost_mistake"]),
        "Mistake": going * (mistake - blunder) * (1 - miss) + lost * lost_bad * r["lost_mistake"],
        "Blunder": going * blunder * (1 - miss),
        "Miss": going * mistake * miss,
    }
    well = 1 - sum(p.values())
    p = {"Fine": well * (1 - great), **p, "Great": well * great}
    p = {mark: chance * (1 - mate) + (mate if mark == "Miss" else 0) for mark, chance in p.items()}
    return p, Why(lost > 0.5, returned, let_go * r["miss_won"], only, answer)


# ---------- words ----------


def _points(x: float) -> str:
    n = round(x)
    if n < 1:
        return "less than a point of win chance" if x > 0 else "no win chance"
    return f"{n} point{'s' if n > 1 else ''} of win chance"


def _chance(x: float) -> str:
    return str(round(x)) if x >= 0.5 else "under 1"


def _reason(label: str, f: Facts, q: View, why: Why, here: Seen, there: Seen) -> str:
    """Why a move got its label, as half a sentence. Only what is known for sure is said."""
    if label == "Great":
        return _why_great(f, q, why)
    if label == "Miss":
        return _why_miss(f, q, why)
    if label == "Best":
        return _why_best(f)
    said = f"lost {_points(q.loss)}"
    lost = None if label in FINE else lost_for_good(here, there)
    if label not in FINE and why.lost:
        return f"the game was already lost (win chance {_chance(q.before)}){_worse(f, q, lost)}"
    if there.ending:
        return f"{said}: {ENDINGS[there.ending]}"
    if q.loss >= 1 and _rescued(there):
        return f"{said}: the other side can now repeat the position for a draw"
    if label in FINE:
        return said
    if f.mated:
        return f"{said} and allowed a forced mate"
    if lost and lost.points:
        return f"{said} and {lost}"
    return f"{said}, but no material" if lost and label == "Mistake" and q.loss >= 20 else said


def _why_great(f: Facts, q: View, why: Why) -> str:
    if why.only < why.answer:
        return f"the right answer after the other side had given away {_points(q.gift)}"
    if f.mates:
        return f"checkmate, and the next best move is {_points(q.gap)} behind"
    kind = "clearly the best move" if q.next >= WON else "the only good move"
    return f"{kind}: the next best one is {_points(q.gap)} behind"


def _why_miss(f: Facts, q: View, why: Why) -> str:
    if f.missed_mate:
        return "there was a mate in one"
    if why.returned >= max(why.let_go, 0.2):
        given, back = round(q.gift), round(q.loss)
        gave = f"gave {back} of them back" if back < given else "gave it all back" + " and more" * (back > given)
        return f"the other side had just given away {_points(q.gift)}, and this {gave}"
    what = "a better position" if q.before >= 55 else "a chance"
    return f"let {what} go: the win chance fell from {_chance(q.before)} to {_chance(q.after)}"


def _why_best(f: Facts) -> str:
    if f.mates:
        return "checkmate"
    if f.legal == 1:
        return "the only legal move"
    if f.dead:
        return "the game is a draw already, whatever is played"
    return "the engine's first choice"


def _worse(f: Facts, q: View, lost: Lost | None) -> str:
    """What a bad move did in a lost position, to be put after it."""
    if f.mated:
        return ", and this allowed a forced mate"
    if lost and lost.points:
        return f", and this lost {lost}"
    if q.pawns >= 1:
        cut_off = min(f.after) < 1 - CAP
        n = int(q.pawns) if cut_off else round(q.pawns)
        much = "a pawn" if n == 1 else f"{n} pawns"
        return f", and this made it {'at least ' * cut_off}{much} worse by the engine's score"
    if f.first == 0 and f.glance == 0:
        return ", and the engine never chose this move"
    return ""

"""Opening lessons: the deterministic drafter, the lesson validator, his record in a lesson and its puzzle set.

A lesson is for one opening and the side the player plays (`Lesson` in docs/api.md). Every move in it comes from one
of four sources, in this order of preference:

1. `note`: what our own notes on openings show in this position, in any move order. The lesson on the board teaches
   the same moves, and that a line has a name is no proof that anybody plays it.
2. `book`: the named lines of the Lichess chess-openings dataset (`openings.book()`). The line up to and including
   the move is the start of a line in it, and a move of a note that is in it too is called `book`.
3. `games`: what was played at this position in his own games as the lesson's side, by position, in any move order.
4. `engine`: Stockfish's best move at depth 18, past the end of the book and where his games say too little. Where a
   move of the main line is about as good, he plays that one: what stays the same is easier to remember.

The lines of a lesson part where the opponent has a choice. For a strong player (`level.is_strong`) they
part where the player has one: the first position with more than one good move, and a line for each of them.

The Lichess opening explorer would add games at his level, but since 2025 it answers 401 without an account, and
Chess Coach adds no credentials, so it is not used.

The drafter is deterministic: the same book, games and evaluation cache give the same draft. Each position is
evaluated once at depth 18 on a fresh hash and cached in <data>/openings/evals.sqlite, so a second draft of the
same opening costs no engine time.
"""

import contextlib
import itertools
import math
import re
import sqlite3
import threading
import time
from collections import Counter, OrderedDict
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from functools import lru_cache

import chess
import chess.engine

from chess_coach import knowledge, level, openings, queries, state, training, validate
from chess_coach.coach import facts, proof
from chess_coach.config import data_dir
from chess_coach.openings import Book, GameIndex, Opening, key, move_number
from chess_coach.stockfish import MATE_CP, win_pct

DEPTH = 18
MIN_LINES, MAX_LINES, DEFAULT_LINES = 3, 6, 5
MIN_PLIES, MAX_PLIES = 8, 16
EXTEND_TO = 12  # past the book, a line goes on to at least this many plies, ending with a move of his
AFTER_CHOICE = 8  # and at least this many past the place where he had to choose
HIS_MAX_LOSS = 5.0  # a move of his is at most 5 points of win chance below Stockfish's best (Chess.com's "Good")
SAME_PLAN = 2.0  # past the book, a move of the main line is played again when it is this close to Stockfish's best
THEIR_MAX_LOSS = 10.0  # a reply that gives away more is a mistake, and not what to get ready for first
ENGINE_FILL = 4  # a lesson with fewer lines from the book and his games gets Stockfish's next replies up to this
MAX_TRIES = 3  # moves of his that get a line each where he has to choose
MIN_GAMES = 2  # a move counts as what he or his opponents play with at least this many games
MAX_LEAVES = 3

MAX_TITLE = 60
MAX_INTRO = 900
MAX_NOTE = 160
MAX_SENTENCES = 3  # in a note; the coach is asked for two
MAX_LINE_NAME = 60

LIBRARY_PUZZLES = 8
OWN_PUZZLES = 4

SOURCES = ("note", "book", "games", "engine")


class LessonError(ValueError):
    """Input the coach should read and fix: an unknown opening, a bad note, a draft that is gone."""


class TooDeepError(LessonError):
    """The opening's own moves leave no room for lines that differ."""


class TooFewLinesError(LessonError):
    """An opening with fewer lines worth knowing by heart than a lesson has."""

    def __init__(self, opening: Opening, count: int):
        self.how_many = f"only {count} line{'' if count == 1 else 's'}" if count else "no line"
        super().__init__(f"{opening.name} has {self.how_many} worth knowing by heart, and a lesson has at least "
                         f"{MIN_LINES}. Pick the opening it belongs to, or teach it on the board.")  # fmt: skip


# ---------- what our notes show ----------


@dataclass(frozen=True)
class Shown:
    """How a line of a note goes on from a position."""

    note: knowledge.Note
    moves: tuple[str, ...]
    says: str | None  # about the end of the line


@lru_cache(maxsize=1)
def _notes_by_position() -> dict[str, list[Shown]]:
    out: dict[str, list[Shown]] = {}
    for note in knowledge.notes().values():
        for shown in note.boards if note.topic == "openings" else ():
            if shown.start == chess.STARTING_FEN:
                board, moves = chess.Board(), tuple(m["uci"] for m in shown.line)
                for i, uci in enumerate(moves):
                    out.setdefault(key(board), []).append(Shown(note, moves[i:], shown.text if shown.claim else None))
                    board.push_uci(uci)
    return out


def in_notes(board: chess.Board, opening: Opening) -> list[Shown]:
    """What the notes on openings show from this position on: the note on this opening first, in its own order, and
    then the others, the moves with the most named lines first."""
    named = openings.book().continuations(m.uci() for m in board.move_stack)

    def place(shown: Shown) -> tuple:
        return (0, 0) if shown.note.opening == opening.name else (1, -named[shown.moves[0]])

    return sorted(_notes_by_position().get(key(board), []), key=place)


# ---------- evaluations ----------


def evals_db():
    return openings.openings_dir() / "evals.sqlite"


@dataclass(frozen=True)
class Eval:
    cp: int  # White's view, mates as +/-10000 minus the distance
    best: str | None  # Stockfish's best move, UCI


class Evaluator:
    """Stockfish at depth 18 for each position, cached on disk by EPD. `analyse` is the coach's shared engine, unless
    another is given."""

    def __init__(self, analyse: Callable | None = None, depth: int = DEPTH):
        self.depth = depth
        self._analyse = analyse
        self._memory: dict[str, Eval] = {}
        self._lock = threading.Lock()
        self.searches = 0

    def _engine(self) -> Callable:
        if self._analyse is None:
            from chess_coach.coach import engine

            self._analyse = engine.analyse
        return self._analyse

    @contextlib.contextmanager
    def _db(self) -> Iterator[sqlite3.Connection]:
        path = evals_db()
        path.parent.mkdir(parents=True, exist_ok=True)
        con = sqlite3.connect(path, timeout=10)
        try:
            con.execute("CREATE TABLE IF NOT EXISTS evals (epd TEXT, depth INTEGER, cp INTEGER, best TEXT, "
                        "PRIMARY KEY (epd, depth))")  # fmt: skip
            with con:
                yield con
        finally:
            con.close()

    def eval(self, board: chess.Board) -> Eval:
        if board.is_game_over():
            result = board.result()
            cp = MATE_CP if result == "1-0" else -MATE_CP if result == "0-1" else 0
            return Eval(cp, None)
        epd = board.epd()
        with self._lock:
            if epd in self._memory:
                return self._memory[epd]
            with self._db() as con:
                sql = "SELECT cp, best FROM evals WHERE epd = ? AND depth = ?"
                row = con.execute(sql, (epd, self.depth)).fetchone()
            if row is None:
                info = self._engine()(board, chess.engine.Limit(depth=self.depth))
                pv = info.get("pv") or []
                row = (info["score"].white().score(mate_score=MATE_CP), pv[0].uci() if pv else None)
                self.searches += 1
                with self._db() as con:
                    con.execute("INSERT OR REPLACE INTO evals VALUES (?, ?, ?, ?)", (epd, self.depth, *row))
            found = Eval(int(row[0]), row[1])
            self._memory[epd] = found
            return found

    def win(self, board: chess.Board, pov: chess.Color) -> float:
        """`pov`'s win chance in this position, 0 to 100."""
        cp = self.eval(board).cp
        return win_pct(cp if pov == chess.WHITE else -cp)


# ---------- the drafter ----------


def color_of(side: str) -> chess.Color:
    return chess.WHITE if side == "white" else chess.BLACK


def board_after(moves) -> chess.Board:
    board = chess.Board()
    for uci in moves:
        board.push_uci(uci)
    return board


@dataclass
class Choice:
    uci: str
    source: str


class Drafter:
    """Builds the lines of one lesson. Use `draft()`; the pieces are separate so the tests can reach them."""

    def __init__(self, book: Book, index: GameIndex | None, evaluator: Evaluator, opening: Opening, side: str,
                 notes: Callable[[chess.Board, Opening], list[Shown]] = lambda board, opening: []):  # fmt: skip
        if side not in ("white", "black"):
            raise LessonError("side is white or black.")
        if len(opening.uci) >= MAX_PLIES:
            raise TooDeepError(f"{opening.name} is {len(opening.uci)} plies deep, too deep for a lesson of at most "
                               f"{MAX_PLIES}. Pick the opening it belongs to.")  # fmt: skip
        self.book, self.index, self.ev, self.opening, self.side = book, index, evaluator, opening, side
        self.color, self.notes = color_of(side), notes
        self.root = tuple(opening.uci)
        self._his: dict[str, Choice] = {}
        self._plan: list[tuple[str, chess.PieceType | None]] = []  # his moves of the main line, and what makes them
        self._same: set[tuple[str, ...]] = set()  # ways to go on that end where a line of the lesson ends

    # --- counts from his games ---

    def games_at(self, board: chess.Board) -> int:
        return len(self.index.games_at(key(board))) if self.index else 0

    def played_at(self, board: chess.Board) -> dict[str, int]:
        return self.index.moves_at(key(board)) if self.index else {}

    # --- choosing moves ---

    def his_move(self, seq: tuple[str, ...], board: chess.Board) -> Choice:
        """His move here: what our notes show, or else a book move (the one he plays himself if he has a habit, else
        the one with the most named lines, and among equals the one Stockfish likes best) that Stockfish rates within
        HIS_MAX_LOSS of its best; else his own most played move if it passes the same test; else a move of the main
        line that is within SAME_PLAN of Stockfish's best; else Stockfish's best. The same position always gets the
        same move."""
        k = key(board)
        if k in self._his:
            known = self._his[k]
            # Reached by another order of moves: the same move, but the line so far is in no named line.
            in_book = known.source != "book" or known.uci in self.book.continuations(seq)
            return known if in_book else Choice(known.uci, "engine")
        best_win = self.ev.win(board, self.color)
        played = self.played_at(board)

        def after(uci: str) -> float:
            return self.ev.win(self._then(board, uci), self.color)

        book_moves = self.book.continuations(seq)
        habit = {u: n for u, n in played.items() if n >= MIN_GAMES}
        choice = self._from_notes(board, book_moves, self.color, HIS_MAX_LOSS)
        # Book moves in groups of equal standing (his habit, then named lines); within a group Stockfish's favourite.
        groups: dict[tuple[int, int], list[str]] = {}
        for uci in book_moves:
            groups.setdefault((-habit.get(uci, 0), -book_moves[uci]), []).append(uci)
        for rank in sorted(groups) if choice is None else ():
            sound = [(after(u), u) for u in groups[rank]]
            sound = [(w, u) for w, u in sound if best_win - w <= HIS_MAX_LOSS]
            if sound:
                choice = Choice(max(sound, key=lambda t: (t[0], t[1]))[1], "book")
                break
        if choice is None:
            for uci in sorted(habit, key=lambda u: (-habit[u], u)):
                if uci not in book_moves and best_win - after(uci) <= HIS_MAX_LOSS:
                    choice = Choice(uci, "games")
                    break
        if choice is None:
            choice = next((Choice(u, "engine") for u in self._planned(board) if best_win - after(u) <= SAME_PLAN), None)
        if choice is None:
            best = self.ev.eval(board).best
            assert best is not None
            choice = Choice(best, "engine")
        self._his[k] = choice
        return choice

    def _planned(self, board: chess.Board) -> list[str]:
        """His moves of the main line that the same piece can make here."""
        return [uci for uci, piece in self._plan
                if (move := chess.Move.from_uci(uci)) in board.legal_moves
                and board.piece_type_at(move.from_square) == piece]  # fmt: skip

    def _from_notes(self, board: chess.Board, named: Counter, mover: chess.Color, most: float) -> Choice | None:
        """The first move our notes show here that gives away no more than `most`: they show mistakes as well."""
        for uci in dict.fromkeys(shown.moves[0] for shown in self.notes(board, self.opening)):
            if self._gives(board, uci, mover) <= most:
                return Choice(uci, "book" if uci in named else "note")
        return None

    def _gives(self, board: chess.Board, uci: str, mover: chess.Color) -> float:
        """The points of win chance this move gives away."""
        return self.ev.win(board, mover) - self.ev.win(self._then(board, uci), mover)

    def reply(self, seq: tuple[str, ...], board: chess.Board, main: bool) -> Choice:
        """The opponent's move here. On the main line what our notes show, or else the book's main move (most named
        lines), when it is no mistake; on a side line the reply he is most likely to meet (most of his games, then the
        book). Out of the book, the reply his opponents played in at least MIN_GAMES games, else Stockfish's best."""
        book_moves = self.book.continuations(seq)
        played = {u: n for u, n in self.played_at(board).items() if n >= MIN_GAMES}
        best = self.ev.eval(board).best
        if main:
            if shown := self._from_notes(board, book_moves, board.turn, THEIR_MAX_LOSS):
                return shown
            for uci in sorted(book_moves, key=lambda u: (-book_moves[u], u != best, -played.get(u, 0), u)):
                if self._gives(board, uci, board.turn) <= THEIR_MAX_LOSS:
                    return Choice(uci, "book")
        elif book_moves:
            order = sorted(book_moves, key=lambda u: (-played.get(u, 0), -book_moves[u], u != best, u))
            # A move his opponents play more often than any book move comes first on a side line.
            top_game = max(played, key=lambda u: (played[u], u), default=None)
            if top_game and top_game not in book_moves and played[top_game] > played.get(order[0], 0):
                return Choice(top_game, "games")
            return Choice(order[0], "book")
        if played:
            return Choice(sorted(played, key=lambda u: (-played[u], u))[0], "games")
        assert best is not None
        return Choice(best, "engine")

    # --- lines ---

    def extend(
        self, seq: tuple[str, ...], sources: list[str], main: bool, to: int | None = None
    ) -> tuple[tuple[str, ...], list[str]]:
        """Continue a line to its end: through the book, then to at least `to` plies, ending with his move. Without
        `to` that is far enough to show what comes after the last move of `seq`."""
        seq, sources = tuple(seq), list(sources)
        to = to or max(EXTEND_TO, len(seq) - 1 + AFTER_CHOICE)
        board = board_after(seq)
        while len(seq) < MAX_PLIES and not board.is_game_over():
            last_his = bool(seq) and board.turn != self.color
            in_book = bool(self.book.continuations(seq))
            if last_his and len(seq) >= to and not in_book:
                break
            choice = self.his_move(seq, board) if board.turn == self.color else self.reply(seq, board, main)
            board.push_uci(choice.uci)
            seq += (choice.uci,)
            sources.append(choice.source)
        while seq and board_after(seq).turn == self.color and len(seq) > len(self.root):
            seq, sources = seq[:-1], sources[:-1]  # end with a move of his
        return seq, sources

    def root_sources(self) -> list[str]:
        return ["book"] * len(self.root)

    def alternatives(self, lines: list[tuple[str, ...]]) -> list[tuple[int, int, int, str, tuple[str, ...], str]]:
        """Replies not yet in the lesson, at the opponent's moves after the opening's own moves, ranked by how many
        of his games played them, then by how many named lines go on from them, which is the best sign here of what
        people play, then by how early they come. Each is (games, ply, book lines, uci,
        prefix, source)."""
        taken: dict[tuple[str, ...], set[str]] = {}
        for line in lines:
            for i in range(len(line)):
                taken.setdefault(line[:i], set()).add(line[i])
        out = []
        for prefix in taken:
            if len(prefix) < len(self.root):
                continue
            board = board_after(prefix)
            if board.turn == self.color:
                continue
            book_moves = self.book.continuations(prefix) if self.book.is_book(prefix) else Counter()
            played = self.played_at(board)
            for uci in set(book_moves) | set(played):
                if uci in taken[prefix] or (*prefix, uci) in self._same:
                    continue
                games = played.get(uci, 0)
                if games < MIN_GAMES and not book_moves.get(uci):
                    continue
                source = "book" if uci in book_moves else "games"
                out.append((games, len(prefix), book_moves.get(uci, 0), uci, prefix, source))
        out.sort(key=lambda a: (-a[0], -a[2], a[1], a[3]))
        return out

    def engine_alternative(self, lines: list[tuple[str, ...]]) -> tuple[tuple[str, ...], str] | None:
        """Stockfish's next choice for the opponent that is no mistake, at the earliest opponent move after the opening
        that has one not yet in the lesson, for a lesson that would otherwise have too few lines."""
        # Of two equally early, the one in the line that came first, or the same lesson would differ from run to run.
        prefixes = sorted(dict.fromkeys(line[:i] for line in lines for i in range(len(self.root), len(line))), key=len)
        for prefix in prefixes:
            board = board_after(prefix)
            if board.turn == self.color:
                continue
            for uci in self._engine_top(board):
                new = (*prefix, uci)
                if new in self._same or any(line[: len(new)] == new for line in lines):
                    continue
                if self._gives(board, uci, board.turn) <= THEIR_MAX_LOSS:
                    return prefix, uci
        return None

    def _engine_top(self, board: chess.Board) -> list[str]:
        analyse = self.ev._engine()
        infos = analyse(board, chess.engine.Limit(depth=self.ev.depth), multipv=3)
        return [i["pv"][0].uci() for i in infos if i.get("pv")]

    # --- where he has to choose ---

    def tries(self, seq: tuple[str, ...], board: chess.Board) -> list[Choice]:
        """His good moves here, the best first: of the book's, his own and Stockfish's first three, those that
        Stockfish rates within HIS_MAX_LOSS of its best."""
        book_moves = self.book.continuations(seq)
        habit = [u for u, n in self.played_at(board).items() if n >= MIN_GAMES]
        found = {u: "engine" for u in self._engine_top(board)}
        found |= {u: "games" for u in habit} | {u: "book" for u in book_moves}
        win = {u: self.ev.win(self._then(board, u), self.color) for u in found}
        good = [u for u in found if self.ev.win(board, self.color) - win[u] <= HIS_MAX_LOSS]
        return [Choice(u, found[u]) for u in sorted(good, key=lambda u: (-win[u], u))]

    @staticmethod
    def _then(board: chess.Board, uci: str) -> chess.Board:
        after = board.copy(stack=False)
        after.push_uci(uci)
        return after

    def crossroads(self) -> tuple[tuple[str, ...], list[str], list[Choice]]:
        """The first position from the opening's own moves on where he has more than one good move: the moves that
        lead there, their sources, and his tries. No tries when a lesson's length passes none."""
        seq, sources = self.root, self.root_sources()
        while len(seq) < MAX_PLIES - 1 and not (board := board_after(seq)).is_game_over():
            his = board.turn == self.color
            if his and len(tries := self.tries(seq, board)) > 1:
                return seq, sources, tries[:MAX_TRIES]
            choice = self.his_move(seq, board) if his else self.reply(seq, board, main=True)
            seq, sources = (*seq, choice.uci), [*sources, choice.source]
        return self.root, self.root_sources(), []

    def draft(self, max_lines: int = DEFAULT_LINES, by_choice: bool = False, seconds: float | None = None) -> dict:
        """`by_choice` gives each of his good moves at the first place where he has several a line of its own. After
        `seconds` no more lines are added to a lesson that has enough of them. A line that is over before MIN_PLIES
        takes no place in the lesson, and with fewer than MIN_LINES others there is none."""
        ends = time.monotonic() + seconds if seconds else math.inf
        max_lines = max(MIN_LINES, min(max_lines, MAX_LINES))
        lines: list[tuple[tuple[str, ...], list[str], str]] = []
        at, leads, tries = self.crossroads() if by_choice else (self.root, self.root_sources(), [])
        for one in tries:
            seq, src = self.extend((*at, one.uci), [*leads, one.source], main=True, to=len(at) + AFTER_CHOICE)
            lines.append((seq, src, self.side_name(at, one.uci)))
        if not lines:
            lines = [(*self.extend(self.root, self.root_sources(), main=True), "Main line")]
            board = chess.Board()
            for uci in lines[0][0]:
                if board.turn == self.color:
                    self._plan.append((uci, board.piece_type_at(chess.parse_square(uci[:2]))))
                board.push_uci(uci)
        while len(self._long_enough(lines)) < (max_lines if time.monotonic() < ends else MIN_LINES):
            alts = self.alternatives([seq for seq, _, _ in lines])
            if not alts:
                break
            _, _, _, uci, prefix, source = alts[0]
            self._add(lines, prefix, uci, source)
        while len(self._long_enough(lines)) < (min(ENGINE_FILL, max_lines) if time.monotonic() < ends else MIN_LINES):
            found = self.engine_alternative([seq for seq, _, _ in lines])
            if found is None:
                break
            prefix, uci = found
            self._add(lines, prefix, uci, "engine")
        lines = self._long_enough(lines)
        if len(lines) < MIN_LINES:
            raise TooFewLinesError(self.opening, len(lines))
        board = board_after(at)
        cp = {t.uci: self.ev.eval(self._then(board, t.uci)).cp for t in tries}
        choice = {"fen": board.fen(), "moves": list(at), "tries": cp} if tries else None
        return self.render(lines) | {"choice": choice}

    def _add(self, lines: list, prefix: tuple[str, ...], uci: str, source: str) -> None:
        """One more line, for the reply `uci`, unless it only comes to the end of another line by other moves."""
        seq, src = self.extend((*prefix, uci), [*self._sources_of(lines, prefix), source], main=False)
        if key(board_after(seq)) in {key(board_after(one)) for one, _, _ in lines}:
            self._same.add((*prefix, uci))
        else:
            lines.append((seq, src, self.side_name(prefix, uci)))

    @staticmethod
    def _long_enough(lines: list) -> list:
        return [one for one in lines if len(one[0]) >= MIN_PLIES]

    @staticmethod
    def _sources_of(lines, prefix: tuple[str, ...]) -> list[str]:
        for seq, src, _ in lines:
            if seq[: len(prefix)] == prefix:
                return list(src[: len(prefix)])
        raise AssertionError("a branch always starts from an existing line")

    def side_name(self, prefix: tuple[str, ...], uci: str) -> str:
        board = board_after(prefix)
        move = chess.Move.from_uci(uci)
        san = board.san(move)
        text = move_number(len(prefix), san)
        if board.turn == self.color:
            name = f"You play {text}"
        elif board.is_capture(move):
            name = f"If they take with {text}"
        elif "+" in san:
            name = f"If they check with {text}"
        else:
            name = f"If they play {text}"
        named = self.book.named((*prefix, uci))
        if named:
            variation = min(named, key=lambda o: o.name).name.split(":")[-1].split(",")[-1].strip()
            if variation and len(name) + len(variation) + 2 <= MAX_LINE_NAME and variation != self.opening.name:
                name = f"{name}, {variation}"
        return name

    def render(self, lines) -> dict:
        out = []
        for n, (seq, sources, name) in enumerate(lines, start=1):
            board = chess.Board()
            moves = []
            for uci, source in zip(seq, sources, strict=True):
                move = chess.Move.from_uci(uci)
                games = self.games_at(board)
                count = self.played_at(board).get(uci, 0)
                by = "you" if board.turn == self.color else "opponent"
                san = board.san(move)
                board.push(move)
                moves.append({
                    "uci": uci, "san": san, "by": by, "note": None,
                    "win": round(self.ev.win(board, self.color), 1),
                    "popularity": round(count / games, 3) if games else None,
                    "games": games, "source": source,
                })  # fmt: skip
            out.append({"id": f"l{n}", "name": name, "moves": moves})
        return {
            "opening": {"name": self.opening.name, "eco": self.opening.eco},
            "side": self.side,
            "lines": out,
            "your_record": your_record(out, self.root, self.side, self.index),
            "links": links(self.opening),
        }


def links(opening: Opening) -> list[dict]:
    out = [{"label": f"{opening.name.split(':')[-1].strip()} on Lichess", "url": openings.lichess_url(opening.name)}]
    if ":" in opening.name:
        out.append({"label": f"{opening.family} on Lichess", "url": openings.lichess_url(opening.family)})
    return out


def find_opening(name: str) -> Opening:
    """The opening with exactly this name in the dataset, or a LessonError naming the closest ones."""
    book = openings.fetched_book()
    found = book.by_name(name)
    if found is not None:
        return found
    close, _ = book.search(name, limit=5)
    hint = "; ".join(o.name for o in close) or "none"
    raise LessonError(f'No opening is named "{name}" in the dataset. Use a name from find_openings. Closest: {hint}.')


def draft(
    name: str,
    side: str,
    max_lines: int = DEFAULT_LINES,
    evaluator: Evaluator | None = None,
    seconds: float | None = None,
) -> dict:
    """The draft of a lesson for the opening named `name` (as the dataset names it), with him playing `side`. Raises a
    LessonError for an opening that can have none."""
    opening = find_opening(name)
    drafter = Drafter(openings.book(), openings.game_index(side), evaluator or Evaluator(), opening, side, in_notes)
    return drafter.draft(max_lines, by_choice=level.is_strong(), seconds=seconds)


# ---------- his record in a lesson ----------


def your_record(lines: list[dict], root: tuple[str, ...], side: str, index: GameIndex | None) -> dict | None:
    """His games that reached the opening's position as `side`, and where they most often left the lesson's lines.

    A game leaves the lines at the first position of the lesson, from the opening's position on, where the move
    played is not one of the lesson's moves there. Reaching the end of a line is not leaving it.
    """
    if index is None:
        return None
    root_board = board_after(root)
    record = index.record(key(root_board))
    if record is None:
        return None
    color = color_of(side)
    at: dict[str, tuple[chess.Board, dict[str, str]]] = {}  # position -> (board, lesson moves there: uci -> san)
    for line in lines:
        board = chess.Board()
        for m in line["moves"]:
            entry = at.setdefault(key(board), (board.copy(stack=False), {}))
            if len(board.move_stack) >= len(root):
                entry[1][m["uci"]] = m["san"]
            board.push_uci(m["uci"])
    root_key = key(root_board)
    leaves: Counter = Counter()
    for game_id in index.games_at(root_key):
        inside = False
        for before, uci, _mine in index.sequences.get(game_id, []):
            if not inside:
                inside = before == root_key
                if not inside:
                    continue
            entry = at.get(before)
            if entry is None or not entry[1]:
                break  # past the end of a line
            if uci not in entry[1]:
                leaves[(before, uci)] += 1
                break
    out = []
    for (position, uci), n in sorted(leaves.items(), key=lambda kv: (-kv[1], kv[0])):
        if len(out) == MAX_LEAVES:
            break
        board, lesson_moves = at[position]
        move = chess.Move.from_uci(uci)
        if move not in board.legal_moves:
            continue
        out.append({
            "fen": board.fen(),
            "move": {"uci": uci, "san": board.san(move)},
            "by": "you" if board.turn == color else "opponent",
            "lesson_moves": [{"uci": u, "san": s} for u, s in lesson_moves.items()],
            "games": n,
        })  # fmt: skip
    return record | {"leaves": out}


# ---------- the validator ----------


def problems(lesson: dict, book: Book | None = None) -> list[str]:
    """Everything wrong with a lesson or a draft (in the API's shape); an empty list means it is valid."""
    out: list[str] = []
    side = lesson.get("side")
    if side not in ("white", "black"):
        return [f"side {side!r} is not white or black"]
    color = color_of(side)
    lines = lesson.get("lines") or []
    if not MIN_LINES <= len(lines) <= MAX_LINES:
        out.append(f"{len(lines)} lines, not {MIN_LINES} to {MAX_LINES}")
    root = None
    if book is not None and lesson.get("opening"):
        found = book.by_name(lesson["opening"]["name"])
        if found is None:
            out.append(f"opening {lesson['opening']['name']!r} is not in the dataset")
        else:
            root = found.uci
    seen_ids, seen_moves = set(), set()
    for line in lines:
        lid = line.get("id")
        where = f"line {lid}"
        if lid in seen_ids:
            out.append(f"{where}: the id is used twice")
        seen_ids.add(lid)
        if not line.get("name") or len(line["name"]) > MAX_LINE_NAME:
            out.append(f"{where}: the name is empty or longer than {MAX_LINE_NAME} characters")
        moves = line.get("moves") or []
        ucis = tuple(m.get("uci") for m in moves)
        if ucis in seen_moves:
            out.append(f"{where}: the same moves as another line")
        seen_moves.add(ucis)
        if not MIN_PLIES <= len(moves) <= MAX_PLIES:
            out.append(f"{where}: {len(moves)} plies, not {MIN_PLIES} to {MAX_PLIES}")
        if root is not None and ucis[: len(root)] != root:
            out.append(f"{where}: does not start with the opening's moves")
        board = chess.Board()
        for i, m in enumerate(moves):
            at = f"{where} ply {i + 1}"
            try:
                move = chess.Move.from_uci(m["uci"])
            except (KeyError, ValueError, TypeError):
                out.append(f"{at}: not a UCI move: {m!r}")
                break
            if move not in board.legal_moves:
                out.append(f"{at}: {m['uci']} is illegal")
                break
            if board.san(move) != m.get("san"):
                out.append(f"{at}: san {m.get('san')} should be {board.san(move)}")
            want = "you" if board.turn == color else "opponent"
            if m.get("by") != want:
                out.append(f"{at}: by is {m.get('by')!r}, should be {want!r}")
            win = m.get("win")
            if not isinstance(win, int | float) or not 0 <= win <= 100:
                out.append(f"{at}: win {win!r} is not 0 to 100")
            pop = m.get("popularity")
            if pop is not None and not 0 <= pop <= 1:
                out.append(f"{at}: popularity {pop!r} is not 0 to 1 or null")
            if m.get("source") not in SOURCES:
                out.append(f"{at}: source {m.get('source')!r} is not book, games or engine")
            elif m["source"] == "book" and book is not None and not book.is_book(ucis[: i + 1]):
                out.append(f"{at}: {m['uci']} is marked book but the line so far is not in the dataset")
            note = m.get("note")
            if note is not None and (not isinstance(note, str) or not note.strip() or len(note) > MAX_NOTE):
                out.append(f"{at}: the note is empty or longer than {MAX_NOTE} characters")
            board.push(move)
        if moves and moves[-1].get("by") != "you":
            out.append(f"{where}: ends with the opponent's move, not his")
    return out


# ---------- moves named in the coach's text ----------

_SAN = r"(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)[+#]?"
_MENTION = re.compile(rf"(?<![\w.])(?:(\d+)\s?(\.\.\.|…|\.)\s?)?({_SAN})(?![\w-])")


def mentioned_moves(text: str) -> list[tuple[int | None, bool | None, str]]:
    """Moves named in the coach's text, as (move number or None, white or None, SAN without + or #).

    A bare pawn move such as "e5" is also a square, so it counts only with a move number ("3...d5"); piece moves,
    captures and castling always count.
    """
    out = []
    for number, dots, san in _MENTION.findall(text):
        bare_pawn = re.fullmatch(r"[a-h][1-8](?:=[QRBN])?[+#]?", san) is not None
        if bare_pawn and not number:
            continue
        out.append((int(number) if number else None, (dots == ".") if number else None, san.rstrip("+#")))
    return out


def unknown_mentions(text: str, lines: list[dict]) -> list[str]:
    """The moves named in `text` that are not in the lesson's lines (a numbered move must match its number too)."""
    anywhere = {m["san"].rstrip("+#") for line in lines for m in line["moves"]}
    numbered = {(i // 2 + 1, i % 2 == 0, m["san"].rstrip("+#")) for line in lines for i, m in enumerate(line["moves"])}
    bad = []
    for number, white, san in mentioned_moves(text):
        ok = (number, white, san) in numbered if number is not None else san in anywhere
        if not ok:
            bad.append(f"{number}{'.' if white else '...'}{san}" if number is not None else san)
    return list(dict.fromkeys(bad))


def positions(line: dict) -> list[tuple[chess.Board, float]]:
    """The position after each move of a line, and his win chance there."""
    board, out = chess.Board(), []
    for m in line["moves"]:
        board.push_uci(m["uci"])
        out.append((board.copy(stack=False), m["win"]))
    return out


def shared(a: dict, b: dict) -> int:
    """How many plies two lines have in common before they part."""
    pairs = zip(a["moves"], b["moves"], strict=False)
    return sum(1 for _ in itertools.takewhile(lambda p: p[0]["uci"] == p[1]["uci"], pairs))


def voice_for(side: str) -> facts.Voice:
    return facts.Voice(color_of(side), by_number=level.reads_numbers())


def untrue(text: str, about: list[tuple[chess.Board, float]], voice: facts.Voice) -> list[str]:
    """What `text` says about who has more or who is better that is true of none of these positions."""
    assert voice.player is not None
    # One point either way: a win chance beside a border between two words can be called by both.
    standings = [facts.standing(win + d, voice, voice.player) for _, win in about for d in (-1, 0, 1)]
    return proof.untrue(text, [board for board, _ in about], standings, voice.player)


def sentences(text: str) -> int:
    """Sentences in a note: full stops, question and exclamation marks not inside a move number like 3...d5."""
    plain = re.sub(r"\d+\s?(\.\.\.|…|\.)\s?", "", text)
    return len([s for s in re.split(r"[.!?]+(?:\s|$)", plain) if s.strip()])


# ---------- drafts kept for the coach ----------

_MAX_DRAFTS = 50
_drafts: OrderedDict[tuple[str, str], dict] = OrderedDict()  # by whose data it is from and its id
_drafts_lock = threading.Lock()


def keep_draft(found: dict) -> str:
    draft_id = state.new_id("draft")
    with _drafts_lock:
        _drafts[(str(data_dir()), draft_id)] = found
        while len(_drafts) > _MAX_DRAFTS:
            _drafts.popitem(last=False)
    return draft_id


def get_draft(draft_id: str) -> dict | None:
    with _drafts_lock:
        return _drafts.get((str(data_dir()), draft_id))


# ---------- making a lesson from a draft ----------


def apply_text(found: dict, title: str, intro: str, notes: list[dict], names: dict[str, str]) -> dict:
    """The draft with the coach's title, intro, notes and line names, checked; raises LessonError for the coach."""
    title = " ".join((title or "").split())
    intro = (intro or "").strip()
    if not title or len(title) > MAX_TITLE:
        raise LessonError(f"Give a title of at most {MAX_TITLE} characters.")
    if not intro or len(intro) > MAX_INTRO:
        raise LessonError(f"Give an intro of a few sentences, at most {MAX_INTRO} characters.")
    lines = [dict(line, moves=[dict(m) for m in line["moves"]]) for line in found["lines"]]
    by_id = {line["id"]: line for line in lines}
    for line_id, name in (names or {}).items():
        name = " ".join(str(name).split())
        if line_id not in by_id:
            raise LessonError(f"There is no line {line_id} in the draft.")
        if not name or len(name) > MAX_LINE_NAME:
            raise LessonError(f"A line name is at most {MAX_LINE_NAME} characters.")
        by_id[line_id]["name"] = name
    problems_found = []
    too_long = []
    for n in notes or []:
        line = by_id.get(str(n.get("line_id")))
        ply = n.get("ply")
        text = " ".join(str(n.get("note") or "").split())
        if line is None:
            raise LessonError(f"There is no line {n.get('line_id')} in the draft.")
        if not isinstance(ply, int) or not 1 <= ply <= len(line["moves"]):
            raise LessonError(f"Line {line['id']} has plies 1 to {len(line['moves'])}; ply {ply} is not one of them.")
        if not text or len(text) > MAX_NOTE:
            raise LessonError(f"A note is one or two short sentences, at most {MAX_NOTE} characters.")
        if sentences(text) > MAX_SENTENCES:
            too_long.append(f"{line['id']} ply {ply}")
        prefix = [m["uci"] for m in line["moves"][:ply]]
        for other in lines:  # a move shared by several lines carries the same note in each
            if [m["uci"] for m in other["moves"][:ply]] == prefix:
                other["moves"][ply - 1]["note"] = text
    voice, after = voice_for(found["side"]), {line["id"]: positions(line) for line in lines}
    # A note speaks of what its move leads to: now, after the answer, or at the end of the line.
    said = [("the intro", intro, [p for line in after.values() for p in line])] + [
        (f"the note on {line['id']} ply {i + 1}", m["note"], [*after[line["id"]][i : i + 2], after[line["id"]][-1]])
        for line in lines for i, m in enumerate(line["moves"]) if m["note"]
    ]  # fmt: skip
    false = []
    for where, text, about in said:
        if bad := unknown_mentions(text, lines):
            problems_found.append(f"{where} names {', '.join(bad)}")
        if bad := untrue(text, about, voice):
            at, win = about[0]
            so = f" After that move {facts.lead(at, voice)}, {facts.standing(win, voice, color_of(found['side']))}."
            is_so = "" if where == "the intro" else so
            false.append(f'{where} says "{bad[0]}", which is not so.{is_so}')
    if false:
        raise LessonError("Who has more and who is better must be as the draft has it: " + " ".join(false))
    if too_long:
        long = f"These notes have more than {MAX_SENTENCES} sentences: {', '.join(too_long)}."
        raise LessonError(long + (f" Also, {'; '.join(problems_found)}, not in the draft." if problems_found else ""))
    if problems_found:
        raise LessonError("Every move you name must be in the draft's lines, with its move number if you give one: "
                          + "; ".join(dict.fromkeys(problems_found)) + ".")  # fmt: skip
    return found | {"title": title, "intro": intro, "lines": lines}


def create(found: dict, title: str, intro: str, notes: list[dict], names: dict[str, str],
           session_id: str | None = None) -> dict:  # fmt: skip
    """Store a lesson from a draft with its puzzle set; returns the LessonSummary."""
    return store(apply_text(found, title, intro, notes, names), session_id)


def store(lesson: dict, session_id: str | None = None) -> dict:
    """Store a lesson that has its words, with its puzzle set; returns the LessonSummary."""
    bad = problems(lesson, openings.book())
    if bad:
        raise LessonError("The lesson failed validation: " + "; ".join(bad[:5]))
    lesson_id = state.new_id("lesson")
    set_id = build_puzzle_set(lesson, lesson_id, session_id)
    state.create_lesson(lesson_id, lesson, set_id, session_id)
    summary = state.get_lesson_summary(lesson_id)
    assert summary is not None
    return summary


def correct(lesson_id: str, title: str | None, intro: str | None, notes: list[dict]) -> str:
    """Change what a stored lesson says, held to the same checks as a new one; returns its title."""
    lesson = state.get_lesson(lesson_id)
    if lesson is None:
        raise LessonError(f"There is no lesson {lesson_id}.")
    lesson = apply_text(lesson, title or lesson["title"], intro or lesson["intro"], notes, {})
    state.save_lesson_text(lesson_id, lesson)
    return lesson["title"]


def read(lesson_id: str) -> dict | None:
    """A stored lesson in the API's Lesson shape, with his record worked out from his games now."""
    lesson = state.get_lesson(lesson_id)
    if lesson is None:
        return None
    record = None
    with contextlib.suppress(openings.BookMissingError):
        found = openings.book().by_name(lesson["opening"]["name"])
        if found is not None:
            record = your_record(lesson["lines"], found.uci, lesson["side"], openings.game_index(lesson["side"]))
    return lesson | {"your_record": record}


# ---------- the puzzle set ----------


def puzzles_for(lesson: dict, salt: str) -> tuple[list[dict], list[dict], str]:
    """Library puzzles tagged with the lesson's opening at his level, with him to solve as the lesson's side, and
    puzzles from his own games in the opening. Returns (library, own, the opening as the library tags it)."""
    name = lesson["opening"]["name"]
    variations, families = openings.library_tags(name)
    level = training.rating_band()
    library: list[dict] = []
    tagged = ""
    for tags in (variations, families):
        if not tags:
            continue
        for min_pop in (80, 50):
            found = queries.library_by_tags(tags, lesson["side"], *level, min_pop, LIBRARY_PUZZLES, salt)
            library += [p for p in found if p["id"] not in {q["id"] for q in library} and validate.is_valid(p)]
            if len(library) >= LIBRARY_PUZZLES:
                break
        if library:
            family = families[0].replace("_", " ") if families else ""
            tagged = tags[0].replace("_", " ")
            if family and tagged.startswith(f"{family} "):  # "Vienna_Game_Vienna_Gambit" is a family and a variation
                tagged = f"{family}: {tagged[len(family) + 1 :]}"
            break
    library = sorted(library[:LIBRARY_PUZZLES], key=lambda p: (p["rating"] or 0, p["id"]))
    own: list[dict] = []
    index = openings.game_index(lesson["side"])
    root = openings.book().by_name(name)
    if index is not None and root is not None:
        game_ids = sorted(index.games_at(key(board_after(root.uci))))
        own = [p for p in queries.my_puzzles_in_games(game_ids, OWN_PUZZLES * 3) if validate.is_valid(p)]
        seen_games: set[str] = set()
        picked = []
        for p in own:  # one puzzle per game, so the set does not show the same game twice
            if p["game"]["id"] not in seen_games:
                seen_games.add(p["game"]["id"])
                picked.append(p)
        own = picked[:OWN_PUZZLES]
    return library, own, tagged


def build_puzzle_set(lesson: dict, lesson_id: str, session_id: str | None) -> str | None:
    library, own, tagged = puzzles_for(lesson, lesson_id)
    if not library and not own:
        return None
    ordered = []
    for i in range(max(len(library), len(own))):
        ordered += library[i : i + 1] + own[i : i + 1]
    parts = []
    if library:
        low, high = min(p["rating"] for p in library), max(p["rating"] for p in library)
        parts.append(f"{len(library)} Lichess puzzles from {tagged} games, rated {low} to {high}")
    if own:
        parts.append(f"{len(own)} from your own games in this opening")
    you = "White" if lesson["side"] == "white" else "Black"
    rationale = f"{' and '.join(parts)}, all with you as {you}."
    summary = state.create_set(f"{lesson['title']}: puzzles"[:80], rationale, ordered, session_id)
    return summary["id"]

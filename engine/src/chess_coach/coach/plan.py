"""What a lesson on the board shows: its parts, each of them a line, with the moves the player is asked to find.

A plan comes from the opening book, a teaching note or any legal line, so it is there at once. What comes after an
opening and the trap that goes with it take Stockfish some seconds, and `finish` works them out later. A plan holds
moves and no words: `walks.py` finds those when a step is shown, for whoever is looking.
"""

import logging
import re
from dataclasses import dataclass

import chess
import chess.engine

from chess_coach import events, exchange, knowledge, lessons, level, notesearch, openings
from chess_coach.coach import board as practice
from chess_coach.coach import engine, ideas
from chess_coach.stockfish import MATE_CP, EngineFailedError, win_pct

log = logging.getLogger("chess_coach.plan")

DEPTH = 14  # enough to tell who is better, and quick enough to have the next part ready in time
SCAN_DEPTH = 12  # the captures of theirs, to find the one that loses
PROOF_DEPTH, PROOF_SECONDS = 18, 6.0  # what a slip runs into
AT_LEAST = 10  # moves by both sides that an opening is followed to
FOLLOWED = 4  # and at least this many past its own moves
MOST_MOVES = 40  # in a line somebody sends
LONG = 30  # a line this long is a game: it stops only where something is given up, and at mate
SLIP = 15.0  # points of win chance a slip gives away
WINNING = 65.0  # the player's win chance after it, at the least
LEAST_WON = 2  # by the answer to a slip, or it is no trap
MOST_LINES = 6  # of the notes that are looked at, for a position that many of them go through
USUAL = 3  # named lines of the book that go through a move: with fewer nobody can say that it is usual
LEAD = 3  # moves of a trap before the slip
LONGEST_PROOF = 7  # moves by both sides: a trap has to be seen through

PEOPLE = ("King's", "Queen's", "Bishop's")  # "The King's Gambit", but "Petrov's Defense"


class PlanError(ValueError):
    """Something that cannot be taught, in words the coach or the player can read."""


@dataclass(frozen=True)
class Step:
    """Moves `start` to `end` of a part, and whether the player is then asked for the one that follows."""

    start: int
    end: int
    asks: bool = False


def steps(part: dict, how: str, quick: bool = False) -> list[Step]:
    """A part cut into single ideas: their move and the player's answer to it. `how` decides what is asked, and
    `quick` begins an opening at the move it is about, for a player who knows the ones before it. So does a part that
    `leads` there: its first moves are only the way to what it shows."""
    moves, first = part["moves"], chess.Board(part["fen"]).turn
    mine = [i for i in range(len(moves)) if (first == (i % 2 == 0)) == (part["side"] == "white")]
    asked = {"watch": [], "you_play": mine, "together": part["asks"]}[how]
    ends = {i: True for i in asked}
    for i in [*(i + 1 for i in mine), len(moves)]:
        if i - 1 not in ends or i == len(moves):  # an answer goes with what comes after it
            ends.setdefault(i, False)
    if ((quick and part["id"] == "moves") or part.get("leads")) and part["asks"]:
        ends = {i: asks for i, asks in ends.items() if i >= part["asks"][0]}
    out, start = [], 0
    for end in sorted(ends):
        out.append(Step(start, end, ends[end]))
        start = end
    return out


# ---------- making one ----------


def _part(id: str, name: str, fen: str, moves: list[str] | None, side: str, **more) -> dict:
    out = {"id": id, "name": name, "fen": fen, "moves": moves, "side": side, "asks": [], "slip": None, "opens": None,
           "remarks": [], "says": [], "closes": None, "goal": None, "asked": None, "usual": False,
           "leads": False}  # fmt: skip
    return out | more


def _color(side: str) -> chess.Color:
    return chess.WHITE if side == "white" else chess.BLACK


def _asks(fen: str, moves: list[str], side: str, slip: int | None = None) -> list[int]:
    """The player's moves that can be found by looking, or else the first of them."""
    first = chess.Board(fen).turn
    told = ideas.line(fen, moves, _color(side))
    mine = [i for i in range(len(moves)) if (first == (i % 2 == 0)) == (side == "white") and i > (slip or -1)]
    if len(moves) > LONG:
        return [i for i in mine if told[i].gives or told[i].says.startswith("Checkmate")]
    return [i for i in mine if told[i].concrete] or mine[:1]


def find_opening(name: str) -> openings.Opening:
    """The opening a player means: by its full name, or the shortest line with all of their words in its name."""
    book = openings.fetched_book()
    if found := book.by_name(name):
        return found
    close, exact = book.search(name, limit=5)
    if exact:
        return close[0]
    hint = f" The closest are {'; '.join(o.name for o in close)}." if close else ""
    raise PlanError(f'The opening book has no "{name}".{hint}')


def named(text: str) -> openings.Opening | knowledge.Note | None:
    """The one thing with this name that can be shown on a board: an opening, or a note on something else."""
    shown, name = [n for n in knowledge.notes().values() if n.boards and _suits(n)], _title(text)
    notes = [n for n in shown if name == _title(n.title)]
    if len(notes) == 1:  # "the bishop" is a piece before it is a part of the names of openings
        return _taught(notes[0])
    asked, family = _telling(text), {}
    found, exact = openings.fetched_book().search(text, limit=50)
    for o in found if asked and exact else []:
        if asked == _telling(o.name) or asked in map(_telling, re.split("[:,]", o.name)):
            family.setdefault(_telling(o.name.split(":")[0]), o)
    if len(family) > 1 and asked not in family:  # every other opening has an Exchange Variation
        return None
    notes = notes or [n for n in shown if name in _names(n)]
    if len(notes) > 1:
        return None
    notes = notes or [n for n in shown if name in map(_short, _names(n))]
    if len(notes) == 1:
        return _taught(notes[0])
    return family.get(asked) or next(iter(family.values()), None)


def _taught(note: knowledge.Note) -> openings.Opening | knowledge.Note:
    return find_opening(note.opening) if note.opening else note


def _suits(note: knowledge.Note) -> bool:
    """How the pieces move is for somebody who is learning that. To anybody else "the rook" is how to use one."""
    return note.topic != knowledge.FIRST_STEPS or level.current().name in ("new", "beginner")


def _title(text: str) -> str:
    return notesearch.plain(text).removeprefix("the ").removesuffix("s")


def _names(note: knowledge.Note) -> set[str]:
    """What people call the thing a note is about: its title, either half of one with a colon, and its keywords."""
    return {_title(name) for name in (note.title, *note.title.split(":"), *note.keywords.split(","))}


def _short(name: str) -> str:
    """The Lucena for the Lucena position, the Evans for the Evans Gambit."""
    first, _, last = name.rpartition(" ")
    return first if last in ("position", "opening", "game", "defence", "gambit", "system") else name


def _telling(name: str) -> tuple[str, ...]:
    """The words that tell one opening from another: "Caro-Kann Advance" is the Caro-Kann Defense: Advance Variation."""
    return tuple(w for w in _words(name) if w not in openings.GENERIC - {"accepted", "declined"})


def _words(name: str) -> list[str]:
    words = [openings.norm(w) for w in re.split(r"[\s:,-]+", name)]
    return ["defense" if w == "defence" else w for w in words if w and w != "the"]


def _note_of(opening: openings.Opening) -> knowledge.Note | None:
    return next((n for n in knowledge.notes().values() if n.opening == opening.name), None)


def title_of(opening: openings.Opening) -> str:
    if note := _note_of(opening):
        return note.title
    name = opening.name.split(":")[-1].strip()
    owner = name.split()[0]
    return name if owner.endswith("'s") and owner not in PEOPLE else f"The {name}"


def of_opening(opening: openings.Opening, side: str | None = None) -> dict:
    side, moves = side or opening.mover, list(opening.uci)
    last = len(moves) - 1
    asks = [last] if side == opening.mover else []
    return {
        "title": title_of(opening), "opening": {"name": opening.name, "eco": opening.eco},
        "note": note.id if (note := _note_of(opening)) else None, "win": None,
        "parts": [
            _part("moves", "The moves", chess.STARTING_FEN, moves, side, asks=asks),
            _part("next", "What comes next", chess.STARTING_FEN, None, side),
        ],
    }  # fmt: skip


def of_note(note: knowledge.Note, side: str | None = None) -> dict:
    if note.opening:
        return of_opening(find_opening(note.opening), side or note.orientation)
    boards = note.boards[:1] if note.game else note.boards
    parts = [_of_board(note, b, n, side) for n, b in enumerate(boards, start=1)]
    if not parts:
        raise PlanError(f'The note "{note.title}" has nothing to show on a board.')
    if note.game:
        parts[0] |= _as_a_game(note, parts[0])
    elif len(parts) == 1:
        parts[0]["name"] = "The position"
    return {"title": note.title, "opening": None, "note": note.id, "win": None, "parts": parts}


def _as_a_game(note: knowledge.Note, part: dict) -> dict:
    """Who played it and who won. What the note says about its other boards is said when the game has passed them."""
    game, at = note.game, {b.fen(): n for n, b in enumerate(note.boards[0].positions)}
    remarks = [[at[b.positions[-1].fen()] - 1, b.text] for b in note.boards[1:] if b.positions[-1].fen() in at]
    won = {"1-0": "White won.", "0-1": "Black won."}.get(game["result"], "It was a draw.")
    return {
        "name": "The game", "remarks": remarks, "closes": f"That is the whole game. {won}",
        "opens": f"{game['white']} against {game['black']}, {game['event']}, {game['year']}.",
    }  # fmt: skip


def _of_board(note: knowledge.Note, shown: knowledge.Board, n: int, side: str | None) -> dict:
    """One board of a note. An ending is for the side that wins it or has to hold it, whoever is to move."""
    learner = "white" if shown.learner else "black"
    side = side or (note.orientation if note.topic in ("openings", "games") else learner)
    moves = [m["uci"] for m in shown.line] or ([shown.answer["uci"]] if shown.answer else [])
    more = {"goal": shown.result, "says": [list(s) for s in shown.says]} if side == learner else {}
    if shown.finds and side == learner:
        asks = list(shown.finds)
        more["leads"] = shown.start == chess.STARTING_FEN
    elif shown.ask:
        asks = [0]
    elif moves and not (shown.claim or "").startswith(("legal ", "illegal ")):
        asks = _asks(shown.start, moves, side)
    else:
        asks = []
    return _part(f"b{n}", shown.name or f"Position {n}", chess.Board(shown.start).fen(), moves, side, closes=shown.text,
                 asks=asks, asked=shown.ask, **more)  # fmt: skip


def of_boards(step: dict) -> dict:
    """The boards of a step of the path (`path.json`), each with one move to find."""
    parts = [
        _part(f"b{n}", f"Board {n}", b["fen"], [chess.Board(b["fen"]).parse_san(b["move"]).uci()],
              "white" if chess.Board(b["fen"]).turn else "black", asks=[0], asked=b["ask"], closes=b["says"])
        for n, b in enumerate(step.get("boards", ()), start=1)
    ]  # fmt: skip
    if not parts:
        raise PlanError(f'The step "{step["title"]}" has no boards of its own.')
    return {"title": step["title"], "opening": None, "note": None, "win": None, "step": step["id"], "parts": parts}


def of_line(fen: str, moves: list[str], title: str, side: str | None = None) -> dict:
    """Any legal line, its moves written either way."""
    if not 1 <= len(moves) <= MOST_MOVES:
        raise PlanError(f"A line has 1 to {MOST_MOVES} moves.")
    try:
        board = chess.Board(fen)
    except ValueError as err:
        raise PlanError("That is not a legal position.") from err
    if not board.is_valid():
        raise PlanError("That is not a legal position.")
    side, played, ucis = side or ("white" if board.turn else "black"), board.copy(), []
    for text in moves:
        try:
            ucis.append(practice.parse_move(played, text).uci())
        except ValueError as err:
            raise PlanError(f"{text} cannot be played there.") from err
        played.push_uci(ucis[-1])
    part = _part("moves", "The moves", board.fen(), ucis, side, asks=_asks(fen, ucis, side))
    return {"title": title, "opening": None, "note": None, "win": None, "parts": [part]}


# ---------- what takes Stockfish some time ----------


RESTED = (
    "Stockfish was resting when this lesson was made, so what usually comes next is not in it. Start it anew on "
    "another day for that."
)


def finished(plan: dict) -> bool:
    return all(p["moves"] is not None for p in plan["parts"])


def finish(plan: dict) -> dict:
    """The plan with what comes next, a trap and how good the opening is. A part with nothing to show goes away, and
    so do all that are open when Stockfish cannot be reached: the lesson then ends with the moves."""
    out = plan | {"parts": [p for p in plan["parts"] if p["moves"] is not None]}
    if plan["opening"] is None:
        return out
    opening, side = find_opening(plan["opening"]["name"]), plan["parts"][0]["side"]
    try:
        found = _Rest(opening, side, lessons.Evaluator(depth=DEPTH))
        out["win"] = round(found.win, 1)
        if main := found.follow():
            asks = _asks(found.fen, main, side)
            more = {"asks": asks, "usual": found.usual}
            out["parts"].append(_part("next", "What comes next", found.fen, main, side, **more))
        if other := found.other(main):
            moves, says = other
            asks = _asks(found.fen, moves, side)
            out["parts"].append(_part("other", "Another answer", found.fen, moves, side, asks=asks, closes=says))
        if moves := found.trap():
            fen, moves, slip = _nearer(found.fen, moves, found.slip)
            asks = _asks(fen, moves, side, slip)
            out["parts"].append(_part("trap", "A trap", fen, moves, side, asks=asks, slip=slip))
    except EngineFailedError as err:
        log.warning("the rest of a lesson could not be worked out: %s", err)
        if isinstance(err, engine.RestingError):  # no time of day in it: the lesson is kept, and may be read next week
            out["missing"] = RESTED
    return out


def _nearer(fen: str, moves: list[str], slip: int) -> tuple[str, list[str], int]:
    """A trap from two moves before the slip: what leads there was shown in the part before it."""
    skip = max(0, slip - LEAD)
    board = chess.Board(fen)
    for uci in moves[:skip]:
        board.push_uci(uci)
    return board.fen(), moves[skip:], slip - skip


class _Rest:
    """What comes after the moves of an opening."""

    def __init__(self, opening: openings.Opening, side: str, evaluator: lessons.Evaluator):
        self.opening, self.side, self.me, self.ev = opening, side, _color(side), evaluator
        self.board = lessons.board_after(opening.uci)
        self.fen = self.board.fen()
        self.win = evaluator.win(self.board, self.me)
        self.main: list[str] = []
        self.slip: int | None = None
        self.usual = False  # whether the main reply is what people play, and not only what somebody could
        self.from_notes = [(list(s.moves), s.says) for s in lessons.in_notes(self.board, opening)[:MOST_LINES]]

    def follow(self) -> list[str]:
        """The main reply and the best play after it, ending with a move of the player's."""
        line = next((line for line, _ in self.from_notes if self._slip_in(line) is None and self._keeps(line)), [])
        if len(self.opening.uci) >= lessons.MAX_PLIES:
            self.usual = bool(line)
            return line
        book, index = openings.book(), openings.game_index(self.side)
        drafter = lessons.Drafter(book, index, self.ev, self.opening, self.side, lessons.in_notes)
        seq = (*self.opening.uci, *line)
        board = lessons.board_after(seq)
        far = max(AT_LEAST, len(self.opening.uci) + FOLLOWED)
        while not board.is_game_over() and (len(seq) < far or board.turn == self.me):
            mine = board.turn == self.me
            choice = drafter.his_move(seq, board) if mine else drafter.reply(seq, board, main=True)
            seq += (choice.uci,)
            board.push_uci(choice.uci)
        self.main = list(seq[len(self.opening.uci) :])
        named = book.continuations(self.opening.uci)
        self.usual = bool(line) or any(named[uci] >= USUAL for uci in self.main[:1])
        return self.main

    def _keeps(self, line: list[str]) -> bool:
        """Whether the player stands no worse for it at the end: a note for one side shows the other's mistakes."""
        return self.ev.win(lessons.board_after((*self.opening.uci, *line)), self.me) > self.win - SLIP

    def other(self, main: list[str]) -> tuple[list[str], str] | None:
        """A note's line against another first answer of theirs, up to a move of the player's, and what it says."""
        if self.board.turn == self.me:
            return None
        for line, says in self.from_notes:
            line = line[: len(line) // 2 * 2]
            if line and line[:1] != main[:1] and self._slip_in(line) is None and self._keeps(line):
                return line, says
        return None

    def trap(self) -> list[str]:
        """A line in which they play a natural move that loses, and what it loses: a note's, or one found here."""
        for line, _ in self.from_notes:
            if (slip := self._slip_in(line)) is not None:
                self.slip = slip
                return line
        board = self.board.copy(stack=False)
        for i in range(len(self.main) + 1):
            if board.turn != self.me and not board.is_game_over():
                for move in _natural_slips(board, self.me, self.ev.win(board, self.me)):
                    if punished := _punished(board, move, self.me):
                        self.slip = i
                        return [*self.main[:i], move.uci(), *punished]
            if i < len(self.main):
                board.push_uci(self.main[i])
        return []

    def _slip_in(self, line: list[str]) -> int | None:
        """The move of theirs that gives the most away, when it gives enough and the player ends the line."""
        board, worst = self.board.copy(stack=False), (SLIP, None)
        for i, uci in enumerate(line):
            theirs = board.turn != self.me
            before = self.ev.win(board, self.me) if theirs else 0.0
            board.push_uci(uci)
            if theirs and i < len(line) - 1 and (after := self.ev.win(board, self.me)) >= WINNING:
                worst = max(worst, (after - before, i), key=lambda w: w[0])
        return worst[1]


def _natural_slips(board: chess.Board, me: chess.Color, before: float) -> list[chess.Move]:
    """Captures of theirs that lose, the dearest first. To take what is offered looks right to everybody, and a quiet
    move that happens to lose looks right only to the search that found it. `before` is the player's win chance."""

    def simply_lost(move: chess.Move) -> bool:
        after = board.copy(stack=False)
        after.push(move)
        return events._exchange_gain(after, move.to_square) > _taken(board, move)

    captures = [m for m in board.legal_moves if board.is_capture(m) and not simply_lost(m)]
    if not captures:
        return []
    limit = chess.engine.Limit(depth=SCAN_DEPTH)  # and no time, or a busy computer would find another trap
    infos = engine.analyse(board, limit, multipv=len(captures), root_moves=captures)
    win = {i["pv"][0]: win_pct(i["score"].pov(me).score(mate_score=MATE_CP)) for i in infos if i.get("pv")}
    found = [m for m in captures if win.get(m, 0.0) >= max(WINNING, before + SLIP)]
    return sorted(found, key=lambda m: (-_taken(board, m), -win[m], m.uci()))


def _taken(board: chess.Board, move: chess.Move) -> int:
    return events.EXCHANGE_VALUES.get(board.piece_type_at(move.to_square) or chess.PAWN, 0)


def _punished(board: chess.Board, slip: chess.Move, me: chess.Color) -> list[str]:
    """The player's best answer to a slip, as far as it takes to win something with it. Empty when it wins nothing
    that can be counted: a trap has to be seen to work."""
    after = board.copy(stack=False)
    after.push(slip)
    found = engine.analyse(after, chess.engine.Limit(depth=PROOF_DEPTH, time=PROOF_SECONDS))
    line = [m.uci() for m in found.get("pv", [])][:LONGEST_PROOF]
    end = after.copy(stack=False)
    for n, uci in enumerate(line, start=1):
        end.push_uci(uci)
        if end.is_checkmate():
            return line[:n]
    had = exchange.balance(board, me)
    for ply, at in exchange.settled(after, line):
        if exchange.balance(at, me) - had >= LEAST_WON:
            return line[: ply if ply % 2 else ply - 1]
    return []

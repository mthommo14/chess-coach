"""What the coach knows: short chess notes in `knowledge/<topic>/<note>.md`, one idea each, with boards to show.

A note starts with a small header:

- `title`, and `level`, who it is mostly for (LEVELS).
- `keywords`: other names for the idea and the words people ask with. Only the search reads them.
- `patterns` from classify.PATTERNS and `themes` in Lichess's names: the mistakes and the puzzles that go with it.
- `related`: the ids of other notes.
- `opening`: the name in the Lichess opening book. `side: black` turns the boards when the note is for Black.
- `game`: `White - Black | event | year | result`, with `source`, a public page that has the moves.

The text may have a `Moves:` line: an opening's own moves, or a whole game. A `## Boards` section holds lines of the
form `- FEN | claim | moves | text`, with the FEN (or `start`) in backquotes and the moves left out when there are none.
What a claim can be is in `_CLAIM`, and `check()` proves every one with the rules, an endgame tablebase or Stockfish.
The moves can carry what a lesson says and asks: `{...}` after a move is said with it, before the first one it opens the
board, and `!` marks a move to find. They are for the side that wins or holds an ending, and else for the side that has
the first move to find. Which other moves do as well in an ending is in `knowledge/endings.json`, which
`chess-coach knowledge --endings` writes from the tablebase. A board that claims `legal` or `illegal` only shows.
Where `{...}` says that a piece guards or protects another one, `problems()` looks whether it does (`_GUARDS`).
A lesson for somebody who has never played says everything in its own words, without the names of squares. Its boards
have `name: ...` and `ask: ...` before the text. The last sentence of `ask` is what to do, and it asks for one move.
A `## Practise` section says what to do with the idea.
A `## Remember` section is what a lesson on the idea ends with: what to look for, and when it fails.
An `## Asked` section holds what people ask about it: `- ` and the question, then the whole answer below it, in the
coach's voice and right for whoever asks. `coach/known.py` gives these answers word for word.

The notes are original writing, listed in NOTICE.md. `notesearch.py` finds them.
"""

import json
import re
import urllib.parse
import urllib.request
from dataclasses import dataclass
from functools import cached_property, lru_cache
from pathlib import Path

import chess
import chess.engine

from chess_coach import exchange
from chess_coach.config import USER_AGENT

ROOT = Path(__file__).with_name("knowledge")
ENDINGS = ROOT / "endings.json"
FIRST_STEPS = "first-steps"
# In the order to show them.
TOPICS = {
    FIRST_STEPS: (
        "From the very beginning",
        "Eight short lessons for somebody who has never played, in their order.",
    ),
    "rules": ("The rules", "How the game works, with the odd cases that surprise people."),
    "pieces": ("The pieces", "What each piece is good at, and what it is worth."),
    "tactics": ("Tactics", "How pieces win material or give mate."),
    "mates": ("Checkmate patterns", "The mating pictures worth knowing by sight."),
    "endgames": ("Endgames", "Endgame technique and the positions worth knowing by heart."),
    "strategy": ("Strategy", "What to do when nothing is forced."),
    "openings": ("Openings", "The ideas, traps and honest worth of each opening."),
    "time": ("The clock", "Using your time."),
    "training": ("Getting better", "Habits, routines and how to study."),
    "tournaments": ("Tournaments and ratings", "Playing over the board, ratings and titles."),
    "computers": ("Computers", "What the numbers and symbols on the screen mean."),
    "terms": ("Chess words", "Words that players and commentators use."),
    "games": ("Famous games", "Games to play through, and what each one teaches."),
    "people": ("Players and history", "Who the great players were, and where the game comes from."),
}
LEVELS = ("beginner", "everyone", "improver", "club", "expert")  # in the order a topic shows its notes

_HEADER = re.compile(r"^([a-z]+): (.+)$")
_BOARD = re.compile(r"^- `([^`]+)` \| (.+)$")
_MOVES = re.compile(r"^Moves: (.+)$", re.M)
_NUMBER = re.compile(r"^\d+\.+")
_TOKEN = re.compile(r"\{([^}]*)\}|(\S+)")
_SENTENCE = re.compile(r".+?[.!?](?=\s|$)")
_FIELDS = {"title", "level", "keywords", "patterns", "themes", "related", "opening", "side", "game", "source"}
_SECTIONS = {"Asked", "Boards", "Practise", "Remember"}
_MOST_WORDS = 60  # in an answer: the most the coach says without being asked for more

# What a board can claim. `win`, `draw` and `loss` are for the side to move at the start, and must still be true after
# the moves. `best` and `mate in` are about the start, `legal` and `illegal` name a move there, and the rest is about
# the end. After `best` comes the move of the note, and with `or` each other move that is as good.
_STANDING = {"white winning": "White is winning", "white better": "White is better", "equal": "About equal",
             "black better": "Black is better", "black winning": "Black is winning"}  # fmt: skip
_CLAIM = re.compile(
    r"best \S+(?: or \S+)*|win|draw|loss|mate in \d+|mate|stalemate|dead|legal \S+|illegal \S+|" + "|".join(_STANDING)
)

_PIECE = "|".join(chess.PIECE_NAMES[1:])
# "The king comes to protect it", but not "nothing guards it" or "they have to guard it", which say that nobody does.
_GUARDS = re.compile(
    rf"\b(?:it|(?:an?|another|the|your|their) ({_PIECE})) (?:comes to )?(?:guard|protect)s? "
    rf"(?:it|(?:the|your|their) ({_PIECE}))\b",
    re.I,
)


@dataclass(frozen=True)
class Board:
    """A position of a note, or a line to play through from it."""

    start: str  # FEN
    claim: str | None  # None for an opening's own moves and for a whole game
    moves: tuple[str, ...]  # SAN
    text: str
    name: str | None = None
    ask: str | None = None  # what to say before the move, which is then the player's to find
    finds: tuple[int, ...] = ()  # the places of the moves marked with `!`
    says: tuple[tuple[int, str], ...] = ()  # what is said with the move at a place, and at -1 before the first

    @cached_property
    def positions(self) -> list[chess.Board]:
        """Every position, from the start to the end of the moves. Raises ValueError on an illegal move."""
        board = chess.Board(self.start)
        out = [board.copy(stack=False)]
        for san in self.moves:
            board.push_san(san)
            out.append(board.copy(stack=False))
        return out

    @cached_property
    def line(self) -> list[dict]:
        """The moves as the API gives them."""
        return [_move(b, san) for b, san in zip(self.positions, self.moves, strict=False)]

    @property
    def result(self) -> str | None:
        """What an ending is for `learner`: `win` or `draw`."""
        return {"win": "win", "loss": "win", "draw": "draw"}.get(self.claim or "")

    @property
    def learner(self) -> chess.Color:
        """Who has something to do here: who wins, or in a draw who has less and must hold, or who has a move to find,
        or else who is to move.

        On a board where nobody can move any more it is who made the last move.
        """
        first = self.positions[0]
        if not any(first.legal_moves):
            return not first.turn
        if self.finds and not self.result:
            return self.positions[self.finds[0]].turn
        if self.claim == "draw" and (more := exchange.balance(first, first.turn)):
            return first.turn if more < 0 else not first.turn
        return first.turn != (self.claim == "loss")

    @property
    def answer(self) -> dict | None:
        """The move to find, when the board asks for one or claims a best move."""
        if self.ask:
            return self.line[0]
        return _move(self.positions[0], self._best[0]) if self._best else None

    @property
    def as_good(self) -> list[dict]:
        """The other moves that are right too: those that the claim names after `or`, and every other mate."""
        if not self.answer:
            return []
        first, out = self.positions[0], [_move(self.positions[0], san) for san in self._best[1:]]
        if _mates(first, chess.Move.from_uci(self.answer["uci"])):
            out += [_move(first, first.san(m)) for m in first.legal_moves if _mates(first, m)]
        return [m for at, m in enumerate(out) if m != self.answer and m not in out[:at]]

    @property
    def _best(self) -> list[str]:
        return self.claim.removeprefix("best ").split(" or ") if self.claim and self.claim.startswith("best ") else []

    @property
    def _named(self) -> str:
        return self.claim.split()[-1]

    @property
    def verdict(self) -> str | None:
        """What the board shows, in a few words."""
        if self.claim is None or self.answer:
            return None
        mover, other = ("White", "Black") if self.positions[0].turn else ("Black", "White")
        if self.claim.startswith("mate in "):
            return f"{mover} mates in {self._named}"
        if self.claim.startswith("legal "):
            return f"{self._named} is allowed"
        if self.claim.startswith("illegal "):
            return f"{self._named} is not allowed"
        return _STANDING.get(self.claim) or {
            "win": f"{mover} wins", "loss": f"{other} wins", "draw": "Draw", "mate": "Checkmate",
            "stalemate": "Stalemate", "dead": "Draw: neither side can give mate",
        }[self.claim]  # fmt: skip


def _move(board: chess.Board, san: str) -> dict:
    move = board.parse_san(san)
    return {"uci": move.uci(), "san": board.san(move)}


def _mates(board: chess.Board, move: chess.Move) -> bool:
    after = board.copy(stack=False)
    after.push(move)
    return after.is_checkmate()


@dataclass(frozen=True)
class Note:
    id: str  # "<topic>/<file name>"
    topic: str
    header: dict[str, str]
    body: str

    @property
    def title(self) -> str:
        return self.header["title"]

    @property
    def level(self) -> str:
        return self.header["level"]

    @property
    def keywords(self) -> str:
        return self.header.get("keywords", "")

    @property
    def opening(self) -> str | None:
        return self.header.get("opening")

    @property
    def orientation(self) -> str:
        return self.header.get("side", "white")

    @cached_property
    def patterns(self) -> tuple[str, ...]:
        return _split(self.header.get("patterns", ""))

    @cached_property
    def themes(self) -> tuple[str, ...]:
        return _split(self.header.get("themes", ""))

    @cached_property
    def related(self) -> tuple[str, ...]:
        return _split(self.header.get("related", ""))

    @property
    def game(self) -> dict | None:
        """The players and the event of a famous game."""
        if "game" not in self.header:
            return None
        players, event, year, result = (p.strip() for p in self.header["game"].split("|"))
        white, black = players.split(" - ")
        return {"white": white, "black": black, "event": event, "year": int(year), "result": result,
                "source": self.header.get("source")}  # fmt: skip

    @cached_property
    def _sections(self) -> dict[str, str]:
        """The parts of the body by heading; the text before the first heading is under ''."""
        first, *rest = re.split(r"^## ", self.body, flags=re.M)
        return {"": first.strip()} | {h.strip(): t.strip() for h, _, t in (part.partition("\n") for part in rest)}

    @cached_property
    def text(self) -> str:
        return _MOVES.sub("", self._sections[""]).strip()

    @property
    def practise(self) -> str | None:
        return self._sections.get("Practise")

    @property
    def remember(self) -> str:
        return " ".join(self._sections.get("Remember", "").split())

    @cached_property
    def asked(self) -> list[tuple[str, str]]:
        """The questions people ask about it, each with its answer."""
        found = re.split(r"^- ", self._sections.get("Asked", ""), flags=re.M)[1:]
        return [(q.strip(), " ".join(a.split())) for q, _, a in (part.partition("\n") for part in found)]

    @property
    def about(self) -> str:
        """The first sentence."""
        first = self.text.splitlines()[0] if self.text else ""
        found = _SENTENCE.match(first)
        return found.group() if found else first

    @property
    def moves(self) -> tuple[str, ...]:
        found = _MOVES.search(self.body)
        return _sans(found.group(1)) if found else ()

    @cached_property
    def boards(self) -> list[Board]:
        """The note's own moves first, then its boards."""
        own = [Board(chess.STARTING_FEN, None, self.moves, self.title)] if self.moves else []
        return own + [_board(ln) for ln in self._sections.get("Boards", "").splitlines()]


def _split(text: str) -> tuple[str, ...]:
    return tuple(t.strip() for t in text.split(",") if t.strip())


def _sans(text: str) -> tuple[str, ...]:
    """'1.e4 e5 2.Nf3' -> ('e4', 'e5', 'Nf3')."""
    return tuple(t for t in (_NUMBER.sub("", token) for token in text.split()) if t)


def _lesson(text: str) -> dict:
    """'{Cut it off.} 1.Rf1+! Kg7 {And now?}' -> its moves, with the ones to find and what is said with them."""
    sans, finds, says = [], [], []
    for remark, token in _TOKEN.findall(text):
        if remark:
            says.append((len(sans) - 1, remark.strip()))
        elif san := _NUMBER.sub("", token):
            if san.endswith("!"):
                finds.append(len(sans))
            sans.append(san.rstrip("!"))
    return {"moves": tuple(sans), "finds": tuple(finds), "says": tuple(says)}


def _board(line: str) -> Board:
    found = _BOARD.match(line)
    if not found:
        raise ValueError(f"not a board: {line}")
    claim, *moves, text = found.group(2).split(" | ")
    said = {k: moves.pop().removeprefix(f"{k}: ") for k in ("ask", "name") if moves and moves[-1].startswith(f"{k}: ")}
    start = chess.STARTING_FEN if found.group(1) == "start" else found.group(1)
    return Board(start, claim, text=text, **(_lesson(moves[0]) if moves else {"moves": ()}), **said)


def _read(path: Path) -> Note:
    _, header, body = path.read_text(encoding="utf-8").split("---\n", 2)
    fields = {}
    for line in header.strip().splitlines():
        found = _HEADER.match(line)
        if not found or found.group(1) not in _FIELDS:
            raise ValueError(f"{path}: {line!r} is not a field of a note")
        fields[found.group(1)] = found.group(2).strip()
    topic = path.parent.name
    return Note(f"{topic}/{path.stem}", topic, fields, body.strip())


@lru_cache(maxsize=1)
def notes() -> dict[str, Note]:
    """Every note by id, in the order to show them: by topic, then who they are for, then title. The first lessons
    have their place in their id."""
    found = map(_read, ROOT.glob("*/*.md"))
    topics = list(TOPICS)

    def place(n: Note) -> tuple:
        return topics.index(n.topic), LEVELS.index(n.level), n.id if n.topic == FIRST_STEPS else n.title

    return {n.id: n for n in sorted(found, key=place)}


@lru_cache(maxsize=1)
def _endings() -> dict[str, str]:
    return json.loads(ENDINGS.read_text(encoding="utf-8")) if ENDINGS.exists() else {}


def as_good(board: chess.Board) -> frozenset[str] | None:
    """The moves (UCI) that keep the result of an ending that a lesson asks about, or None for any other position."""
    found = _endings().get(board.epd())
    return frozenset(found.split()) if found else None


# ---------- proving the notes ----------

WIN_CP, EDGE_CP = 300, 60  # a win, and where "about equal" ends
SAME_CP = 15  # a move this close to the engine's choice is as good
SLACK_CP = 20  # a score moves this much from one search to the next, so a claim this near its limit still holds
DEPTH = 22
TABLEBASE_PIECES = 7
TABLEBASE = "https://tablebase.lichess.ovh/standard?"


def problems(note: Note) -> list[str]:
    """What is wrong with a note without asking the engine: names, moves that cannot be played, and rules."""
    from chess_coach.classify import PATTERNS

    out = [f"unknown pattern {p}" for p in note.patterns if p not in PATTERNS]
    out += [f"unknown note {i}" for i in note.related if i not in notes() or i == note.id]
    out += [f"unknown section {s}" for s in note._sections if s and s not in _SECTIONS]
    if not note.text:
        out.append("no text")
    for question, answer in note.asked:
        if not question.rstrip().endswith((".", "?")) or not 0 < len(answer.split()) <= _MOST_WORDS:
            out.append(f"asked without a whole answer: {question}")
    if note.orientation not in ("white", "black"):
        out.append(f"unknown side {note.orientation}")
    if (note.topic == "games") != (note.game is not None and bool(note.header.get("source")) and bool(note.moves)):
        out.append("a famous game needs its players, moves and source")
    try:
        boards = note.boards
    except ValueError as err:
        return [*out, str(err)]
    for board in boards:
        try:
            out += _wrong(board)
        except ValueError as err:
            out.append(f"{board.start}: {err}")
    return out


def _wrong(board: Board) -> list[str]:
    """What the rules alone say against a board."""
    first, last = board.positions[0], board.positions[-1]
    if not first.is_valid():
        return [f"{board.start} is not a legal position"]
    if signs := [
        f"{san} should be {m['san']}" for san, m in zip(board.moves, board.line, strict=True) if san != m["san"]
    ]:
        return signs
    if board.claim is None:
        return []
    if not _CLAIM.fullmatch(board.claim):
        return [f"unknown claim {board.claim}"]
    ok = True
    if board.claim in ("mate", "stalemate", "dead"):
        ends = {"mate": last.is_checkmate, "stalemate": last.is_stalemate, "dead": last.is_insufficient_material}
        ok = ends[board.claim]()
    elif board.claim.startswith("illegal "):
        try:
            first.parse_san(board._named)
            ok = False
        except chess.IllegalMoveError:
            pass
    elif board.claim.startswith("legal "):
        first.parse_san(board._named)
    for san in board._best:
        first.parse_san(san)
    if board.claim.startswith("best ") and board.moves and board.line[0] != board.answer:
        ok = False
    for at in board.finds:
        if board.positions[at].turn != board.learner:
            return [f"{board.start} asks for {board.moves[at]}, which is not the learner's move"]
    for b, move in _asked(board):
        if move not in (as_good(b) or ()):
            return [f"endings.json does not have {move} at {b.fen()}: run chess-coach knowledge --endings"]
    if board.ask and len(board.moves) != 1:
        return [f"{board.start} asks for one move and has {len(board.moves)}"]
    if untrue := _unguarded(board):
        return [f"{board.start} says {said!r}, which is not so at {fen}" for said, fen in untrue]
    return [] if ok else [f"{board.start} is not {board.claim}"]


def _unguarded(board: Board) -> list[tuple[str, str]]:
    """The words of a line that say that a piece guards another one when it does not, each with its position."""
    out = []
    for at, said in board.says:
        now = board.positions[at + 1]
        for found in _GUARDS.finditer(said):
            by, to = (name and chess.PIECE_NAMES.index(name.lower()) for name in found.groups())
            # Which piece "it" is, the words do not say: here one that is attacked, or else nobody would guard it.
            meant = [
                (square, piece.color) for square, piece in now.piece_map().items()
                if (piece.piece_type == to if to else now.is_attacked_by(not piece.color, square))
            ]  # fmt: skip
            guards = {now.piece_type_at(g) for square, color in meant for g in now.attackers(color, square)}
            if not (by in guards if by else guards):
                out.append((found.group(), now.fen()))
    return out


def _small(board: chess.Board) -> bool:
    return len(board.piece_map()) <= TABLEBASE_PIECES and not board.is_game_over()


def _asked(board: Board) -> list[tuple[chess.Board, str]]:
    """The positions of an ending in which a lesson can ask for a move, small enough for the tablebase, and the move."""
    if not board.result:
        return []
    return [(b, m["uci"]) for b, m in zip(board.positions, board.line, strict=False)
            if b.turn == board.learner and _small(b)]  # fmt: skip


@lru_cache(maxsize=2000)
def _tablebase(fen: str) -> dict:
    """`category`, win, draw or loss for the side to move with perfect play, and the same for the other side after each
    of its `moves`, from the tablebase that Lichess serves to everyone.

    An engine sees no win in some won endgames, and a plus in some drawn ones.
    """
    asked = urllib.request.Request(TABLEBASE + urllib.parse.urlencode({"fen": fen}), headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(asked, timeout=30) as answer:
        return json.load(answer)


_OTHER = {"win": "loss", "loss": "win", "draw": "draw"}


def _keeping(board: chess.Board) -> list[str]:
    """Every move that keeps the result, by the tablebase."""
    found = _tablebase(board.fen())
    return sorted(m["uci"] for m in found["moves"] if _OTHER.get(m["category"]) == found["category"])


def write_endings() -> None:
    """Asks the tablebase about every position that a lesson on an ending can ask for a move in."""
    asked = {b.epd(): b for n in notes().values() for board in n.boards for b, _ in _asked(board)}
    kept = {epd: " ".join(_keeping(b)) for epd, b in sorted(asked.items())}
    ENDINGS.write_text(json.dumps(kept, indent=1) + "\n", encoding="utf-8", newline="\n")
    _endings.cache_clear()


def check(engine: chess.engine.SimpleEngine, note: Note, depth: int = DEPTH) -> list[str]:
    """What Stockfish disagrees with in a note's boards."""
    found = ((b, _disagrees(engine, b, depth)) for b in note.boards if b.claim)
    return [f"{note.id}: {b.start} {' '.join(b.moves)} claims {b.claim}, but {why}" for b, why in found if why]


def _disagrees(engine: chess.engine.SimpleEngine, board: Board, depth: int) -> str | None:
    first, last = board.positions[0], board.positions[-1]

    def look(at: chess.Board, **only) -> chess.engine.InfoDict:
        return engine.analyse(at, chess.engine.Limit(depth=depth), **only)

    def score(at: chess.Board, pov: chess.Color, **only) -> int:
        if at.is_game_over():
            result = at.outcome().winner
            return 0 if result is None else 10_000 if result == pov else -10_000
        return look(at, **only)["score"].pov(pov).score(mate_score=10_000)

    if board.claim.startswith("best "):
        found = look(first)
        best = found["score"].pov(first.turn).score(mate_score=10_000)
        for want in map(first.parse_san, board._best):
            if found["pv"][0] != want and score(first, first.turn, root_moves=[want]) < best - SAME_CP:
                return f"the best move is {first.san(found['pv'][0])}"
        return None
    if board.claim.startswith("mate in "):
        mate = look(first)["score"].pov(first.turn).mate()
        return None if mate == int(board._named) else f"Stockfish says mate in {mate}"
    if board.claim in _OTHER:
        for now in board.positions:
            if _small(now):
                known = _tablebase(now.fen())["category"]
                if known != (board.claim if now.turn == first.turn else _OTHER[board.claim]):
                    return f"the tablebase says {known} at {now.fen()}"
                continue
            cp = score(now, first.turn)
            if not {"win": cp >= WIN_CP, "loss": cp <= -WIN_CP, "draw": abs(cp) <= EDGE_CP}[board.claim]:
                return f"the score is {cp / 100:+.2f} at {now.fen()}"
        for at, _ in _asked(board):
            if as_good(at) != frozenset(_keeping(at)):
                return f"endings.json is not what the tablebase says at {at.fen()}: run it again with --endings"
    if board.claim in _STANDING:
        cp = score(last, chess.WHITE)
        side = -cp if board.claim.startswith("black") else cp
        low, high = {"equal": (-EDGE_CP, EDGE_CP), "better": (EDGE_CP, WIN_CP), "winning": (WIN_CP, 10_000)}[
            board._named
        ]
        if not low - SLACK_CP <= side <= high + SLACK_CP:
            return f"the score for White is {cp / 100:+.2f}"
    return None


def run(only: str = "", endings: bool = False) -> None:
    """`chess-coach knowledge`: check every note whose id starts with `only`, with Stockfish and a tablebase. With
    `endings` the moves that keep the result of an ending are written down first."""
    from chess_coach import stockfish

    if endings:
        write_endings()
    chosen = [n for n in notes().values() if n.id.startswith(only)]
    bad = [f"{n.id}: {p}" for n in chosen for p in problems(n)]
    if not bad:  # Stockfish cannot look at a position that is not legal
        engine = stockfish.Engine()
        try:
            for n in chosen:
                bad += check(engine, n)
        finally:
            engine.quit()
    boards = sum(len(n.boards) for n in chosen)
    print(f"{len(chosen)} notes, {boards} boards checked, {len(bad)} problems")
    for line in bad:
        print(f"  {line}")
    if bad:
        raise SystemExit(1)

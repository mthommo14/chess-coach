"""What the player has drawn on the board: arrows, marked squares and red crosses (`BoardState.drawn` in docs/api.md).

"What about this?" with an arrow on the board is a question about a move, so the coach is told which move it is and what
Stockfish says of it. Several arrows are a plan (`planned.py`), and a mark or a cross asks about a square (`marked.py`).
Where the player has a move to find, all of that could give the answer away, and is left out.
"""

import logging
import re
from collections.abc import Callable, Iterator
from functools import partial

import chess

from chess_coach import level
from chess_coach.coach import board as practice
from chess_coach.coach import explain, facts, marked, planned, stands
from chess_coach.coach.unsolved import TRY_IT, try_it
from chess_coach.words import numbered

log = logging.getLogger(__name__)

CHECKED = 2  # moves checked one by one with Stockfish, the newest ones, because the player is waiting

_NOT_IT = r"(?! (?:opening|game|puzzle|position|lesson|line|set|note|goal|week|month|year)s?\b)"
_POINTS = re.compile(
    rf"\b(?:this|that)\b{_NOT_IT}"
    r"|\b(?:these|those|here|there|arrows?|drew|drawn|instead)\b|\b(?:why not|what if|(?:what|how) about)\b"
    r"|\b(?:is|was|does|would|will|can|should) (?:it|i) (?:\w+ )?(?:good|bad|better|worse|work|lose|win|play|do)\b",
    re.I,
)  # fmt: skip
# A mark is no move, so with nothing but marks on the board "what should I play here?" is about the whole position.
_POINTS_AT_A_MARK = re.compile(
    r"\b(?:this|that|these|those) (?:\w+ )?(?:squares?|pawns?|knights?|bishops?|rooks?|queens?|kings?|pieces?|files?"
    r"|holes?|spots?|areas?|marks?|circles?|cross(?:es)?|weakness(?:es)?)\b"
    r"|\b(?:drew|drawn|marked|circled|crossed)\b|\bget(?:ting)? rid of\b"
    rf"|\b(?:what|how) about (?:(?:this|that)\b{_NOT_IT}|these|those|it\b|here|there)"
    r"|\bwhat do you think(?: (?:of|about) (?:this|that|these|those|it))?\W*$"
    r"|\b(?:is|are|can (?:i|they)|should i|how do i|why (?:is|are)) (?:\w+ ){0,2}(?:this|that|these|those) (?:\w+ )?"
    r"(?:weak|strong|safe|guarded|defended|attacked|pinned|passed|isolated|backward)\b"
    r"|^\W*(?:(?:and|so|why|ok) )*(?:this|that|these|those|here|there)(?: one)?\W*$", re.I
)  # fmt: skip


# Asks what to think of the drawing and nothing more, which has its answer in ready words.
_IT = r"(?:this|that|these|those|it)"
_KIND = r"(?: (?:plan|idea|move|squares?|pieces?|pawn|knight|bishop|rook|queen|king|one|drawing))?"
_PLAINLY = re.compile(
    r"\W*(?:(?:so|and|ok(?:ay)?|hey|coach|but|well|then)\W+)*(?:"
    rf"what do you think(?: (?:of|about) (?:{_IT}|my){_KIND})?|(?:what|how) about (?:{_IT}|here){_KIND}"
    rf"|(?:what|how) about getting rid of {_IT}{_KIND}"
    rf"|(?:is|are|was) {_IT}{_KIND} (?:any |a |an )?(?:good|ok(?:ay)?|weak|sound|possible|bad){_KIND}"
    rf"|(?:does|would|will|can) {_IT}{_KIND} work|(?:{_IT}|here){_KIND}|why not(?: {_IT})?{_KIND}"
    r"|(?:a )?good (?:plan|idea|move))(?:\W+(?:then|here|now|instead|coach))*\W*", re.I
)  # fmt: skip
# Asks of a move they have to find whether it is the one, in whatever words.
_IS_IT_RIGHT = re.compile(
    r"\b(?:is|was|does|would|will|can|could|should|did) (?:this|that|it|these|those|i|my|the)\b"
    r"|\b(?:better|best|right|correct|wrong|good|win(?:s|ning)?|works?|close)\b", re.I
)  # fmt: skip
_NOT_THE_MARKS = "While you are solving I say nothing about what goes on there."
_TRY_MARKS = f"{_NOT_THE_MARKS} Try your idea on the board, or ask me for a clue."


def meant(message: str, parsed: practice.BoardState) -> bool:
    """Whether the message speaks of what is drawn: "why not this?", "does it work?". "What are my chances here?" is
    about the position, which the board shows a number for."""
    if stands.of_the_position(message):
        return False
    if parsed.arrows:
        return bool(_POINTS.search(message))
    return bool((parsed.squares or parsed.crosses) and _POINTS_AT_A_MARK.search(message))


def moves(parsed: practice.BoardState) -> list[chess.Move]:
    """The arrows that are legal moves now, the newest first."""
    found = (planned.move(parsed.screen, arrow) for arrow in reversed(parsed.arrows))
    return list(dict.fromkeys(move for move in found if move))


def to_check(parsed: practice.BoardState) -> list[chess.Move]:
    """The moves that are looked at one by one, when the arrows are no plan."""
    return [] if practice.asks_for_a_move(parsed) or _plan(parsed) else moves(parsed)[:CHECKED]


def looks(parsed: practice.BoardState) -> list[tuple[str, dict]]:
    """The tools that show the answer on the board, with what they are asked (`first.py`)."""
    if practice.asks_for_a_move(parsed):
        return []
    screen, voice = parsed.screen, _voice(parsed)
    if plan := _plan(parsed):
        return [("show_line", planned.shown(plan, voice) | {"orientation": parsed.orientation})]
    if checked := to_check(parsed):
        # Two moves of one piece are both explained, and the board ends with the one drawn last.
        wanted = checked if planned.choice(screen, parsed.arrows) else checked[:1]
        return [_explain(screen, move) for move in reversed(wanted)]
    if parsed.arrows:
        return []
    if len(parsed.crosses) == 1 and not parsed.squares and (move := marked.way(screen, parsed.crosses[0], gone=True)):
        return [_explain(screen, move)]
    squares = [*parsed.squares, *parsed.crosses]
    return [("show_position", marked.shown(screen, squares, voice) | {"orientation": parsed.orientation})]


def describe(
    parsed: practice.BoardState, voice: facts.Voice, session_id: str | None, *, check: bool = True
) -> list[str]:
    """The drawing in words, for the coach. Without `check` nothing is said of what Stockfish thinks of it."""
    kept = practice.asks_for_a_move(parsed) or practice.is_solving(session_id, parsed.screen)
    plan = _plan(parsed) if check and not kept else None
    out = [*_the_arrows(parsed, voice, plan=plan is not None, kept=kept), *_the_marks(parsed, voice)]
    if not out or not check:
        return out
    found = [] if kept else list(_looked_at(parsed, plan, voice, session_id))
    unsolved = practice.unsolved_of(session_id)
    if kept or (unsolved and unsolved.told_by(found)):  # the puzzle may wait beneath the board they drew on
        first = practice.to_do_first(parsed)
        do = (
            f'The board takes no move now, so say this: "{first}"'
            if first
            else "Ask the player to try it on the board."
        )
        return [*out, f"There is a move to find here, so nothing was checked for what they drew. {do} Do not say "
                      "whether it is right or whether it is the right piece, not in a clue either, and nothing about "
                      "what could be taken, attacked or won there."]  # fmt: skip
    return [*out, *found]


def answer(message: str, parsed: practice.BoardState, session_id: str | None) -> str:
    """The whole answer in ready words, for a model that would add a wrong reason of its own (`ready.py`). Empty when
    they ask for more than what to think of it, and for a single move, which `ready.py` answers itself."""
    if not (parsed.arrows or parsed.squares or parsed.crosses):
        return ""
    plainly, unsolved = _PLAINLY.fullmatch(message), practice.unsolved_of(session_id)
    if practice.asks_for_a_move(parsed) or practice.is_solving(session_id, parsed.screen):
        if not plainly and not (meant(message, parsed) and _IS_IT_RIGHT.search(message)):
            return ""
        first = practice.to_do_first(parsed)
        if parsed.arrows:
            return try_it(first)
        return f"{first} {_NOT_THE_MARKS}" if first else _TRY_MARKS
    if not plainly:
        return ""
    voice = facts.Voice(practice.player_side(session_id), by_number=level.reads_numbers())
    said = " ".join(_safely(partial(_answer, parsed, voice, session_id)))
    return TRY_IT if unsolved and unsolved.told_by(said) else said


def _answer(parsed: practice.BoardState, voice: facts.Voice, session_id: str | None) -> list[str]:
    screen, marks = parsed.screen, [*parsed.squares, *parsed.crosses]
    if plan := _plan(parsed):
        # With a plan the marks are beside the point, unless they are few enough to say a word about.
        return [planned.answer(plan, voice, session_id), *(_of_a_mark(parsed, s, voice) for s in marks[:1])]
    if threat := _threat(screen, parsed.arrows[0]) if len(parsed.arrows) == 1 else None:
        best = explain._search(screen, explain.EXTEND_DEPTH)["pv"][0]
        turn = "It is your move" if screen.turn == voice.player else f"It is {practice.side(screen)}'s move"
        return [f"{turn}, and {numbered(screen.fen(), [best.uci()])} is the best one. If {voice.who(threat[0].turn)} "
                f"could move now: {_explained(*threat, session_id, supposed=True)}"]  # fmt: skip
    if parsed.arrows:
        return []
    if len(marks) > 2:
        return [marked.at_a_glance(screen, marks, voice)]
    said = [_of_a_mark(parsed, square, voice) for square in marks]
    if len(marks) > 1:
        return [*said, *filter(None, [marked.together(screen, marks, voice)])]
    move = marked.way(screen, marks[0], gone=bool(parsed.crosses))
    if move is None:
        return [*said, f"No move {_what_for(parsed)} now."] if parsed.crosses else said
    named = numbered(screen.fen(), [move.uci()])
    why = facts.about_it(_explained(screen, move, session_id), named)
    return [*said, f"The best move that {_what_for(parsed)} is {named}. {why}", *_then(screen, move, why, voice)]


def _of_a_mark(parsed: practice.BoardState, square: chess.Square, voice: facts.Voice) -> str:
    gone = marked.without(parsed.screen, square, voice) if square in parsed.crosses else ""
    return gone or marked.about(parsed.screen, square, voice)


def _the_arrows(parsed: practice.BoardState, voice: facts.Voice, *, plan: bool, kept: bool) -> list[str]:
    """`kept` leaves out that a move is mate, which would say that it is right."""
    if not parsed.arrows:
        return []
    arrows = list(dict.fromkeys(parsed.arrows))
    if plan or _reads_as_a_plan(parsed):
        steps = zip(planned.in_order(parsed.screen, arrows), arrows, strict=True)
        named = [_in_a_plan(b, arrow) for b, arrow in steps]
        if len(named) == 1:
            return [f"The player has drawn an arrow {named[0]}: their next move, once the other side has moved."]
        told = "; ".join(f"{i}. {one}" for i, one in enumerate(named, 1))
        return ['The player has drawn arrows on the position on screen, and "this" and "here" mean them. They are one '
                f"plan, in the order they were drawn: {told}."]  # fmt: skip
    told = "; ".join(_arrow(parsed.screen, *arrow, voice) for arrow in reversed(arrows))
    told = told.replace("#", "") if kept else told
    said = ('The player has drawn on the position on screen. "This", "here" and "why not this?" mean the drawing, the '
            f"newest arrow first: {told}.")  # fmt: skip
    if planned.choice(parsed.screen, arrows):
        said += " All of them are moves of the same piece, so they ask which one is best."
    return [said]


def _the_marks(parsed: practice.BoardState, voice: facts.Voice) -> list[str]:
    out = []
    for squares, how in ((parsed.squares, "marked"), (parsed.crosses, "crossed out in red")):
        if squares:
            named = ", ".join(f"{chess.square_name(s)} ({_on(parsed.screen, s, voice)})" for s in squares)
            out.append(f"The player has {how} {named}.")
    if parsed.crosses:
        out.append("A red cross asks: what about getting rid of this?")
    return out


def _looked_at(
    parsed: practice.BoardState, plan: planned.Plan | None, voice: facts.Voice, session_id: str | None
) -> Iterator[str]:
    """What Stockfish and the board say of it. What cannot be worked out is left out, and the drawing is still told."""
    screen = parsed.screen
    if plan:
        yield from _safely(partial(planned.told, plan, voice, session_id))
        yield from (f"The arrow {_arrow(screen, *arrow, voice)}. It is no part of the plan." for arrow in plan.pointing)
    for move in to_check(parsed):
        yield from _safely(partial(_checked, screen, move, session_id))
    if not plan and len(parsed.arrows) == 1 and (threat := _threat(screen, parsed.arrows[0])):
        yield from _safely(partial(_checked, *threat, session_id, f"If {voice.who(threat[0].turn)} could move now: "))
    for square in parsed.squares[: marked.MOST]:
        yield marked.about(screen, square, voice)
    if said := marked.together(screen, parsed.squares, voice):
        yield said
    for square in parsed.crosses[: marked.MOST]:
        yield " ".join(filter(None, (marked.about(screen, square, voice), marked.without(screen, square, voice))))
    if not parsed.arrows and len(parsed.squares) + len(parsed.crosses) == 1:
        yield from _safely(partial(_way, parsed, voice, session_id))


def _safely(look: Callable[[], list[str]]) -> list[str]:
    try:
        return look()
    except Exception as err:
        log.warning("could not look at what was drawn: %s", err)
        return []


def _way(parsed: practice.BoardState, voice: facts.Voice, session_id: str | None) -> list[str]:
    """The move that does something about the one square that is marked, with what Stockfish says of it."""
    [square], what = [*parsed.squares, *parsed.crosses], _what_for(parsed)
    move = marked.way(parsed.screen, square, gone=bool(parsed.crosses))
    if move is None:
        return [f"No move {what} now."] if parsed.crosses else []
    named, checked = numbered(parsed.screen.fen(), [move.uci()]), _checked(parsed.screen, move, session_id)
    return [f"The best move that {what} is {named}.", *checked, *_then(parsed.screen, move, checked[0], voice)]


def _then(board: chess.Board, move: chess.Move, told: str, voice: facts.Voice) -> list[str]:
    """The best answer to that move, unless it is told already, and who takes back."""
    b = planned.after(board, move)
    if b.is_game_over():
        return []
    reply, *follows = explain._search(b, explain.EXTEND_DEPTH)["pv"][:2]
    named = numbered(b.fen(), [reply.uci()])
    if named in told:
        return []
    if reply.to_square != move.to_square:
        does = facts.move(b, reply, voice)
        # "Their knight goes to e8" is what the move says already.
        return [] if does.endswith(f"goes to {chess.square_name(reply.to_square)}") else [
            f"The best answer to it is {named}: {does}."
        ]  # fmt: skip
    said, b = f"{facts.capital(_from(b, reply, voice))} can take there with {named}", planned.after(b, reply)
    if follows and follows[0].to_square == move.to_square:
        said += f", and {_from(b, follows[0], voice)} takes back with {numbered(b.fen(), [follows[0].uci()])}"
    return [f"{said}."]


def _from(board: chess.Board, move: chess.Move, voice: facts.Voice) -> str:
    """`their knight on f6`: the piece that moves."""
    return f"{facts.piece_on(board, move.from_square, voice)} on {chess.square_name(move.from_square)}"


def _what_for(parsed: practice.BoardState) -> str:
    """What the move that is looked for does to the one square that is marked."""
    [square] = [*parsed.squares, *parsed.crosses]
    if parsed.screen.piece_at(square) is None:
        return "goes there"
    return (
        "trades it or offers a trade"
        if parsed.screen.color_at(square) == parsed.screen.turn
        else "takes it or attacks it"
    )


def _plan(parsed: practice.BoardState) -> planned.Plan | None:
    """The arrows played out with Stockfish, when they are a plan. A reply can make a move of one that is none on the
    board as it stands, so what does not read as a plan may still turn out to be one."""
    reads = _reads_as_a_plan(parsed)
    if not reads and (len(set(parsed.arrows)) < 2 or planned.choice(parsed.screen, parsed.arrows)):
        return None
    plan = planned.read(parsed.screen, parsed.arrows)
    return plan if len(plan.drawn) > 1 or (reads and plan.steps) else None


def _reads_as_a_plan(parsed: practice.BoardState) -> bool:
    """Whether several arrows are moves, each after the ones before it, or one is a move of the player's own while the
    other side is to move. Nothing is searched for that."""
    arrows = list(dict.fromkeys(parsed.arrows))
    if planned.choice(parsed.screen, arrows):
        return False
    boards = planned.in_order(parsed.screen, arrows)
    movers = [b.turn for b, arrow in zip(boards, arrows, strict=True) if planned.move(b, arrow)]
    return len(movers) > 1 or (len(movers) == 1 and movers[0] == _voice(parsed).player != parsed.screen.turn)


def _threat(board: chess.Board, arrow: planned.Arrow) -> tuple[chess.Board, chess.Move] | None:
    """A move of the side that is not to move: what it would do if nothing were done about it."""
    if planned.move(board, arrow) or board.is_check():
        return None
    then = board.copy(stack=False)
    then.push(chess.Move.null())
    move = planned.move(then, arrow)
    return (then, move) if move else None


def _voice(parsed: practice.BoardState) -> facts.Voice:
    return facts.Voice(None if practice._of_others(parsed) else parsed.orientation == "white")


def _explain(board: chess.Board, move: chess.Move) -> tuple[str, dict]:
    return "explain_move", {"fen": board.fen(), "move": board.san(move)}


def _on(board: chess.Board, square: chess.Square, voice: facts.Voice) -> str:
    return facts.piece_on(board, square, voice) if board.piece_at(square) else "empty"


def _in_a_plan(board: chess.Board, arrow: planned.Arrow) -> str:
    """`from f3 to g5 (Ng5)`, on the board that the arrows before it lead to when the other side only waits. So
    whether it gives check is not known yet."""
    move, (frm, to) = planned.move(board, arrow), map(chess.square_name, arrow)
    return f"from {frm} to {to}" + (f" ({board.san(move).rstrip('+#')})" if move else "")


def _arrow(board: chess.Board, start: chess.Square, end: chess.Square, voice: facts.Voice) -> str:
    """`from g1 to f3, which would be the legal move 3.Nf3`, or what it points from and to when it is no move."""
    frm, to = chess.square_name(start), chess.square_name(end)
    said = f"from {frm} to {to}, which "
    if move := planned.move(board, (start, end)):
        return f"{said}would be the legal move {numbered(board.fen(), [move.uci()])}"
    piece = board.piece_at(start)
    if piece is None:
        return f"{said}is not a legal move, as {frm} is empty"
    whose = facts.piece_on(board, start, voice)
    if threat := _threat(board, (start, end)):
        then, move = threat
        return (f"{said}is not a legal move now, as it is {practice.side(board)}'s turn; it would be "
                f"{then.san(move)} if {practice.side(then)} were to move")  # fmt: skip
    if board.color_at(end) == piece.color and end in board.attacks(start):
        return f"{said}is not a legal move: {whose} on {frm} guards {facts.piece_on(board, end, voice)} on {to}"
    return f"{said}is not a legal move for {whose} on {frm}"


def _checked(board: chess.Board, move: chess.Move, session_id: str | None, before: str = "") -> list[str]:
    """Stockfish's check of a drawn move, in the words the coach gets for a move the player names. What it depends on
    comes `before` it."""
    said = _explained(board, move, session_id, supposed=bool(before))
    return [f"{before}Stockfish on {numbered(board.fen(), [move.uci()])}: {said}"]


def _explained(board: chess.Board, move: chess.Move, session_id: str | None, *, supposed: bool = False) -> str:
    """`supposed` is for a move of the side that is not to move."""
    told = explain.explain_move({"fen": board.fen(), "move": move.uci()}, session_id)
    return facts.supposed(told["answer"], told["now"]) if supposed else facts.not_yet(told["answer"])

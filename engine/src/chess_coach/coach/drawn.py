"""What the player has drawn on the board: arrows and marked squares (`drawn` of `BoardState` in docs/api.md).

"What about this?" with an arrow on the board is a question about a move, so the coach is told which move it is and
what Stockfish says of it. Where the player has a move to find, that check would give the answer away, and is left out.
"""

import contextlib
import logging
import re

import chess

from chess_coach.coach import board as practice
from chess_coach.coach import facts
from chess_coach.words import numbered

log = logging.getLogger(__name__)

CHECKED = 2  # moves checked with Stockfish, the newest ones, because the player is waiting

_POINTS = re.compile(
    r"\b(?:this|that)\b(?! (?:opening|game|puzzle|position|lesson|line|set|note|goal|week|month|year)s?\b)"
    r"|\b(?:these|those|here|there|arrows?|drew|drawn|instead)\b|\b(?:why not|what if|(?:what|how) about)\b"
    r"|\b(?:is|was|does|would|will|can|should) (?:it|i) (?:\w+ )?(?:good|bad|better|worse|work|lose|win|play|do)\b",
    re.I,
)  # fmt: skip


def meant(message: str, parsed: practice.BoardState) -> bool:
    """Whether the message speaks of what is drawn: "why not this?", "does it work?"."""
    return bool(parsed.arrows and _POINTS.search(message))


def moves(parsed: practice.BoardState) -> list[chess.Move]:
    """The arrows that are legal moves now, the newest first. A pawn that promotes becomes a queen."""
    found = (_move(parsed.screen, *arrow) for arrow in reversed(parsed.arrows))
    return list(dict.fromkeys(move for move in found if move))


def to_check(parsed: practice.BoardState) -> list[chess.Move]:
    return [] if _to_find(parsed) else moves(parsed)[:CHECKED]


def describe(parsed: practice.BoardState, voice: facts.Voice, session_id: str | None) -> list[str]:
    """The drawing in words, for the coach."""
    out = []
    if parsed.arrows:
        told = "; ".join(_arrow(parsed.screen, *arrow, voice) for arrow in reversed(parsed.arrows))
        out.append('The player has drawn on the position on screen. "This", "here" and "why not this?" mean the '
                   f"drawing, the newest arrow first: {told}.")  # fmt: skip
    if parsed.squares:
        marked = ", ".join(f"{chess.square_name(s)} ({_on(parsed.screen, s, voice)})" for s in parsed.squares)
        out.append(f"The player has marked {marked}.")
    if moves(parsed) and _to_find(parsed):
        out.append("There is a move to find here, so nothing was checked for the arrow. Ask the player to try it on "
                   "the board, and do not say whether it is right.")  # fmt: skip
    out += [said for move in to_check(parsed) if (said := _checked(parsed.screen, move, session_id))]
    return out


def _move(board: chess.Board, start: chess.Square, end: chess.Square) -> chess.Move | None:
    with contextlib.suppress(ValueError):
        return board.find_move(start, end)
    return None


def _to_find(parsed: practice.BoardState) -> bool:
    """Whether the position on screen asks the player for a move they have not found yet."""
    from chess_coach.coach import walks

    if parsed.mode == "puzzle":
        return (parsed.puzzle or {}).get("status") == "solving"
    asked = None
    if practice.on_a_step(parsed):
        with contextlib.suppress(walks.WalkError):
            asked = walks.now(parsed.walk or "").asks
    elif parsed.mode == "find_move" and (event := practice.state.get_board_event(parsed.event_id or "")):
        asked = chess.Board(event["fen"])
    return asked is not None and practice.key(asked) == practice.key(parsed.screen)


def _on(board: chess.Board, square: chess.Square, voice: facts.Voice) -> str:
    return facts.piece_on(board, square, voice) if board.piece_at(square) else "empty"


def _arrow(board: chess.Board, start: chess.Square, end: chess.Square, voice: facts.Voice) -> str:
    """`from g1 to f3, which would be the legal move 3.Nf3`, or what it points from and to when it is no move."""
    frm, to = chess.square_name(start), chess.square_name(end)
    said = f"from {frm} to {to}, which "
    if move := _move(board, start, end):
        return f"{said}would be the legal move {numbered(board.fen(), [move.uci()])}"
    piece = board.piece_at(start)
    if piece is None:
        return f"{said}is not a legal move, as {frm} is empty"
    whose = facts.piece_on(board, start, voice)
    if piece.color != board.turn and not board.is_check():
        then = board.copy(stack=False)
        then.push(chess.Move.null())
        if move := _move(then, start, end):
            return (f"{said}is not a legal move now, as it is {practice.side(board)}'s turn; it would be "
                    f"{then.san(move)} if {practice.side(then)} were to move")  # fmt: skip
    if board.color_at(end) == piece.color and end in board.attacks(start):
        return f"{said}is not a legal move: {whose} on {frm} guards {facts.piece_on(board, end, voice)} on {to}"
    return f"{said}is not a legal move for {whose} on {frm}"


def _checked(board: chess.Board, move: chess.Move, session_id: str | None) -> str | None:
    """Stockfish's check of a drawn move, in the words the coach gets for a move the player names."""
    from chess_coach.coach import explain

    named = numbered(board.fen(), [move.uci()])
    try:
        found = explain.explain_move({"fen": board.fen(), "move": move.uci()}, session_id)
        return f"Stockfish on {named}: {found['answer']}"
    except Exception as err:  # the arrow itself is still told
        log.warning("could not check the drawn move %s: %s", named, err)
        return None

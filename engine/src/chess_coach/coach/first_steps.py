"""How a lesson for somebody who has never played speaks: in its note's own words, and never with the name of a square.

`walks.py` words every other lesson from the board, which needs a player who knows what e4 is. The notes of the topic
`first-steps` say what to do before each move (`asked`, whose last sentence is the task) and what happened after it
(`closes`, whose first sentence is said as soon as the move is found). The boards of a step of the path (`path.json`)
do the same.
"""

import re

import chess

from chess_coach import knowledge
from chess_coach.coach import ideas

_NEXT_SENTENCE = re.compile(r"(?<=[.!?]) ")


def is_one(plan: dict) -> bool:
    return "step" in plan or (plan["note"] or "").startswith(f"{knowledge.FIRST_STEPS}/")


def after(plan: dict) -> knowledge.Note | None:
    """The lesson that follows this one."""
    row = [n for n in knowledge.notes().values() if n.topic == knowledge.FIRST_STEPS]
    at = next((i for i, n in enumerate(row, start=1) if n.id == plan["note"]), len(row))
    return row[at] if at < len(row) else None


def task(part: dict) -> str:
    return _NEXT_SENTENCE.split(part["asked"])[-1]


def found(part: dict) -> str:
    """What is said the moment the move is on the board. `words` says the rest."""
    return _NEXT_SENTENCE.split(part["closes"])[0]


def words(part: dict, *, asks: bool, told: bool, watching: bool) -> str:
    """The words of a step. `told` is after `found` has been said."""
    if asks:
        return part["asked"]
    first, *rest = _NEXT_SENTENCE.split(part["closes"])
    if told:
        return " ".join(rest)
    before = part["asked"] or ""
    if before:
        before = before.removesuffix(task(part)).strip() if watching else "Here it is."
    return " ".join(filter(None, [before, first, *rest]))


def not_it(part: dict, b: chess.Board, move: chess.Move) -> tuple[str, list[dict]]:
    """What to say to another move, and the moves that show why it is a bad one, when it is."""
    them = "White" if b.turn == chess.BLACK else "Black"
    piece, after_it = chess.piece_name(b.piece_type_at(move.from_square) or chess.PAWN), b.copy(stack=False)
    after_it.push(move)
    if after_it.is_stalemate():
        return f"Careful, that is stalemate: {them} has no move and is not in check, so nobody wins. {task(part)}", []
    takers = [m for m in after_it.legal_moves if m.to_square == move.to_square]
    if not takers or ideas._given(b, after_it, move) <= 0:  # a guarded piece may stand where it can be taken
        return f"You may move there, but we are looking for another move. {task(part)}", []
    takes = min(takers, key=lambda m: after_it.piece_type_at(m.from_square) or 0)
    line = [
        {"uci": move.uci(), "san": b.san(move), "says": f"You move your {piece}.", "attacks": []},
        {"uci": takes.uci(), "san": after_it.san(takes), "says": f"{them} takes your {piece}.", "attacks": []},
    ]
    return f"Look again: there {them} could take your {piece}. {task(part)}", line

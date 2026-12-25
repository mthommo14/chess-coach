"""How the position on the board stands, for who asks just that: "what are my chances here?", "who is better?".

Mostly a tool looks that up (`first.py`), or it was told with the line that is on the board. Where neither is so, at the
start of a game, at its end, or back on another board, the answer comes from here. The last move that was explained is
about its own position, and its number is wrong for every other one.
"""

import logging
import re
from dataclasses import dataclass

import chess

from chess_coach import level
from chess_coach.coach import board as practice
from chess_coach.coach import explain, facts

log = logging.getLogger(__name__)

# The words after a question about the position on the board say whether it is one: "what should I play" may go on with
# "against the Sicilian" or "to get better".
NOW = (
    r"(?=(?:,? (?:please|pls|plz|thanks|coach|mate|bro))?\W*$"
    r"| (?:here|there|now|next|then|instead|from (?:here|there)|in (?:this|that) (?:position|spot)"
    r"|on (?:this|the) board|after (?:this|that))\b)"
)
ASKED = re.compile(
    r"\bwho(?:'?s| is)? (?:\w+ )?(?:better|winning|ahead|worse|losing)(?: this| the game)?"
    rf"(?:{NOW}|,? (?:is it )?(?:white|black|me|him|her|them)\b)"
    rf"|\bam i (?:\w+ )?(?:better|winning|worse|losing|lost|ok(?:ay)?){NOW}"
    r"|\bis (?:this|it|that) (?:\w+ )?(?:winning|won|lost|losing|equal|level|even|drawn|a draw)"
    rf"(?: for (?:me|us|him|her|them|white|black)| or (?:not|\w+))?{NOW}"
    r"|\bhow(?:'?s| is| good is| bad is) (?:my|the|this) position\b"
    r"|\bis (?:my|the|this) position (?:\w+ )?(?:good|better|best|ok(?:ay)?|fine|bad|worse|winning|won|lost|losing"
    r"|equal|level|even|drawn|playable)\b"
    rf"|\bevaluate (?:this|it|the position|the board|my position|here)(?: position| board)?{NOW}"
    rf"|\b(?:the|your) evaluation(?: of (?:this|it|the position|this position))?{NOW}", re.I
)  # fmt: skip
# "What are my chances in this ending?", which is how the board says it too.
CHANCES = re.compile(
    r"\b(?:what(?:'?s| is| are)?|how(?:(?: \w+)? (?:is|are))?) (?:my|our|his|her|their|white'?s|black'?s|the)"
    r" (?:\w+ )?(?:chances?|odds)(?: to win| of winning)?"
    rf"(?:{NOW}| in (?:this|the) (?:ending|endgame|position|game)\b)"
    r"|\bdo (?:i|we|they) (?:still )?(?:have|stand) (?:a|any) (?:\w+ )?chances?"
    rf"(?:{NOW}| in (?:this|the) (?:ending|endgame|position|game)\b)", re.I
)  # fmt: skip
# Of all that, only this and the chances have their answer in ready words (`ready.py`).
_WHO = re.compile(
    r"\bwho(?:'?s| is)? (?:\w+ )?(?:better|winning|ahead)\b|\bam i (?:\w+ )?(?:better|winning|losing|worse)\b", re.I
)
_AFTER_THAT = re.compile(r"\bafter (?:this|that|it)\b", re.I)


@dataclass(frozen=True)
class Here:
    """The position on the board while they ask, and how it stands in words, when that is what they ask and nothing
    else has the answer."""

    screen: chess.Board
    stands: str = ""


def asked(message: str) -> bool:
    """Whether they ask who is better or what the chances are, of whatever position."""
    message = message.replace("\u2019", "'")  # as a phone writes it
    return bool(CHANCES.search(message) or _WHO.search(message))


def of_the_position(message: str) -> bool:
    """Whether they ask how the position they see stands, and not how it will after something."""
    message = message.replace("\u2019", "'")
    plainly = CHANCES.search(message) or (_WHO.search(message) and ASKED.search(message))
    return bool(plainly) and not _AFTER_THAT.search(message)


def told(screen: chess.Board, session_id: str | None) -> str:
    """The answer to that. Empty when Stockfish has none, and where there is a move to find: the coach is asked then."""
    if practice.is_solving(session_id, screen):
        return ""
    voice = facts.Voice(practice.player_side(session_id), by_number=level.reads_numbers())
    if screen.is_checkmate():
        won = not screen.turn
        return f"That is checkmate: {voice.who(won)} {'has' if voice.player is None else 'have'} won."
    if screen.is_game_over():
        return "The game is over, and it is a draw."
    try:
        said = explain.standing(screen, voice)
    except Exception as err:
        log.warning("could not tell how the position stands: %s", err)
        return ""
    return f"{facts.capital(said)}." if said else ""


def was_told(told: dict, screen: chess.Board, question: str) -> bool:
    """Whether the move that was explained last answers it: they say "after that", or its line is on the board. Before
    that move the position has a number of its own, which the board shows, so there it only tells who is better."""
    if _AFTER_THAT.search(question):
        return True
    board = chess.Board(told["position"])
    if practice.key(board) == practice.key(screen):
        return not CHANCES.search(question)
    for step in told["what_follows"]:
        board.push_san(step.partition(":")[0].split(".")[-1])
        if practice.key(board) == practice.key(screen):
            return True
    return False

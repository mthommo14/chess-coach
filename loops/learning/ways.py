"""What a made-up learner makes of the page: whether the board waits for them, and what they press next.

It goes by the words there and by nothing else, so that a round may build the page anew. What it does with words that it
does not know is in `loops/learn.md`.
"""

import re
from collections.abc import Callable

import chess

ASKS = re.compile(
    r"\byour move\b|\bto play\b|\bto move\b|\bwhat do you play\b|\bright moves?$|\bfind\b|\ba new game\b", re.I
)
LEFT = re.compile(r"\bleft your game\b", re.I)
OVER = re.compile(r"^(solved|the answer|checkmate|\d+ of \d+ done|you won|you lost|a draw|stalemate)", re.I)
REPEATS = re.compile(r"\bonce more\b|\btry it again\b|\bplay it again\b", re.I)
TAKES_BACK = re.compile(r"^take (it|that) back$", re.I)
SHOWS = re.compile(r"^(show me|show the answer|show me the answer)$", re.I)
WAITS = re.compile(r"^(getting|looking|making)\b|\bis thinking\b|\bshowing you\b", re.I)
SAN = re.compile(r"^(\d+\.+ ?)?([KQRBN♔-♟]? ?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?|O-O(-O)?)[+#?!]*$")
TO_THE_COACH = re.compile(r"\?$|^(two|three|four|five|ten) more\b", re.I)  # answered by the model, or not at all
FRAME = re.compile(
    r"^(menu|hint|clue|skip|engine|turn the board|put |something new|new thread|all boards|more$|send$|add a |"
    r"show this|rename|delete|to the |back one move|on one move|play$|pause$|to the start|to the end|back to the board|"
    r"play on from here|puzzle \d|your game$|undo|take back|helped|wrong$|not what|close|copy|\d+[. ]|\W*$|.$|"
    r"ask$|coach$|moves$|more of the |draw with |"
    r"find anything|all$|won$|lost$|drawn$|every speed|in which order|add games|all games)",  # what a list is sorted by
    re.I,
)


NAMED = re.compile(
    r"\b(?:move|jump|with) (?:with )?(?:your|the|that) (?:other )?(pawn|knight|bishop|rook|queen|king)\b", re.I
)
TELLS = re.compile(r"(^|[.!?:] )(move|take|jump|go|find|attack|look|play|put|give|bring|which|what)\b", re.I)
FAR = re.compile(r"\b(one|two|three) squares?\b", re.I)
ARROW = re.compile(r"^(back one move|on one move|play$|pause$|to the start|to the end|\W*$)", re.I)
HIDDEN = re.compile(r"^(more of the talk|coach)$", re.I)  # on a phone, where what leads on can be out of sight


def told_to(told: str, board: chess.Board) -> frozenset[str]:
    """The moves that do what a lesson tells them in plain words ("Move your pawn two squares ahead"), for who reads it.
    Empty when it names no piece and nothing to take."""
    named, far = NAMED.search(told), FAR.search(told)
    takes = re.search(r"\btake\b", told, re.I)
    if not named and not takes:
        return frozenset()
    kind = named and chess.PIECE_NAMES.index(named[1].lower())
    moves = [m for m in board.legal_moves if not kind or board.piece_type_at(m.from_square) == kind]
    moves = [m for m in moves if board.is_capture(m)] if takes else moves
    if re.search(r"\bto the last row\b", told, re.I):
        moves = [m for m in moves if chess.square_rank(m.to_square) == (7 if board.turn else 0)]
    steps = far and ("one", "two", "three").index(far[1].lower()) + 1
    right = [m for m in moves if not steps or chess.square_distance(m.from_square, m.to_square) == steps]
    return frozenset(m.uci() for m in right or moves)


def is_free(told: str) -> bool:
    """Whether they may play what they like, in a game or on a board that is simply there. A lesson asks for a move."""
    return not TELLS.search(told)


def offers(screen: dict) -> list[dict]:
    """What is there to press that leads on: not the frame of the app, no moves, and nothing for the model."""
    no = (FRAME.match, SHOWS.match, SAN.match, TO_THE_COACH.search, REPEATS.search)
    return [b for b in screen["buttons"] if not any(says(b["label"]) for says in no)]


def asks(screen: dict, is_puzzle: Callable[[], bool]) -> bool:
    """Whether the board waits for their move: it says so, or it is a puzzle that is not over."""
    if not screen["fen"] or OVER.search(screen["told"]):
        return False
    return bool(ASKS.search(screen["told"])) or (not screen["main"] and is_puzzle())


def comes(screen: dict) -> bool:
    """Whether a move is still on its way: the board says that it waits for one side, and it is the other's turn."""
    if not screen["fen"] or OVER.search(screen["told"]) or not ASKS.search(screen["told"]):
        return False
    said = re.match(r"(White|Black)\b", screen["told"])
    return screen["fen"].split()[1] != (said[1][0].lower() if said else screen["below"])


def passes(screen: dict) -> bool:
    """Whether what the page says goes away by itself, so that they wait for what comes after it. The word about a game
    that was left stands in the place of the question for ten seconds of the clock on the wall: whoever acts before it
    is gone does another thing on a busy computer than on a quiet one."""
    return bool(WAITS.search(screen["told"]) or LEFT.search(screen["told"]))


def on(screen: dict, reads: bool, enough: Callable[[dict], bool] = lambda button: False) -> dict | None:
    """What they press next. Who does not read presses the light button whatever it says, and else the first thing
    there is. Who reads takes no second round of what they have just done when something else is offered. Nobody presses
    what they have had enough of."""
    main, others = screen["main"], offers(screen)
    later = main and reads and REPEATS.search(main["label"])
    every = [*others, main] if later or not main else [main, *others]
    every += [b for b in screen["buttons"] if HIDDEN.match(b["label"])]
    return next((b for b in every if b and not enough(b)), None)

"""What a made-up learner makes of the page: whether the board waits for them, and what they press next.

It goes by the words there and by nothing else, so that a round may build the page anew. What it does with words that it
does not know is in `loops/learn.md`.
"""

import re
from collections.abc import Callable

ASKS = re.compile(r"\byour move\b|\bto play\b|\bto move\b|\bwhat do you play\b|\bright moves?$|\bfind\b", re.I)
OVER = re.compile(r"^(solved|checkmate|\d+ of \d+ done|you won|you lost|a draw|stalemate)", re.I)
REPEATS = re.compile(r"\bonce more\b|\btry it again\b|\bplay it again\b", re.I)
SHOWS = re.compile(r"^(show me|show the answer|show me the answer)$", re.I)
WAITS = re.compile(r"^(getting|looking|making)\b|\bis thinking\b|\bshowing you\b", re.I)
SAN = re.compile(r"^(\d+\.+ ?)?([KQRBN♔-♟]? ?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?|O-O(-O)?)[+#?!]*$")
TO_THE_COACH = re.compile(r"\?$|^(two|three|four|five|ten) more\b", re.I)  # answered by the model, or not at all
FRAME = re.compile(
    r"^(menu|hint|clue|skip|engine|turn the board|put |something new|new thread|all boards|more$|send$|add a |"
    r"show this|rename|delete|to the |back one move|on one move|play$|pause$|to the start|to the end|back to the board|"
    r"play on from here|puzzle \d|your game$|undo|take back|helped|wrong$|not what|close|copy|\d+[. ]|\W*$|.$)",
    re.I,
)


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


def on(screen: dict, reads: bool, enough: Callable[[dict], bool] = lambda button: False) -> dict | None:
    """What they press next. Who does not read presses the light button whatever it says, and else the first thing
    there is. Who reads takes no second round of what they have just done when something else is offered. Nobody presses
    what they have had enough of."""
    main, others = screen["main"], offers(screen)
    later = main and reads and REPEATS.search(main["label"])
    every = [*others, main] if later or not main else [main, *others]
    return next((b for b in every if b and not enough(b)), None)

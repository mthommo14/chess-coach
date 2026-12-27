"""How bad each kind of fault is for a player. The weight follows from the kind, so nobody chooses it for one fault."""

KINDS = {  # the weight, and when it is this one
    "lost work": (8, "something the player did or saved is gone"),
    "wrong board": (8, "the pieces on the board are not those of the position, or it is a position that cannot be"),
    "false chess": (8, "the app says something about a position or a game that Stockfish or the rules say is wrong"),
    "broken": (6, "a part of the page stops with an error"),
    "stuck": (6, "the player cannot go on, or cannot leave"),
    "says something wrong": (5, "words or numbers that are not true, or do not fit each other"),
    "does nothing": (4, "a press, a key or a move is not answered"),
    "failed request": (3, "the page asks its own server for something and is refused"),
    "out of reach": (3, "something to press lies outside the window or under something else"),
    "cut off": (2, "words that cannot be read whole"),
    "words over words": (2, "two texts lie on each other"),
    "sideways": (2, "the page can be pushed sideways"),
    "focus lost": (2, "the keyboard is nowhere after a press of a key"),
    "no name": (1, "a screen reader has no words for something that can be pressed"),
}  # fmt: skip


def weight(kind: str) -> int:
    return KINDS[kind][0]

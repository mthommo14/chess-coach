"""What is wrong with a page, told from what `sense.js` read of it. Pure: no browser, and nothing that needs an opinion.

A check that cries wolf goes out, so each of these leaves out what may be right: a thing that is on its way, a list that
can be scrolled, a move that a puzzle sends back.
"""

import re
from dataclasses import dataclass

import chess

NAMES = {"white": chess.WHITE, "black": chess.BLACK}
KINDS_OF_PIECE = {chess.piece_name(k): k for k in chess.PIECE_TYPES}
# What a position on the board may never be. Too many pieces can be right: a lesson, or a board that somebody set up.
CANNOT_BE = (
    chess.STATUS_NO_WHITE_KING | chess.STATUS_NO_BLACK_KING | chess.STATUS_TOO_MANY_KINGS
    | chess.STATUS_PAWNS_ON_BACKRANK | chess.STATUS_OPPOSITE_CHECK
)  # fmt: skip


@dataclass(frozen=True)
class Fault:
    kind: str  # one of kinds.py
    at: str  # what it is about, the same each time
    says: str  # for a person

    @property
    def key(self) -> tuple[str, str]:
        return self.kind, re.sub(r"\d+", "#", self.at)


LEAST = 14  # pixels of something to press that have to be in sight. A board that hangs at the edge shows 27.


def _short(words: str, most: int = 48) -> str:
    return words if len(words) <= most else words[: most - 1].rstrip() + "…"


# ---------- the board ----------


def placement(fen: str) -> dict[str, str]:
    """`{"e4": "white pawn"}`"""
    board = chess.Board(None)
    board.set_board_fen(fen.split(" ")[0])
    return {
        chess.square_name(square): f"{'white' if piece.color else 'black'} {chess.piece_name(piece.piece_type)}"
        for square, piece in board.piece_map().items()
    }


def on_the_board(board: dict, art: dict[str, str]) -> list[Fault]:
    """`art` is what each picture of a piece was seen for so far, and grows: one picture is one piece."""
    if board["busy"] or not board["fen"]:
        return []
    out, meant = [], placement(board["fen"])
    if board.get("under"):
        out.append(
            Fault("out of reach", "the board", f"The board can be seen, but “{board['under']}” lies over all of it.")
        )
    legal = chess.Board(board["fen"])
    if bad := legal.status() & CANNOT_BE:
        out.append(Fault("wrong board", "position", f"This position cannot be: {chess.Status(bad)!r}, {board['fen']}"))
    heard = {square: name for square, name in board["heard"].items() if name != "empty"}
    if heard != meant:
        out.append(Fault("wrong board", "read out", f"What is read out is not the position: {_differ(meant, heard)}"))
    if board["moving"] or board["asks"]:
        return out
    pieces = [p for p in board["pieces"] if p["seen"]]
    drawn: dict[str, str] = {}
    for piece in pieces:
        where = piece["at"] or "beside the board"
        if where in drawn:
            out.append(Fault("wrong board", "two on a square", f"Two pieces stand on {where}."))
        if not piece["there"]:
            out.append(Fault("wrong board", "no picture", f"The piece on {where} has no picture."))
        elif piece["off"] > board["box"]["w"] / 40:
            out.append(
                Fault("wrong board", "beside its square", f"The piece of {piece['on']} stands beside its square.")
            )
        drawn[where] = art.setdefault(piece["art"], meant.get(piece["on"], "?"))
    # When it is read out in the same wrong way, that is one fault and stands above already.
    if drawn not in (meant, heard) and not any(f.at in ("two on a square", "no picture") for f in out):
        out.append(Fault("wrong board", "drawn", f"What is drawn is not the position: {_differ(meant, drawn)}"))
    return out


def _differ(meant: dict[str, str], there: dict[str, str]) -> str:
    squares = sorted(s for s in meant.keys() | there.keys() if meant.get(s) != there.get(s))
    return "; ".join(f"{s} has {there.get(s, 'nothing')} and not {meant.get(s, 'nothing')}" for s in squares[:4])


def follows(before: str, after: str, most: int = 2) -> bool:
    """Whether `after` comes from `before` with so many moves at most."""
    if before.split(" ")[0] == after.split(" ")[0]:
        return True
    if most == 0:
        return False
    board = chess.Board(before)
    for move in list(board.legal_moves):
        board.push(move)
        if follows(board.fen(), after, most - 1):
            return True
        board.pop()
    return False


# ---------- everything else that stands on the page ----------


def standing(page: dict, art: dict[str, str]) -> list[Fault]:
    out = []
    for board in page["boards"]:
        out += on_the_board(board, art)
    if page["sideways"] > 1:
        out.append(
            Fault(
                "sideways",
                page["path"].split("/")[1] or "start",
                f"The page scrolls sideways by {page['sideways']} px.",
            )
        )
    for c in page["controls"]:
        if c["moving"]:
            continue
        name = c["name"]
        what = f"{c['role']} “{_short(name)}”"
        if not name and c["heard"]:
            out.append(
                Fault(
                    "no name",
                    f"{c['role']} in {c['area']}",
                    f"A {c['role']} in “{c['area']}” has no name ({c['box']}).",
                )
            )
        if c["off"] or not c["heard"]:
            continue
        if c.get("under"):
            out.append(Fault("out of reach", _short(name), f"The {what} lies under “{c['under']}”."))
        elif c.get("left") and any(
            there < min(LEAST, c["box"][side]) for there, side in zip(c["left"], "wh", strict=True)
        ):
            out.append(
                Fault(
                    "out of reach",
                    _short(name),
                    f"Of the {what} {c['left'][0]} by {c['left'][1]} px are in sight, and nothing scrolls to the rest.",
                )
            )
    for cut in page["cutWords"]:
        out.append(Fault("cut off", _short(cut["words"]), f"{cut['by']} px of “{_short(cut['words'])}” are cut off."))
    for one in page.get("sticks", []):
        says = f"A picture of “{_short(one['of'])}” sticks out of “{_short(one['card'])}” by {one['by']} px."
        out.append(Fault("cut off", f"pictures of {_short(one['of'], 30)}", says))
    for a, b in page["over"]:
        out.append(
            Fault(
                "words over words",
                f"{_short(a, 24)} / {_short(b, 24)}",
                f"“{_short(a)}” and “{_short(b)}” lie on each other.",
            )
        )
    for numbers in page["shares"]:
        whole = [int(m[1]) for n in numbers if (m := re.fullmatch(r"(\d+)%?", n))]
        if len(whole) == 2 and sum(whole) != 100:
            out.append(
                Fault(
                    "says something wrong",
                    "the two chances",
                    f"The chances are {whole[0]} and {whole[1]}, which is not 100.",
                )
            )
    if page["words"] == 0 and page["path"].startswith("/"):  # and not the empty page that a browser begins with
        out.append(Fault("broken", "empty page", "The page is empty."))
    return list(dict.fromkeys(out))


# ---------- what came in between ----------

NOISE = re.compile(r"ERR_INTERNET_DISCONNECTED|net::ERR_ABORTED|ERR_NETWORK_CHANGED|ERR_CONNECTION")


def of_events(events: list[dict], base: str) -> list[Fault]:
    """Errors of the page and requests that its own server refused. `events` are as `player.py` hears them."""
    out = []
    for e in events:
        if e["offline"] or NOISE.search(e["text"]):
            continue
        if e["what"] == "answer":
            path = re.sub(r"\?.*", "", e["text"].removeprefix(base))
            out.append(
                Fault(
                    "failed request",
                    f"{e['status']} {re.sub(r'[^/]*[0-9][^/]*', '#', path)}",
                    f"{e['status']} from {e['method']} {path}: {e['said'][:160]}",
                )
            )
        elif e["what"] == "error":
            out.append(Fault("broken", _short(e["text"].splitlines()[0], 90), f"The page threw: {e['text'][:300]}"))
        elif not e["text"].startswith(
            "Failed to load resource"
        ):  # Chrome's own line for an answer that is judged above
            out.append(Fault("broken", _short(e["text"].splitlines()[0], 90), f"The console says: {e['text'][:300]}"))
    return list(dict.fromkeys(out))


def of_log(text: str) -> list[Fault]:
    """Errors in the words of the server. A browser that leaves while it is answered is none."""
    out = []
    for block in re.findall(r"Traceback \(most recent call last\):\n(?:[ \t].*\n|\n)*(\S.*)", text):
        if re.match(r"Connection(Reset|Aborted)Error|BrokenPipeError", block):
            continue
        out.append(Fault("broken", f"server: {_short(block, 80)}", f"The server threw: {block[:300]}"))
    return list(dict.fromkeys(out))

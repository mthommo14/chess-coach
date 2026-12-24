"""The coach's answer, read once more beside what is really on the board.

`proof.py` finds what code can be sure of: a move nobody returned, a number from nowhere. What a small model gets wrong
most often is in between: "your knight blocks the king's escape square", when that square is not next to the king. So
everything about the squares is worked out here, for the positions the answer is about, and a second call to the model
holds each sentence to it. It says which sentences have something false in them, and how they should be.

On 120 answers that were already judged it found half of the 40 false ones, and changed 7 of the 80 that were not.

It passes over most of what the coach says it did or will do. So Jev (`jev.py`) looks for promises the app cannot keep
(`promises`), at the same time and in a quarter of a second: it found 31 of 32, and took none of 407 other sentences
for one. For everything else the reader stays. Jev saw more of the faults that were put in by hand, all 45 against 33,
and fewer of the real ones, 14 of 40 against 23.
"""

import json
import re
from collections.abc import Sequence
from dataclasses import dataclass

import chess
import httpx

from chess_coach import harness
from chess_coach.coach import jev, proof

CHECK = harness.step("check")
BROKEN = CHECK.share("broken promise")
CAN = CHECK.words("what the coach can do")
PROMISE = CHECK.words("a promise it cannot keep")

MOST_BOARDS = 3  # positions told to the reader: the one asked about, and those the answer goes on to
MAX_TOKENS = 2000  # with its thinking. One that needs more is going round in circles
PATIENCE = 20.0  # seconds, twice what the slowest twentieth takes: after that the answer goes out as it is

# ruff: noqa: E501 - the instructions are prose, one item per line
SYSTEM = """You check what a chess coach is about to say to a player. You are given the question, what the coach's tools returned, the board worked out by a program, and the coach's answer with its sentences numbered.

The tools and the board are always right, and every score and best move in them is Stockfish's. "You" and "your" are the player's side, "they" and "their" the other. Go through the claims one at a time and hold each to them, the reasons ("because", "so", "but") above all:
- which piece stands on a square, whose it is, what attacks it, what guards it, what is pinned, which squares are next to a king and why it cannot go there
- why a move works or fails: the reason must be the one the board shows, and not only sound like it
- who is better, what is won or lost, and how many of something there are
- "every", "always", "all", "only", "most": whether it is so
- a general claim about chess: whether it is true, also for the position on the board
- a claim about the player's own games or habits: a tool must have returned it

Advice, kindness, small talk and what is said about buttons or the screen are not claims: leave them alone. A sentence that is only loose or short, or leaves something out, is not false. That no tool says a thing makes it false only when it is about the player, a number, or who is better.
Be quick: find the line of the board that settles a claim, decide, and go on to the next. Never go over a claim twice, and work out no moves of your own.

When nothing is false, reply with OK and nothing else. Otherwise reply with one line for each sentence that has something false in it:
number | what is wrong, in a few words | the sentence put right
Put it right with what the board and the tools show, as short and as plain as it was, in the same voice and language, and give the true reason when the reason was wrong. The player never sees the old sentence, so do not deny what it said: say what is so. Write a dash when there is nothing true to put in its place."""

_ON_SCREEN = re.compile(rf"On screen: ({proof._POSITION.pattern})")
_PIECES = ("pawn", "knight", "bishop", "rook", "queen", "king")
_WRONG = re.compile(r"^\W*(\d+)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|?\s*$", re.M)


@dataclass(frozen=True)
class Sides:
    """How each side is called: as the answer calls it, so that nobody has to work out whose king "their king" is."""

    player: chess.Color | None = None

    def of(self, color: chess.Color) -> str:
        name = "White" if color else "Black"
        return name if self.player is None else f"{'your' if color == self.player else 'their'} ({name})"


def _piece(board: chess.Board, square: chess.Square) -> str:
    return f"{_PIECES[(board.piece_type_at(square) or 1) - 1]} {chess.square_name(square)}"


def _list(board: chess.Board, squares: chess.SquareSet) -> str:
    return " and ".join(_piece(board, s) for s in squares) or "nothing"


def _king(board: chess.Board, color: chess.Color, sides: Sides) -> str:
    """Every square next to a king, and why it can or cannot go there."""
    king = board.king(color)
    assert king is not None
    bare = board.copy(stack=False)
    bare.remove_piece_at(king)  # a king does not hide the square behind it
    out = []
    for square in chess.SquareSet(chess.BB_KING_ATTACKS[king]):
        there, by = board.piece_at(square), bare.attackers(not color, square)
        name = chess.square_name(square)
        if there and there.color == color:
            out.append(f"{name} has its own {_PIECES[there.piece_type - 1]}")
        elif by:
            out.append(f"{name} is covered by {_list(board, by)}")
        else:
            out.append(f"{name} is free")
    return f"Next to {sides.of(color)} king on {chess.square_name(king)}: {'; '.join(out)}."


def about_the_board(board: chess.Board, sides: Sides, named: Sequence[str] = ()) -> str:
    """Everything a sentence about squares can be held to. `named` are the squares the answer names, for the empty
    ones among them."""
    lines = []
    for square in sorted(board.piece_map(), key=lambda s: (not board.color_at(s), -(board.piece_type_at(s) or 0))):
        color = bool(board.color_at(square))
        by, guards = board.attackers(not color, square), board.attackers(color, square)
        text = f"{sides.of(color)} {_piece(board, square)}: attacked by {_list(board, by)}"
        if board.piece_type_at(square) != chess.KING:
            text += f"; guarded by {_list(board, guards)}"
            text += "; pinned to its king" if board.is_pinned(color, square) else ""
        lines.append(text)
    for name in dict.fromkeys(named):
        square = chess.parse_square(name)
        if not board.piece_at(square):
            by = "; ".join(f"{sides.of(c)} {_list(board, board.attackers(c, square))}" for c in (True, False))
            lines.append(f"{name} is empty, and reached by: {by}")
    pawns = {c: {chess.square_file(s) for s in board.pieces(chess.PAWN, c)} for c in (True, False)}
    none = [chess.FILE_NAMES[f] for f in range(8) if f not in pawns[True] | pawns[False]]
    lines.append(f"Files with no pawn at all: {', '.join(none) or 'none'}.")
    for color in (True, False):
        if bishops := board.pieces(chess.BISHOP, color):
            on = ", ".join(
                f"{chess.square_name(s)} {'light' if chess.BB_LIGHT_SQUARES >> s & 1 else 'dark'}" for s in bishops
            )
            lines.append(f"{sides.of(color)} bishops by the colour of their squares: {on}.")
    lines += [_king(board, color, sides) for color in (True, False)]
    mover = sides.of(board.turn)
    if board.is_checkmate():
        lines.append(f"It is checkmate: {mover} king is mated by {_list(board, board.checkers())}.")
    elif board.is_stalemate():
        lines.append(f"It is stalemate: {mover} side has no legal move and is not in check.")
    elif board.is_check():
        lines.append(f"{mover} king is in check from {_list(board, board.checkers())}.")
    else:
        lines.append(f"{mover} side is to move.")
    return "\n".join(lines)


def _bare(san: str) -> str:
    return san.rstrip("+#")


def positions(prompt: str, results: Sequence[dict], answer: str) -> list[tuple[str, chess.Board]]:
    """The positions the answer is about, each with what it is: the one asked about first, then those after the moves
    the answer names, as far as a tool has played them."""
    out: list[tuple[str, chess.Board]] = []
    lines: list[tuple[chess.Board, list[str]]] = []

    def add(what: str, board: chess.Board) -> None:
        if all(board.fen() != b.fen() for _, b in out):
            out.append((what, board))

    for told in reversed(results):
        for start, sans in _lines(told):
            lines.append((start, sans))
    for start, _ in lines[:1]:
        add("The position asked about", start)
    if m := _ON_SCREEN.search(prompt):
        add("On the player's screen", chess.Board(m[1]))
    said = {_bare(m) for m in proof.MOVE.findall(answer) + proof.SQUARE.findall(answer)}  # "g6" is a pawn move too
    for start, sans in lines:
        board, played, last = start.copy(stack=False), [], None
        for san in sans:
            try:
                move = board.parse_san(san)
            except ValueError:
                break
            number = f"{board.fullmove_number}{'.' if board.turn else '...'}{board.san(move)}"
            named = _bare(board.san(move)) in said
            board.push(move)
            played.append(number)
            if named or board.is_checkmate():
                last = (f"After {' '.join(played)}", board.copy(stack=False))
        if last:
            add(*last)
    return out[:MOST_BOARDS]


def _lines(told: dict) -> list[tuple[chess.Board, list[str]]]:
    """The lines a tool result tells, each with the position it starts from."""
    out = []
    if "why_it_was_so_bad" in told:
        told = {**told, **told["why_it_was_so_bad"]}
    if (fen := told.get("position")) and isinstance(told.get("what_follows"), list):
        lines = [told["what_follows"]]
        if isinstance(better := told.get("better"), dict):
            lines.append(better["what_follows"])
        out += [(chess.Board(fen), [_san(step.partition(":")[0]) for step in line]) for line in lines]
    elif (fen := told.get("fen")) and isinstance(told.get("lines"), list):
        out += [(chess.Board(fen), re.sub(r"\d+\.+\s?", "", line["line"]).split()) for line in told["lines"][:3]]
    return out


def _san(move: str) -> str:
    return re.sub(r"^\d+\.+", "", move)


_KEPT_FROM_THE_READER = ("how_to", "position", "summary", "related", "train_themes")


def _told(result: dict) -> str:
    return json.dumps({k: v for k, v in result.items() if k not in _KEPT_FROM_THE_READER}, ensure_ascii=False)


def asked(
    question: str, before: tuple[str, str] | None, player: chess.Color | None, prompt: str, results: Sequence[dict],
    answer: str,
) -> str:  # fmt: skip
    """What the reader gets. `before` is the question before this one and its answer, `prompt` the question as the
    coach got it, with the board described."""
    squares, sides = proof.SQUARE.findall(answer), Sides(player)
    boards = [f"## {what}\n{about_the_board(b, sides, squares)}" for what, b in positions(prompt, results, answer)]
    parts = [f"# The question before this one\n{before[0]}\nThe coach said: {before[1]}"] if before else []
    parts.append(f"# The question\n{question}")
    if results:
        parts.append("# What the tools returned\n" + "\n".join(_told(r) for r in results))
    if boards:
        parts.append("# The board\n" + "\n\n".join(boards))
    numbered = "\n".join(f"{i}. {s.strip()}" for i, s in enumerate(parts_of(answer), 1))
    return "\n\n".join([*parts, f"# The coach's answer\n{numbered}"])


def parts_of(answer: str) -> list[str]:
    return [s for s in proof.sentences(answer) if s.strip()]


def wrong(reply: str, answer: str) -> list[tuple[str, str, str]]:
    """The sentences that are not right, from what the reader wrote: each with what is wrong, and with what to say in
    its place, which is empty when it is only to be left out."""
    said = parts_of(answer)
    return [
        (said[int(n) - 1].strip(), why, better if re.search(r"\w", better) else "")
        for n, why, better in _WRONG.findall(reply)
        if 0 < int(n) <= len(said)
    ]


async def promises(answer: str, *, http: httpx.AsyncClient | None = None) -> list[tuple[str, str, str]]:
    """The sentences in which the coach says it did or will do what the app cannot, as `wrong` gives them, each only to
    be left out. There are none when Jev is not there."""
    if not jev.enabled():
        return []
    said = [s.strip() for s in parts_of(answer)]
    asks = {str(n): jev.question(PROMISE, sentence=s) for n, s in enumerate(said)}
    about = {"the_coach_can": CAN, "the_coach_answers": answer}
    told = await jev.decide(about, asks, what="which promises the app cannot keep", http=http)
    return [(said[int(n)], "the app cannot do this", "") for n, yes in told.yes.items() if yes >= BROKEN]


def put_right(answer: str, found: Sequence[tuple[str, str, str]]) -> str:
    """The answer with those sentences as they should be."""
    for said, _, better in found:
        answer = answer.replace(said, better, 1)
    return re.sub(r" {2,}", " ", answer).strip()

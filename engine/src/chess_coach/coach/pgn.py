"""Writes a PGN from a start and its lines, because a model that writes one by hand puts a line beside the wrong move.

Each line is told whole, from the start or from the move of the main line it stands in the place of. Here they are
played on one board, carried on with Stockfish when that was asked for, given White's chance at the end, and written
and read back by python-chess.

All the lines share one time, because the player waits for them, and on the hosted copy there is only so much of
Stockfish for a day. Each line has its part of what is left. When that is over, or Stockfish does not answer, the line
ends where it stands and says so.
"""

import io
import logging
import time
from dataclasses import dataclass, field
from datetime import datetime

import chess
import chess.engine
import chess.pgn

from chess_coach import aigame, ceilings, config, db
from chess_coach.coach import board as practice
from chess_coach.coach import engine
from chess_coach.config import hosted
from chess_coach.stockfish import MATE_CP, EngineFailedError

log = logging.getLogger("chess_coach.pgn")

DEPTH = 20
SEARCH_SECONDS = 20.0  # for one position, at most
SECONDS = 30.0  # for all the lines together
HOSTED_SECONDS = ceilings.ONE_DAY_SECONDS / 4  # the same on the hosted copy: a quarter of what an account has for a day
LEAST_SECONDS = 1.0  # a search is not begun with less, because what it found would say little
LEFT_OUT = "Stockfish did not get to"
SURE = 6  # half moves of a line that Stockfish looked at well enough to repeat; the next ones are searched anew
MOST_LINES = 8
MOST_MOVES = 200  # half moves in one line
LAST_MOVE = 60  # as far as a line can be carried on
WIDTH = 60  # letters, so that it can be read beside a board as well


class PgnError(ValueError):
    """What is wrong with the lines, for the coach to put right."""


@dataclass
class Line:
    """The nodes a line goes through, from the first move of its own to its last."""

    nodes: list[chess.pgn.GameNode] = field(default_factory=list)
    ends: str = ""  # White's chance at its end, as it stands in the PGN, and what Stockfish did not get to


def write(args: dict) -> tuple[str, list[str]]:
    """The PGN, and its lines in words with White's chance at the end of each."""
    game = _start(args)
    main = game.end()
    lines = [_line(game, main, one) for one in args.get("lines") or []]
    if not lines and main is game:
        raise PgnError("Give at least one line, or a game.")
    over = time.monotonic() + (HOSTED_SECONDS if hosted() else SECONDS)
    for n, one in enumerate(lines):
        now = time.monotonic()
        _carry_on(one, args.get("to_move") or 0, until=now + (over - now) / (len(lines) - n))
    text = _text(game)
    _read_back(text)
    return text, [f"{_name(one.nodes[0])} to {_name(one.nodes[-1])}: {one.ends}" for one in lines]


# ---------- the parts ----------


def _start(args: dict) -> chess.pgn.Game:
    if args.get("game_id") and args.get("fen"):
        raise PgnError("Give a game or a position to start from, not both.")
    if args.get("game_id"):
        return _of_the_player(str(args["game_id"]))
    game = chess.pgn.Game()
    game.headers.update({"Event": _plain(args.get("title") or "Lines from ChessBrain"), "Site": "ChessBrain",
                         "Date": f"{datetime.now(config.time_zone()):%Y.%m.%d}", "Round": "-"})  # fmt: skip
    if args.get("fen"):
        try:
            start = chess.Board(args["fen"])
        except ValueError as err:
            raise PgnError(f"Not a valid FEN: {err}.") from err
        if not start.is_valid():
            raise PgnError("That position is not legal.")
        if start.fen() != chess.STARTING_FEN:
            game.setup(start)
    return game


def _of_the_player(game_id: str) -> chess.pgn.Game:
    """The game as it was played, with its names, and without what the site wrote beside the moves."""
    text = None
    if played := aigame.find(game_id):
        text = aigame.pgn(played)
    else:
        with db.connect() as con:
            found = con.execute("SELECT pgn FROM games WHERE game_id = ?", [game_id]).fetchone()
        text = found and found[0]
    game = chess.pgn.read_game(io.StringIO(text)) if text else None
    if game is None:
        raise PgnError(f"There is no game {game_id}.")
    for node in game.mainline():
        node.comment, node.nags = "", set()
    return game


def _line(game: chess.pgn.Game, main: chess.pgn.GameNode, one: dict) -> Line:
    """The line on the board of the game, beside the move it stands in the place of."""
    node: chess.pgn.GameNode = game
    if instead_of := one.get("instead_of"):
        if not (played := list(game.mainline())):
            raise PgnError("There is no main line yet. Give it first, as a line without `instead_of`.")
        node = _named(played, instead_of, "the main line").parent or game
    elif main is not game and not game.has_variation(_move(game, one["moves"][0])):
        raise PgnError("Say with `instead_of` which move of the game this line stands in the place of.")
    line = Line()
    for text in one["moves"]:
        move = _move(node, text)
        node = node.variation(move) if node.has_variation(move) else node.add_variation(move)
        line.nodes.append(node)
    for said in one.get("comments") or []:
        at = _named(line.nodes, said["move"], "that line")
        at.comment = f"{at.comment} {_plain(said['text'])}".strip()
    return line


def _move(node: chess.pgn.GameNode, text: str) -> chess.Move:
    b = node.board()
    try:
        return practice.parse_move(b, str(text).split(".")[-1])
    except ValueError as err:
        raise PgnError(f"{text} is not legal in {b.fen()}.") from err


def _name(node: chess.pgn.GameNode) -> str:
    """The move with its number: "4.cxb5", "4...a6"."""
    assert isinstance(node, chess.pgn.ChildNode)
    return f"{(node.ply() + 1) // 2}{'.' if node.ply() % 2 else '...'}{node.san()}"


def _named(nodes: list, move: str, where: str) -> chess.pgn.ChildNode:
    asked = "".join(str(move).split()).rstrip("+#!?")
    found = next((n for n in nodes if _name(n).rstrip("+#") == asked), None)
    if found is None:
        raise PgnError(f"{move} is not in {where}. Name a move with its number, like {_name(nodes[-1])}.")
    return found


def _carry_on(line: Line, to_move: int, until: float) -> None:
    """Stockfish's best moves up to `to_move`, a few at a time, and White's chance where the line ends. No search goes
    on after `until`, and the line then ends at the last position that was searched."""
    node = line.nodes[-1]
    while True:
        b = node.board()
        if b.is_game_over():
            line.ends = "checkmate" if b.is_checkmate() else "a draw"
            return
        if (found := _search(b, until)) is None:
            line.ends = f"{LEFT_OUT} it"
            return
        there = b.fullmove_number > to_move
        if there or not found.get("pv") or _left(until) < LEAST_SECONDS:
            break
        for move in found["pv"][:SURE]:
            if node.board().fullmove_number > to_move:
                break
            node = node.variation(move) if node.has_variation(move) else node.add_variation(move)
            line.nodes.append(node)
    stands = practice.chance_text(found["score"].white().score(mate_score=MATE_CP))
    line.ends = f"{stands}, Stockfish at depth {found.get('depth', DEPTH)}"
    node.comment = f"{node.comment} {line.ends}".strip()
    if not there:
        line.ends += f". {LEFT_OUT} move {to_move}"


def _left(until: float) -> float:
    return until - time.monotonic()


def _search(b: chess.Board, until: float) -> chess.engine.InfoDict | None:
    """What Stockfish says of a position, or None when there is no time left for that or it does not answer."""
    if (seconds := min(SEARCH_SECONDS, _left(until))) < LEAST_SECONDS:
        return None
    try:
        return engine.analyse(b, chess.engine.Limit(depth=DEPTH, time=seconds), multipv=1)[0]
    except EngineFailedError as err:
        log.warning("a line of a PGN goes without Stockfish: %s", err)
        return None


# ---------- the text ----------


def _plain(text: str) -> str:
    """Text for a comment or a header: on one line, and without the brackets that end a comment."""
    return " ".join(text.replace("{", "(").replace("}", ")").replace('"', "'").split())


def _text(game: chess.pgn.Game) -> str:
    return game.accept(chess.pgn.StringExporter(columns=WIDTH, headers=True, variations=True, comments=True))


def _read_back(text: str) -> None:
    again = chess.pgn.read_game(io.StringIO(text))
    if again is None or again.errors or _text(again) != text:
        raise RuntimeError("the PGN does not read back as it was written")


def told(args: dict) -> dict:
    """What the tool gives: the PGN goes under the coach's words by itself, so that nobody has to copy it."""
    text, lines = write(args)
    left_out = f" Say too what {LEFT_OUT}." if any(LEFT_OUT in one for one in lines) else ""
    return {
        "lines": lines, "summary": "Wrote the PGN",
        "app": {"under": {"text": f"```pgn\n{text}\n```"},
                "next": "The PGN stands under your answer by itself, with every line and chance, to be copied. Do not "
                        f"write it out or repeat its moves. Say in one sentence what is in it.{left_out}"},
        "chat": {"pgn": text, "next": f"Give them this PGN in a code block, letter for letter.{left_out}"},
    }  # fmt: skip

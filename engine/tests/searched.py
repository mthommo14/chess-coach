"""Games whose searches for the labels are kept in tests/data/depths.sqlite, so that no test has to wait for Stockfish.

One is a game that Claude played against Claude (`ai-games/`), the others are made up for one odd thing each. The file
is one that `chess_coach.depths` wrote. After a change here make it again, which takes a few minutes:

    uv run python -m tests.searched
"""

import contextlib
import json
import os
import shutil
import sqlite3
import tempfile
from pathlib import Path

import chess

from chess_coach import depths, fullspeed, move_labels, stockfish
from chess_coach.config import ENGINE_ROOT
from chess_coach.move_labels import DEPTH, Position

FILE = Path(__file__).parent / "data" / "depths.sqlite"
PLAYED = ENGINE_ROOT.parent / "ai-games" / "2026-12-23-opus-5-6-vs-opus-5-5.json"

MADE_UP = {
    "three moves": ("e4 e5 Qh5 Ke7 Qxe5#", chess.STARTING_FEN),
    "a mate in one is missed": ("Qf3", "6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1"),
    "stalemate from a won game": ("Kg6", "7k/5Q2/8/6K1/8/8/8/8 w - - 0 1"),
    "a queen up and repeating": ("Kh2 Kh7 Kg1 Kg8 Kh2 Kh7 Kg1 Kg8", "6k1/5pp1/7p/8/8/7P/5PP1/3Q2K1 w - - 0 1"),
    "a knight made, a dead draw": ("e8=N Kh7", "7k/4P3/8/8/8/8/6K1/8 w - - 0 1"),
    "castling": ("O-O O-O", "r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 0 1"),
    "en passant": ("d5 exd6 cxd6", "rnbqkbnr/pppp1ppp/8/4P3/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2"),
    "Black first, then one legal move": ("Qxd1+ Kxd1 Ke7", "r1bqkb1r/ppp2ppp/8/8/8/8/PPP2PPP/RNBQKB1R b KQkq - 0 7"),
    "the only legal move is mate": ("Kxc2#", "8/5Q2/8/8/p7/8/2q5/k1K4R w - - 0 1"),
    "the fiftieth move": ("Kf2", "8/8/4k3/8/8/8/R7/4K3 w - - 99 80"),
    "a bishop given away": ("d4 d5 Bh6 Nxh6", chess.STARTING_FEN),
    "a rook given away in a lost game": ("Ra2 Qxa2", "4k3/r4ppp/8/8/8/8/3Q1PPP/4K2R b K - 0 1"),
    "no move at all": ("", "8/8/8/8/8/8/8/K6k w - - 0 1"),
}
NAMES = ("played", *MADE_UP)


def boards(name: str) -> list[tuple[chess.Board, chess.Move | None]]:
    """The positions of a game, each with the move that was played there. The last has none."""
    if name == "played":
        game = json.loads(PLAYED.read_text(encoding="utf-8"))
        moves, fen = [move["san"] for move in game["moves"]], game["start_fen"]
    else:
        moves, fen = MADE_UP[name][0].split(), MADE_UP[name][1]
    board, out = chess.Board(fen), []
    for san in moves:
        move = board.parse_san(san)
        out.append((chess.Board(board.fen()), move))
        board.push(move)
    return [*out, (chess.Board(board.fen()), None)]


def copy() -> None:
    """Puts the kept searches where the app looks for them."""
    depths.file().parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(FILE, depths.file())


class Asleep:
    """A Stockfish that has nothing to do, because all is kept. It fails when it is asked."""

    def __init__(self, full: bool = False):
        self.searched_by = stockfish.FULL_SEARCHED_BY if full else stockfish.SEARCHED_BY

    def every_depth(self, board, depth, lines=1):
        raise AssertionError(f"{board.fen()} is not in {FILE.name}")

    def quit(self):
        pass


def game(name: str, small=None, full=None) -> list[Position]:
    """A game as `move_labels.judge` wants it. `copy` has to come first."""
    small, full = small or Asleep(), full or Asleep(full=True)
    out = []
    for board, move in boards(name):
        over = move_labels.is_over(board)
        one = {} if over else depths.search(small, board, DEPTH)
        two = {} if over else depths.search(full, board, DEPTH, lines=2)
        out.append(Position(board.fen(), move.uci() if move else None, one=one, two=two))
    return out


def main() -> None:
    list(map(boards, NAMES))  # a wrong move here is told before the wait
    fullspeed.ask()
    small, full = stockfish.Engine(), stockfish.Engine(full=True)
    with tempfile.TemporaryDirectory() as empty:  # and not the player's file, whose positions are the player's own
        os.environ["CHESS_COACH_DATA_DIR"] = empty
        try:
            for name in NAMES:
                print(name, len(game(name, small, full)), flush=True)
        finally:
            small.quit()
            full.quit()
        shutil.copyfile(depths.file(), FILE)
    with contextlib.closing(sqlite3.connect(FILE)) as con:
        con.execute("PRAGMA journal_mode = DELETE")  # one file, also after somebody has looked into it


if __name__ == "__main__":
    main()

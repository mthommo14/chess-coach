"""A tiny opening book and a Stockfish that says what it is told, for the lessons on the board."""

import chess
import chess.engine

from chess_coach import openings
from chess_coach.stockfish import EngineFailedError
from tests.test_lessons import opening

# Black offers a pawn, White takes it, and Black mates in the middle of the board.
SHILLING = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4"
TRAP = "4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3#"
BOOK = [
    ("C50", "Italian Game", "1. e4 e5 2. Nf3 Nc6 3. Bc4"),
    ("C50", "Italian Game: Shilling Trick", SHILLING),
    ("B12", "Caro-Kann Defense", "1. e4 c6"),
    ("B12", "Caro-Kann Defense: Test Variation", "1. e4 c6 2. d4 d5 3. e5"),
    ("C30", "King's Gambit", "1. e4 e5 2. f4"),
    ("C29", "Vienna Game: Vienna Gambit", "1. e4 e5 2. Nc3 Nf6 3. f4"),
    ("D00", "Queen's Pawn Game: Accelerated London System, Steinitz Countergambit", "1. d4 d5 2. Bf4 c5"),
    ("D00", "Queen's Pawn Game: Accelerated London System, Morris Countergambit", "1. d4 d5 2. Bf4 c5 3. e4"),
    ("B00", "Rat Defense: Test Gambit", "1. h4 d6 2. g4 Bxg4"),
    ("B00", "Rat Defense: Test Gambit, Accepted", "1. h4 d6 2. g4 Bxg4 3. f3"),
]


def ucis(pgn: str) -> list[str]:
    return openings.parse_pgn_moves(pgn)[0]


class Scripted:
    """Level everywhere, except after White has taken on e5. The best move is the line's, or else the first by name."""

    def __init__(self):
        self.line, board = {}, chess.Board()
        for uci in ucis(f"{SHILLING} {TRAP}"):
            self.line[board.epd()] = uci
            board.push_uci(uci)
        self.lost = set(list(self.line)[len(ucis(SHILLING)) + 1 :])  # from 4.Nxe5 on
        self.down = False

    def score(self, board: chess.Board) -> chess.engine.PovScore:
        taken = board.piece_at(chess.E5) == chess.Piece(chess.KNIGHT, chess.WHITE)
        lost = taken or board.epd() in self.lost
        return chess.engine.PovScore(chess.engine.Cp(-500 if lost else 0), chess.WHITE)

    def __call__(self, board, limit, multipv=None, game=None, root_moves=None, **more):
        if self.down:
            raise EngineFailedError("Stockfish is asleep.")
        infos = []
        for move in root_moves or board.legal_moves:
            after, pv = board.copy(stack=False), [move]
            after.push(move)
            score = self.score(after)
            while uci := self.line.get(after.epd()):
                pv.append(chess.Move.from_uci(uci))
                after.push(pv[-1])
            infos.append({"score": score, "pv": pv, "depth": 20})
        usual = self.line.get(board.epd())
        infos.sort(key=lambda i: (-i["score"].pov(board.turn).score(), i["pv"][0].uci() != usual, i["pv"][0].uci()))
        return infos[:multipv] if multipv else infos[0]


def book() -> openings.Book:
    return openings.Book([opening(*line) for line in BOOK])

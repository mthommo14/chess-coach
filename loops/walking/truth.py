"""What is true in chess, for the finders and for proofs: the rules by python-chess, how good a move is by Stockfish.
Nobody's opinion, and none of the code that made the sentence or the label which is judged here.
"""

import math
import re

import chess

PIECE = r"(pawn|knight|bishop|rook|queen|king)"
SQUARE = r"([a-h][1-8])"
KIND = {chess.piece_name(k): k for k in chess.PIECE_TYPES}
NODES = 3_000_000  # a few seconds; the app looks at a move for a tenth of that or less
MATE = 10_000


def untrue(fen: str, line: list[dict]) -> str:
    """The first sentence about a move of this line that the rules say is false, and why. `line` has moves with `uci`
    and with `says`, what the app tells about each. A sentence that this cannot read is taken for true."""
    board = chess.Board(fen)
    for step in line:
        move = chess.Move.from_uci(step["uci"])
        if move not in board.legal_moves:
            return f"{step['uci']} is not possible in {board.fen()}."
        if step.get("san") and board.san(move) != step["san"]:
            return f"{step['uci']} is {board.san(move)} and not {step['san']}."
        for said in re.split(r"(?<=[.!?]) (?=[A-Z])", step.get("says") or ""):
            if why := _false(board, move, said):
                return f"“{said}” is said of {board.san(move)} in {board.fen()}, and {why}."
        board.push(move)
    return ""


def _false(board: chess.Board, move: chess.Move, said: str) -> str:
    after, mover = board.copy(), board.piece_type_at(move.from_square)
    after.push(move)
    me, taken = board.turn, chess.PAWN if board.is_en_passant(move) else board.piece_type_at(move.to_square)
    castles = board.is_castling(move)
    if re.match(r"(?:That is c|C)heckmate\b", said) and not after.is_checkmate():
        return "it is no checkmate"
    if re.search(r"\bwith check\b|\bgives check\b", said) and not after.is_check():
        return "it gives no check"
    if "answer the check first" in said and not board.is_check():
        return "there is no check"
    if said.startswith("The only legal move") and board.legal_moves.count() != 1:
        return f"there are {board.legal_moves.count()} legal moves"
    if re.match(r"(?:You |They )?castles?\b", said, re.I) and not castles:
        return "that is not castling"
    to = chess.square_name(move.to_square)
    got = re.match(rf"(?:Your|The) {PIECE} takes (?:your|their) {PIECE}(?: on {SQUARE})?", said)
    if got and (mover != KIND[got[1]] or taken != KIND[got[2]] or got[3] not in (None, to)):
        return "something else takes, or is taken"
    got = re.match(rf"(?:You|They) play (?:your|the) {PIECE} to {SQUARE}", said)
    if got and not castles and (mover != KIND[got[1]] or got[2] != to):
        return "another piece moves, or to another square"
    if (got := re.match(rf"(?:Your|The) pawn becomes a {PIECE}", said)) and move.promotion != KIND[got[1]]:
        return "the pawn becomes something else"
    got = re.match(rf"(?:You |They )?takes? back on {SQUARE}", said)
    if got and (not board.is_capture(move) or got[1] != to):
        return "nothing is taken there"
    hits = re.match(r"(?:Your \w+ a|The \w+ a|A)ttacks? (?:the|your|their) (.*)", said)
    guards = re.match(r"(?:(?:You|They) p|P)rotects? (?:the|your|their) (.*)", said)
    for found, theirs in ((hits, True), (guards, False)):
        for name, square in re.findall(rf"{PIECE} on {SQUARE}", found[1]) if found else []:
            at = chess.parse_square(square)
            there = after.piece_at(at)
            if there is None or there.piece_type != KIND[name] or (there.color != me) != theirs:
                return f"no such {name} stands on {square}"
            # A piece is protected too by one that steps in between, or that pins what attacks it.
            were, are = (len(b.attackers(not me, at)) for b in (board, after))
            shut = not theirs and were and (are < were or not any(m.to_square == at for m in after.legal_moves))
            if not after.attackers(me, at) and not shut:
                return f"nothing {'attacks' if theirs else 'protects'} {square}"
    return ""


class Judge:
    """Stockfish, one search at a time, each with an empty memory, so that it says the same each time."""

    def __init__(self) -> None:
        from chess_coach.stockfish import Engine

        self._engine = Engine()

    def _chance(self, board: chess.Board, nodes: int) -> tuple[float, str]:
        """The win chance of the side to move, from 0 to 100, and its best move."""
        from chess import engine

        if board.is_checkmate():
            return 0.0, ""
        if board.is_game_over():
            return 50.0, ""
        got = self._engine.analyse(board, engine.Limit(nodes=nodes))
        cp = got["score"].pov(board.turn).score(mate_score=MATE)
        return 100 / (1 + math.exp(-0.00368208 * cp)), got["pv"][0].uci()

    def loses(self, fen: str, uci: str, nodes: int = NODES) -> int:
        """How many points of win chance this move gives away against the best one."""
        board = chess.Board(fen)
        move = chess.Move.from_uci(uci)
        if move not in board.legal_moves:
            return 100
        best, name = self._chance(board, nodes)
        if name == uci:
            return 0
        board.push(move)
        return max(0, round(best - (100 - self._chance(board, nodes)[0])))

    def best(self, fen: str, nodes: int = NODES) -> str:
        return self._chance(chess.Board(fen), nodes)[1]

    def close(self) -> None:
        self._engine.quit()

"""Why a brilliant move works: what happens when the piece is taken, and when it is left alone.

Stockfish gives the lines and the words come from rules, so nothing here is written by a language model.
"""

from functools import partial

import chess
import chess.engine

from chess_coach import brilliant, exchange, verdict
from chess_coach.coach import board as practice
from chess_coach.coach import engine
from chess_coach.stockfish import MATE_CP, chance, score_cp, win_pct

LIMIT = chess.engine.Limit(depth=brilliant.DEPTH, time=8.0)  # the player is waiting
DEEPER = chess.engine.Limit(depth=26, time=8.0)  # some sacrifices look like a draw, or lost, until here
FAR_LESS = 10.0  # points of win chance: closer than that, a deeper look hardly ever changes what is said
TAKES = 4  # ways to take that are shown
SHOWN = 6  # moves of a line that does not come to a point sooner


WhyError = verdict.VerdictError  # a question that has no answer, in words the player can read


def _search(board: chess.Board, multipv: int, limit: chess.engine.Limit = LIMIT, **only) -> list[chess.engine.InfoDict]:
    return engine.analyse(board, limit, multipv=multipv, **only)


def _judge(board: chess.Board, move: chess.Move) -> brilliant.Verdict:
    """The rule on a move. A no is only said after a deeper look: the first one can end before the sacrifice pays."""
    judged = brilliant.judge(board, move, _search)
    return brilliant.judge(board, move, partial(_search, limit=DEEPER)) if judged.fails else judged


def _replies(after: chess.Board, moves: list[chess.Move], count: int, worth: float) -> list[chess.engine.InfoDict]:
    """The best of these answers to the move, the best first. The move is `worth` its win chance against all of them, so
    where one seems to leave much less, the search has not seen the end of it and looks deeper."""
    found = _search(after, count, root_moves=moves)
    if win_pct(score_cp(found[0]["score"], not after.turn)) < worth - FAR_LESS:
        return _search(after, count, DEEPER, root_moves=moves)
    return found


def why(fen: str, text: str, lead_in: str | None = None, fen_before: str | None = None) -> dict:
    """The answer of POST /api/brilliant/why. It takes Stockfish a few seconds."""
    board, led = verdict.question(fen, lead_in, fen_before)
    lead: brilliant.Lead = (fen_before, lead_in) if led else None
    try:
        move = practice.parse_move(board, text)
    except ValueError as err:
        raise WhyError(f"{text} is not a legal move there.") from err
    judged = _judge(board, move)
    after = board.copy(stack=False)
    after.push(move)
    out = {"uci": move.uci(), "san": board.san(move), "fen": after.fen()}
    if judged.fails:
        return out | {"brilliant": None, "comment": f"{out['san']} is not brilliant: {judged.fails}.",
                      "if_taken": [], "if_refused": None}  # fmt: skip
    found = brilliant.describe(fen, move.uci(), lead)
    assert found is not None  # `judge` has counted the same
    square = chess.parse_square(found["square"]) if found["gives"] else None
    takes = [reply for reply in after.legal_moves if reply.to_square == square]
    others = [reply for reply in after.legal_moves if reply.to_square != square]
    taken = _replies(after, takes, min(TAKES, len(takes)), judged.win_after) if takes else []
    refused = _replies(after, others, 1, judged.win_after) if others else []
    return out | {
        "brilliant": found,
        "comment": _in_short(board, move, found, bool(others)),
        "if_taken": [_answer(board, move, found, info) for info in taken],
        "if_refused": _answer(board, move, found, refused[0]) if refused else None,
    }


def _in_short(board: chess.Board, move: chess.Move, found: dict, can_refuse: bool) -> str:
    san = board.san(move)
    if found["gives"]:
        works = "it works whether they take it or not" if can_refuse else "taking it is all they can do"
        return f"{san} leaves the {found['gives']} on {found['square']} to be taken, and {works}."
    queen = chess.Move(move.from_square, move.to_square, chess.QUEEN)
    after = board.copy(stack=False)
    after.push(queen)
    piece = chess.piece_name(move.promotion)
    if after.is_stalemate():
        return f"{san} makes a {piece}, because a queen would be stalemate."
    win = 100 if after.is_game_over() else chance(score_cp(_search(after, 1)[0]["score"], board.turn))
    return f"{san} makes a {piece}, because with a queen your win chance would be {win}%."


def _answer(board: chess.Board, move: chess.Move, found: dict, info: chess.engine.InfoDict) -> dict:
    """One reply to the brilliant move, and what it leads to for the side that played it."""
    me, after = board.turn, board.copy(stack=False)
    after.push(move)
    line = [m.uci() for m in info["pv"]]
    reply = info["pv"][0]
    if found["gives"] and chess.square_name(reply.to_square) == found["square"]:
        taker = chess.piece_name(after.piece_type_at(reply.from_square))
        when = f"If their {taker} takes {'yours' if taker == found['gives'] else 'the ' + found['gives']}"
    elif found["gives"]:
        when = f"If they leave the {found['gives']} alone"
    else:
        when = "Against the best answer"
    then, plies = _outcome(board, move, line, info["score"].pov(me))
    return {"uci": line[0], "san": after.san(reply), "comment": f"{when}, {then}.",
            "line": verdict.told(after.fen(), line[:plies], me)}  # fmt: skip


def _outcome(board: chess.Board, move: chess.Move, line: list[str], score: chess.engine.Score) -> tuple[str, int]:
    """What the line comes to, as the end of a sentence, and how many moves of it show that."""
    me, win = board.turn, chance(score.score(mate_score=MATE_CP))
    mate = score.mate()
    if mate is not None and mate > 0:
        return f"you mate in {mate}", 2 * mate
    counted = exchange.swing(board, [move.uci(), *line], me)
    plies = max(2, counted.ply - 1) if counted.ply else SHOWN
    if counted.ply and counted.last > 0:
        whole = [move.uci(), *line[: counted.ply - 1]]
        end = board.copy(stack=False)
        for uci in whole:
            end.push_uci(uci)
        won = exchange.haul(board, end, me, exchange.new_pieces(board, whole, me))
        return f"you win {won}", plies
    if counted.ply and counted.last == 0:
        return f"you get it all back, with a win chance of {win}%", plies
    behind = f"you stay {_points(-counted.last)} behind" if counted.ply else "nothing is won back at once"
    return f"{behind}, but your win chance is {win}%", SHOWN


def _points(count: int) -> str:
    return "a point" if count == 1 else f"{count} points"

"""Why a brilliant move works: what happens when the piece is taken, and when it is left alone.

Stockfish gives the lines and the words come from rules, so nothing here is written by a language model.
"""

from functools import partial

import chess
import chess.engine

from chess_coach import brilliant, captions, exchange, verdict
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
        "if_taken": [_answer(board, move, found, info, lead) for info in taken],
        "if_refused": _answer(board, move, found, refused[0], lead) if refused else None,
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


def _answer(
    board: chess.Board, move: chess.Move, found: dict, info: chess.engine.InfoDict, lead: brilliant.Lead
) -> dict:
    """One reply to the brilliant move, and what it leads to for the side that played it. What the move before it, the
    `lead`, took on the same square is part of the trade, in the comment and in the words of the line."""
    me, after = board.turn, board.copy(stack=False)
    after.push(move)
    start, led = captions.led_up(board.fen(), move.uci(), [lead] if lead else ())
    line = [m.uci() for m in info["pv"]]
    reply = info["pv"][0]
    taken = bool(found["gives"]) and chess.square_name(reply.to_square) == found["square"]
    if taken:
        taker = chess.piece_name(after.piece_type_at(reply.from_square))
        when = f"If their {taker} takes {'yours' if taker == found['gives'] else 'the ' + found['gives']}"
    elif found["gives"]:
        when = f"If they leave the {found['gives']} alone"
    else:
        when = "Against the best answer"
    then, plies = _outcome(board, move, line, info["score"].pov(me), taken, chess.Board(start), led)
    return {"uci": line[0], "san": after.san(reply), "comment": f"{when}, {then}.",
            "line": verdict.told(start, [*led, move.uci(), *line[:plies]], me)[len(led) + 1 :]}  # fmt: skip


def _outcome(
    board: chess.Board, move: chess.Move, line: list[str], score: chess.engine.Score, taken: bool,
    start: chess.Board, led: list[str],
) -> tuple[str, int]:  # fmt: skip
    """What the line comes to, as the end of a sentence, and how many moves of it show that. What was not `taken` does
    not come back. The count begins at `start`, from where the moves in `led` come to `board`."""
    me, win = board.turn, chance(score.score(mate_score=MATE_CP))
    mate = score.mate()
    if mate is not None and mate > 0:
        return f"you mate in {mate}", 2 * mate
    whole = [move.uci(), *line]
    if drawn := _drawn(board, whole):
        return f"{drawn}, and the game is drawn", len(line)
    trade = [*led, *whole]
    counted = exchange.swing(start, trade, me)
    settled = counted.ply > 0
    if not settled:
        counted = _on_my_turn(start, trade, me, len(led) + 2)
    plies = max(2, counted.ply - len(led) - 1) if counted.ply else SHOWN
    if counted.ply and counted.last > 0:
        return f"you win {exchange.won(start, trade[: counted.ply], me)}", plies
    if counted.ply and counted.last == 0:
        return f"you {'get it all back' if taken else 'have lost nothing'}, with a win chance of {win}%", plies
    if settled:
        cost = f"you give up {_points(-counted.last)} in all"
    elif not taken:
        return f"your win chance is {win}%", SHOWN
    else:
        cost = f"{'not all of it' if _takes(board, whole[: SHOWN + 1]) else 'nothing'} is won back at once"
    return f"{cost}, but your win chance is {win}%", SHOWN


def _drawn(board: chess.Board, line: list[str]) -> str | None:
    """Why the game is over at the end of a line that nobody wins. What was given up no longer matters then."""
    end = board.copy(stack=False)
    for uci in line:
        end.push_uci(uci)
    if end.is_stalemate():
        return "it is stalemate" if len(line) == 2 else "it ends in stalemate"
    return "neither side has the pieces to mate" if end.is_insufficient_material() else None


def _on_my_turn(board: chess.Board, line: list[str], me: chess.Color, taken: int) -> exchange.Swing:
    """What a line wins that never settles, because one capture follows another to its end. Where the side that gave
    the piece is to move, the other side has just taken what it could, so the count there promises too little if
    anything. What can be taken at that point is not lost either. Up to the move `taken` the piece has only gone."""
    start, b = exchange.balance(board, me), board.copy(stack=False)
    counts = {}
    for ply, uci in enumerate(line, 1):
        b.push_uci(uci)
        if b.turn == me and ply > taken:
            won = exchange.balance(b, me) - start
            counts[ply] = won if won > 0 else min(0, won + exchange.offered(b))
    if not counts:
        return exchange.Swing()
    last = list(counts.values())[-1]
    return exchange.Swing(last=last, ply=next(ply for ply, won in counts.items() if won == last))


def _takes(board: chess.Board, line: list[str]) -> bool:
    """Whether the side to move takes anything in a line after its first move."""
    b = board.copy(stack=False)
    for ply, uci in enumerate(line):
        move = chess.Move.from_uci(uci)
        if ply and b.turn == board.turn and b.is_capture(move):
            return True
        b.push(move)
    return False


def _points(count: int) -> str:
    return "a point" if count == 1 else f"{count} points"

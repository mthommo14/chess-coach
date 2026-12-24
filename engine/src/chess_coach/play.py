"""Playing on against Stockfish from a position of the player's own games, a puzzle, or any legal position.

Each game is a row in state.sqlite, so it survives a restart. The coach's tools play it, here and over MCP; on the
app's board the browser's Stockfish answers, and the row only says that the coach set the game up.
Every reply comes from Stockfish at one of the steps in `steps.py`. They are steps in strength, not ratings, and no
Elo is claimed for them.
"""

import chess

from chess_coach import db, rules, state, steps, strength, verdict
from chess_coach.coach import board
from chess_coach.steps import LEVELS
from chess_coach.stockfish import win_pct
from chess_coach.words import numbered


class PlayError(ValueError):
    """Something the player or the coach asked for that cannot be done, in words they can read."""


class UnknownPracticeGameError(PlayError):
    """No practice game has that id."""


class PlayConflict(PlayError):
    """The game changed while this move was being worked out."""


def _load(sim_id: str) -> tuple[dict, chess.Board]:
    sim = state.get_simulation(sim_id)
    if sim is None:
        raise UnknownPracticeGameError(f"There is no practice game {sim_id}.")
    b = chess.Board(sim["start_fen"])
    for uci in sim["moves"]:
        b.push_uci(uci)
    return sim, b


def _result(b: chess.Board) -> str | None:
    over = rules.over(b)
    return over.result() if over else None


def _view(sim: dict, b: chess.Board, reply: str | None = None) -> dict:
    return {
        "id": sim["id"], "game_id": sim["game_id"], "ply": sim["ply"], "color": sim["color"], "level": sim["level"],
        "start_fen": sim["start_fen"], "fen": b.fen(),
        "moves": [{"uci": u, "san": s} for u, s in zip(sim["moves"], _sans(sim), strict=True)],
        "line": numbered(sim["start_fen"], sim["moves"]) if sim["moves"] else "",
        "your_turn": (b.turn == chess.WHITE) == (sim["color"] == "white") and sim["result"] is None,
        "stockfish_played": reply, "result": sim["result"],
    }  # fmt: skip


def _sans(sim: dict) -> list[str]:
    b = chess.Board(sim["start_fen"])
    return [b.san_and_push(chess.Move.from_uci(u)) for u in sim["moves"]]


def start(fen: str | None = None, game_id: str | None = None, ply: int | None = None, color: str | None = None,
          level: int | None = None) -> dict:  # fmt: skip
    """A new practice game. The position is a FEN, or the one before `ply` of one of the player's analysed games.

    Without a level Stockfish plays at the step nearest the player."""
    if level is None:
        level = strength.player()["level"]
    if level not in LEVELS:
        raise PlayError(f"The level is 1 to {max(LEVELS)}.")
    if (fen is None) == (game_id is None):
        raise PlayError("Give a position in exactly one way: a FEN, or game_id with ply.")
    if game_id is not None:
        try:
            b, mine = board.game_position(game_id, ply)
        except board.Refused as err:
            raise PlayError(str(err)) from err
        color = color or mine
    else:
        try:
            b = chess.Board(fen)
        except ValueError as err:
            raise PlayError(f"Not a valid FEN: {err}.") from err
        if not b.is_valid():
            raise PlayError("That position is not legal.")
        color = color or ("white" if b.turn else "black")
    if color not in ("white", "black"):
        raise PlayError("The colour is white or black.")
    if _result(b):
        raise PlayError("The game is already over in that position.")
    sim = state.add_simulation(b.fen(), color, level, game_id, ply)
    if (b.turn == chess.WHITE) != (color == "white"):
        return _advance(sim, b, [])
    return _view(sim, b)


def _advance(sim: dict, b: chess.Board, played: list[chess.Move]) -> dict:
    """Store the player's moves already on `b`, then Stockfish's reply when the game goes on."""
    moves = sim["moves"] + [m.uci() for m in played]
    reply = None
    if _result(b) is None:
        move = steps.reply(b, sim["level"])
        reply = b.san(move)
        b.push(move)
        moves.append(move.uci())
    if not state.save_simulation(sim["id"], moves, _result(b), expected=sim["moves"]):
        raise PlayConflict("The game changed while Stockfish was thinking. Load it again.")
    updated = state.get_simulation(sim["id"])
    assert updated is not None
    return _view(updated, b, reply)


def keep(sim_id: str, fen: str, color: str, level: int, moves: list[str], resigned: bool = False) -> dict:
    """A game the app played on its own board, or as far as it has come. The same id again replaces the moves."""
    try:
        b = chess.Board(fen)
    except ValueError as err:
        raise PlayError(f"Not a valid FEN: {err}.") from err
    if not b.is_valid():
        raise PlayError("That position is not legal.")
    start, old = b.fen(), state.get_simulation(sim_id)
    if old and (old["start_fen"], old["color"]) != (start, color):
        raise PlayConflict("Another game has that id.")
    for uci in moves:
        try:
            b.push(board.parse_move(b, uci))
        except ValueError as err:
            raise PlayError(f"{uci} is not a legal move there.") from err
    moves = [m.uci() for m in b.move_stack]
    result = _result(b) or (("0-1" if color == "white" else "1-0") if resigned else None)
    if old is None or (old["moves"], old["result"], old["level"]) != (moves, result, level):
        state.keep_simulation(sim_id, start, color, level, moves, result)
    return {"id": sim_id, "result": result}


def move(sim_id: str, text: str) -> dict:
    """Play the player's move (SAN or UCI) and Stockfish's reply."""
    sim, b = _load(sim_id)
    if sim["result"]:
        raise PlayError(f"This game is over: {sim['result']}.")
    try:
        mine = board.parse_move(b, text)
    except ValueError as err:
        raise PlayError(f"{text} is not a legal move here.") from err
    b.push(mine)
    return _advance(sim, b, [mine])


def take_back(sim_id: str) -> dict:
    """Undo back to the player's previous turn."""
    sim, b = _load(sim_id)
    moves = list(sim["moves"])
    mine = chess.WHITE if sim["color"] == "white" else chess.BLACK
    undone = False
    while b.move_stack and not (undone and b.turn == mine):
        b.pop()
        moves.pop()
        undone = undone or b.turn == mine
    if not undone:
        raise PlayError("There is no move of yours to take back.")
    if not state.save_simulation(sim_id, moves, None, expected=sim["moves"]):
        raise PlayConflict("The game changed at the same time. Load it again.")
    updated = state.get_simulation(sim_id)
    assert updated is not None
    return _view(updated, b)


def get(sim_id: str) -> dict:
    sim, b = _load(sim_id)
    return _view(sim, b)


def _win(b: chess.Board, sim: dict) -> float:
    white = win_pct(verdict.evaluate(b, game_id=sim["game_id"])[0])
    return round(white if sim["color"] == "white" else 100 - white, 1)


def compare(sim_id: str) -> dict:
    """How the practice game went: the win chance at the start and now, the player's move that cost the most, and what
    happened in the real game from the same position, when they had the same side in it."""
    sim, b = _load(sim_id)
    at_start = _win(chess.Board(sim["start_fen"]), sim)
    out = {
        "id": sim_id, "color": sim["color"], "result": sim["result"], "moves_played": len(sim["moves"]),
        "win_at_start": at_start, "win_now": _win(b, sim) if sim["moves"] else at_start,
        "depth": verdict.DEPTH, "game": None,
        "costliest": verdict.to_look_at(b, sim["color"], sim["game_id"]) if sim["moves"] else None,
    }  # fmt: skip
    if sim["game_id"] and sim["ply"]:
        with db.connect() as con:
            row = con.execute(
                "SELECT g.outcome, g.opp_username, g.my_color, m.mine, m.mover_win_before, m.mover_win_after "
                "FROM games g JOIN moves m USING (game_id) "
                "WHERE g.game_id = ? ORDER BY abs(m.ply - ?) LIMIT 1",
                [sim["game_id"], sim["ply"] + max(len(sim["moves"]) - 1, 0)],
            ).fetchone()
        if row and row[2] == sim["color"][0]:  # from the other side it is another game
            outcome, opponent, _, mine, before, after = row
            then = after if sim["moves"] else before
            out["game"] = {
                "outcome": {"W": "won", "L": "lost", "D": "drew"}[outcome], "opponent": opponent,
                "win_at_same_move": round(then if mine else 100 - then, 1),
            }  # fmt: skip
    return out

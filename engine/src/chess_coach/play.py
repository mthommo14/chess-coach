"""Playing on against Stockfish from a position of the player's own games, a puzzle, or any legal position.

Each game is a row in state.sqlite, so it survives a restart and both the app and the MCP server can carry it on.
Every reply comes from Stockfish at a reduced strength. The levels are steps in strength, not ratings: Stockfish's
own rating scale starts at 1320, above many club players, so no Elo is claimed for them.
"""

import chess
import chess.engine

from chess_coach import db, state
from chess_coach.coach import board, engine
from chess_coach.stockfish import MATE_CP, win_pct
from chess_coach.words import numbered

# level -> (Stockfish's Skill Level 0-20, search depth)
LEVELS = {1: (0, 1), 2: (0, 3), 3: (2, 5), 4: (5, 6), 5: (8, 8), 6: (12, 10), 7: (16, 13), 8: (20, 16)}
DEFAULT_LEVEL = 3
REPLY_SECONDS = 5.0  # a slow computer answers a little weaker rather than late
SCORE_DEPTH = 18  # as deep as the game review, so the two can be compared
SCORE_SECONDS = 8.0  # the player is waiting for it


class PlayError(ValueError):
    """Something the player or the coach asked for that cannot be done, in words they can read."""


class UnknownPracticeGameError(PlayError):
    """No practice game has that id."""


class PlayMovedOn(PlayError):
    """The player's board shows an older position than the game."""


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
    outcome = b.outcome(claim_draw=True)
    return outcome.result() if outcome else None


def _reply(b: chess.Board, level: int) -> chess.Move:
    skill, depth = LEVELS[level]
    return engine.play(b, chess.engine.Limit(depth=depth, time=REPLY_SECONDS), {"Skill Level": skill})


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
          level: int = DEFAULT_LEVEL) -> dict:  # fmt: skip
    """A new practice game. The position is a FEN, or the one before `ply` of one of the player's analysed games."""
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
        move = _reply(b, sim["level"])
        reply = b.san(move)
        b.push(move)
        moves.append(move.uci())
    if not state.save_simulation(sim["id"], moves, _result(b), expected=sim["moves"]):
        raise PlayConflict("The game changed while Stockfish was thinking. Load it again.")
    updated = state.get_simulation(sim["id"])
    assert updated is not None
    return _view(updated, b, reply)


def _check_seen(sim: dict, seen: int | None) -> None:
    """Refuse a move made on an older position, from a second tab or after an answer that never arrived."""
    if seen is not None and seen != len(sim["moves"]):
        raise PlayMovedOn("This game has moved on since your board was drawn. Load it again.")


def move(sim_id: str, text: str, seen: int | None = None) -> dict:
    """Play the player's move (SAN or UCI) and Stockfish's reply. `seen` is how many moves the player's board shows."""
    sim, b = _load(sim_id)
    _check_seen(sim, seen)
    if sim["result"]:
        raise PlayError(f"This game is over: {sim['result']}.")
    try:
        mine = board.parse_move(b, text)
    except ValueError as err:
        raise PlayError(f"{text} is not a legal move here.") from err
    b.push(mine)
    return _advance(sim, b, [mine])


def take_back(sim_id: str, seen: int | None = None) -> dict:
    """Undo back to the player's previous turn."""
    sim, b = _load(sim_id)
    _check_seen(sim, seen)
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


def _win(b: chess.Board, color: str) -> float:
    pov = chess.WHITE if color == "white" else chess.BLACK
    if b.is_game_over():
        result = b.result()
        return 50.0 if result == "1/2-1/2" else 100.0 if (result == "1-0") == (pov == chess.WHITE) else 0.0
    info = engine.analyse(b, chess.engine.Limit(depth=SCORE_DEPTH, time=SCORE_SECONDS))
    return round(win_pct(info["score"].pov(chess.WHITE).score(mate_score=MATE_CP)) if pov else
                 100 - win_pct(info["score"].pov(chess.WHITE).score(mate_score=MATE_CP)), 1)  # fmt: skip


def _stored_start(sim: dict) -> float | None:
    """The player's win chance at the start as the review of that game already gives it, or None."""
    if not (sim["game_id"] and sim["ply"]):
        return None
    with db.connect() as con:
        row = con.execute(
            "SELECT mover_win_before, fen_before FROM moves WHERE game_id = ? AND ply = ?", [sim["game_id"], sim["ply"]]
        ).fetchone()
    if row is None or row[1] != sim["start_fen"]:
        return None
    mover = "white" if chess.Board(row[1]).turn else "black"
    return round(row[0] if mover == sim["color"] else 100 - row[0], 1)


def compare(sim_id: str) -> dict:
    """How the practice game went next to the real one: the win chance at the start and now, and what happened in
    the game from the same position."""
    sim, b = _load(sim_id)
    stored = _stored_start(sim)
    at_start = stored if stored is not None else _win(chess.Board(sim["start_fen"]), sim["color"])
    out = {
        "id": sim_id, "result": sim["result"], "moves_played": len(sim["moves"]),
        "win_at_start": at_start, "win_now": _win(b, sim["color"]) if sim["moves"] else at_start,
        "depth": SCORE_DEPTH, "game": None,
    }  # fmt: skip
    if sim["game_id"] and sim["ply"]:
        with db.connect() as con:
            row = con.execute(
                "SELECT g.outcome, g.opp_username, m.mine, m.mover_win_before, m.mover_win_after "
                "FROM games g JOIN moves m USING (game_id) "
                "WHERE g.game_id = ? ORDER BY abs(m.ply - ?) LIMIT 1",
                [sim["game_id"], sim["ply"] + max(len(sim["moves"]) - 1, 0)],
            ).fetchone()
        if row:
            outcome, opponent, mine, before, after = row
            then = after if sim["moves"] else before
            out["game"] = {
                "outcome": {"W": "won", "L": "lost", "D": "drew"}[outcome], "opponent": opponent,
                "win_at_same_move": round(then if mine else 100 - then, 1),
            }  # fmt: skip
    return out

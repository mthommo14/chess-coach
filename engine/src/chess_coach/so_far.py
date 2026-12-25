"""How the position of a puzzle came about: the moves of the player's own game up to it.

They are looked up when a set is given out and kept nowhere, because the database has them already, also on the hosted
copy."""

import contextlib
from collections import defaultdict
from collections.abc import Sequence

import duckdb

from chess_coach import db


def with_games(puzzles: Sequence[dict]) -> list[dict]:
    """The same puzzles, each with its `game_so_far` (docs/api.md)."""
    ids = sorted({p["game"]["id"] for p in puzzles if p["game"]})
    games: dict[str, list[tuple[int, str, str]]] = defaultdict(list)
    if ids:
        with contextlib.suppress(db.DatabaseMissingError, duckdb.Error), db.connect() as con:
            sql = "SELECT game_id, ply, uci, fen_before FROM moves WHERE list_contains(?, game_id) ORDER BY ply"
            for game, *move in con.execute(sql, [ids]).fetchall():
                games[game].append(tuple(move))
    return [p | {"game_so_far": _so_far(p, games[p["game"]["id"]]) if p["game"] else None} for p in puzzles]


def _so_far(puzzle: dict, game: list[tuple[int, str, str]]) -> dict | None:
    """The moves before the lead-in. None unless the game is known from its first move to that very position: what is
    only nearly the way there would be a game that was not played."""
    if not puzzle["lead_in"]:
        return None
    asked = (puzzle["lead_in"]["uci"], puzzle["fen_before_lead_in"])
    at = next((n for n, (_, uci, fen) in enumerate(game) if (uci, fen) == asked), None)
    if at is None or [ply for ply, _, _ in game[: at + 1]] != list(range(1, at + 2)):
        return None
    return {"start_fen": game[0][2], "moves": [uci for _, uci, _ in game[:at]]}

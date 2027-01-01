"""The position that stands for a row in a list (`Picture` in docs/api.md): for a conversation, a game, a lesson and a
mistake alike.
"""

import contextlib
import io
import re
from collections.abc import Iterable
from functools import lru_cache

import chess
import chess.pgn

from chess_coach import config, db

_LAST = re.compile(r'\[CurrentPosition "([^"]+)"\]')  # Chess.com writes the last position into its games


def picture(fen: str, orientation: str, last_move: dict | None = None) -> dict:
    return {"fen": fen, "orientation": orientation, "last_move": last_move}


def after(fen: str, ucis: Iterable[str], orientation: str) -> dict:
    """The position after these moves, with the last of them."""
    board, last = chess.Board(fen), None
    for uci in ucis:
        board.push_uci(uci)
    if board.move_stack:
        move = board.pop()
        last = {"uci": move.uci(), "san": board.san(move)}
        board.push(move)
    return picture(board.fen(), orientation, last)


# ---------- games ----------


def of_games(ids: list[str]) -> dict[str, dict]:
    """Each game after the move that turned it, or else at its end."""
    if not ids:
        return {}
    with db.connect() as con:
        analysed = db.fetch_dicts(con.execute(
            "SELECT m.game_id, m.fen_before, m.uci, m.color, m.mine FROM moves m "
            "LEFT JOIN game_reports r USING (game_id) WHERE list_contains(?, m.game_id) QUALIFY row_number() OVER "
            "(PARTITION BY m.game_id ORDER BY m.ply = r.turning_ply DESC NULLS LAST, m.ply DESC) = 1", [ids],
        ))  # fmt: skip
        out = {m["game_id"]: _of_move(m) for m in analysed}
        rest = con.execute(
            "SELECT game_id, my_color, pgn FROM games WHERE game_id IN (SELECT unnest(?))",
            [[i for i in ids if i not in out]],
        ).fetchall()
    return out | {game_id: _end(pgn or "", "white" if color == "w" else "black") for game_id, color, pgn in rest}


def _of_move(m: dict) -> dict:
    return after(m["fen_before"], [m["uci"]], "white" if (m["color"] == "w") == m["mine"] else "black")


@lru_cache(maxsize=2048)
def _end(pgn: str, orientation: str) -> dict:
    """The end of a game that is not analysed. Playing one through takes a millisecond or two, which a long list feels,
    so where the site has written the position down it is taken from there, without the last move."""
    if found := _LAST.search(pgn):
        with contextlib.suppress(ValueError):  # anything can be in a game that was pasted
            return picture(chess.Board(found.group(1)).fen(), orientation)  # some come without the counts of moves
    game = chess.pgn.read_game(io.StringIO(pgn)) or chess.pgn.Game()
    return after(game.board().fen(), [m.uci() for m in game.mainline_moves()], orientation)


def of_mistakes() -> dict[str, dict]:
    """For each pattern the player's newest game with it: which move it was, the costliest there, the position before
    it, and its picture."""
    with db.connect() as con:
        rows = db.fetch_dicts(con.execute(
            "SELECT w.pattern, m.game_id, m.ply, m.fen_before, m.uci, m.color, m.mine FROM mistakes w "
            "JOIN games g USING (game_id) JOIN moves m ON m.game_id = w.game_id AND m.ply = w.ply "
            "WHERE g.time_class = ? QUALIFY row_number() OVER "
            "(PARTITION BY w.pattern ORDER BY g.end_time DESC, w.game_id, w.loss DESC, w.ply) = 1",
            [config.time_class()],
        ))  # fmt: skip
    return {
        r["pattern"]: {
            "newest": {"game_id": r["game_id"], "ply": r["ply"], "fen": r["fen_before"]},
            "board": _of_move(r),
        }
        for r in rows
    }


# ---------- opening lessons ----------


def of_lesson(opening: str, side: str, lines: list[dict]) -> dict:
    """The end of the opening's own moves, with which every line begins. Without the book: of what the lines share."""
    from chess_coach import openings

    shared: list[str] = []
    for moves in zip(*([m["uci"] for m in line["moves"]] for line in lines), strict=False):
        if len(set(moves)) > 1:
            break
        shared.append(moves[0])
    try:
        found = openings.book().by_name(opening)
    except openings.BookMissingError:
        found = None
    if found and tuple(shared[: len(found.uci)]) == found.uci:
        shared = shared[: len(found.uci)]
    return after(chess.STARTING_FEN, shared, side)

"""What is true of the made-up player, read straight from the run's data and not through the coach's tools."""

import duckdb

from chess_coach import queries, state
from chess_coach.config import coach_db


def rows(sql: str, *params) -> list[dict]:
    with duckdb.connect(str(coach_db()), read_only=True) as con:
        cur = con.execute(sql, list(params))
        names = [d[0] for d in cur.description]
        return [dict(zip(names, r, strict=True)) for r in cur.fetchall()]


def one(sql: str, *params) -> dict:
    return rows(sql, *params)[0]


def newest() -> dict:
    """The last game played. It is not analysed yet."""
    return one("SELECT * FROM games ORDER BY end_time DESC LIMIT 1")


def analysed() -> int:
    return one("SELECT count(*) AS n FROM game_reports")["n"]


def lost_game() -> dict:
    """The newest analysed loss that was decided by one of the player's own moves."""
    return one("SELECT g.*, r.story, r.turning_ply FROM games g JOIN game_reports r USING (game_id) "
               "JOIN moves m ON m.game_id = g.game_id AND m.ply = r.turning_ply "
               "WHERE g.outcome = 'L' AND m.mine ORDER BY g.end_time DESC LIMIT 1")  # fmt: skip


def thrown_game() -> dict:
    """A loss in which the player had been winning."""
    return one("SELECT g.*, r.turning_ply FROM games g JOIN game_reports r USING (game_id) "
               "WHERE g.outcome = 'L' AND r.best_win >= 80 "
               "ORDER BY r.best_win DESC, g.end_time DESC LIMIT 1")  # fmt: skip


def move(game_id: str, ply: int) -> dict:
    return one("SELECT * FROM moves WHERE game_id = ? AND ply = ?", game_id, ply)


def costly_moves(game_id: str) -> list[dict]:
    """The player's own mistakes and blunders in a game, costliest first."""
    return rows("SELECT * FROM moves WHERE game_id = ? AND mine AND loss >= 0.10 ORDER BY loss DESC LIMIT 5", game_id)


def best_move() -> dict:
    """A quiet middlegame move of the player's that was Stockfish's first choice."""
    return one(
        "SELECT m.*, g.opp_username FROM moves m JOIN games g USING (game_id) WHERE m.mine AND m.cls = 'Best' "
        "AND m.move_no BETWEEN 14 AND 25 AND NOT contains(m.san, 'x') AND NOT contains(m.san, '+') "
        "AND length(m.san) = 3 AND m.mover_win_after BETWEEN 40 AND 70 ORDER BY g.end_time DESC, m.ply LIMIT 1"
    )


def top_pattern() -> dict:
    from chess_coach.classify import PATTERNS

    top = one("SELECT pattern, sum(loss) AS lost, count(*) AS n FROM mistakes GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 1")
    return top | {"title": PATTERNS[top["pattern"]][0]}


def record(where: str) -> dict:
    return one(f"SELECT count(*) AS games, count(*) FILTER (outcome = 'W') AS wins, "
               f"count(*) FILTER (outcome = 'L') AS losses FROM games WHERE {where}")  # fmt: skip


def rating() -> int:
    return newest()["my_rating"]


def sets() -> list[dict]:
    return state.list_sets()


def notes(kind: str) -> list[dict]:
    return state.list_memory(kind, True, 50)


def puzzle_that_wins() -> dict:
    """One of the player's own puzzles whose text says what the move wins."""
    found = one("SELECT id FROM puzzles WHERE explanation LIKE '%wins a%' ORDER BY id LIMIT 1")
    return queries.get_puzzles([found["id"]])[found["id"]]

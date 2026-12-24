"""Brilliant moves in the player's analysed games: the ones that either side played or missed.

Most moves are settled by what the analysis has stored and by counting on the board. Stockfish then looks at the few
that are left once more, at the depth of the analysis, for how good the best other move is. Its answers are kept in
parquet/brilliant_checks.parquet, so a run only searches new games.
"""

from __future__ import annotations

from dataclasses import asdict

import chess
import chess.engine
import duckdb

from chess_coach import brilliant, checks, db
from chess_coach.analyse import Progress, write_parquet
from chess_coach.config import STUDY, moves_parquet, parquet_dir
from chess_coach.lazy import pl, schemas

MISSED_LOSS = 0.05  # a move this much worse than Stockfish's choice may have missed something


def candidates(moves: pl.DataFrame) -> list[dict]:
    """The moves worth a search, played or missed, as rows of the `brilliants` table without the win chances."""
    good = (pl.col("loss") < brilliant.AS_GOOD / 100) & (pl.col("mover_win_after") >= brilliant.SOUND)
    missed = (pl.col("loss") >= MISSED_LOSS) & (pl.col("mover_win_before") >= brilliant.SOUND)
    before = {(r["game_id"], r["ply"]): r for r in moves.select("game_id", "ply", "fen_before", "uci").to_dicts()}
    out = []
    for r in moves.filter(good | missed).sort("game_id", "ply").iter_rows(named=True):
        found = r["loss"] < MISSED_LOSS
        uci = r["uci"] if found else r["best_uci"]
        led = before.get((r["game_id"], r["ply"] - 1), {})
        lead = (led["fen_before"], led["uci"]) if led else None
        board = brilliant.set_up(r["fen_before"], lead)
        if uci and (seen := brilliant.look(board, chess.Move.from_uci(uci))):
            out.append({
                "game_id": r["game_id"], "ply": r["ply"], "mine": r["mine"], "found": found,
                "lead_fen": led.get("fen_before"), "lead_uci": led.get("uci"), "fen": r["fen_before"], "uci": uci,
                "san": r["san"] if found else r["best_san"], "kind": seen[0], "score": seen[1],
            })  # fmt: skip
    return out


def _lead(row: dict) -> brilliant.Lead:
    return (row["lead_fen"], row["lead_uci"]) if row["lead_uci"] else None


def compute(workers: int, on_progress: Progress | None = None) -> pl.DataFrame:
    def check(row: dict) -> checks.Check:
        board, move = brilliant.set_up(row["fen"], _lead(row)), chess.Move.from_uci(row["uci"])
        limit = chess.engine.Limit(depth=brilliant.DEPTH)
        return lambda engine: asdict(
            brilliant.judge(board, move, lambda b, multipv: engine.analyse(b, limit, multipv=multipv))
        )

    rows = candidates(pl.read_parquet(moves_parquet()))
    todo = {f"{r['fen']}|{r['uci']}": check(r) for r in rows}
    found = checks.run("brilliant_checks", brilliant.VERSION, todo, workers, on_progress)
    out = []
    for r in rows:
        verdict = found.get(f"{r['fen']}|{r['uci']}")
        if verdict and verdict["fails"] is None:
            out.append(r | {key: round(verdict[key], 1) for key in ("win_after", "win_otherwise")})
    return pl.DataFrame(out, schema=schemas.BRILLIANTS)


def run(workers: int, on_progress: Progress | None = None) -> pl.DataFrame:
    df = compute(workers, on_progress)
    write_parquet(df, parquet_dir() / "brilliants.parquet")
    mine = df.filter(pl.col("mine"))
    print(f"Brilliant moves: {mine['found'].sum()} played by the player, {(~mine['found']).sum()} missed, "
          f"{df.height - mine.height} by opponents")  # fmt: skip
    return df


# ---------- reading them ----------


def _query(sql: str, params: list) -> list[dict]:
    """Nothing while there is no database, or it is from before there was such a table."""
    try:
        with db.connect() as con:
            return db.fetch_dicts(con.execute(sql, params))
    except (db.DatabaseMissingError, duckdb.CatalogException):
        return []


def _still(rows: list[dict]) -> list[dict]:
    """Without the moves that an older rule kept and this one does not: the table is only made again by the next run."""
    return [r for r in rows if brilliant.describe(r["fen"], r["uci"], _lead(r))]


def in_game(game_id: str) -> dict[int, dict]:
    """What a review needs, by ply: `brilliant` for one that was played, `missed_brilliant` for one that was not."""
    return {
        r["ply"]: {"brilliant" if r["found"] else "missed_brilliant": brilliant.describe(r["fen"], r["uci"], _lead(r))}
        for r in _still(_query("SELECT * FROM brilliants WHERE game_id = ?", [game_id]))
    }


# The player's own: a pasted game of other people has a side called "mine" as well.
_MINE = f"FROM brilliants b JOIN games g USING (game_id) WHERE b.mine AND g.rules <> '{STUDY}' AND b.found = ?"


def puzzle_ids(kind: str = "any") -> list[str]:
    """The player's own puzzles that ask for a brilliant move of this kind, newest game first."""
    rows = _query(
        "SELECT DISTINCT p.id, p.ended_at FROM puzzles p JOIN brilliants b ON b.game_id = p.game_id AND b.fen = p.fen "
        "AND b.uci = p.solution[1].uci WHERE ? IN ('any', b.kind) ORDER BY p.ended_at DESC, p.id",
        [kind],
    )
    return [r["id"] for r in rows]


def count(found: bool) -> int:
    return len(_still(_query(f"SELECT b.* {_MINE}", [found])))


def newest(found: bool, limit: int) -> list[dict]:
    """The player's brilliant moves that they played, or missed, as the API's `BrilliantMove`, newest game first."""
    from chess_coach.queries import iso

    rows = _query(
        "SELECT f.*, m.uci AS played_uci, m.san AS played_san, m.move_no, l.san AS lead_san, "
        "(SELECT min(p.id) FROM puzzles p WHERE p.game_id = f.game_id AND p.fen = f.fen AND p.solution[1].uci = f.uci) "
        f"AS puzzle_id FROM (SELECT b.*, g.url, g.end_time, g.opp_username, g.opp_rating, g.my_color {_MINE}) f "
        "JOIN moves m USING (game_id, ply) LEFT JOIN moves l ON l.game_id = f.game_id AND l.ply = f.ply - 1 "
        "ORDER BY f.end_time DESC, f.ply LIMIT ?",
        [found, limit],
    )
    return [
        {
            "game": {
                "id": r["game_id"], "url": r["url"], "ended_at": iso(r["end_time"]), "opponent": r["opp_username"],
                "opponent_rating": r["opp_rating"], "my_color": "white" if r["my_color"] == "w" else "black",
                "move_no": r["move_no"],
            },
            "ply": r["ply"], "fen": r["fen"],
            "lead_in": {"uci": r["lead_uci"], "san": r["lead_san"]} if r["lead_uci"] else None,
            "fen_before_lead_in": r["lead_fen"], "uci": r["uci"], "san": r["san"], "found": r["found"],
            "played": {"uci": r["played_uci"], "san": r["played_san"]},
            "win_after": r["win_after"], "win_otherwise": r["win_otherwise"],
            "brilliant": brilliant.describe(r["fen"], r["uci"], _lead(r)), "puzzle_id": r["puzzle_id"],
        }
        for r in _still(rows)
    ]  # fmt: skip

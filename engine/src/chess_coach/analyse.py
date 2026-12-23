"""Turn raw Chess.com JSON into parquet.

Stage 1 rebuilds parquet/games.parquet from every month in config.raw_dir() (one row per game, takes seconds).
Stage 2 runs Stockfish 19 lite over every position of the selected games and adds one row per move to
parquet/moves.parquet. Games already in moves.parquet are skipped, so reruns only analyse new games.
Progress is saved every 10 games, so an interrupted run loses little.

Speed: about 1 second per position per worker, so roughly 100 rapid games in 20 minutes on 7 workers.
"""

from __future__ import annotations

import io
import json
import math
import os
import queue
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import UTC, datetime, timedelta
from pathlib import Path

import chess
import chess.engine
import chess.pgn

from chess_coach import stockfish
from chess_coach.collect import played_in
from chess_coach.config import games_parquet, moves_parquet, parquet_dir, raw_dir, time_zone, username
from chess_coach.lazy import pl, schemas
from chess_coach.stockfish import ENGINE_NAME, MATE_CP, win_pct

DRAWS = {"agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"}
PIECE_VALUE = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}

Progress = Callable[[int, int], None]  # (games finished, games to do)


def write_parquet(df: pl.DataFrame, path: Path) -> None:
    tmp = path.with_suffix(".tmp")
    df.write_parquet(tmp)
    os.replace(tmp, path)


# ---------- stage 1: games ----------


def parse_time_control(tc: str) -> tuple[int | None, int | None]:
    """'600' -> (600, 0), '600+5' -> (600, 5), daily '1/86400' -> (None, None)."""
    if "/" in tc:
        return None, None
    base, _, inc = tc.partition("+")
    return int(base), int(inc or 0)


def game_row(g: dict) -> dict:
    me_white = g["white"]["username"].lower() == username()
    me, opp = (g["white"], g["black"]) if me_white else (g["black"], g["white"])
    acc = g.get("accuracies") or {}
    base, inc = parse_time_control(g["time_control"])
    pgn = g.get("pgn", "")
    headers = chess.pgn.read_headers(io.StringIO(pgn)) if pgn else None
    eco_url = g.get("eco", "")
    return {
        "game_id": g["url"].rstrip("/").rsplit("/", 1)[-1],
        "url": g["url"],
        "end_time": datetime.fromtimestamp(g["end_time"], UTC),
        "time_class": g["time_class"],
        "time_control": g["time_control"],
        "base_s": base,
        "inc_s": inc,
        "rated": g.get("rated"),
        "rules": g["rules"],
        "my_color": "w" if me_white else "b",
        "my_rating": me.get("rating"),
        "opp_username": opp["username"],
        "opp_rating": opp.get("rating"),
        "my_result": me["result"],
        "opp_result": opp["result"],
        "outcome": "W" if me["result"] == "win" else "D" if me["result"] in DRAWS else "L",
        "eco": headers.get("ECO") if headers else None,
        "opening": eco_url.rstrip("/").rsplit("/", 1)[-1].replace("-", " ") if eco_url else None,
        "chesscom_acc_me": acc.get("white" if me_white else "black"),
        "chesscom_acc_opp": acc.get("black" if me_white else "white"),
        "pgn": pgn,
    }


def build_games() -> pl.DataFrame:
    paths = sorted((raw_dir() / "games").glob("*.json"))
    found = [g for p in paths for g in json.loads(p.read_text(encoding="utf-8"))["games"]]
    rows = [game_row(g) for g in found if played_in(g)]
    if n := len(found) - len(rows):  # without the player in it there is no "my colour" and no result
        print(f"{n} game{'s' * (n > 1)} on disk {'are' if n > 1 else 'is'} not {username()}'s and left out.")
    df = pl.DataFrame(rows, schema=schemas.GAMES).unique("game_id", keep="last").sort("end_time")
    write_parquet(df, games_parquet())
    return df


# ---------- stage 2: engine analysis ----------


def classify(loss: float, is_best: bool) -> str:
    """Chess.com's published expected-points-lost bands."""
    if is_best:
        return "Best"
    if loss < 0.02:
        return "Excellent"
    if loss < 0.05:
        return "Good"
    if loss < 0.10:
        return "Inaccuracy"
    if loss < 0.20:
        return "Mistake"
    return "Blunder"


def accuracy(mover_win_before: float, mover_win_after: float) -> float:
    """Lichess's published per-move accuracy from the mover's win chance before and after."""
    raw = 103.1668 * math.exp(-0.04354 * (mover_win_before - mover_win_after)) - 3.1669
    return round(max(0.0, min(100.0, raw)), 2)


def evaluate(engine, board: chess.Board, depth: int, game_id: str):
    """Return (cp, mate, pv), White's point of view."""
    if board.is_checkmate():
        return (-MATE_CP if board.turn == chess.WHITE else MATE_CP), None, []
    if board.is_game_over():
        return 0, None, []
    info = engine.analyse(board, chess.engine.Limit(depth=depth), game=game_id)
    score = info["score"].white()
    return score.score(mate_score=MATE_CP), score.mate(), info.get("pv", [])


def read_positions(game: dict) -> tuple[list[chess.pgn.ChildNode], list[chess.Board]]:
    """The game's moves and every position: the start and the one after each move."""
    pgn_game = chess.pgn.read_game(io.StringIO(game["pgn"]))
    nodes = list(pgn_game.mainline()) if pgn_game else []
    if not nodes:
        return [], []
    board = pgn_game.board()
    positions = [board.copy()]
    for node in nodes:
        board.push(node.move)
        positions.append(board.copy())
    return nodes, positions


def analyse_game(engine, game: dict, depth: int, on_move: Progress | None = None) -> list[dict]:
    nodes, positions = read_positions(game)
    evals = []
    for i, b in enumerate(positions):
        evals.append(evaluate(engine, b, depth, game["game_id"]))
        if on_move and i:
            on_move(i, len(nodes))
    return move_rows(game, nodes, positions, evals, [depth] * len(positions))


def move_rows(game: dict, nodes: list, positions: list[chess.Board], evals: list, depths: list[int]) -> list[dict]:
    """One row per move from the evaluation of every position; a row's depth is the shallower of its two positions."""
    me = chess.WHITE if game["my_color"] == "w" else chess.BLACK
    inc = game["inc_s"] or 0
    last_clock = {chess.WHITE: game["base_s"], chess.BLACK: game["base_s"]}
    rows = []
    for i, node in enumerate(nodes):
        before = positions[i]
        mover = before.turn
        cp_b, mate_b, pv = evals[i]
        cp_a = evals[i + 1][0]
        wb, wa = win_pct(cp_b), win_pct(cp_a)
        mb, ma = (wb, wa) if mover == chess.WHITE else (100 - wb, 100 - wa)
        loss = max(0.0, mb - ma) / 100
        best = pv[0] if pv else None
        try:
            best_line = before.variation_san(pv[:8]) if pv else None
        except (ValueError, AssertionError):
            best_line = None
        clock = node.clock()
        spent = None
        if clock is not None and last_clock[mover] is not None:
            spent = round(last_clock[mover] - clock + inc, 1)
        if clock is not None:
            last_clock[mover] = clock
        mat = {chess.WHITE: 0, chess.BLACK: 0}
        non_pawn = 0
        for piece in before.piece_map().values():
            mat[piece.color] += PIECE_VALUE[piece.piece_type]
            if piece.piece_type not in (chess.PAWN, chess.KING):
                non_pawn += PIECE_VALUE[piece.piece_type]
        rows.append(
            {
                "game_id": game["game_id"],
                "ply": i + 1,
                "move_no": before.fullmove_number,
                "color": "w" if mover == chess.WHITE else "b",
                "mine": mover == me,
                "san": before.san(node.move),
                "uci": node.move.uci(),
                "fen_before": before.fen(),
                "best_uci": best.uci() if best else None,
                "best_san": before.san(best) if best else None,
                "best_line": best_line,
                "eval_before_cp": cp_b,
                "eval_after_cp": cp_a,
                "mate_before": mate_b,
                "mover_win_before": round(mb, 2),
                "mover_win_after": round(ma, 2),
                "loss": round(loss, 4),
                "cls": classify(loss, best == node.move or node.board().is_checkmate()),
                "accuracy": accuracy(mb, ma),
                "clock_s": clock,
                "spent_s": spent,
                "mat_w": mat[chess.WHITE],
                "mat_b": mat[chess.BLACK],
                "non_pawn": non_pawn,
                "depth": min(depths[i], depths[i + 1]),
                "engine": ENGINE_NAME,
            }
        )
    return rows


def analyse(todo: list[dict], depth: int, workers: int, on_progress: Progress | None = None,
            on_move: Progress | None = None) -> None:  # fmt: skip
    path = moves_parquet()
    done = pl.read_parquet(path) if path.exists() else pl.DataFrame(schema=schemas.MOVES)
    pending: list[dict] = []

    def save() -> None:
        nonlocal done, pending
        if pending:
            done = pl.concat([done, pl.DataFrame(pending, schema=schemas.MOVES)]).sort("game_id", "ply")
            write_parquet(done, path)
            pending = []

    engines: queue.Queue = queue.Queue()
    started = [stockfish.Engine() for _ in range(workers)]
    for e in started:
        engines.put(e)

    def task(game: dict) -> tuple[dict, list[dict]]:
        e = engines.get()
        try:
            return game, analyse_game(e, game, depth, on_move)
        finally:
            engines.put(e)

    pool = ThreadPoolExecutor(workers)
    t0 = time.time()
    try:
        futures = [pool.submit(task, g) for g in todo]
        for n, fut in enumerate(as_completed(futures), 1):
            game, rows = fut.result()
            pending.extend(rows)
            eta = (time.time() - t0) / n * (len(todo) - n) / 60
            print(f"[{n}/{len(todo)}] {game['game_id']} {len(rows)} plies, ~{eta:.0f} min left", flush=True)
            if on_progress:
                on_progress(n, len(todo))
            if n % 10 == 0:
                save()
    except KeyboardInterrupt:
        print("Interrupted: saving finished games.")
        pool.shutdown(wait=False, cancel_futures=True)
    finally:
        save()
        pool.shutdown(wait=False, cancel_futures=True)
        for e in started:
            e.quit()


def _start(days: int | None, since: str | None) -> datetime:
    if since:
        return datetime.strptime(since, "%Y-%m-%d").replace(tzinfo=time_zone()).astimezone(UTC)
    return datetime.now(UTC) - timedelta(days=days if days is not None else 30)


def none_played(days: int | None = 30, since: str | None = None, time_class: str = "rapid") -> str | None:
    """What to tell a player who has no such game in that time, or None when there is one."""
    recent = pl.read_parquet(games_parquet()).filter(
        (pl.col("rules") == "chess") & (pl.col("end_time") >= _start(days, since))
    )
    counts = recent.group_by("time_class").len().sort("len", "time_class", descending=[True, False]).rows()
    if any(time_class in ("all", kind) for kind, _ in counts):
        return None
    when = f"since {since}" if since else "in the last day" if days == 1 else f"in the last {days} days"
    if not counts:
        return f"There are no games {when}."
    *others, last = [f"{n} {kind}" for kind, n in counts]
    return f"There are no {time_class} games {when}, only {' and '.join(filter(None, (', '.join(others), last)))}."


def run(
    days: int | None = 30,
    since: str | None = None,
    time_class: str = "rapid",
    depth: int = 18,
    workers: int | None = None,
    game_ids: list[str] | None = None,
    on_progress: Progress | None = None,
    on_move: Progress | None = None,
) -> int:
    """Analyse the selected games that are not analysed yet. `game_ids` picks exact games and ignores the dates and
    the time class. Returns how many games were new."""
    parquet_dir().mkdir(parents=True, exist_ok=True)
    games = build_games()
    print(f"games.parquet: {games.height} games")

    start = _start(days, since)
    path = moves_parquet()
    if not path.exists():  # every later step reads it, also when there is nothing to analyse yet
        write_parquet(pl.DataFrame(schema=schemas.MOVES), path)
    done_ids = pl.read_parquet(path, columns=["game_id"])["game_id"].unique()
    wanted = pl.col("game_id").is_in(game_ids) if game_ids is not None else pl.col("end_time") >= start
    sel = games.filter(
        (pl.col("rules") == "chess") & wanted & ~pl.col("game_id").is_in(list(done_ids)) & (pl.col("pgn") != "")
    )
    if time_class != "all" and game_ids is None:
        sel = sel.filter(pl.col("time_class") == time_class)
    todo = sel.to_dicts()
    if game_ids is not None:
        print(f"engine analysis: {len(todo)} of {len(game_ids)} chosen games are new")
    else:
        since_text = f"{start.astimezone(time_zone()):%Y-%m-%d %H:%M %Z}"
        print(f"engine analysis: {len(todo)} new {time_class} games since {since_text}")
        if none := none_played(days, since, time_class):
            print(f"{none} Choose others with --time-class, or look further back with --days.")
    if todo:
        n_workers = workers if workers else max(1, (os.cpu_count() or 2) - 1)
        analyse(todo, depth, min(n_workers, len(todo)), on_progress, on_move)
    print(f"moves.parquet: {pl.read_parquet(path, columns=['game_id']).height} moves")
    return len(todo)

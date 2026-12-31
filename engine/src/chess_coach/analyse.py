"""Turn raw Chess.com JSON into parquet.

Stage 1 rebuilds parquet/games.parquet from every month in config.raw_dir() (one row per game, takes seconds).
A fetch that stops half way leaves only some of the months there, so `fetch_games` marks one that was whole.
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
import re
import time
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import UTC, datetime, timedelta
from pathlib import Path

import chess
import chess.engine
import chess.pgn

from chess_coach import collect, exchange, stockfish, triage
from chess_coach.collect import played_in
from chess_coach.config import STUDY, games_parquet, moves_parquet, parquet_dir, raw_dir, time_zone, username
from chess_coach.lazy import pl, schemas
from chess_coach.stockfish import MATE_CP, SEARCHED_BY, win_pct

DRAWS = {"agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"}

EPOCH = datetime(1970, 1, 1, tzinfo=UTC)

Progress = Callable[[int, int], None]  # (games finished, games to do)


def write_parquet(df: pl.DataFrame, path: Path) -> None:
    tmp = path.with_suffix(".tmp")
    df.write_parquet(tmp)
    os.replace(tmp, path)


# ---------- stage 1: games ----------


def parse_time_control(tc: str) -> tuple[int | None, int | None]:
    """'600' -> (600, 0), '600+5' -> (600, 5). (None, None) for daily '1/86400', for the other ways a PGN can say it
    and for a number that no clock is set to."""
    found = re.fullmatch(r"(\d{1,7})(?:\+(\d{1,5}))?", tc)
    return (int(found.group(1)), int(found.group(2) or 0)) if found else (None, None)


def time_class_of(tc: str) -> str:
    """The kind of game, as Chess.com tells them apart: by how long a game of 40 moves gives each side."""
    if tc.startswith("1/"):
        return "daily"
    base, inc = parse_time_control(tc)
    lasts = 600 if base is None else base + 40 * inc
    return "bullet" if lasts < 180 else "blitz" if lasts < 600 else "rapid"


def game_row(g: dict) -> dict:
    """`side` and `id` are there for a game that was pasted, where no username or address says it."""
    me_white = (g.get("side") or ("white" if g["white"]["username"].lower() == username() else "black")) == "white"
    me, opp = (g["white"], g["black"]) if me_white else (g["black"], g["white"])
    acc = g.get("accuracies") or {}
    base, inc = parse_time_control(g["time_control"])
    pgn = g.get("pgn", "")
    headers = chess.pgn.read_headers(io.StringIO(pgn)) if pgn else None
    eco_url = g.get("eco", "")
    return {
        "game_id": g.get("id") or g["url"].rstrip("/").rsplit("/", 1)[-1],
        "url": g["url"],
        "end_time": EPOCH + timedelta(seconds=g["end_time"]),  # Windows itself cannot name a time before it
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


def fits(row: dict) -> bool:
    """Whether games.parquet can hold this row."""
    try:
        pl.DataFrame([row], schema=schemas.GAMES)
    except pl.exceptions.PolarsError:
        return False
    return True


def build_games() -> pl.DataFrame:
    from chess_coach import pasted

    paths = sorted((raw_dir() / "games").glob("*.json"))
    found = [g for p in paths for g in json.loads(p.read_text(encoding="utf-8"))["games"]]
    rows = [game_row(g) for g in found if played_in(g)]
    if n := len(found) - len(rows):  # without the player in it there is no "my colour" and no result
        print(f"{n} game{'s' * (n > 1)} on disk {'are' if n > 1 else 'is'} not {username()}'s and left out.")
    kept = [game_row(pasted.named_again(g)) for g in pasted.stored()]
    for row in kept:  # one game that somebody pasted must not stop the others
        if not fits(row):
            print(f"The pasted game {row['game_id']} cannot be kept in the table and is left out.")
    # First, so that a game that was pasted before the site handed it out is replaced by the site's own copy.
    rows = [row for row in kept if fits(row)] + rows
    df = pl.DataFrame(rows, schema=schemas.GAMES).unique("game_id", keep="last").sort("end_time")
    write_parquet(df, games_parquet())
    return df


def _whole() -> Path:
    return raw_dir() / "games" / "whole"


def fetched_whole() -> bool:
    """Whether the last fetch of the player's games came to its end, and the table was made from it. While it did not,
    the table can have games that are not among the months on disk, and must not be made from those alone."""
    return _whole().exists() and games_parquet().exists()


def fetch_games(quickly: bool = False) -> pl.DataFrame:
    """The games from the player's site, and the table of them. `quickly` is that of `collect.run`."""
    _whole().unlink(missing_ok=True)
    collect.run(quickly=quickly)
    parquet_dir().mkdir(parents=True, exist_ok=True)
    games = build_games()
    _whole().parent.mkdir(parents=True, exist_ok=True)
    _whole().touch()
    return games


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
    return round(kept(mover_win_before - mover_win_after), 2)


def kept(lost: float) -> float:
    """What is left of 100 after a move that gave away so much win chance, by Lichess's published formula."""
    return max(0.0, min(100.0, 103.1668 * math.exp(-0.04354 * lost) - 3.1669))


# Which rule `game_accuracy` is. A stored accuracy says by which one it was made (`classify.rescore`), so this goes up
# whenever the same moves would get another number. The first rule was the plain average, and left no number.
ACCURACY_RULE = 2


def game_accuracy(accuracies: Iterable[float | None]) -> float | None:
    """The accuracy of one side in a game, or in a part of it, from those of its moves: their average, with its distance
    from 100 doubled. The average alone is near 90 for almost every game, because most moves give little away. None
    without a move."""
    known = [a for a in accuracies if a is not None]
    if not known:
        return None
    return round(max(0.0, 100 - 2 * (100 - sum(known) / len(known))), 1)


def evaluate(engine, board: chess.Board, depth: int):
    """Return (cp, mate, pv), White's point of view."""
    if board.is_checkmate():
        return (-MATE_CP if board.turn == chess.WHITE else MATE_CP), None, []
    if board.is_game_over():
        return 0, None, []
    info = engine.analyse(board, chess.engine.Limit(depth=depth))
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
    """The rows of a game. Every position was searched at `depth` at the least, which is what the rows say, and some of
    an ending deeper (`triage.endings`)."""
    nodes, positions = read_positions(game)
    evals = []
    for i, b in enumerate(positions):
        evals.append(evaluate(engine, b, depth))
        if on_move and i:
            on_move(i, len(nodes))
    return with_endings(game, nodes, positions, evals, depth, _one_by_one(engine, positions))


def _one_by_one(engine, positions: list[chess.Board]) -> Callable[[list[int]], list[tuple]]:
    return lambda some: [
        evaluate(engine, positions[i], triage.depth_of(positions[i], triage.ENDING_DEPTH)) for i in some
    ]


def with_endings(game: dict, nodes: list, positions: list[chess.Board], evals: list, depth: int,
                 look_deeper: Callable[[list[int]], list[tuple]]) -> list[dict]:  # fmt: skip
    """The rows of a game whose every position was searched at `depth`, once `triage.endings` asks for nothing more.
    `look_deeper` gives the evaluations of some positions at the depth of an ending."""
    deep: set[int] = set()
    rows = move_rows(game, nodes, positions, evals, [depth] * len(positions))
    while again := triage.endings(rows, deep):
        for i, found in zip(again, look_deeper(again), strict=True):
            evals[i] = found
        deep.update(again)
        rows = move_rows(game, nodes, positions, evals, [depth] * len(positions))
    return rows


def _again(engine, game: dict, rows: list[dict]) -> list[dict]:
    """The rows of a game that is analysed, after its ending was searched as deep as that of a new game."""
    from chess_coach.events import line_ucis  # which reads this module

    nodes, positions = read_positions(game)
    if len(nodes) != len(rows):
        return rows
    evals = []
    for r in rows:
        pv = line_ucis(r["fen_before"], r["best_line"]) or filter(None, [r["best_uci"]])
        evals.append((r["eval_before_cp"], r["mate_before"], [chess.Move.from_uci(uci) for uci in pv]))
    evals.append((rows[-1]["eval_after_cp"], None, []))
    before = list(evals)
    found = with_endings(game, nodes, positions, evals, rows[0]["depth"], _one_by_one(engine, positions))
    same = [old is new for old, new in zip(before, evals, strict=True)]
    return [old if same[i] and same[i + 1] else new for i, (old, new) in enumerate(zip(rows, found, strict=True))]


def endings(workers: int) -> int:
    """Look again at the endings of the games that were analysed before those were searched deeper. Returns in how many
    games a mark moved. Every later step has to follow."""
    path = moves_parquet()
    moves, games = pl.read_parquet(path), pl.read_parquet(games_parquet())
    of = {g["game_id"]: g for g in games.join(moves, on="game_id", how="semi").to_dicts()}
    todo = []
    for part in moves.sort("game_id", "ply").partition_by("game_id"):
        rows = part.to_dicts()
        if triage.endings(rows, set()) and rows[0]["game_id"] in of:
            todo.append((of[rows[0]["game_id"]], rows))
    print(f"endings to look at again: {len(todo)} of {moves['game_id'].n_unique()} analysed games")
    if not todo:
        return 0
    changed, moved = [], 0
    with stockfish.side_by_side(min(workers, len(todo))) as ask:
        searches = {ask(lambda engine, g=game, r=rows: _again(engine, g, r)): rows for game, rows in todo}
        for n, search in enumerate(as_completed(searches), 1):
            old, new = searches[search], search.result()
            marks = sum(a["cls"] != b["cls"] for a, b in zip(old, new, strict=True))
            changed, moved = changed + new, moved + bool(marks)
            print(f"[{n}/{len(todo)}] {old[0]['game_id']} {marks} of {len(old)} marks changed", flush=True)
    others = moves.filter(~pl.col("game_id").is_in([rows[0]["game_id"] for _, rows in todo]))
    write_parquet(pl.concat([others, pl.DataFrame(changed, schema=schemas.MOVES)]).sort("game_id", "ply"), path)
    return moved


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
            mat[piece.color] += exchange.VALUES[piece.piece_type]
            if piece.piece_type not in (chess.PAWN, chess.KING):
                non_pawn += exchange.VALUES[piece.piece_type]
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
                "engine": SEARCHED_BY,
            }
        )
    return rows


def analyse(todo: list[dict], depth: int, workers: int, on_progress: Progress | None = None) -> None:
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
            return game, analyse_game(e, game, depth)
        finally:
            engines.put(e)

    pool = ThreadPoolExecutor(workers)
    t0 = time.time()
    try:
        futures = [pool.submit(task, g) for g in todo]
        for n, (game, rows) in enumerate(stockfish.finished(futures), 1):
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


def _still_right(games: pl.DataFrame) -> pl.Series:
    """The games that are analysed. One that was from the other side, which a pasted game can be, is forgotten."""
    moves = pl.read_parquet(moves_parquet())
    turned = (
        moves.join(games.select("game_id", "my_color"), on="game_id")
        .filter((pl.col("color") == pl.col("my_color")) != pl.col("mine"))["game_id"]
        .unique()
    )
    if turned.len():
        moves = moves.filter(~pl.col("game_id").is_in(turned.to_list()))
        write_parquet(moves, moves_parquet())
    return moves["game_id"].unique()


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
    done_ids = _still_right(games)
    wanted = pl.col("game_id").is_in(game_ids) if game_ids is not None else pl.col("end_time") >= start
    rules = ["chess"] if game_ids is None else ["chess", STUDY]
    sel = games.filter(
        pl.col("rules").is_in(rules) & wanted & ~pl.col("game_id").is_in(list(done_ids)) & (pl.col("pgn") != "")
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
        analyse(todo, depth, min(n_workers, len(todo)), on_progress)
    print(f"moves.parquet: {pl.read_parquet(path, columns=['game_id']).height} moves")
    return len(todo)

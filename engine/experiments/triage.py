"""Can a small model choose which moves deserve a deep search better than a plain threshold?

The quick look at a game (`chess_coach.quick`) scans every position at depth 10 and searches the doubtful ones again
at depth 18. This script measures ways of choosing them on open Lichess games that already carry a deep evaluation
(CC0, https://database.lichess.org), so nothing about the player is needed or stored.

    curl -r 0-83886079 -o part.pgn.zst https://database.lichess.org/standard/lichess_db_standard_rated_2024-10.pgn.zst
    uv run python experiments/triage.py scan part.pgn.zst rows.parquet --games 400
    uv run python experiments/triage.py compare rows.parquet

The label is whether the deep evaluation says the move lost 0.10 expected points or more (a mistake or a blunder).
Games are split whole: the numbers come from games no model has seen.
"""

import argparse
import io
from concurrent.futures import ProcessPoolExecutor

import chess
import chess.engine
import chess.pgn
import numpy as np
import polars as pl
import zstandard

from chess_coach import stockfish
from chess_coach.stockfish import MATE_CP, win_pct

DEPTHS = (4, 6, 8, 10)
MISTAKE = 0.10
RATINGS = range(900, 1500)


def games(path: str, limit: int):
    """Rapid games with evaluations where both players are rated 900 to 1500 (Lichess ratings)."""
    found, headers = 0, {}
    with open(path, "rb") as fh:
        text = io.TextIOWrapper(zstandard.ZstdDecompressor().stream_reader(fh), encoding="utf-8")
        for line in text:
            if line.startswith("["):
                key, _, value = line[1:].partition(" ")
                headers[key] = value.strip().rstrip("]").strip('"')
                continue
            if not line.startswith("1."):
                continue
            ratings = [int(headers.get(k, "0") or 0) if headers.get(k, "0").isdigit() else 0
                       for k in ("WhiteElo", "BlackElo")]  # fmt: skip
            rapid = "Rapid" in headers.get("Event", "") and all(r in RATINGS for r in ratings)
            if rapid and line.count("[%eval") >= 20:
                yield headers["Site"].rsplit("/", 1)[-1], line
                found += 1
                if found >= limit:
                    return
            headers = {}


def scan(job: tuple[str, str]) -> list[dict]:
    game_id, movetext = job
    game = chess.pgn.read_game(io.StringIO(movetext))
    if game is None:
        return []
    engine = chess.engine.SimpleEngine.popen_uci(stockfish.command())
    try:
        nodes = list(game.mainline())
        boards = [game.board(), *(n.board() for n in nodes)]
        shallow = [by_depth(engine, b, game_id) for b in boards]
    finally:
        engine.quit()
    deep = [30.0, *(deep_cp(n) for n in nodes)]
    rows = []
    for i, node in enumerate(nodes):
        if deep[i] is None or deep[i + 1] is None:
            continue
        rows.append({"game": game_id, "label": loss(deep[i], deep[i + 1], boards[i].turn) >= MISTAKE}
                    | features(boards[i], node.move, shallow[i], shallow[i + 1]))  # fmt: skip
    return rows


def by_depth(engine, board: chess.Board, game_id: str) -> dict:
    """White's centipawns and the best move after each depth of one depth-10 search."""
    if board.is_game_over():
        cp = 0 if not board.is_checkmate() else -MATE_CP if board.turn else MATE_CP
        return {d: (cp, None) for d in DEPTHS}
    out = {}
    with engine.analysis(board, chess.engine.Limit(depth=DEPTHS[-1]), game=game_id) as search:
        for info in search:
            if "score" in info and info.get("pv") and "lowerbound" not in info and "upperbound" not in info:
                out[info["depth"]] = (info["score"].white().score(mate_score=MATE_CP), info["pv"][0])
    last = None
    for d in range(1, DEPTHS[-1] + 1):
        last = out.get(d, last)
        out[d] = last
    return {d: out[d] for d in DEPTHS}


def deep_cp(node) -> float | None:
    score = node.eval()
    if score is None:
        board = node.board()
        return (-MATE_CP if board.turn else MATE_CP) if board.is_checkmate() else 0 if board.is_game_over() else None
    return score.white().score(mate_score=MATE_CP)


def loss(before: float, after: float, white: bool) -> float:
    change = win_pct(before) - win_pct(after)
    return max(0.0, change if white else -change) / 100


def features(board: chess.Board, move: chess.Move, before: dict, after: dict) -> dict:
    """What a depth-10 scan knows about a move, including how much its opinion moved between depths."""
    losses = {d: loss(before[d][0], after[d][0], board.turn) for d in DEPTHS}
    win = win_pct(before[10][0]) if board.turn else 100 - win_pct(before[10][0])
    wins = [win_pct(before[d][0]) for d in DEPTHS]
    wins_after = [win_pct(after[d][0]) for d in DEPTHS]
    return {
        "loss": losses[10], "loss_8": losses[8], "loss_6": losses[6], "loss_4": losses[4],
        "loss_max": max(losses.values()),
        "swing_before": (max(wins) - min(wins)) / 100, "swing_after": (max(wins_after) - min(wins_after)) / 100,
        "best_changes": len({before[d][1] for d in DEPTHS}) - 1,
        "is_best": before[10][1] == move, "win": win / 100, "closeness": 1 - abs(win - 50) / 50,
        "capture": board.is_capture(move), "check": board.gives_check(move), "in_check": board.is_check(),
        "legal": board.legal_moves.count() / 40, "ply": min(board.ply(), 120) / 120,
        "pieces": len(board.piece_map()) / 32,
    }  # fmt: skip


def compare(path: str) -> None:
    from sklearn.ensemble import HistGradientBoostingClassifier
    from sklearn.linear_model import LogisticRegression
    from sklearn.model_selection import GroupKFold
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    df = pl.read_parquet(path)
    names = [c for c in df.columns if c not in ("game", "label")]
    x, y = df.select(pl.col(names).cast(pl.Float64)).to_numpy(), df["label"].to_numpy()
    groups = df["game"].to_numpy()
    print(f"{df['game'].n_unique()} games, {len(y)} moves, {y.mean():.1%} mistakes or blunders")
    scores = {
        "depth-10 loss": x[:, names.index("loss")],
        "largest loss at any depth": x[:, names.index("loss_max")],
    }
    models = {
        "logistic regression": make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000)),
        "boosted trees": HistGradientBoostingClassifier(max_depth=4, max_iter=150, learning_rate=0.06, random_state=1),
    }
    for name, model in models.items():
        out = np.zeros(len(y))
        for train, test in GroupKFold(5).split(x, y, groups):
            out[test] = model.fit(x[train], y[train]).predict_proba(x[test])[:, 1]
        scores[name] = out
    print("Share of moves to search again to catch this share of the mistakes (95% interval over games):")
    print(f"  {'':28s}" + "".join(f"{r:>22.0%}" for r in (0.90, 0.95, 0.98)))
    ids, inverse = np.unique(groups, return_inverse=True)
    for name, s in scores.items():
        cells = []
        for recall in (0.90, 0.95, 0.98):
            rng = np.random.default_rng(1)
            boots = []
            for _ in range(200):
                weight = np.bincount(rng.integers(len(ids), size=len(ids)), minlength=len(ids))[inverse]
                boots.append(cost(s, y, recall, weight))
            low, high = np.percentile(boots, [2.5, 97.5])
            cells.append(f"{cost(s, y, recall, np.ones(len(y))):6.1%} ({low:.1%}-{high:.1%})")
        print(f"  {name:28s}" + "".join(f"{c:>22s}" for c in cells))
    base = scores["depth-10 loss"]
    for t in (0.02, 0.03, 0.04, 0.05, 0.10):
        print(f"  loss >= {t:.2f}: catches {(base[y] >= t).mean():.1%}, searches {(base >= t).mean():.1%}")


def cost(score: np.ndarray, y: np.ndarray, recall: float, weight: np.ndarray) -> float:
    order = np.argsort(-score, kind="stable")
    found = np.cumsum((y * weight)[order]) / (y * weight).sum()
    at = score[order][np.searchsorted(found, recall)]
    return float(weight[score >= at].sum() / weight.sum())


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=("scan", "compare"))
    ap.add_argument("source")
    ap.add_argument("out", nargs="?")
    ap.add_argument("--games", type=int, default=400)
    ap.add_argument("--workers", type=int, default=2)
    args = ap.parse_args()
    if args.step == "compare":
        compare(args.source)
        return
    rows = []
    with ProcessPoolExecutor(args.workers) as pool:
        for n, part in enumerate(pool.map(scan, games(args.source, args.games)), 1):
            rows += part
            if n % 25 == 0:
                print(n, "games", flush=True)
                pl.DataFrame(rows).write_parquet(args.out)
    pl.DataFrame(rows).write_parquet(args.out)


if __name__ == "__main__":
    main()

"""How much win chance does each step of Stockfish's strength give away a move?

The web app has an opponent "near my level". The player's side of that is known: every analysed move carries the win
chance it gave away. This script measures the same number for the eight steps in `play.LEVELS`, so that the two can be
compared (`chess_coach.strength`). It is a comparison of how much is given away, not a rating.

The positions come from Stockfish's own games at steps 1 to 5, so nothing about the player is needed or stored. Every
step plays the same positions, which takes the luck of the position out of the comparison. The loss is worked out as it
is for the player's games, with the search to depth 14 where theirs has 18, to keep this to an hour. Only positions with
something still to play for count (win chance 10 to 90 before the move), for both: elsewhere even a bad move costs next
to nothing.

    uv run python experiments/strength.py play rows.jsonl --positions 300    # about an hour; can be stopped and resumed
    uv run python experiments/strength.py table rows.jsonl                   # writes src/chess_coach/levels.json
"""

import argparse
import itertools
import json
import random
from pathlib import Path

import chess
import chess.engine
import numpy as np
import polars as pl

from chess_coach import stockfish, strength
from chess_coach.play import LEVELS, REPLY_SECONDS
from chess_coach.stockfish import win_pct

DEPTH = 14
EVERY = 20  # plies between two positions of one game: few from each, because they are not independent
TRIES = 2  # the weaker steps play the same position differently each time
SEED = 19


def play(engine, board: chess.Board, level: int) -> chess.Move:
    skill, depth = LEVELS[level]
    limit = chess.engine.Limit(depth=depth, time=REPLY_SECONDS)
    return engine.play(board, limit, options={"Skill Level": skill}).move


def win_chance(engine, board: chess.Board, mover: chess.Color) -> float:
    """The mover's win chance, 0 to 100, measured as `analyse.move_rows` measures it."""
    if (outcome := board.outcome()) is not None:
        return 50.0 if outcome.winner is None else 100.0 * (outcome.winner == mover)
    found = engine.analyse(board, chess.engine.Limit(depth=DEPTH))
    white = win_pct(stockfish.score_cp(found["score"], chess.WHITE))
    return white if mover == chess.WHITE else 100 - white


def ordinary_positions(engine, rng: random.Random):
    """Positions from whole games between two sides of the same step, one every few plies."""
    for game in itertools.count():
        level, board, offset = rng.randint(1, 5), chess.Board(), rng.randrange(EVERY)
        while board.outcome(claim_draw=True) is None and board.ply() < 160:
            if board.ply() % EVERY == offset:
                yield game, board.copy()
            board.push(play(engine, board, 1 if board.ply() < 4 else level))


def measure(path: Path, wanted: int) -> None:
    done = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
    found = len({row["fen"] for row in done})
    rng = random.Random(SEED + found)  # a resumed run goes on with other games
    first_game = max((row["game"] for row in done), default=-1) + 1
    engine = stockfish.open_engine()
    try:
        with path.open("a") as out:
            for game, board in ordinary_positions(engine, rng):
                if found >= wanted:
                    return
                before = win_chance(engine, board, board.turn)
                if not strength.LOWEST <= before <= strength.HIGHEST:
                    continue
                after: dict[chess.Move, float] = {}
                rows = []
                for level, attempt in itertools.product(LEVELS, range(TRIES)):
                    if level == max(LEVELS) and attempt:
                        continue  # full strength does not vary, and is the slowest to ask
                    move = play(engine, board, level)
                    if move not in after:
                        board.push(move)
                        after[move] = win_chance(engine, board, not board.turn)
                        board.pop()
                    loss = max(0.0, before - after[move]) / 100
                    rows.append({"game": first_game + game, "fen": board.fen(), "level": level,
                                 "move": move.uci(), "loss": round(loss, 4)})  # fmt: skip
                out.write("".join(json.dumps(row) + "\n" for row in rows))
                out.flush()
                found += 1
                print(found, end=" ", flush=True)
    finally:
        engine.quit()


def table(path: Path) -> None:
    rows = pl.read_ndjson(path)
    # One number per game and step, then resample whole games: positions from one game are not independent.
    games = (
        rows.group_by("game", "fen", "level").agg(pl.col("loss").mean())
        .group_by("game", "level").agg(pl.col("loss").sum(), pl.len().alias("n"))
        .pivot(on="level", index="game", values=["loss", "n"]).sort("game")
    )  # fmt: skip
    lost = np.stack([games[f"loss_{level}"].to_numpy() for level in LEVELS])
    count = np.stack([games[f"n_{level}"].to_numpy() for level in LEVELS])
    picks = np.random.default_rng(SEED).integers(0, games.height, size=(5000, games.height))
    mean = lost.sum(1) / count.sum(1)
    boot = lost[:, picks].sum(2) / count[:, picks].sum(2)
    low, high = np.percentile(boot, [2.5, 97.5], axis=1)
    steps = {str(level): round(float(mean[i]), 4) for i, level in enumerate(LEVELS)}
    positions = rows["fen"].n_unique()
    print(f"{positions} positions from {games.height} games\n")
    print("level  win chance given away a move (95% range)   less than the step below in")
    for i, level in enumerate(LEVELS):
        apart = f"{(boot[i] < boot[i - 1]).mean():.1%} of resamples" if i else ""
        print(f"{level:>5}  {mean[i]:.2%} ({low[i]:.2%} to {high[i]:.2%})".ljust(50), apart)
    found = {"depth": DEPTH, "positions": positions, "given_away": steps}
    strength.TABLE.write_text(json.dumps(found, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("what", choices=["play", "table"])
    parser.add_argument("rows", type=Path)
    parser.add_argument("--positions", type=int, default=300)
    args = parser.parse_args()
    measure(args.rows, args.positions) if args.what == "play" else table(args.rows)

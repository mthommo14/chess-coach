"""How strong is each step of Stockfish as an opponent?

Two measures, for the steps in `chess_coach.steps`.

How much win chance a step gives away a move. The web app has an opponent "near my level", and the player's side of
that is known: every analysed move carries the win chance it gave away. The positions come from Stockfish's own games
at the lower steps, so nothing about the player is needed or stored. Every step plays the same positions, which takes
the luck of the position out of the comparison. The loss is worked out as it is for the player's games, to the same
depth. Only positions with something still to play for count (win chance 10 to 90 before the move), for both: elsewhere
even a bad move costs next to nothing.

How each step does in whole games against the one above it, and the lowest ones against two players who know nothing:
`random` plays any legal move, and `greedy` mates when it can, takes the most valuable piece it can, and otherwise
plays any legal move.

And the same loss for people, by rating, from the games of the open Lichess database that have an analysis. `table` and
`people` both write what they find into src/chess_coach/levels.json:

    uv run python experiments/strength.py play rows.jsonl --positions 300    # can be stopped and resumed
    uv run python experiments/strength.py table rows.jsonl
    uv run python experiments/strength.py match games.jsonl --games 100
    uv run --with zstandard python experiments/strength.py people lichess_db_standard_rated_2024-03.pgn.zst
"""

import argparse
import io
import itertools
import json
import random
import re
import threading
from collections import defaultdict
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import chess
import chess.engine
import numpy as np
import polars as pl

from chess_coach import steps, stockfish, strength
from chess_coach.coach import engine as shared
from chess_coach.stockfish import MATE_CP, win_pct

DEPTH = 18  # as for the player's games
EVERY = 20  # plies between two positions of one game: few from each, because they are not independent
TRIES = 2  # most steps play the same position differently each time
SEED = 19
WORKERS = 3
FULL = max(steps.LEVELS)
LONGEST = 300  # plies of a match game, which is then a draw

_own = threading.local()  # each worker has a Stockfish of its own to judge with
_engines: list[stockfish.Engine] = []


def win_chance(board: chess.Board, mover: chess.Color) -> float:
    """The mover's win chance, 0 to 100, measured as `analyse.move_rows` measures it."""
    if (outcome := board.outcome()) is not None:
        return 50.0 if outcome.winner is None else 100.0 * (outcome.winner == mover)
    if not hasattr(_own, "engine"):
        _own.engine = stockfish.Engine()
        _engines.append(_own.engine)
    found = _own.engine.analyse(board, chess.engine.Limit(depth=DEPTH))
    white = win_pct(stockfish.score_cp(found["score"], chess.WHITE))
    return white if mover == chess.WHITE else 100 - white


# ---------- what a step gives away ----------


def ordinary_positions(rng: random.Random):
    """Positions from whole games between two sides of the same step, one every few plies."""
    for game in itertools.count():
        level, board, offset = rng.randint(2, 7), chess.Board(), rng.randrange(EVERY)
        while board.outcome(claim_draw=True) is None and board.ply() < 160:
            if board.ply() % EVERY == offset:
                yield game, board.copy()
            board.push(steps.reply(board, 4 if board.ply() < 4 else level))


def judge(game: int, board: chess.Board) -> list[dict]:
    """What each step plays here and what it costs; nothing when there is nothing to play for."""
    before = win_chance(board, board.turn)
    if not strength.LOWEST <= before <= strength.HIGHEST:
        return []
    after: dict[chess.Move, float] = {}
    rows = []
    for level, attempt in itertools.product(steps.LEVELS, range(TRIES)):
        if level == FULL and attempt:
            continue  # full strength does not vary, and is the slowest to ask
        move = steps.reply(board, level)
        if move not in after:
            board.push(move)
            after[move] = win_chance(board, not board.turn)
            board.pop()
        loss = max(0.0, before - after[move]) / 100
        rows.append({"game": game, "fen": board.fen(), "level": level, "move": move.uci(), "loss": round(loss, 4)})
    return rows


def measure(path: Path, wanted: int) -> None:
    done = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
    found = len({row["fen"] for row in done})
    rng = random.Random(SEED + found)  # a resumed run goes on with other games
    first_game = max((row["game"] for row in done), default=-1) + 1
    positions = ordinary_positions(rng)
    with path.open("a") as out, ThreadPoolExecutor(WORKERS) as pool:
        while found < wanted:
            some = [next(positions) for _ in range(WORKERS * 4)]
            for work in as_completed([pool.submit(judge, first_game + game, board) for game, board in some]):
                if rows := work.result():
                    out.write("".join(json.dumps(row) + "\n" for row in rows))
                    out.flush()
                    found += 1
            print(found, end=" ", flush=True)


def table(path: Path) -> None:
    rows = pl.read_ndjson(path)
    # One number per game and step, then resample whole games: positions from one game are not independent.
    games = (
        rows.group_by("game", "fen", "level").agg(pl.col("loss").mean())
        .group_by("game", "level").agg(pl.col("loss").sum(), pl.len().alias("n"))
        .pivot(on="level", index="game", values=["loss", "n"]).sort("game")
    )  # fmt: skip
    lost = np.stack([games[f"loss_{level}"].to_numpy() for level in steps.LEVELS])
    count = np.stack([games[f"n_{level}"].to_numpy() for level in steps.LEVELS])
    picks = np.random.default_rng(SEED).integers(0, games.height, size=(5000, games.height))
    mean = lost.sum(1) / count.sum(1)
    boot = lost[:, picks].sum(2) / count[:, picks].sum(2)
    low, high = np.percentile(boot, [2.5, 97.5], axis=1)
    given_away = {str(level): round(float(mean[i]), 4) for i, level in enumerate(steps.LEVELS)}
    blunders = dict(rows.group_by("level").agg((pl.col("loss") >= 0.2).mean()).rows())
    positions = rows["fen"].n_unique()
    print(f"{positions} positions from {games.height} games\n")
    print("level  win chance given away a move (95% range)   blunders   less than the step below in")
    for i, level in enumerate(steps.LEVELS):
        apart = f"{(boot[i] < boot[i - 1]).mean():.1%} of resamples" if i else ""
        print(f"{level:>5}  {mean[i]:.2%} ({low[i]:.2%} to {high[i]:.2%})".ljust(50), f"{blunders[level]:.1%}", apart)
    _keep({"depth": DEPTH, "positions": positions, "given_away": given_away})


def _keep(found: dict) -> None:
    """Put this into levels.json and leave what the other measure found there."""
    strength.TABLE.write_text(json.dumps(json.loads(strength.TABLE.read_text()) | found, indent=2) + "\n")


# ---------- whole games ----------


def random_move(board: chess.Board) -> chess.Move:
    return random.choice(list(board.legal_moves))


def greedy_move(board: chess.Board) -> chess.Move:
    def worth(move: chess.Move) -> tuple[bool, int, float]:
        board.push(move)
        mate = board.is_checkmate()
        board.pop()
        return mate, steps.gain(board, move), random.random()

    return max(board.legal_moves, key=worth)


def player(name: str) -> Callable[[chess.Board], chess.Move]:
    known = {"random": random_move, "greedy": greedy_move}
    return known.get(name) or (lambda board: steps.reply(board, int(name)))


def match(path: Path, games: int) -> None:
    pairs = [("random", "1"), ("greedy", "1"), ("greedy", "2")]
    pairs += [(str(level), str(level + 1)) for level in steps.LEVELS if level != FULL]
    with path.open("a") as out:
        for lower, upper in pairs:
            score = defaultdict(int)
            for n in range(games):
                sides = {n % 2 == 0: lower, n % 2 == 1: upper}  # who has White takes turns
                board = chess.Board()
                while (over := board.outcome(claim_draw=True)) is None and board.ply() < LONGEST:
                    board.push(player(sides[board.turn])(board))
                winner = sides[over.winner] if over and over.winner is not None else None
                score["won" if winner == upper else "lost" if winner == lower else "drew"] += 1
                out.write(json.dumps({"lower": lower, "upper": upper, "winner": winner, "plies": board.ply()}) + "\n")
                out.flush()
            points = (score["won"] + score["drew"] / 2) / games
            off = 1.96 * (points * (1 - points) / games) ** 0.5
            print(f"{upper:>3} against {lower}: won {score['won']}, drew {score['drew']}, lost {score['lost']}; "
                  f"{points:.0%} of the points, give or take {off:.0%}", flush=True)  # fmt: skip


# ---------- people ----------

EVAL = re.compile(r"\[%eval (#?-?[\d.]+)\]")
BAND = 200  # rating points
GAMES_OF_A_BAND = 100  # with fewer the band is left out


def _centipawns(text: str) -> float:
    if text.startswith("#"):
        return -MATE_CP if text[1] == "-" else MATE_CP
    return float(text) * 100


def people(path: Path) -> None:
    """The loss a move by rating in the rapid and classical games that somebody had analysed, into levels.json by the
    middle of each band. A part of the file, cut off anywhere, will do."""
    import zstandard

    found: dict[int, list] = defaultdict(lambda: [0, 0, 0.0, 0])  # games, moves, loss, blunders
    head: dict[str, str] = {}
    lines = io.TextIOWrapper(zstandard.ZstdDecompressor().stream_reader(path.open("rb")), encoding="utf-8")
    try:
        for line in lines:
            if line.startswith("["):
                key, _, value = line[1:].partition(" ")
                head[key] = value.strip()[1:-2]
            elif line.startswith("1."):
                if "%eval" in line and re.search("Rapid|Classical", head["Event"]):
                    _count(found, head, [win_pct(_centipawns(text)) for text in EVAL.findall(line)])
                head = {}
    except zstandard.ZstdError:
        pass  # where the part was cut off
    print("Lichess rating   games   moves   given away a move   blunders")
    for band, (games, moves, loss, blunders) in sorted(found.items()):
        print(f"{band} to {band + BAND - 1}".ljust(15), f"{games:>6} {moves:>7}   {loss / moves / 100:.1%}"
              f"                {blunders / moves:.1%}")  # fmt: skip
    _keep({"people": {
        str(band + BAND // 2): round(loss / moves / 100, 4)
        for band, (games, moves, loss, _) in sorted(found.items()) if games >= GAMES_OF_A_BAND
    }})  # fmt: skip


def _count(found: dict[int, list], head: dict[str, str], wins: list[float]) -> None:
    for side, elo in ((0, "WhiteElo"), (1, "BlackElo")):
        mine = [(a, b) if side == 0 else (100 - a, 100 - b) for a, b in list(itertools.pairwise(wins))[1 - side :: 2]]
        losses = [max(0.0, a - b) for a, b in mine if strength.LOWEST <= a <= strength.HIGHEST]
        if losses:
            band = found[int(head[elo]) // BAND * BAND]
            band[0] += 1
            band[1] += len(losses)
            band[2] += sum(losses)
            band[3] += sum(loss >= 20 for loss in losses)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("what", choices=["play", "table", "match", "people"])
    parser.add_argument("file", type=Path)
    parser.add_argument("--positions", type=int, default=300)
    parser.add_argument("--games", type=int, default=100)
    args = parser.parse_args()
    try:
        {"play": lambda: measure(args.file, args.positions), "table": lambda: table(args.file),
         "match": lambda: match(args.file, args.games), "people": lambda: people(args.file)}[args.what]()  # fmt: skip
    finally:
        shared.close()
        for one in _engines:
            one.quit()

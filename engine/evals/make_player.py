"""Makes the player the evals use: 25 rapid games between two weakened Stockfishes, written as Chess.com would.

Nobody real is in them. `python -m evals.make_player games` plays the games, `analyse` runs the same depth-18 analysis
a real player's games get, and `library` samples the Lichess puzzles. The results are kept in `evals/player/`, so this
is only run again to change the player.
"""

import io
import json
import random
import sys
from datetime import UTC, datetime, timedelta

import chess
import chess.engine
import chess.pgn

from chess_coach import openings, stockfish
from evals import world

SEED = 7
GAMES = 25
NEWEST = datetime(2026, 12, 20, 9, 0, tzinfo=UTC)
LINES = {  # what the player meets, by colour
    "white": ["e4 e5 Nf3 Nc6 Bc4 Bc5", "e4 e5 Nf3 Nc6 Bc4 Nf6", "e4 c5 Nf3 d6 d4 cxd4", "e4 c6 d4 d5 exd5 cxd5",
              "e4 e6 d4 d5 e5 c5", "e4 d5 exd5 Qxd5 Nc3 Qa5"],
    "black": ["e4 e5 Nf3 Nc6 Bb5 a6", "e4 e5 Nf3 Nc6 Bc4 Nf6", "d4 d5 c4 e6 Nc3 Nf6", "d4 d5 Bf4 Nf6 e3 e6",
              "e4 e5 Nc3 Nf6 f4 d5"],
}  # fmt: skip


def _move(engine, board: chess.Board, rng: random.Random, clock: float) -> tuple[chess.Move, float]:
    """A move and the seconds it took. Both players see little, and less when they are short of time."""
    spent = min(clock * 0.3, rng.choice([1.5, 2, 4, 5, 8, 12, 18, 34]) * rng.uniform(0.7, 1.4))
    hurried = clock < 90 or spent < 3
    skill, depth = (0, 1) if hurried else (3, 4)
    found = engine.play(board, chess.engine.Limit(depth=depth), options={"Skill Level": skill}, game=object())
    return found.move, spent


def play(engine, rng: random.Random, line: str) -> tuple[chess.pgn.Game, dict]:
    board, game = chess.Board(), chess.pgn.Game()
    node, clocks = game, {True: 600.0, False: 600.0}
    book = line.split()
    bad = {True: 0, False: 0}
    how = None
    while how is None:
        side = board.turn
        if book:
            move, spent = board.parse_san(book.pop(0)), rng.uniform(1, 6)
        else:
            move, spent = _move(engine, board, rng, clocks[side])
        clocks[side] -= spent
        node = node.add_variation(move)
        node.set_clock(round(clocks[side], 1))
        board.push(move)
        if board.is_checkmate():
            how = ("win", "checkmated", side)
        elif board.is_game_over(claim_draw=True):
            name = "stalemate" if board.is_stalemate() else "insufficient" if board.is_insufficient_material() \
                else "50move" if board.can_claim_fifty_moves() else "repetition"  # fmt: skip
            how = (name, name, None)
        elif clocks[side] < 4:
            how = ("win", "timeout", not side)
        elif len(board.move_stack) % 4 == 0:
            score = engine.analyse(board, chess.engine.Limit(depth=8))["score"].pov(board.turn).score(mate_score=10000)
            bad[board.turn] = bad[board.turn] + 1 if score < -900 else 0
            if bad[board.turn] >= 3:
                how = ("win", "resigned", not board.turn)
    good, poor, winner = how
    results = {True: good, False: good} if winner is None else {winner: good, not winner: poor}
    return game, results


def games() -> None:
    rng = random.Random(SEED)
    engine = stockfish.open_engine()
    book = openings.book()
    out, rating = [], 1100
    try:
        for i in range(GAMES):
            color = "white" if i % 2 == 0 else "black"
            line = LINES[color][(i // 2) % len(LINES[color])]
            game, results = play(engine, rng, line)
            mine = color == "white"
            theirs = rating + rng.randint(-40, 40)
            rating += 8 if results[mine] == "win" else -8 if results[not mine] == "win" else 0
            end = NEWEST - timedelta(hours=(GAMES - 1 - i) * 27)
            gid = str(900000101 + i)
            moves = list(game.mainline_moves())
            named = book.deepest_name([m.uci() for m in moves[:20]])
            game.headers.clear()
            names = {mine: "example_player", not mine: f"sparring_partner_{i + 1}"}
            ratings = {mine: rating, not mine: theirs}
            score = "1/2-1/2" if "win" not in results.values() else "1-0" if results[True] == "win" else "0-1"
            for k, v in {"Event": "Live Chess", "Site": "Chess.com", "White": names[True], "Black": names[False],
                         "Result": score, "ECO": named.eco}.items():  # fmt: skip
                game.headers[k] = v
            text = io.StringIO()
            print(game, file=text)
            slug = named.name.replace(":", "").replace("'", "").replace(",", "").replace(" ", "-")
            out.append({
                "url": f"https://www.chess.com/game/live/{gid}", "pgn": text.getvalue().strip() + "\n",
                "time_control": "600", "end_time": int(end.timestamp()), "rated": True, "time_class": "rapid",
                "rules": "chess", "eco": f"https://www.chess.com/openings/{slug}",
                "white": {"username": names[True], "rating": ratings[True], "result": results[True]},
                "black": {"username": names[False], "rating": ratings[False], "result": results[False]},
            })  # fmt: skip
            print(i + 1, gid, color, named.name, len(moves), results[mine], flush=True)
    finally:
        engine.quit()
    world.GAMES.write_text(json.dumps({"games": out}, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    {"games": games, "analyse": world.analyse, "library": world.sample_library}[sys.argv[1]]()

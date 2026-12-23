"""The Stockfish engine every chess fact comes from: npm stockfish@19.0.1, the lite single-threaded build, run by Node.

This is the build Chess.com runs in the browser. Install it with `npm ci` in engine/.
"""

import importlib.util
import math
import shutil
from pathlib import Path

import chess
import chess.engine

from chess_coach.config import ENGINE_ROOT

ENGINE_JS = ENGINE_ROOT / "node_modules" / "stockfish" / "bin" / "stockfish-19-lite-single.js"
ENGINE_NAME = "stockfish@19.0.1 lite-single"
MATE_CP = 10_000  # mate scores are stored as +/-10000 centipawns
HASH_MB = 128


def win_pct(cp: int) -> float:
    """White's win chance (0-100) from centipawns, Lichess's published logistic."""
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * cp)) - 1)


def command() -> list[str]:
    node = shutil.which("node") or _node_from_wheel()
    if not node or not ENGINE_JS.exists():
        raise SystemExit("Stockfish not found: run `npm ci` in engine/ (needs Node.js).")
    return [node, str(ENGINE_JS)]


def _node_from_wheel() -> str | None:
    """Node from the `nodejs-wheel-binaries` package, which is how a hosted copy gets it."""
    found = importlib.util.find_spec("nodejs_wheel")
    path = Path(found.origin).with_name("bin") / "node" if found and found.origin else None
    return str(path) if path and path.exists() else None


def open_engine() -> chess.engine.SimpleEngine:
    """Start one engine process (one search thread)."""
    engine = chess.engine.SimpleEngine.popen_uci(command())
    engine.configure({"Hash": HASH_MB})
    return engine


def score_cp(score: chess.engine.PovScore, pov: chess.Color) -> int:
    """Centipawns from `pov`'s point of view, mates as +/-MATE_CP minus the distance."""
    return score.pov(pov).score(mate_score=MATE_CP)

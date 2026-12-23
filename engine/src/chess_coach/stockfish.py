"""The Stockfish engine every chess fact comes from: npm stockfish@19.0.1, the lite single-threaded build, run by Node.

This is the build Chess.com runs in the browser. Install it with `npm ci` in engine/.
"""

import math
import shutil
import uuid

import chess
import chess.engine

from chess_coach.config import ENGINE_ROOT, shared_dir

ENGINE_JS = ENGINE_ROOT / "node_modules" / "stockfish" / "bin" / "stockfish-19-lite-single.js"
ENGINE_NAME = "stockfish@19.0.1 lite-single"
MATE_CP = 10_000  # mate scores are stored as +/-10000 centipawns
HASH_MB = 128
# What a hosted copy brings along, because its computer has no Node: put there by scripts/deploy.sh and hosting/trim.py.
BROUGHT_ALONG = ENGINE_ROOT.parent / "stockfish"


def win_pct(cp: int) -> float:
    """White's win chance (0-100) from centipawns, Lichess's published logistic."""
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * cp)) - 1)


def command() -> list[str]:
    if BROUGHT_ALONG.exists():
        return [_unpacked_node(), str(BROUGHT_ALONG / ENGINE_JS.name)]
    node = shutil.which("node")
    if not node or not ENGINE_JS.exists():
        raise SystemExit("Stockfish not found: run `npm ci` in engine/ (needs Node.js).")
    return [node, str(ENGINE_JS)]


def _unpacked_node() -> str:
    """Node, which is compressed until the first time it is needed."""
    node = shared_dir() / "node"
    if not node.exists():
        from compression import zstd  # new in Python 3.14, which the hosted copy runs on

        node.parent.mkdir(parents=True, exist_ok=True)
        part = node.with_name(f"node-{uuid.uuid4().hex}")
        with zstd.open(BROUGHT_ALONG / "node.zst") as packed, part.open("wb") as program:
            shutil.copyfileobj(packed, program, 1 << 20)
        part.chmod(0o755)
        part.replace(node)  # whole or not there at all, for another request that starts at the same moment
    return str(node)


def open_engine() -> chess.engine.SimpleEngine:
    """Start one engine process (one search thread)."""
    engine = chess.engine.SimpleEngine.popen_uci(command())
    engine.configure({"Hash": HASH_MB})
    return engine


def score_cp(score: chess.engine.PovScore, pov: chess.Color) -> int:
    """Centipawns from `pov`'s point of view, mates as +/-MATE_CP minus the distance."""
    return score.pov(pov).score(mate_score=MATE_CP)

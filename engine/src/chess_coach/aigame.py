"""Two Claude models play each other, and the game is kept as one JSON file in the repository.

The players choose every move themselves: no engine, no tools, only the position, the moves so far and the list of
legal moves. Once the game is over, Stockfish says what each move was worth, with the same labels as a game review.
What a player says about its own move is its opinion and is stored as `said`; it is never used as a chess fact.

The file is written after every move, so a game that is cut off carries on from where it stopped.
"""

import asyncio
import dataclasses
import json
import re
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path

import chess
import chess.pgn
from claude_agent_sdk import AssistantMessage, ClaudeSDKClient, ResultMessage, SystemMessage

from chess_coach import analyse, commentary, stockfish
from chess_coach.stockfish import win_pct

FOLDER = Path(__file__).resolve().parents[3] / "ai-games"
TRIES = 3  # a player that names no legal move this often loses the game
MAX_PLIES = 240
DEPTH = 18
SCHEMA = {
    "type": "object",
    "properties": {
        "move": {"type": "string", "description": "one move from the list, exactly as it is written there"},
        "said": {"type": "string", "description": "one plain sentence, 25 words or fewer: the idea behind the move"},
    },
    "required": ["move", "said"],
    "additionalProperties": False,
}
SYSTEM = """You are playing a serious game of chess as {side} against another AI. Play to win.
Each turn you get the position, the game so far and every legal move. Choose one move from that list.
Before you choose, look at what the last move threatens, at every check and capture for both sides, and at whether
the square you move to is safe.
Then say in one plain sentence what the move is for. No em dashes."""


class Billed(RuntimeError):
    """The model would not run on the Claude plan this machine is signed in to."""


def file_name(day: str, white: str, black: str) -> str:
    return f"{day}-{white.removeprefix('claude-')}-vs-{black.removeprefix('claude-')}.json"


def turn_prompt(board: chess.Board, complaint: str | None = None) -> str:
    start = chess.Board()
    played = start.variation_san(board.move_stack) if board.move_stack else "none yet"
    legal = ", ".join(board.san(m) for m in board.legal_moves)
    lines = [f"Moves so far: {played}", f"Position (FEN): {board.fen()}", str(board), f"Legal moves: {legal}"]
    if complaint:
        lines.append(complaint)
    return "\n\n".join(lines)


def ending(board: chess.Board) -> tuple[str, str] | None:
    """The result and how it came about, or None while the game goes on. Draws by rule are claimed at once."""
    over = board.outcome(claim_draw=True)
    if over is not None:
        return over.result(), over.termination.name.lower().replace("_", " ")
    return ("*", "stopped at the move limit") if len(board.move_stack) >= MAX_PLIES else None


class Player:
    """One model with one conversation for the whole game."""

    def __init__(self, model: str, side: str, effort: str):
        from chess_coach.coach import chat

        self.model = model
        options = dataclasses.replace(
            chat.options(str(uuid.uuid4()), resume=False, mcp_server=None, with_tools=False),
            model=model, effort=effort, system_prompt=SYSTEM.format(side=side), include_partial_messages=False,
            output_format={"type": "json_schema", "schema": SCHEMA}, max_turns=6,
        )  # fmt: skip
        self.client = ClaudeSDKClient(options=options)

    async def ask(self, prompt: str) -> dict | None:
        await self.client.query(prompt)
        found = None
        async for message in self.client.receive_response():
            if isinstance(message, SystemMessage) and message.data.get("apiKeySource") not in (None, "none"):
                raise Billed(f"This would be billed to an API key ({message.data['apiKeySource']}).")
            if isinstance(message, AssistantMessage) and not message.model.startswith(self.model):
                raise RuntimeError(f"Asked for {self.model} and {message.model} answered.")
            if isinstance(message, ResultMessage):
                if message.is_error:
                    raise RuntimeError(f"{self.model} did not answer: {message.result or message.subtype}")
                found = message.structured_output
        return found if isinstance(found, dict) else None


async def choose(ask, board: chess.Board) -> tuple[chess.Move | None, str, list[str]]:
    """The player's move, what it said, and the answers that were not legal moves."""
    refused: list[str] = []
    complaint = None
    for _ in range(TRIES):
        answer = await ask(turn_prompt(board, complaint)) or {}
        text = str(answer.get("move", "")).strip()
        try:
            return board.parse_san(text), str(answer.get("said", "")).strip().replace("\u2014", "-"), refused
        except ValueError:
            refused.append(text)
            complaint = f'"{text}" is not in the list of legal moves. Choose one that is.'
    return None, "", refused


def _write(path: Path, game: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".part")
    part.write_text(json.dumps(game, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    part.replace(path)


async def play(path: Path, white: str, black: str, effort: str, on_move=None) -> dict:
    """Play the game in `path` to its end, starting it when the file is not there."""
    if path.exists():
        game = json.loads(path.read_text(encoding="utf-8"))
    else:
        game = {
            "id": path.stem, "white": {"model": white}, "black": {"model": black}, "effort": effort,
            "started_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"), "result": None, "ended_by": None,
            "analysis": None, "moves": [],
        }  # fmt: skip
    board = chess.Board()
    for m in game["moves"]:
        board.push_uci(m["uci"])
    if game["result"]:
        return game
    players = {
        chess.WHITE: Player(game["white"]["model"], "White", game["effort"]),
        chess.BLACK: Player(game["black"]["model"], "Black", game["effort"]),
    }
    try:
        for p in players.values():
            await p.client.connect()
        while (over := ending(board)) is None:
            began = time.monotonic()
            move, said, refused = await choose(players[board.turn].ask, board)
            if move is None:
                over = ("0-1" if board.turn else "1-0", "no legal move given")
                break
            row = {"ply": len(game["moves"]) + 1, "san": board.san(move), "uci": move.uci(), "said": said,
                   "seconds": round(time.monotonic() - began, 1), "refused": refused}  # fmt: skip
            board.push(move)
            game["moves"].append(row)
            _write(path, game)
            if on_move:
                on_move(row)
    finally:
        for p in players.values():
            await p.client.disconnect()
    game["result"], game["ended_by"] = over
    _write(path, game)
    return game


def pgn(game: dict) -> str:
    out = chess.pgn.Game()
    out.headers.update({"Event": "AI game", "Site": "ChessBrain", "Date": game["started_at"][:10].replace("-", "."),
                        "White": game["white"]["model"], "Black": game["black"]["model"],
                        "Result": game["result"] or "*"})  # fmt: skip
    node: chess.pgn.GameNode = out
    for m in game["moves"]:
        node = node.add_variation(chess.Move.from_uci(m["uci"]))
    return str(out)


def review(path: Path) -> dict:
    """Add Stockfish's view of every move to a finished game: the label, the score, the best move and a sentence."""
    game = json.loads(path.read_text(encoding="utf-8"))
    text = pgn(game)
    source = {"game_id": game["id"], "pgn": text, "my_color": "w", "base_s": None, "inc_s": None}
    engine = stockfish.open_engine()
    try:
        rows = analyse.analyse_game(engine, source, DEPTH)
    finally:
        engine.quit()
    for m, r, said in zip(game["moves"], rows, _neutral(rows), strict=True):
        m |= {"label": r["cls"], "eval_cp": r["eval_after_cp"], "best": r["best_san"], "comment": said}
    for side, key in (("w", "white"), ("b", "black")):
        mine = [r for r in rows if r["color"] == side]
        game[key] |= {
            "accuracy": round(sum(r["accuracy"] for r in mine) / len(mine), 1) if mine else None,
            "labels": {c: n for c in ("Best", "Excellent", "Good", "Inaccuracy", "Mistake", "Blunder")
                       if (n := sum(r["cls"] == c for r in mine))},
        }  # fmt: skip
    game["analysis"] = {"engine": rows[0]["engine"], "depth": DEPTH} if rows else None
    game["pgn"] = text
    _write(path, game)
    return game


def _neutral(rows: list[dict]) -> list[str]:
    """The review's sentences, with the sides named: nobody watching is "you"."""
    words = {"Your opponent's": "Black's", "Your opponent": "Black", "your": "White's", "Your": "White's",
             "You": "White", "you": "White", "Their": "Black's", "their": "Black's", "them": "Black",
             "they": "Black", "They": "Black"}  # fmt: skip
    pattern = re.compile(r"\b(" + "|".join(sorted(words, key=len, reverse=True)) + r")\b")
    named = [pattern.sub(lambda m: words[m[1]], c["comment"]) for c in commentary.comments(rows)]
    verbs = {"leave": "leaves", "keep": "keeps", "have": "has"}
    return [re.sub(r"\bWhite (leave|keep|have)\b", lambda m: f"White {verbs[m[1]]}", text) for text in named]


def run(white: str, black: str, effort: str, day: str | None = None) -> Path:
    path = FOLDER / file_name(day or f"{datetime.now(UTC):%Y-%m-%d}", white, black)

    def show(row: dict) -> None:
        dots = "." if row["ply"] % 2 else "..."
        print(f"{(row['ply'] + 1) // 2}{dots}{row['san']}  {row['seconds']}s  {row['said']}", flush=True)

    game = asyncio.run(play(path, white, black, effort, show))
    print(f"{game['result']} ({game['ended_by']}). Stockfish is looking at it.", flush=True)
    review(path)
    print(path)
    return path


# ---------- reading them back ----------


def _name(model: str) -> str:
    """'claude-opus-5-5' as people say it: 'Opus 5.5'."""
    family, *version = model.removeprefix("claude-").split("-")
    return f"{family.capitalize()} {'.'.join(version)}".strip()


def _turning_ply(game: dict) -> int | None:
    """The loser's costliest move; None in a draw."""
    if game["result"] not in ("1-0", "0-1"):
        return None
    lost = 1 if game["result"] == "0-1" else -1
    before, worst = 0, (0.0, None)
    for m in game["moves"]:
        if (m["ply"] % 2 == 1) == (lost == 1):
            cost = win_pct(lost * before) - win_pct(lost * m["eval_cp"])
            worst = max(worst, (cost, m["ply"]), key=lambda x: x[0])
        before = m["eval_cp"]
    return worst[1]


def load(game_id: str) -> dict | None:
    """A finished, reviewed game by its id, or None."""
    path = next((p for p in FOLDER.glob("*.json") if p.stem == game_id), None)
    game = json.loads(path.read_text(encoding="utf-8")) if path else None
    if game is None or not game.get("result") or not game.get("analysis"):
        return None
    for side in ("white", "black"):
        game[side]["name"] = _name(game[side]["model"])
    return game | {"turning_ply": _turning_ply(game)}


def stored() -> list[dict]:
    """The finished games without their moves, newest first."""
    found = [g for p in FOLDER.glob("*.json") if (g := load(p.stem))]
    found.sort(key=lambda g: g["started_at"], reverse=True)
    return [{k: v for k, v in g.items() if k not in ("moves", "pgn")} | {"plies": len(g["moves"])} for g in found]

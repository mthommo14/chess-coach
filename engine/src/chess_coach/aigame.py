"""A game between two sides that choose their own moves: Claude models, Stockfish at one of its steps, or the player.

A model gets no engine and no tools, only the position, the moves so far and the list of legal moves. Once the game
is over, Stockfish says what each move was worth, with the same labels as a game review. What a side says about its
own move is its opinion and is kept as `said`; it is never used as a chess fact.

A game is one JSON file, written after every move, so one that is cut off carries on from where it stopped. This module
plays a game, reviews it and reads the files back. `arena.py` runs them for the app.
"""

import asyncio
import dataclasses
import json
import logging
import os
import threading
import time
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path

import chess
import chess.pgn

from chess_coach import analyse, commentary, files, game_accuracy, rules, steps, stockfish
from chess_coach.coach import messages
from chess_coach.config import ENGINE_ROOT, player, shared_dir, time_zone
from chess_coach.lazy import sdk
from chess_coach.stockfish import win_pct
from chess_coach.words import numbered

FOLDER = ENGINE_ROOT.parent / "ai-games"  # the finished games that come with the repository
YOU = "you"
MODELS = ("claude-opus-5-6", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5")
STOCKFISH = "stockfish-"
EFFORTS = ("low", "medium", "high")
TRIES = 3  # a side that names no legal move this often in one turn loses the game
MAX_MOVES = 120  # for each side
MAX_MINUTES = 60  # of thinking, both sides together
ONE_MOVE_SECONDS = 300.0  # a model that needs longer than this has got stuck
DEPTH = 18
LABELS = ("Best", "Excellent", "Good", "Inaccuracy", "Mistake", "Blunder")
SCHEMA = {
    "type": "object",
    "properties": {
        "move": {"type": "string", "description": "one move from the list, exactly as it is written there"},
        "said": {"type": "string", "description": "one plain sentence, 25 words or fewer: the idea behind the move"},
    },
    "required": ["move", "said"],
    "additionalProperties": False,
}
SYSTEM = """You are playing a serious game of chess as {side} against another player. Play to win.
Each turn you get the position, the game so far and every legal move. Choose one move from that list.
Before you choose, look at what the last move threatens, at every check and capture for both sides, and at whether
the square you move to is safe.
Then say in one plain sentence what the move is for. No em dashes."""


class SideFailedError(RuntimeError):
    """A side gave no answer at all, in words the player can read."""


# ---------- the sides ----------


def name(side: str) -> str:
    """'claude-opus-5-5' as people say it, 'Opus 5.5', and 'stockfish-3' as 'Stockfish, step 3'."""
    if side == YOU:
        return "You"
    if side.startswith(STOCKFISH):
        return f"Stockfish, step {side.removeprefix(STOCKFISH)}"
    family, *version = side.removeprefix("claude-").split("-")
    return f"{family.capitalize()} {'.'.join(version)}".strip()


def sides() -> list[dict]:
    """Everyone who can take a side."""
    found = [(model, "claude") for model in MODELS]
    found += [(f"{STOCKFISH}{level}", "stockfish") for level in steps.LEVELS]
    return [{"id": one, "name": name(one), "kind": kind} for one, kind in [*found, (YOU, "you")]]


def turn_prompt(board: chess.Board, complaint: str | None = None) -> str:
    played = board.root().variation_san(board.move_stack) if board.move_stack else "none yet"
    legal = ", ".join(board.san(m) for m in board.legal_moves)
    lines = [f"Moves so far: {played}", f"Position (FEN): {board.fen()}", str(board), f"Legal moves: {legal}"]
    if complaint:
        lines.append(complaint)
    return "\n\n".join(lines)


@dataclasses.dataclass(frozen=True)
class Choice:
    move: chess.Move | None  # None when it named no legal move in all its tries
    said: str = ""
    refused: tuple[str, ...] = ()  # the answers that were not legal moves


async def choose(ask, board: chess.Board) -> Choice:
    """The move a model picks, asked again when it is not a legal one."""
    from chess_coach.coach.board import parse_move  # which imports this module

    refused: list[str] = []
    complaint = None
    for _ in range(TRIES):
        answer = await ask(turn_prompt(board, complaint)) or {}
        text = str(answer.get("move", "")).strip()
        try:
            return Choice(parse_move(board, text), str(answer.get("said", "")).strip().replace("\u2014", "-"),
                          tuple(refused))  # fmt: skip
        except ValueError:
            refused.append(text)
            complaint = f'"{text}" is not in the list of legal moves. Choose one that is.'
    return Choice(None, refused=tuple(refused))


class Claude:
    """A model on this machine's Claude login, with one conversation for as long as the game runs."""

    def __init__(self, model: str, color: chess.Color, effort: str):
        from chess_coach.coach import chat

        self.model = model
        options = dataclasses.replace(
            chat.options(str(uuid.uuid4()), resume=False, mcp_server=None, with_tools=False),
            model=model, effort=effort, system_prompt=SYSTEM.format(side=chess.COLOR_NAMES[color].capitalize()),
            include_partial_messages=False, output_format={"type": "json_schema", "schema": SCHEMA}, max_turns=6,
        )  # fmt: skip
        self.client = sdk.ClaudeSDKClient(options=options)
        self.connected = False

    async def choose(self, board: chess.Board) -> Choice:
        try:
            if not self.connected:
                await self.client.connect()
                self.connected = True
            return await choose(self.ask, board)
        except sdk.ClaudeSDKError as err:
            raise SideFailedError(f"{name(self.model)} could not be reached through Claude Code.") from err

    async def ask(self, prompt: str) -> dict | None:
        await self.client.query(prompt)
        found, used_up_until = None, None
        async for message in self.client.receive_response():
            used_up_until = messages.used_up_until(message) or used_up_until
            if isinstance(message, sdk.SystemMessage) and message.data.get("apiKeySource") not in (None, "none"):
                raise SideFailedError(
                    "This game would be billed to an API key, because one is set where ChessBrain was started. "
                    "AI games only use the Claude login."
                )
            if isinstance(message, sdk.AssistantMessage):
                if message.error in ("authentication_failed", "billing_error"):
                    raise SideFailedError("Claude Code is not signed in on this computer, or its plan has ended.")
                if message.error == "rate_limit":
                    raise SideFailedError(messages.plan_limit(used_up_until, "Resume the game"))
                if message.error is None and not message.model.startswith(self.model):
                    raise SideFailedError(f"{name(self.model)} was asked and another model answered.")
            if isinstance(message, sdk.ResultMessage):
                if message.api_error_status == 429:
                    raise SideFailedError(messages.plan_limit(used_up_until, "Resume the game"))
                if message.is_error:
                    raise SideFailedError(f"{name(self.model)} did not answer. Resume the game to ask it again.")
                found = message.structured_output
        return found if isinstance(found, dict) else None

    async def close(self) -> None:
        await self.client.disconnect()


class Stockfish:
    """Stockfish at one of the steps the player can choose as an opponent. It has nothing to say."""

    def __init__(self, level: int):
        self.level = level

    async def choose(self, board: chess.Board) -> Choice:
        try:
            return Choice(await asyncio.to_thread(steps.reply, board.copy(), self.level))
        except stockfish.EngineFailedError as err:
            raise SideFailedError(str(err)) from err

    async def close(self) -> None: ...


def seat(side: str, color: chess.Color, effort: str) -> Claude | Stockfish:
    if side.startswith(STOCKFISH):
        return Stockfish(int(side.removeprefix(STOCKFISH)))
    return Claude(side, color, effort)


# ---------- playing ----------


def new(game_id: str, white: str, black: str, effort: str = "medium", max_moves: int = MAX_MOVES,
        max_minutes: int = MAX_MINUTES, start: chess.Board | None = None, origin: dict | None = None,
        moves: list[dict] | None = None) -> dict:  # fmt: skip
    """A game that is about to begin. One that goes on from another has that one's moves up to there already."""
    return {
        "id": game_id, "white": {"id": white}, "black": {"id": black}, "effort": effort,
        "max_moves": max_moves, "max_minutes": max_minutes,
        "started_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "start_fen": (start or chess.Board()).fen(), "from": origin, "pause": None, "result": None, "ended_by": None,
        "gave_up": [], "analysis": None, "player": _whose() if YOU in (white, black) else None,
        "moves": [{k: m[k] for k in ("ply", "san", "uci", "said", "seconds", "refused")} for m in moves or []],
    }  # fmt: skip


def board_of(game: dict, plies: int | None = None) -> chess.Board:
    board = chess.Board(game["start_fen"])
    for m in game["moves"][:plies]:
        board.push_uci(m["uci"])
    return board


def to_move(game: dict, board: chess.Board) -> str:
    return game["white" if board.turn else "black"]["id"]


def add_move(game: dict, board: chess.Board, choice: Choice, seconds: float | None) -> None:
    assert choice.move is not None
    game["moves"].append({
        "ply": len(game["moves"]) + 1, "san": board.san(choice.move), "uci": choice.move.uci(), "said": choice.said,
        "seconds": seconds, "refused": list(choice.refused),
    })  # fmt: skip
    board.push(choice.move)


def _own(game: dict) -> list[dict]:
    """The moves that were played in this game and not in the one it goes on from."""
    return game["moves"][game["from"]["ply"] if game["from"] else 0 :]


def seconds_left(game: dict) -> float:
    return game["max_minutes"] * 60 - sum(m["seconds"] or 0 for m in _own(game))


def ending(game: dict, board: chess.Board) -> tuple[str, str] | None:
    """The result and how it came about, or None while the game goes on."""
    over = rules.over(board)
    if over is not None:
        return over.result(), over.termination.name.lower().replace("_", " ")
    if len(_own(game)) >= 2 * game["max_moves"]:
        return "*", "stopped at the move limit"
    return ("*", "stopped at the time limit") if seconds_left(game) <= 0 else None


async def play_on(game: dict, save: Callable[[dict], None], take_seat=seat,
                  player_moved: Callable[[], Awaitable[bool]] | None = None) -> None:  # fmt: skip
    """Play until the game is over or it is the player's turn. `save` is called after every move and at the end.

    `player_moved` waits until the player's move is in `game`, and is False when they take too long. The other side
    stays seated meanwhile, because a model takes far longer to sit down than to move.

    Raises SideFailedError when a side gives no answer; the game then stands where it was."""
    board = board_of(game)
    seated: dict[chess.Color, Claude | Stockfish] = {}
    try:
        while (over := ending(game, board)) is None:
            side = to_move(game, board)
            if side == YOU:
                if player_moved is None or not await player_moved():
                    return
                board = board_of(game)
                continue
            if board.turn not in seated:
                seated[board.turn] = take_seat(side, board.turn, game["effort"])
            began, left = time.monotonic(), seconds_left(game)
            try:
                async with asyncio.timeout(min(ONE_MOVE_SECONDS, left)):
                    choice = await seated[board.turn].choose(board)
            except TimeoutError as err:
                if left > ONE_MOVE_SECONDS:
                    raise SideFailedError(f"{name(side)} thought for too long. Resume the game to ask again.") from err
                over = "*", "stopped at the time limit"
                break
            if choice.move is None:
                game["gave_up"] = list(choice.refused)
                over = ("0-1" if board.turn else "1-0"), "no legal move given"
                break
            add_move(game, board, choice, round(time.monotonic() - began, 1))
            save(game)
    finally:
        for one in seated.values():
            await one.close()
    game["result"], game["ended_by"] = over
    save(game)


# ---------- Stockfish's review ----------


def pgn(game: dict) -> str:
    out = chess.pgn.Game()
    out.setup(game["start_fen"])
    day = datetime.fromisoformat(game["started_at"]).astimezone(time_zone())
    out.headers.update({"Event": "AI game", "Site": "ChessBrain", "Date": f"{day:%Y.%m.%d}",
                        "White": name(game["white"]["id"]), "Black": name(game["black"]["id"]),
                        "Result": game["result"] or "*"})  # fmt: skip
    node: chess.pgn.GameNode = out
    for m in game["moves"]:
        node = node.add_variation(chess.Move.from_uci(m["uci"]))
    return str(out)


def review(game: dict, engine: stockfish.Engine, on_move: Callable[[int, int], None] | None = None) -> None:
    """Add Stockfish's view of every move to a finished game: the label, the score, the best move and a sentence."""
    source = {"game_id": game["id"], "pgn": pgn(game), "my_color": "w", "base_s": None, "inc_s": None}
    rows = analyse.analyse_game(engine, source, DEPTH, on_move)
    for m, r, said in zip(game["moves"], rows, commentary.comments(rows, others=True), strict=True):
        m |= {"label": r["cls"], "eval_cp": r["eval_after_cp"], "best": r["best_san"], "comment": said["comment"]}
    for side, key in (("w", "white"), ("b", "black")):
        mine = [r for r in rows if r["color"] == side]
        game[key]["labels"] = {c: n for c in LABELS if (n := sum(r["cls"] == c for r in mine))}
    start_cp = rows[0]["eval_before_cp"] if rows else 0
    game["analysis"] = {"engine": stockfish.ENGINE_NAME, "depth": DEPTH, "start_cp": start_cp}
    _put_accuracy(game)


def _played(game: dict) -> list[game_accuracy.Played]:
    """Every move of a reviewed game with the scores before and after it."""
    white = chess.Board(game["start_fen"]).turn == chess.WHITE
    # Those that were reviewed before the start had a score all began at the usual position.
    before = game["analysis"].get("start_cp", 0)
    out = []
    for m in game["moves"]:
        out.append(game_accuracy.Played(white, before, m["eval_cp"], first_choice=m["best"] == m["san"]))
        white, before = not white, m["eval_cp"]
    return out


def _put_accuracy(game: dict) -> None:
    """How accurate each side was, from Stockfish's scores and never from an accuracy that a file has: a game that was
    reviewed under an older rule then has the number that it would get today."""
    played = _played(game)
    costs = game_accuracy.costs(played)
    for white, key in ((True, "white"), (False, "black")):
        found = game_accuracy.accuracy(cost for one, cost in zip(played, costs, strict=True) if one.white == white)
        game[key]["accuracy"] = None if found is None else round(found, 1)


# ---------- the files ----------

log = logging.getLogger(__name__)
NEEDED = {"id", "white", "black", "started_at", "start_fen", "moves", "result", "analysis"}
_files = threading.Lock()  # Windows does not replace a file that is being read, and the app reads one every second


def live_folder() -> Path:
    """Where the games go that are started in the app. Everyone here has the same ones, except for those a player sits
    in: they are only for that player."""
    return shared_dir() / "ai-games"


def write(path: Path, game: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".part")
    with _files:
        with part.open("w", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps(game, indent=1, ensure_ascii=False) + "\n")
            f.flush()
            os.fsync(f.fileno())  # or a power cut can leave the new name on an empty file
        files.replace(part, path)


def read(path: Path) -> dict:
    with _files:
        game = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(game, dict) or not game.keys() >= NEEDED:
        raise ValueError(f"{path.name} is no AI game")
    if game["analysis"]:
        _put_accuracy(game)
    return game


def _whose() -> str | None:
    """Who the work at hand is about, as a game keeps it: None is the usual player."""
    who = player()
    return who.id if who else None


def _to_see(game: dict) -> bool:
    return YOU not in (game["white"]["id"], game["black"]["id"]) or game.get("player") == _whose()


def find(game_id: str) -> dict | None:
    """A game by its id, unless another player sits in it."""
    game = kept(game_id)
    return game if game and _to_see(game) else None


def every() -> list[dict]:
    """All games but those of other players, newest first."""
    return [game for game in all_kept() if _to_see(game)]


def kept(game_id: str) -> dict | None:
    """A game by its id, whoever plays in it. One that is not finished is only looked for among those of the app: in the
    repository's folder it belongs to whoever is playing it on the command line."""
    for folder in (live_folder(), FOLDER):
        path = next((p for p in folder.glob("*.json") if p.stem == game_id), None)
        if path is not None:
            try:
                game = read(path)
            except (OSError, ValueError) as err:
                log.warning("%s was left out: %s", path.name, err)
                return None
            return game if folder != FOLDER or game["analysis"] else None
    return None


def all_kept() -> list[dict]:
    """Everybody's games, newest first."""
    ids = {p.stem for folder in (live_folder(), FOLDER) for p in folder.glob("*.json")}
    return sorted((g for i in ids if (g := kept(i))), key=lambda g: (g["started_at"], g["id"]), reverse=True)


def numbers(game: dict) -> dict[int, str]:
    """What each move is called, by its ply, such as 34.g3."""
    out, board = {}, chess.Board(game["start_fen"])
    for m in game["moves"]:
        out[m["ply"]] = f"{board.fullmove_number}{'.' if board.turn else '...'}{m['san']}"
        board.push_uci(m["uci"])
    return out


def told(game: dict, ply: int | None = None) -> dict:
    """A game as the coach reads it: the moves and the costly ones, or with `ply` the moves around it. `said` is what
    a side gave as its reason, which nobody checked; the label and the comment beside it are Stockfish's."""
    number = numbers(game)

    def move(m: dict) -> dict:
        kept = {k: m[k] for k in ("ply", "said", "refused", "label", "comment") if m.get(k)}
        if m.get("label") and m["best"] != m["san"]:
            kept["best"] = m["best"]
        return {"move": number[m["ply"]]} | kept

    out = {
        "id": game["id"], "white": name(game["white"]["id"]), "black": name(game["black"]["id"]),
        "result": game["result"] or "not finished", "ended_by": game["ended_by"], "moves_played": len(game["moves"]),
    }  # fmt: skip
    if ply is not None:
        return out | {"moves": [move(m) for m in game["moves"] if ply - 3 <= m["ply"] <= ply + 3]}
    out["line"] = numbered(game["start_fen"], [m["uci"] for m in game["moves"]])
    if game["analysis"]:
        out["accuracy"] = {side: game[side]["accuracy"] for side in ("white", "black")}
        out["turning_point"] = number.get(turning_ply(game))
        out["mistakes"] = [move(m) for m in game["moves"] if m["label"] in ("Mistake", "Blunder")]
    return out


def turning_ply(game: dict) -> int | None:
    """The loser's costliest move, or None without a loser or a review."""
    if game["result"] not in ("1-0", "0-1") or not game["analysis"]:
        return None
    loser, sign = (True, 1) if game["result"] == "0-1" else (False, -1)
    falls = [(sign * (win_pct(one.before_cp) - win_pct(one.after_cp)), m["ply"])
             for m, one in zip(game["moves"], _played(game), strict=True) if one.white == loser]  # fmt: skip
    return max([(0.0, None), *falls], key=lambda x: x[0])[1]


# ---------- the command line ----------


def file_name(day: str, white: str, black: str) -> str:
    return f"{day}-{white.removeprefix('claude-')}-vs-{black.removeprefix('claude-')}.json"


def run(white: str, black: str, effort: str, day: str | None = None) -> Path:
    """Play a game to its end and review it, for the repository. A game with this name that was cut off goes on."""
    path = FOLDER / file_name(day or f"{datetime.now(UTC):%Y-%m-%d}", white, black)
    game = read(path) if path.exists() else new(path.stem, white, black, effort)

    def save(game: dict) -> None:
        write(path, game)
        if game["result"] is None:
            m = game["moves"][-1]
            print(f"{(m['ply'] + 1) // 2}{'.' if m['ply'] % 2 else '...'}{m['san']}  {m['seconds']}s  {m['said']}",
                  flush=True)  # fmt: skip

    if game["result"] is None:
        asyncio.run(play_on(game, save))
    if game["analysis"] is None:
        print(f"{game['result']} ({game['ended_by']}). Stockfish is looking at it.", flush=True)
        engine = stockfish.Engine()
        try:
            review(game, engine)
        finally:
            engine.quit()
        write(path, game)
    print(path)
    return path

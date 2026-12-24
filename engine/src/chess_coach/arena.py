"""The AI games of the app: starting, watching, pausing, resuming and taking over (`aigame.py` plays them).

One game plays at a time, in a thread of the server, because it uses the Claude plan of whoever runs ChessBrain. For
the same reason nothing resumes by itself: a game that was cut off by a restart is paused until somebody goes on with
it. Stockfish's review of a finished game costs nothing, so that does go on by itself.

A game's status is worked out from its file and from what runs here, and is not stored, so it cannot be out of date.
"""

import asyncio
import contextlib
import logging
import os
import threading

import chess

from chess_coach import aigame, pictures, state, stockfish
from chess_coach.coach.board import parse_move
from chess_coach.config import hosted

log = logging.getLogger("chess_coach.arena")

STOP_SECONDS = 20.0  # how long a side gets to put its pieces down
WAIT_SECONDS = 600.0  # how long a model stays connected while the player thinks: connecting again takes up to 20

RESTARTED = "ChessBrain was closed in the middle of this game. Resume it to go on from the last move."
ASKED = "The game is paused."


class ArenaError(ValueError):
    """Something that cannot be done with an AI game, in words the player can read."""


class NotHereError(ArenaError):
    """AI games cannot be played on this copy."""


class UnknownAiGameError(ArenaError):
    """There is no AI game with that id."""


class BusyError(ArenaError):
    """Another game is being played."""


class MovedOnError(ArenaError):
    """The player's board shows an older position than the game."""


def why_not() -> str | None:
    """Why no AI game can be played here, or None when it can. This is the one switch: everything that would start or
    go on with a game asks it."""
    if hosted():
        return "AI games are played on the computer ChessBrain is installed on, not on this site."
    if os.environ.get("CHESS_COACH_AI_GAMES") == "0":
        return "AI games are turned off on this computer."
    return None


def _allowed() -> None:
    if reason := why_not():
        raise NotHereError(reason)


# ---------- what runs ----------


class _Playing:
    """One game being played, in a thread with an event loop of its own."""

    def __init__(self, game: dict):
        self.game = game
        self.since = state.now_iso()
        self._loop = asyncio.new_event_loop()
        self._task: asyncio.Task | None = None
        self._stopped = False
        self._moved = asyncio.Event()
        self.idle = threading.Event()  # it is waiting for the player, or has ended
        self._thread = threading.Thread(target=self._run, name=f"ai-game {game['id']}", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def _run(self) -> None:
        try:
            asyncio.set_event_loop(self._loop)
            self._task = self._loop.create_task(aigame.play_on(self.game, self._save, player_moved=self._player_moved))
            if self._stopped:
                self._task.cancel()
            self._loop.run_until_complete(self._task)
        except asyncio.CancelledError:
            pass
        except aigame.SideFailedError as err:
            _pause(self.game["id"], "trouble", str(err))
        except Exception:
            log.exception("an AI game stopped")
            _pause(self.game["id"], "trouble", "The game stopped with an error. Resume it to go on.")
        finally:
            self._loop.run_until_complete(self._loop.shutdown_asyncgens())
            self._loop.close()
            _ended(self)
            self.idle.set()

    def _save(self, game: dict) -> None:
        _write(game)
        self.since = state.now_iso()

    async def _player_moved(self) -> bool:
        global _playing, _waiting
        with _lock:
            _playing = None
            before, _waiting = _waiting, self
        if before is not None:
            before.leave()
        self.idle.set()
        try:
            async with asyncio.timeout(WAIT_SECONDS):
                await self._moved.wait()
        except TimeoutError:
            with _lock:
                if _waiting is self:
                    _waiting = None
                    return False
            await self._moved.wait()  # the player moved at the last moment
        self._moved.clear()
        return True

    def go_on(self) -> None:
        """The player's move is in the game. The caller holds the lock."""
        global _playing, _waiting
        _playing, _waiting = self, None
        self.since = state.now_iso()
        self.idle.clear()
        self._loop.call_soon_threadsafe(self._moved.set)

    def leave(self) -> None:
        """Have the sides get up, without waiting for it."""
        self._stopped = True
        if self._task is not None:
            with contextlib.suppress(RuntimeError):  # it has just ended by itself
                self._loop.call_soon_threadsafe(self._task.cancel)

    def stop(self) -> None:
        """Break off the move being thought about, and wait until nothing runs any more."""
        self.leave()
        self._thread.join(STOP_SECONDS)


_lock = threading.RLock()  # around every change of what plays, and of a game that does not play
_playing: _Playing | None = None
_waiting: _Playing | None = None  # the game whose other side is still seated while the player thinks
_reviews: dict[str, tuple[stockfish.Engine, int]] = {}  # game id -> its engine and how many moves it has done
_one_review = threading.Lock()


def _write(game: dict) -> None:
    aigame.write(aigame.live_folder() / f"{game['id']}.json", game)


def _pause(game_id: str, why: str, message: str) -> None:
    game = aigame.kept(game_id)
    if game and game["result"] is None:
        game["pause"] = {"why": why, "message": message}
        _write(game)


def _ended(run: _Playing) -> None:
    """The thread is done: the game is over, the player took long, or it was paused."""
    global _playing, _waiting
    with _lock:
        if _playing is run:
            _playing = None
        if _waiting is run:
            _waiting = None
    game = aigame.kept(run.game["id"])
    if game and game["result"] and not game["analysis"]:
        _review(game["id"])


def _go(game: dict) -> None:
    """Have the sides play on. The caller holds the lock."""
    global _playing
    if _playing is not None:
        raise BusyError("Another AI game is being played. Pause it first.")
    game["pause"] = None
    _write(game)
    if aigame.to_move(game, aigame.board_of(game)) != aigame.YOU:
        _playing = _Playing(game)
        _playing.start()


def _run_of(game_id: str) -> _Playing | None:
    run = _playing
    return run if run and run.game["id"] == game_id else None


def _halt(game_id: str) -> bool:
    """Stop this game if it is being played, or its other side is still seated. Not for a caller who holds the lock,
    which the thread needs to end."""
    run = next((r for r in (_playing, _waiting) if r and r.game["id"] == game_id), None)
    if run is None:
        return False
    run.stop()
    return True


# ---------- Stockfish's review ----------


def _review(game_id: str) -> None:
    with _lock:
        if game_id in _reviews:
            return
        _reviews[game_id] = stockfish.Engine(), 0
    threading.Thread(target=_run_review, args=(game_id,), name=f"review {game_id}", daemon=True).start()


def _run_review(game_id: str) -> None:
    engine, _ = _reviews[game_id]

    def count(done: int, _: int) -> None:
        _reviews[game_id] = engine, done

    try:
        with _one_review:
            game = aigame.kept(game_id)
            aigame.review(game, engine, count)
            _write(game)
    except Exception as err:  # it is tried again at the next start
        log.warning("an AI game was not reviewed: %s: %s", type(err).__name__, err)
    finally:
        engine.quit()
        _reviews.pop(game_id, None)


def recover() -> None:
    """At the start of the server: review the games that ended without one."""
    if why_not() is None:
        for game in aigame.all_kept():
            if game["result"] and not game["analysis"]:
                _review(game["id"])


def close() -> None:
    """At the end of the server. Whatever was being played goes on when somebody resumes it."""
    with _lock:
        runs = [run for run in (_playing, _waiting) if run is not None]
    for run in runs:
        run.stop()
    for engine, _ in list(_reviews.values()):
        engine.quit()


# ---------- what the app sees ----------


def _find(game_id: str) -> dict:
    """For a request. What runs by itself is about nobody, and takes `aigame.kept`."""
    game = aigame.find(game_id)
    if game is None:
        raise UnknownAiGameError("There is no such AI game.")
    return game


def _view(game: dict) -> dict:
    """A game as the app sees it, without its moves."""
    run = _run_of(game["id"])
    board = aigame.board_of(game)
    color = chess.COLOR_NAMES[board.turn]
    pause, thinking = None, None
    if game["result"]:
        status = "done" if game["analysis"] else "reviewing"
    elif game["pause"] is None and aigame.to_move(game, board) == aigame.YOU:
        status = "your_move"
    elif run:
        status, thinking = "playing", {"color": color, "since": run.since}
    else:
        status, pause = "paused", game["pause"] or {"why": "restarted", "message": RESTARTED}
    moves = game["moves"]
    first = chess.Board(game["start_fen"]).turn

    def side(key: str, turn: chess.Color) -> dict:
        tried = sum(len(m["refused"]) for m in moves[0 if turn == first else 1 :: 2])
        gave_up = len(game["gave_up"]) if board.turn == turn else 0
        found = game[key]
        return {"id": found["id"], "name": aigame.name(found["id"]), "accuracy": found.get("accuracy"),
                "labels": found.get("labels", {}), "refused": tried + gave_up}  # fmt: skip

    return {
        "id": game["id"], "status": status, "white": side("white", chess.WHITE), "black": side("black", chess.BLACK),
        "effort": game["effort"], "max_moves": game["max_moves"], "max_minutes": game["max_minutes"],
        "minutes": round(sum(m["seconds"] or 0 for m in moves) / 60, 1), "started_at": game["started_at"],
        "start_fen": game["start_fen"], "from": game["from"], "thinking": thinking, "pause": pause,
        "result": game["result"], "ended_by": game["ended_by"],
        "reviewed": len(moves) if game["analysis"] else _reviews.get(game["id"], (None, 0))[1],
        "turning_ply": aigame.turning_ply(game), "analysis": game["analysis"],
    }  # fmt: skip


def _whole(game: dict) -> dict:
    return _view(game) | {"moves": game["moves"], "pgn": aigame.pgn(game)}


def get(game_id: str) -> dict:
    return _whole(_find(game_id))


def listed() -> dict:
    """Every game without its moves, newest first, and which one is being played."""
    run = _playing
    return {
        "games": [_at_a_glance(g) for g in aigame.every()],
        "running": run.game["id"] if run else None,
    }


def _at_a_glance(game: dict) -> dict:
    """A game as a row of the list."""
    seen, ucis = _view(game), [m["uci"] for m in game["moves"]]
    side = "black" if game["black"]["id"] == aigame.YOU else "white"
    graph = None
    if seen["status"] == "done" and ucis:
        win = [round(stockfish.win_pct(m["eval_cp"])) for m in game["moves"]]
        graph = {"win": win, "turned": seen["turning_ply"]}
    return seen | {"plies": len(ucis), "board": pictures.after(game["start_fen"], ucis, side), "graph": graph,
                   "turning_move": aigame.numbers(game).get(seen["turning_ply"])}  # fmt: skip


def setup() -> dict:
    """What a game can be started with, and whether one can be started here at all."""
    return {
        "can_start": why_not() is None, "why_not": why_not(), "players": aigame.sides(),
        "efforts": list(aigame.EFFORTS),
        "defaults": {"white": "claude-opus-5-5", "black": "claude-opus-5-6", "effort": "medium",
                     "max_moves": aigame.MAX_MOVES, "max_minutes": aigame.MAX_MINUTES},
    }  # fmt: skip


# ---------- what the app asks for ----------


def start(white: str, black: str, effort: str = "medium", max_moves: int = aigame.MAX_MOVES,
          max_minutes: int = aigame.MAX_MINUTES, fen: str | None = None,
          origin: dict | None = None) -> dict:  # fmt: skip
    """A new game, from the usual start, from `fen`, or from the position after `ply` moves of game `id` in
    `origin`."""
    _allowed()
    known = {one["id"] for one in aigame.sides()}
    for side in (white, black):
        if side not in known:
            raise ArenaError(f"Nobody called {side} can play here.")
    if white == black == aigame.YOU:
        raise ArenaError("Give one of the sides to somebody else.")
    if fen is not None and origin is not None:
        raise ArenaError("Start from a position or from another game, not both.")
    moves: list[dict] = []
    board = chess.Board()
    if origin is not None:
        other = _find(origin["id"])
        if not 0 <= origin["ply"] <= len(other["moves"]):
            raise ArenaError(f"That game has {len(other['moves'])} moves by both sides together.")
        moves, board = other["moves"][: origin["ply"]], chess.Board(other["start_fen"])
    elif fen is not None:
        try:
            board = chess.Board(fen)
        except ValueError as err:
            raise ArenaError(f"Not a valid FEN: {err}.") from err
        if not board.is_valid():
            raise ArenaError("That position is not legal.")
    game = aigame.new(state.new_id("aigame"), white, black, effort, max_moves, max_minutes, board, origin, moves)
    if aigame.ending(game, aigame.board_of(game)):
        raise ArenaError("The game is already over in that position.")
    with _lock:
        _go(game)
    return get(game["id"])


def pause(game_id: str) -> dict:
    _allowed()
    _find(game_id)
    if _run_of(game_id) and _halt(game_id):
        with _lock:
            if _view(_find(game_id))["status"] != "your_move":  # the other side may have moved just before
                _pause(game_id, "asked", ASKED)
    return get(game_id)


def resume(game_id: str) -> dict:
    _allowed()
    with _lock:
        game = _find(game_id)
        if _view(game)["status"] != "paused":
            raise ArenaError("This game is over." if game["result"] else "This game is not paused.")
        _go(game)
    return get(game_id)


def stop(game_id: str) -> dict:
    """End the game where it stands."""
    _allowed()
    _find(game_id)
    _halt(game_id)
    with _lock:
        game = _find(game_id)
        if game["result"] is None:
            game |= {"result": "*", "ended_by": "stopped", "pause": None}
            _write(game)
            _review(game_id)
    return get(game_id)


def move(game_id: str, text: str, seen: int | None = None) -> dict:
    """The player's move. The other side then thinks about its own."""
    _allowed()
    _find(game_id)
    if (run := _run_of(game_id)) and _view(_find(game_id))["status"] == "your_move":
        run.idle.wait(STOP_SECONDS)  # the other side has moved, and will be waiting in a moment
    with _lock:
        seated = _waiting if _waiting and _waiting.game["id"] == game_id else None
        game = seated.game if seated else _find(game_id)
        if seen is not None and seen != len(game["moves"]):
            raise MovedOnError("This game has moved on since your board was drawn. Load it again.")
        if _view(game)["status"] != "your_move":
            raise ArenaError("This game is over." if game["result"] else "It is not your turn in this game.")
        board = aigame.board_of(game)
        try:
            mine = parse_move(board, text)
        except ValueError as err:
            raise ArenaError(f"{text} is not a legal move here.") from err
        if _playing is not None:
            raise BusyError("Another AI game is being played. Pause it first.")
        aigame.add_move(game, board, aigame.Choice(mine), None)
        if seated:
            _write(game)
            seated.go_on()
        else:
            _go(game)
    return get(game_id)

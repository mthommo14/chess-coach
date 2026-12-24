"""Lichess's games and ratings in the shape Chess.com sends them, which is the one everything after `collect` reads."""

import io

import chess
import chess.pgn

# How the loser lost, in Chess.com's words. Lichess says "timeout" for a player who left and "outoftime" for the clock.
LOST = {"mate": "checkmated", "resign": "resigned", "outoftime": "timeout", "timeout": "abandoned"}
DREW = {"stalemate": "stalemate", "outoftime": "timevsinsufficient", "insufficientMaterialClaim": "insufficient"}
KINDS = {"ultraBullet": "bullet", "bullet": "bullet", "blitz": "blitz", "rapid": "rapid", "classical": "rapid",
         "correspondence": "daily"}  # fmt: skip
UNPLAYED = {"created", "started", "aborted", "noStart"}
DAY = 86_400


def stats(account: dict) -> dict:
    """The player's ratings, without the ones Lichess gives to somebody who never played that kind."""
    out: dict[str, dict] = {}
    perfs = account.get("perfs", {})
    for name in ("ultraBullet", "bullet", "blitz", "classical", "rapid", "correspondence"):  # the last of a kind wins
        found = perfs.get(name) or {}
        if found.get("games"):
            out[f"chess_{KINDS[name]}"] = {"last": {"rating": found["rating"], "rd": found.get("rd")}}
    return out


def game(found: dict) -> dict | None:
    """One game as Chess.com's monthly archives have it, or None for one that was never played."""
    if found["status"] in UNPLAYED or not found.get("moves"):
        return None
    winner = found.get("winner")
    white, black = (_side(found, color, winner) for color in ("white", "black"))
    opening = (found.get("opening") or {}).get("name")
    return {
        "url": f"https://lichess.org/{found['id']}", "end_time": found["lastMoveAt"] // 1000,
        "time_class": KINDS.get(found["speed"], "rapid"), "time_control": _time_control(found),
        "rated": found["rated"], "rules": "chess" if found["variant"] == "standard" else found["variant"].lower(),
        "white": white, "black": black, "pgn": found["pgn"],
    } | ({"eco": f"https://lichess.org/opening/{plain(opening)}"} if opening else {})  # fmt: skip


def _side(found: dict, color: str, winner: str | None) -> dict:
    player = found["players"][color]
    if player.get("user"):
        name = player["user"]["name"]
    else:
        name = f"Stockfish level {player['aiLevel']}" if player.get("aiLevel") else "Anonymous"
    if winner:
        result = "win" if winner == color else LOST.get(found["status"], "lose")
    else:
        played = chess.pgn.read_game(io.StringIO(found["pgn"]))
        result = DREW.get(found["status"]) or why_drawn(played.end().board() if played else chess.Board())
    return {"username": name, "rating": player.get("rating"), "result": result}


def why_drawn(board: chess.Board) -> str:
    """By which rule, when all that is said is that it was a draw. The board needs the moves that led to it."""
    if board.is_stalemate():
        return "stalemate"
    if board.is_insufficient_material():
        return "insufficient"
    if board.is_repetition(3):
        return "repetition"
    return "50move" if board.halfmove_clock >= 100 else "agreed"


def _time_control(found: dict) -> str:
    if clock := found.get("clock"):
        return f"{clock['initial']}+{clock['increment']}" if clock["increment"] else str(clock["initial"])
    return f"1/{found.get('daysPerTurn', 14) * DAY}"


def plain(opening: str) -> str:
    """ "King's Gambit: Kieseritzky" the way Chess.com's opening addresses write it, "Kings-Gambit-Kieseritzky"."""
    return "-".join("".join(c for c in opening if c.isalnum() or c in " -").split())

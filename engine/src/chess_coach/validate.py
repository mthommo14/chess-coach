"""The puzzle validator: structural and legality checks every served puzzle must pass (used by tests and the API)."""

import chess

KINDS = {"tactic", "safe_move"}
FLAVOURS = {"missed_chance": "tactic", "refute_mine": "tactic", "safe_move": "safe_move", "library": "tactic"}


def problems(p: dict) -> list[str]:
    """Everything wrong with puzzle `p` (in the API's Puzzle shape); an empty list means it is valid."""
    out: list[str] = []
    try:
        board = chess.Board(p["fen"])
    except (ValueError, KeyError, TypeError) as err:
        return [f"bad fen: {err}"]
    if not board.is_valid():
        out.append(f"illegal position: {board.status()!r}")
    if board.is_game_over():
        out.append("position is already game over")
    turn = "white" if board.turn == chess.WHITE else "black"
    if p.get("orientation") != turn:
        out.append(f"orientation {p.get('orientation')} but {turn} to move")
    if p.get("kind") not in KINDS:
        out.append(f"unknown kind {p.get('kind')}")
    if FLAVOURS.get(p.get("flavour")) != p.get("kind"):
        out.append(f"flavour {p.get('flavour')} does not match kind {p.get('kind')}")

    lead, before = p.get("lead_in"), p.get("fen_before_lead_in")
    if (lead is None) != (before is None):
        out.append("lead_in and fen_before_lead_in must both be set or both be null")
    elif lead is not None:
        try:
            b0 = chess.Board(before)
            move = chess.Move.from_uci(lead["uci"])
            if move not in b0.legal_moves:
                out.append(f"lead_in {lead['uci']} is illegal in fen_before_lead_in")
            else:
                if b0.san(move) != lead["san"]:
                    out.append(f"lead_in san {lead['san']} should be {b0.san(move)}")
                b0.push(move)
                if b0.fen() != p["fen"]:
                    out.append("lead_in does not lead from fen_before_lead_in to fen")
        except (ValueError, KeyError, TypeError) as err:
            out.append(f"bad lead_in: {err}")

    out += _check_line(board, p.get("solution") or [], "solution")
    solution = p.get("solution") or []
    if p.get("kind") == "tactic":
        if len(solution) % 2 != 1:
            out.append(f"tactic solution must have odd length, has {len(solution)}")
        if p.get("acceptable"):
            out.append("acceptable must be empty for a tactic")
    if p.get("kind") == "safe_move":
        if solution:
            out.append("solution must be empty for safe_move")
        acceptable = p.get("acceptable") or []
        if not acceptable:
            out.append("safe_move needs at least one acceptable move")
        for m in acceptable:
            out += _check_line(board, [m], "acceptable")
            if not 0 <= m.get("win", -1) <= 100:
                out.append(f"acceptable win {m.get('win')} out of range")
        wins = [m.get("win", 0) for m in acceptable]
        if wins != sorted(wins, reverse=True):
            out.append("acceptable must be sorted best first")
        played = p.get("played")
        if played:
            if any(m["uci"] == played["uci"] for m in acceptable):
                out.append("the move he played is listed as acceptable")
            out += _check_line(board, [played], "played")
            after = board.copy()
            after.push(chess.Move.from_uci(played["uci"]))
            out += _check_line(after, p.get("refutation") or [], "refutation")
    played = p.get("played")
    if played and not 0 <= played.get("loss", -1) <= 1:
        out.append(f"played loss {played.get('loss')} out of range")
    return out


def _check_line(board: chess.Board, moves: list[dict], what: str) -> list[str]:
    b = board.copy()
    for i, m in enumerate(moves):
        try:
            move = chess.Move.from_uci(m["uci"])
        except (ValueError, KeyError, TypeError):
            return [f"{what}[{i}] is not a UCI move: {m!r}"]
        if move not in b.legal_moves:
            return [f"{what}[{i}] {m['uci']} is illegal"]
        if b.san(move) != m.get("san"):
            return [f"{what}[{i}] san {m.get('san')} should be {b.san(move)}"]
        b.push(move)
    return []


def is_valid(p: dict) -> bool:
    return not problems(p)

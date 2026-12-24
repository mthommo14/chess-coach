"""Small games with hand-written evaluations, for the tests that need whole analysed games and no engine."""

from datetime import UTC, datetime

from chess_coach import analyse, schemas

PGN = """[Event "Live Chess"]
[White "example_player"]
[Black "opponent"]
[Result "{result}"]

{moves} {result}
"""
MOVES = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3#"
# A first game against Stockfish. White gives a rook with 6.Ra3; by win chance 4.h4 cost more.
A_ROOK_LOST = "e4 d5 d3 dxe4 a4 e5 h4 Nf6 Nh3 Nc6 Ra3 Bxa3 b3 Bb4+"
# White's evaluation in centipawns at the start and after every ply. 4.Nxe5 is the losing mistake.
EVALS = [30, 30, 30, 30, 30, 30, 90, -160, -160, -500, -500, -900, -900, -10000, -10000]


def game(game_id: str = "900001", outcome: str = "L", color: str = "w", **changes) -> dict:
    result = {"W": "1-0", "L": "0-1", "D": "1/2-1/2"}[outcome if color == "w" else {"W": "L", "L": "W"}[outcome]]
    base = {c: None for c in schemas.GAMES} | {
        "game_id": game_id, "url": f"https://www.chess.com/game/live/{game_id}",
        "end_time": datetime(2026, 12, 20, 3, 0, tzinfo=UTC), "time_class": "rapid", "time_control": "600",
        "base_s": 600, "inc_s": 0, "rated": True, "rules": "chess", "my_color": color, "my_rating": 1100,
        "opp_username": "opponent", "opp_rating": 1120, "outcome": outcome,
        "my_result": "checkmated" if outcome == "L" else "win", "opp_result": "win" if outcome == "L" else "checkmated",
        "eco": "C50", "opening": "Italian Game", "pgn": PGN.format(result=result, moves=MOVES),
    }  # fmt: skip
    return base | changes


def rows(g: dict, evals: list[int] | None = None, depth: int = 18) -> list[dict]:
    nodes, positions = analyse.read_positions(g)
    found = [(cp, None, []) for cp in (evals or EVALS)]
    return analyse.move_rows(g, nodes, positions, found, [depth] * len(positions))


def curve(*wins: float, loss: dict[int, float] | None = None) -> list[dict]:
    """Bare rows for the story rules: the player is White and `wins` is their win chance after every ply."""
    out, before = [], 50.0
    for i, after in enumerate(wins):
        mine = i % 2 == 0
        out.append({
            "ply": i + 1, "move_no": i // 2 + 1, "color": "w" if mine else "b", "mine": mine, "san": "Nf3",
            "mover_win_before": before if mine else 100 - before, "mover_win_after": after if mine else 100 - after,
            "loss": max(0.0, (before - after) if mine else (after - before)) / 100,
        })  # fmt: skip
        before = after
    return out

"""Turning stored puzzles into the API's Puzzle shape (docs/api.md), for both sources."""

from datetime import UTC, datetime

import chess

from chess_coach import brilliant, exchange
from chess_coach.events import phase as phase_of
from chess_coach.words import ideas, numbered

PHASES = ("opening", "middlegame", "endgame")


def _iso(ts: datetime | None) -> str | None:
    return ts.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ") if ts else None


def _move(m: dict | None) -> dict | None:
    return {"uci": m["uci"], "san": m["san"]} if m else None


def mine_to_api(row: dict, cluster_titles: dict[int, str]) -> dict:
    """A row of the `puzzles` table as an API Puzzle."""
    played = None
    if row["flavour"] != "refute_mine" and row["played_uci"]:
        played = {"uci": row["played_uci"], "san": row["played_san"], "loss": round(row["played_loss"], 4)}
    cid = row["cluster_id"]
    solution = row["solution"] or []
    lead = (row["fen_before_lead_in"], row["lead_in"]["uci"]) if row["lead_in"] else None
    return {
        "id": row["id"],
        "source": "mine",
        "kind": row["kind"],
        "flavour": row["flavour"],
        "fen": row["fen"],
        "orientation": row["orientation"],
        "lead_in": _move(row["lead_in"]),
        "fen_before_lead_in": row["fen_before_lead_in"],
        "solution": [_move(m) for m in solution],
        "acceptable": [{"uci": m["uci"], "san": m["san"], "win": m["win"]} for m in row["acceptable"] or []],
        "played": played,
        "refutation": [_move(m) for m in row["refutation"] or []],
        "themes": list(row["themes"] or []),
        "rating": None,
        "opening": row["opening"],
        "phase": row["phase"],
        "cluster": {"id": cid, "title": cluster_titles.get(cid, f"Cluster {cid}")} if cid else None,
        "game": {
            "id": row["game_id"],
            "url": row["game_url"],
            "ended_at": _iso(row["ended_at"]),
            "opponent": row["opponent"],
            "opponent_rating": row["opponent_rating"],
            "my_color": row["my_color"],
            "move_no": row["move_no"],
        },
        "brilliant": brilliant.describe(row["fen"], solution[0]["uci"], lead) if solution else None,
        "explanation": row["explanation"],
    }


def readable_opening(tag: str | None) -> str | None:
    """Lichess opening tag 'Sicilian_Defense_Dragon_Variation' -> 'Sicilian Defense Dragon Variation'."""
    return tag.replace("_", " ") if tag else None


def _winnings(before: str, lead_uci: str, fen: str, solution: list[str]) -> str:
    """'wins a rook for a bishop', or 'wins' when the line stops too early for the count to mean anything.

    Only what happens in the puzzle is counted, which is what the player sees. When the opponent's lead-in took as much
    as the solution wins, it is only taken back, and nothing is named."""
    start = chess.Board(fen)
    solver = start.turn
    end = start.copy(stack=False)
    for uci in solution:
        end.push_uci(uci)
    found = exchange.swing(start, solution, solver)
    with_lead = exchange.swing(chess.Board(before), [lead_uci, *solution], solver)
    if not found.ply or found.last < 1 or found.last != found.end or not with_lead.ply or with_lead.last < 1:
        return "wins"
    return f"wins {exchange.haul(start, end, solver, exchange.new_pieces(start, solution, solver))}"


def only_moves(fen: str, solution: list[str], themes: list[str]) -> str:
    """'39...Kg6 and 40...Kf6 are the only moves that win.' Lichess takes a position for a puzzle only when every move
    of the solver is the only good one, and that is what makes one hard. Captures, checks and moves without another are
    left out, because those are found first. A mate is left out as well: its last move can have another beside it."""
    if any(t.startswith("mate") for t in themes):
        return ""
    b, found = chess.Board(fen), []
    for i, uci in enumerate(solution):
        move = chess.Move.from_uci(uci)
        plain = not (b.is_capture(move) or b.gives_check(move) or move.promotion) and b.legal_moves.count() > 1
        if i % 2 == 0 and plain:
            found.append(numbered(b.fen(), [uci]))
        b.push(move)
    if not found or found == [numbered(fen, solution[:1])]:  # the first move is said to win already
        return ""
    *others, last = found
    names = f"{', '.join(others)} and {last} are the only moves" if others else f"{last} is the only move"
    return f"{names} that {'hold' if 'equality' in themes else 'win'}{'' if others else 's'}."


def library_explanation(before: str, lead_uci: str, fen: str, solution: list[str], themes: list[str]) -> str:
    """'After 17...Bxf1, 18.Ne6 wins. The idea is a fork.' The app shows the rating and the full solution next to
    it, so neither is repeated here."""
    first = numbered(fen, solution[:1])
    mate_in = next((int(t.removeprefix("mateIn")) for t in themes if t.startswith("mateIn") and t[6:].isdigit()), None)
    if mate_in is not None:
        verb = "mates" if mate_in == 1 else f"mates in {mate_in}"
    elif "mate" in themes:
        verb = "mates"
    elif "equality" in themes:
        verb = "saves the game"
    else:
        verb = _winnings(before, lead_uci, fen, solution)
    text = f"After {numbered(before, [lead_uci])}, {first} {verb}."
    # Most library puzzles carry these two tags, and neither says what to look for.
    idea = ideas([t for t in themes if t not in ("defensiveMove", "quietMove")])
    return text + (f" The idea is {idea}." if idea else "")


def _plainly(before: str, lead_uci: str, fen: str, solution: list[str]) -> str:
    """The same for somebody who is new and cannot read a row of moves yet: why it is mate, or what is won."""
    from chess_coach.coach import facts, mated

    start = chess.Board(fen)
    end = start.copy(stack=False)
    for uci in solution:
        end.push_uci(uci)
    if end.is_checkmate():
        return mated.how(end, facts.Voice(start.turn))
    return f"{numbered(fen, solution[:1])} {_winnings(before, lead_uci, fen, solution)}."


def library_to_api(row: dict, *, strong: bool = False, new: bool = False) -> dict:
    """A row of the Lichess library as an API Puzzle. A `strong` player is also told which moves are the only ones, and
    who is `new` to chess why it is mate or what is won, without the names of ideas.

    Lichess convention: FEN is the position before the opponent's move, the first move in Moves is that opponent
    move, and the solution starts at the second move. Served: the first move is the lead-in and `fen` is the position
    after it.
    """
    board = chess.Board(row["fen"])
    before = board.fen()
    moves = list(row["moves"])
    first = chess.Move.from_uci(moves[0])
    lead = {"uci": moves[0], "san": board.san(first)}
    board.push(first)
    fen = board.fen()
    solution = []
    b = board.copy()
    for u in moves[1:]:
        m = chess.Move.from_uci(u)
        solution.append({"uci": u, "san": b.san(m)})
        b.push(m)
    themes = list(row["themes"] or [])
    phase = next((t for t in themes if t in PHASES), None)
    if phase is None:
        non_pawn = sum(exchange.VALUES[p.piece_type] for p in board.piece_map().values() if p.piece_type != chess.PAWN)
        # The game it is from began at the start, and its moves are numbered from there.
        phase = phase_of(board.fullmove_number, non_pawn, set_up=False)
    tags = list(row["opening_tags"] or [])
    explanation = (_plainly(before, moves[0], fen, moves[1:]) if new and "equality" not in themes
                   else library_explanation(before, moves[0], fen, moves[1:], themes))  # fmt: skip
    if strong and (only := only_moves(fen, moves[1:], themes)):
        explanation = f"{explanation} {only}"
    return {
        "id": f"lichess:{row['puzzle_id']}",
        "source": "lichess",
        "kind": "tactic",
        "flavour": "library",
        "fen": fen,
        "orientation": "white" if board.turn == chess.WHITE else "black",
        "lead_in": lead,
        "fen_before_lead_in": before,
        "solution": solution,
        "acceptable": [],
        "played": None,
        "refutation": [],
        "themes": themes,
        "rating": row["rating"],
        "opening": readable_opening(tags[0]) if tags else None,
        "phase": phase,
        "cluster": None,
        "game": None,
        "brilliant": brilliant.describe(fen, moves[1], (before, moves[0])),
        "explanation": explanation,
    }

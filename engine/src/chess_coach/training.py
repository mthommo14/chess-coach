"""Training sets built by rule, and puzzles played in text.

`build` answers "give me 10 puzzles on that" in one step: the player's own positions with that mistake first, then
library puzzles on the themes that train it, near the player's level, easier first, exactly the number asked for.
"""

import re
from collections import Counter

import chess

from chess_coach import queries, state, validate
from chess_coach.classify import DRILLS, PATTERNS
from chess_coach.words import numbered

MAX_SET = 50
RATING_BELOW, RATING_ABOVE = 50, 350  # Lichess puzzle ratings run higher than Chess.com rapid ratings
DEFAULT_RATING = 1100
MIN_POPULARITY = 80
# Themes that say where a position comes from or what it asks for. The rest name a trick, and a safe-move puzzle carries
# the trick to avoid: "mate in 2" must not turn into a position where the player is about to be mated.
SITUATIONS = {"opening", "middlegame", "endgame", "defensiveMove", "quietMove", "equality", "advantage", "crushing"}


class TrainingError(ValueError):
    """A request that cannot be met, in words the player or the coach can read."""


def rating_band(harder: int = 0) -> tuple[int, int]:
    """The library ratings to train at: a little under the rapid rating to well over it; `harder` moves it in 200s."""
    base = (queries.rapid_rating() or DEFAULT_RATING) + 200 * harder
    return max(400, base - RATING_BELOW), max(700, base + RATING_ABOVE)


def pick(count: int, pattern: str | None = None, themes: list[str] | None = None, opening: str | None = None,
         source: str = "mix", harder: int = 0, seen_move: tuple[str, int] | None = None) -> list[dict]:  # fmt: skip
    """`count` puzzles. A mix takes up to half from the player's games and the rest from the library, more of one when
    the other is short. `seen_move` is the (game, ply) the player has just looked at: its puzzles are left out unless
    nothing else fits."""
    if pattern and pattern not in PATTERNS:
        raise TrainingError(f"There is no mistake pattern {pattern}. Use one of: {', '.join(PATTERNS)}.")
    if not 1 <= count <= MAX_SET:
        raise TrainingError(f"A set has 1 to {MAX_SET} puzzles.")
    own: list[dict] = []
    want = count if source == "mine" else count // 2
    if source != "library":
        seen: set[str] = set()
        for found in queries.search_my_puzzles(themes=themes, opening=opening, pattern=pattern, limit=100):
            p = found["puzzle"]
            if p["kind"] == "safe_move" and any(not _situation(t) for t in themes or ()):
                continue
            if p["game"]["id"] + str(p["game"]["move_no"]) not in seen and validate.is_valid(p):
                seen.add(p["game"]["id"] + str(p["game"]["move_no"]))  # one puzzle per mistake
                own.append(p)
    just_seen = [p for p in own if seen_move and p["id"].startswith(f"mine:{seen_move[0]}:{seen_move[1]}:")]
    own = _spread([p for p in own if p not in just_seen])
    library: list[dict] = []
    if source != "mine":
        low, high = rating_band(harder)
        # A pattern trains with any of its themes, in turn; themes the player named must all be present.
        wanted = [themes] if themes else [[t] for t in PATTERNS[pattern][2]] if pattern else [None]
        wanted = wanted or [None]
        need = count - min(want, len(own))
        for i, group in enumerate(wanted):
            share = -(-(need - len(library)) // (len(wanted) - i))
            found, _ = queries.search_library(
                themes=group,
                opening=opening,
                rating_min=low,
                rating_max=high,
                min_popularity=MIN_POPULARITY,
                limit=min(100, share + len(library)),
            )
            have = {p["id"] for p in library}
            library += [p for p in found if p["id"] not in have and validate.is_valid(p)][:share]
        library.sort(key=lambda p: (p["rating"], p["id"]))
    if not own and not library:
        own = just_seen
    own = own[: max(want, count - len(library))]  # what the library cannot give comes from the player's games
    if not own and not library:
        if source == "mine":
            raise TrainingError("None of your own games has a puzzle like that yet. Choose Both or Library.")
        if not queries.library_ready():
            raise TrainingError("The Lichess puzzle library is not installed, and none of your own puzzles match.")
        raise TrainingError("No puzzles match that. Try a wider theme.")
    out: list[dict] = []
    for i in range(max(len(own), len(library))):
        out += own[i : i + 1] + library[i : i + 1]
    return out


def _situation(theme: str) -> bool:
    return theme in SITUATIONS or theme.endswith("Endgame")


def _spread(puzzles: list[dict]) -> list[dict]:
    """The same puzzles with one from each game first, then a second from each, and so on."""
    turn: Counter[str] = Counter()
    placed = []
    for p in puzzles:
        placed.append((turn[p["game"]["id"]], p))
        turn[p["game"]["id"]] += 1
    return [p for _, p in sorted(placed, key=lambda x: x[0])]


def _unused(title: str) -> str:
    """`title`, numbered when there is already a set of that name, so that two can be told apart."""
    taken = {s["title"] for s in state.list_sets()}
    n, name = 1, title[:80]
    while name in taken:
        n += 1
        name = f"{title[:74]} ({n})"
    return name


def theme_name(theme: str) -> str:
    """A Lichess theme as words: 'rookEndgame' is 'Rook endgame', 'mateIn2' is 'Mate in 2'."""
    text = re.sub(r"(?<=[a-z])(?=[A-Z0-9])", " ", theme).lower()
    return text[:1].upper() + text[1:]


def build(
    count: int = 10,
    pattern: str | None = None,
    themes: list[str] | None = None,
    opening: str | None = None,
    source: str = "mix",
    harder: int = 0,
    title: str | None = None,
    session_id: str | None = None,
    seen_move: tuple[str, int] | None = None,
) -> dict:
    """Pick and store a set. Returns its summary with how many puzzles came from where."""
    puzzles = pick(count, pattern, themes, opening, source, harder, seen_move)
    mine = sum(p["source"] == "mine" for p in puzzles)
    named = ", ".join(theme_name(theme) for theme in themes or ())
    subject = DRILLS[pattern] if pattern else opening or named or "Mixed puzzles"
    rated = [p["rating"] for p in puzzles if p["rating"]]
    parts = [f"{mine} from your own games"] if mine else []
    if rated:
        parts.append(f"{len(rated)} from Lichess, rated {min(rated)} to {max(rated)}")
    text = " and ".join(parts)
    summary = state.create_set(
        _unused(title or f"{subject[0].upper()}{subject[1:]}"), f"{text[0].upper()}{text[1:]}.", puzzles, session_id
    )
    return summary | {"from_your_games": mine, "asked_for": count}


def find_set(title: str | None) -> dict | None:
    """The player's set of that name, else the newest whose name has all its words; the newest set without a title."""
    sets = state.list_sets()
    if not title:
        return sets[0] if sets else None
    asked = title.casefold().strip(' "')
    words = asked.split()
    return next((s for s in sets if s["title"].casefold() == asked), None) or next(
        (s for s in sets if words and all(w in s["title"].casefold() for w in words)), None
    )


def from_game(puzzle_ids: list[str], whole: bool) -> dict:
    """The set of the puzzles made from one move, or from a whole game: the same one each time it is asked for."""
    puzzles = list(queries.get_puzzles(puzzle_ids).values())
    if not puzzles:
        raise TrainingError("There is no puzzle for that game or move.")
    first = puzzles[0]["game"]
    subject = "Your game" if whole else f"Move {first['move_no']}"
    title = f"{subject} against {first['opponent']}"[:80]
    for old in state.list_sets():
        if old["title"] == title and {p["id"] for p in state.get_set_items(old["id"])} == set(puzzle_ids):
            return old
    reason = "Your own mistakes from this game." if whole else "From the move you were looking at in your own game."
    return state.create_set(title, reason, puzzles)


# ---------- playing a set in text ----------


def text_board(fen: str, orientation: str) -> str:
    """The position as eight ranks of letters with coordinates: capitals are White, dots are empty squares."""
    board = chess.Board(fen)
    ranks, files = (range(7, -1, -1), range(8)) if orientation == "white" else (range(8), range(7, -1, -1))
    lines = []
    for r in ranks:
        cells = [(p.symbol() if (p := board.piece_at(chess.square(f, r))) else ".") for f in files]
        lines.append(f"{r + 1}  {' '.join(cells)}")
    lines.append(f"   {' '.join(chess.FILE_NAMES[f] for f in files)}")
    return "\n".join(lines)


def _find(set_id: str, puzzle_id: str | None = None) -> tuple[dict, list[dict]]:
    found = queries.puzzle_set(set_id)
    if found is None:
        raise TrainingError(f"There is no puzzle set {set_id}.")
    if puzzle_id and puzzle_id not in {p["id"] for p in found["puzzles"]}:
        raise TrainingError(f"Puzzle {puzzle_id} is not in that set.")
    return found, found["puzzles"]


def _question(p: dict, number: int, count: int) -> dict:
    """A puzzle without its answer, so it cannot be given away by accident."""
    side = "White" if p["orientation"] == "white" else "Black"
    ask = "Find the best move." if p["kind"] == "tactic" else "Find a move that keeps the position."
    return {
        "puzzle_id": p["id"], "number": number, "of": count, "ask": f"{side} to move. {ask}", "fen": p["fen"],
        "board": text_board(p["fen"], p["orientation"]),
        "their_last_move": numbered(p["fen_before_lead_in"], [p["lead_in"]["uci"]]) if p["lead_in"] else None,
        "from": f"your game against {p['game']['opponent']}, move {p['game']['move_no']}" if p["game"]
                else f"Lichess, rated {p['rating']}",
    }  # fmt: skip


def next_puzzle(set_id: str) -> dict:
    """The first puzzle of the set not attempted yet, or the finished set's score."""
    found, puzzles = _find(set_id)
    done = {a["puzzle_id"] for a in state.attempts() if a["set_id"] == set_id}
    for n, p in enumerate(puzzles, 1):
        if p["id"] not in done:
            return {"title": found["title"], "puzzle": _question(p, n, len(puzzles))}
    return {"title": found["title"], "puzzle": None, "finished": True, "count": found["count"],
            "solved_first_try": found["solved_first_try"]}  # fmt: skip


def _finish(set_id: str, p: dict, result: str) -> dict:
    mistakes = state.puzzle_mistakes(set_id, p["id"])
    first_try = result == "solved" and mistakes == 0
    write_id = f"text:{set_id}:{p['id']}"  # a puzzle is finished once in text, even when two answers arrive together
    state.record_attempt(p["id"], result, first_try, mistakes, 0, 0, set_id, write_id)
    solution = numbered(p["fen"], [m["uci"] for m in p["solution"]]) if p["solution"] else None
    accepted = [m["san"] for m in p["acceptable"]] or None
    return {"finished": True, "result": result, "first_try": first_try, "solution": solution,
            "accepted_moves": accepted, "explanation": p["explanation"]}  # fmt: skip


def answer(set_id: str, puzzle_id: str, moves: list[str]) -> dict:
    """Grade the player's moves so far in one puzzle (only theirs, from the first), the way the app does.

    A right but unfinished answer returns the opponent's reply and the new position. A wrong move is counted and can
    be tried again. A finished puzzle is recorded as an attempt.
    """
    from chess_coach.coach.board import parse_move

    _, puzzles = _find(set_id, puzzle_id)
    p = next(x for x in puzzles if x["id"] == puzzle_id)
    if any(a["set_id"] == set_id and a["puzzle_id"] == puzzle_id for a in state.attempts()):
        raise TrainingError("That puzzle is already finished. Take the next one.")
    if not moves:
        raise TrainingError("Give the player's move.")
    board = chess.Board(p["fen"])
    replies = []
    for i, text in enumerate(moves):
        try:
            move = parse_move(board, text)
        except ValueError as err:
            raise TrainingError(f"{text} is not a legal move here.") from err
        san = board.san(move)
        after = board.copy(stack=False)
        after.push(move)
        if p["kind"] == "safe_move":
            right = move.uci() in {m["uci"] for m in p["acceptable"]}
        else:
            right = move.uci() == p["solution"][2 * i]["uci"] or after.is_checkmate()
        if not right:
            state.add_puzzle_mistake(set_id, puzzle_id)
            return {"correct": False, "move": san, "finished": False, "fen": board.fen(),
                    "note": "Not the move. The player can try again, or ask to see the solution."}  # fmt: skip
        board = after
        if p["kind"] == "safe_move" or after.is_checkmate() or 2 * i + 1 >= len(p["solution"]):
            return {"correct": True, "move": san} | _finish(set_id, p, "solved")
        reply = chess.Move.from_uci(p["solution"][2 * i + 1]["uci"])
        replies.append(board.san(reply))
        board.push(reply)
    return {"correct": True, "finished": False, "opponent_replies": replies[-1], "fen": board.fen(),
            "board": text_board(board.fen(), p["orientation"]),
            "note": "Right so far. The player moves again."}  # fmt: skip


def give_up(set_id: str, puzzle_id: str) -> dict:
    """Show the solution and record the puzzle as failed."""
    _, puzzles = _find(set_id, puzzle_id)
    if any(a["set_id"] == set_id and a["puzzle_id"] == puzzle_id for a in state.attempts()):
        raise TrainingError("That puzzle is already finished. Take the next one.")
    return _finish(set_id, next(x for x in puzzles if x["id"] == puzzle_id), "failed")

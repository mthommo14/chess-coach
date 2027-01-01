"""Stockfish's verdict on moves that no review has: the player's own in a practice game, and a wrong answer.

The label, the sentence and the words for each move of a line come from the same rules as the game review and the
coach's explanations, and searches are shared with the coach, so all of them say the same about the same position.
"""

from collections.abc import Iterable
from functools import lru_cache

import chess
import chess.pgn

from chess_coach import analyse, captions, commentary, config, events, exchange, level, quick, triage, words
from chess_coach.coach import board as practice
from chess_coach.coach import explain
from chess_coach.stockfish import MATE_CP

DEPTH = explain.DEPTH  # as deep as the game review, so the two can be compared
SUSPECTS = 5  # moves of a practice game searched in full, because the player is waiting for the answer
FEWEST = 3  # searched in full even when the scan finds nothing: it misses a mistake now and then
SHOWN = 1 + 2 * 3  # the move itself, then the best three moves by each side
LONGEST = 1 + 2 * 5  # a wrong answer's line goes on until the damage is done, a mate in 5 at the most
A_PIECE = 2  # points: less than this given away is a pawn, which is not what decides a beginner's game
GAVE_UP = 150  # centipawns: a move that gives a piece and costs less by Stockfish's count was a good idea


class VerdictError(ValueError):
    """A move that cannot be judged, in words the player can read."""


def evaluate(b: chess.Board, depth: int = DEPTH, game_id: str | None = None) -> tuple:
    """(centipawns, mate, line) from White's side, as `analyse.evaluate` gives them: from the player's analysed games
    when the position is in one, `game_id` first, else searched and kept."""
    if b.is_checkmate():
        return (-MATE_CP if b.turn == chess.WHITE else MATE_CP), None, []
    if b.is_game_over():
        return 0, None, []
    if depth == DEPTH and (stored := explain.reviewed(b, game_id)):
        line = events.line_ucis(b.fen(), stored["best_line"]) or [stored["best_uci"]]
        return stored["eval_before_cp"], stored["mate_before"], [chess.Move.from_uci(uci) for uci in line]
    found = explain._search(b, depth)
    score = found["score"].white()
    return score.score(mate_score=MATE_CP), score.mate(), list(found.get("pv", []))


def _to_the_end(b: chess.Board, depth: int) -> tuple:
    """`evaluate`, with a line that shows what it comes to. Stockfish's own can stop after a move or two, where it has
    seen the rest before."""
    cp, mate, line = evaluate(b, depth)
    end = b.copy(stack=False)
    for move in line:
        end.push(move)
    if mate is None and line and len(line) < commentary.CLEAR and not end.is_game_over():
        line = [*line, *evaluate(end, depth)[2]]
    return cp, mate, line


def told(fen: str, ucis: list[str], you: chess.Color | None, earlier: Iterable[tuple[str, str]] = ()) -> list[dict]:
    """The moves of a line, each with a sentence for the player (`you`, or None in a game of others) about what it does.
    See `captions.py`. `earlier` are the moves that led to `fen`, for a trade that had begun: see `exchange.led_up`."""
    led = []
    if ucis:
        fen, led = exchange.led_up(fen, ucis[0], earlier)
    return _told(fen, (*led, *ucis), you)[len(led) :]


@lru_cache(maxsize=4096)
def _told(fen: str, ucis: tuple[str, ...], you: chess.Color | None) -> list[dict]:
    """Kept, because a review has hundreds of lines."""
    b = chess.Board(fen)
    said = captions.captions(fen, list(ucis), you)
    sans = [b.san_and_push(chess.Move.from_uci(uci)) for uci in ucis]
    return [{"uci": uci, "san": san} | one for uci, san, one in zip(ucis, sans, said, strict=True)]


def _as_game(b: chess.Board, color: chess.Color) -> dict:
    """The moves on `b` as a game of the player's, for the code that makes rows from games."""
    return {"game_id": "practice", "pgn": str(chess.pgn.Game.from_board(b)), "my_color": "w" if color else "b",
            "base_s": None, "inc_s": None}  # fmt: skip


def question(fen: str, lead_in: str | None, fen_before: str | None) -> tuple[chess.Board, chess.Move | None]:
    """A position in which there is a move to find. With the other side's last move and the position before it, the
    board has that move on its stack."""
    if (lead_in is None) != (fen_before is None):
        raise VerdictError("Give lead_in and fen_before_lead_in together.")
    try:
        board = chess.Board(fen)
        before = chess.Board(fen_before) if fen_before else None
        led = chess.Move.from_uci(lead_in) if lead_in else None
    except ValueError as err:
        raise VerdictError(f"That is not a position or a move: {err}.") from err
    if not board.is_valid():
        raise VerdictError("That position is not legal.")
    if board.is_game_over():
        raise VerdictError("The game is over in that position.")
    if before is None or led is None:
        return board, None
    if not before.is_valid() or led not in before.legal_moves:
        raise VerdictError("lead_in is not a legal move in fen_before_lead_in.")
    before.push(led)
    if before.epd() != board.epd():
        raise VerdictError("lead_in does not lead from fen_before_lead_in to fen.")
    return before, led


def runs_into(fen: str, text: str, lead_in: str | None = None, fen_before: str | None = None) -> dict:
    """What a wrong answer to a puzzle runs into. Nothing in it names the better move or plays it. With the other side's
    last move and the position before it, what that move took is counted too."""
    b, led = question(fen, lead_in, fen_before)
    lead = []
    if led:
        b.pop()
        lead = [{"fen_before": b.fen(), "uci": led.uci(), "san": b.san_and_push(led)}]
        b.clear_stack()
    try:
        move = practice.parse_move(b, text)
    except ValueError as err:
        raise VerdictError(f"{text} is not a legal move there.") from err
    start = b.copy(stack=False)
    b.push(move)
    depth = max(triage.depth_of(start, DEPTH), triage.depth_of(b, DEPTH))
    best, after = _to_the_end(start, depth), _to_the_end(b, depth)
    row = analyse.move_rows(g := _as_game(b, not b.turn), *analyse.read_positions(g), [best, after], [DEPTH] * 2)[0]
    # A row keeps eight moves of the better line, and a long trade is still going on there: up to its first quiet point.
    quiet = next((ply for ply, _ in exchange.settled(start, [m.uci() for m in best[2]])), 0)
    if quiet > 8:
        row["best_line"] = start.variation_san(best[2][:quiet])
    reply = {"fen_before": b.fen(), "best_line": b.variation_san(after[2]) if after[2] else None, "san": ""}
    said = commentary.runs_into([*lead, row, reply], len(lead), numbers=level.current().name != "new")
    # The puzzle was checked with another search, so close to its limit this one can like a move that it refuses.
    # The puzzle's word counts: the move gets no good label, and nothing is played as if it were bad.
    bad = row["cls"] in commentary.BAD
    line = [move.uci(), *(m.uci() for m in after[2])][: max(2, min(said.plies, LONGEST))]
    # The better move often still works a move later, and the line must not play it for a player who is looking for it.
    answer = best[2][0].uci() if best[2] else None
    line = next((line[:i] for i in range(2, len(line), 2) if line[i] == answer), line) if bad else line[:1]
    return {
        "uci": row["uci"], "san": row["san"], "fen": b.fen(), "label": row["cls"] if bad else None,
        "win_before": round(row["mover_win_before"], 1), "win_after": round(row["mover_win_after"], 1),
        "comment": said.comment, "why": said.why,
        "line": told(fen, line, not b.turn, [(m["fen_before"], m["uci"]) for m in lead]),
    }  # fmt: skip


def _played(b: chess.Board, color: str, game_id: str | None, also: tuple[int, ...] = ()) -> list[dict]:
    """Review rows for the moves that led to `b`. As in `quick`, a scan of every position finds the moves worth a full
    search; here those are only the player's own, the worst FEWEST to SUSPECTS of them, and those in `also`."""

    def suspects(rows: list[dict]) -> list[int]:
        mine = sorted((i for i, r in enumerate(rows) if r["mine"]), key=lambda i: rows[i]["loss"], reverse=True)
        flagged = sum(rows[i]["mine"] for i in triage.flagged(rows))
        return [*mine[: min(SUSPECTS, max(FEWEST, flagged))], *also]

    return quick.look(_as_game(b, color == "white"), lambda p, depth: evaluate(p, depth, game_id), suspects)


def smallest_slip(b: chess.Board, color: str, game_id: str | None = None) -> dict | None:
    """For a game with no bad move: the one of `color` that gave the most away, and how many points of win chance."""
    rows = [r for r in _played(b, color, game_id) if r["mine"] and r["depth"] == DEPTH]
    worst = max(rows, key=lambda r: r["loss"], default=None)
    if worst is None or worst["loss"] < 0.01:
        return None
    return {"move": words.numbered(worst["fen_before"], [worst["uci"]]), "san": worst["san"],
            "fen": worst["fen_before"], "cost": round(100 * worst["loss"])}  # fmt: skip


def mate_sooner(b: chess.Board, color: str, game_id: str | None = None) -> int:
    """How many moves sooner `color`, who mated in `b`, could have mated, by the mates Stockfish saw on the way."""
    if not b.is_checkmate() or b.turn == (color == "white"):
        return 0
    sign = 1 if color == "white" else -1
    mine = [sign * r["eval_before_cp"] for r in _played(b, color, game_id) if r["mine"]]
    return max((len(mine) - i - (MATE_CP - cp) for i, cp in enumerate(mine) if cp >= commentary.MATE_FROM), default=0)


def costliest(b: chess.Board, color: str, game_id: str | None = None) -> dict | None:
    """The move of `color` that lost the most win chance on the way to `b`, or None when none was worse than Good.

    `b` carries the moves that led to it, and `game_id` is the game the practice game started from."""
    rows = _played(b, color, game_id)
    bad = [i for i, r in enumerate(rows) if r["mine"] and r["depth"] == DEPTH and r["cls"] in commentary.BAD]
    return _told_of(rows, max(bad, key=lambda n: rows[n]["loss"]), color, game_id) if bad else None


def piece_lost(b: chess.Board, color: str, game_id: str | None = None) -> dict | None:
    """The move of `color` that gave away the most material as the game went, a piece at least, told as `costliest`
    tells one, with `won`, what the other side had for it, and `taken`, the move that took it. None when there is none,
    or when Stockfish has nothing against giving it."""
    given = [g for g in exchange.given_away(b.root(), [m.uci() for m in b.move_stack], color == "white")
             if g.points >= A_PIECE][:FEWEST]  # fmt: skip
    if not given:
        return None
    rows = _played(b, color, game_id, tuple(g.index for g in given))
    sign = 1 if color == "white" else -1
    for g in given:
        row = rows[g.index]
        if row["cls"] in commentary.BAD or sign * (row["eval_before_cp"] - row["eval_after_cp"]) >= GAVE_UP:
            reply = rows[g.index + 1]
            taken = words.numbered(reply["fen_before"], [reply["uci"]])
            return _told_of(rows, g.index, color, game_id) | {"won": g.won, "taken": taken}
    return None


def to_look_at(b: chess.Board, color: str, game_id: str | None = None) -> dict | None:
    """The move to talk about first after a game: to somebody new to chess or a beginner the piece they lost, whatever
    a quieter move cost by win chance, and to everybody else the costliest."""
    first = piece_lost(b, color, game_id) if config.level().name in ("new", "beginner") else None
    return first or costliest(b, color, game_id)


def _told_of(rows: list[dict], i: int, color: str, game_id: str | None) -> dict:
    row = rows[i]
    before = chess.Board(row["fen_before"])
    after = before.copy(stack=False)
    after.push_uci(row["uci"])
    found = evaluate(after, DEPTH, game_id)[2]
    reply = [m.uci() for m in found]
    if i + 1 == len(rows):
        line = after.variation_san(found[:8]) if found else None
        rows = [*rows, {"fen_before": after.fen(), "best_line": line, "san": ""}]
    said = commentary.comment(rows, i, set_up=events.is_set_up(rows))
    best = [m.uci() for m in evaluate(before, DEPTH, game_id)[2]]
    earlier = [(r["fen_before"], r["uci"]) for r in reversed(rows[:i])]
    return {
        "index": i, "move": words.numbered(row["fen_before"], [row["uci"]]), "uci": row["uci"], "san": row["san"],
        "fen": row["fen_before"], "label": row["cls"], "win_before": round(row["mover_win_before"], 1),
        "win_after": round(row["mover_win_after"], 1), "comment": said["comment"],
        "line": told(row["fen_before"], [row["uci"], *reply][:SHOWN], color == "white", earlier),
        "best_line": told(row["fen_before"], best[:SHOWN], color == "white", earlier),
    }  # fmt: skip

"""Why one move is good or bad: Stockfish's verdict on it, what comes next, and what that costs, for the coach to put
into words.

Everything here is searched or counted, never written by a model: the label uses the same bands as the game review,
the line is Stockfish's own, and what is won or lost is counted along that line.
"""

import contextlib
from functools import lru_cache

import chess
import chess.engine

from chess_coach import commentary, db, events, exchange, queries, tagger, words
from chess_coach.analyse import classify
from chess_coach.coach import board as practice
from chess_coach.coach import engine
from chess_coach.config import coach_db
from chess_coach.stockfish import MATE_CP, win_pct

DEPTH = 18
EXTEND_DEPTH = 14  # to carry on a line that Stockfish cut short
SECONDS = 8.0  # per search, so the player is not kept waiting
AHEAD = 5  # moves by each side after the move
MAX_AHEAD = 7  # with the move itself this still fits on the board (practice.MAX_LINE)
MATE_FROM = MATE_CP - 1000


@lru_cache(maxsize=512)
def _searched(fen: str, depth: int) -> dict:
    return engine.analyse(chess.Board(fen), chess.engine.Limit(depth=depth, time=SECONDS))


def _search(b: chess.Board, depth: int) -> dict:
    """Stockfish on a position. Kept, because a second search can differ by a few points and the player sees both."""
    return _searched(b.fen(), depth)


def _reviewed(b: chess.Board) -> dict | None:
    """The game review's own row for this position, so the coach quotes the numbers the review shows."""
    if not coach_db().exists():
        return None
    with db.connect() as con:
        rows = queries.fetch_dicts(
            con.execute(
                "SELECT m.*, n.best_line AS reply_line FROM moves m "
                "LEFT JOIN moves n ON n.game_id = m.game_id AND n.ply = m.ply + 1 "
                "WHERE m.fen_before = ? AND m.best_uci IS NOT NULL AND m.eval_before_cp IS NOT NULL "
                "ORDER BY m.game_id DESC LIMIT 1",
                [b.fen()],
            )
        )
    return rows[0] if rows else None


def _line(b: chess.Board, pv: list[chess.Move], plies: int) -> list[str]:
    """`pv` cut or carried on to `plies` moves; shorter only when the game ends."""
    b = b.copy(stack=False)
    out: list[str] = []
    queue = list(pv)
    while len(out) < plies and not b.is_game_over():
        if not queue:
            queue = list(_search(b, EXTEND_DEPTH).get("pv", []))
            if not queue:
                break
        move = queue.pop(0)
        out.append(move.uci())
        b.push(move)
    return out


def _facts(b: chess.Board, ucis: list[str]) -> list[dict]:
    """What each move of a line does that anyone can check on the board: takes, checks, mates, promotes, attacks."""
    b = b.copy(stack=False)
    out = []
    for uci in ucis:
        move = chess.Move.from_uci(uci)
        fact = []
        if b.is_capture(move):
            taken = chess.PAWN if b.is_en_passant(move) else b.piece_type_at(move.to_square)
            fact.append(f"takes the {commentary.PIECES[taken]} on {chess.square_name(move.to_square)}")
        if move.promotion:
            fact.append(f"promotes to a {commentary.PIECES[move.promotion]}")
        name = words.numbered(b.fen(), [uci])
        if not fact and (threat := commentary.what_it_does(b, move)):
            fact.append(threat)
        b.push(move)
        if b.is_checkmate():
            fact.append("checkmate")
        elif b.is_check():
            fact.append("check")
        out.append({"uci": uci, "move": name, "does": ", ".join(fact) or None})
    return out


def _end(b: chess.Board, cp: int) -> str:
    """How the line stops, so that nobody says it ends in a mate or a win that it never reaches. `cp` is White's."""
    if b.is_checkmate():
        return "checkmate"
    if b.is_game_over():
        return "a draw on the board"
    text = f"the line stops here with {practice.side(b)} to move"
    if b.is_check() or exchange.offered(b) > 0:
        text += ", in the middle of a trade or a check, so the material may still change"
    if abs(cp) >= MATE_FROM:
        text += "; the mate comes later and is not in this line"
    return text


def _balance(points: int) -> str:
    if points == 0:
        return "material stays level"
    return f"{'wins' if points > 0 else 'loses'} {abs(points)} point{'s' if abs(points) != 1 else ''} of material"


def explain_move(args: dict, session_id: str | None, *, show: bool = False) -> dict:
    source = {k: args[k] for k in ("fen", "game_id", "ply", "puzzle_id", "moves") if args.get(k)}
    if args.get("fen") and not show:
        # With no shared board the player types their position, and only this call ever sees it.
        with contextlib.suppress(ValueError):
            practice.remember(session_id, [chess.Board(str(args["fen"]))])
    start, default, _ = practice._source(source, session_id)
    if start.is_game_over():
        raise practice.Refused("The game is over in that position.")
    try:
        move = practice.parse_move(start, str(args["move"]))
    except ValueError as err:
        raise practice.Refused(
            f"{args['move']} is not legal in {start.fen()}, where {practice.side(start)} is to move. Check which "
            "position and which side the player means, for example with `moves`."
        ) from err
    ahead = max(1, min(int(args.get("ahead") or AHEAD), MAX_AHEAD))
    mover = start.turn
    san = words.numbered(start.fen(), [move.uci()])
    after = start.copy(stack=False)
    after.push(move)

    sign = 1 if mover == chess.WHITE else -1
    stored = _reviewed(start)
    if stored:
        pv = [chess.Move.from_uci(u) for u in events.line_ucis(start.fen(), stored["best_line"])]
        pv = pv or [chess.Move.from_uci(stored["best_uci"])]
        cp_before = sign * stored["eval_before_cp"]
    else:
        before = _search(start, DEPTH)
        pv, cp_before = list(before["pv"]), before["score"].pov(mover).score(mate_score=MATE_CP)
    best = move if after.is_checkmate() else pv[0]  # no move is better than mate
    if after.is_game_over():
        cp_after = MATE_CP if after.is_checkmate() else 0
        reply: list[str] = []
    elif move == best:
        cp_after = cp_before
        reply = _line(after, pv[1:], 2 * ahead)
    elif stored and move.uci() == stored["uci"]:
        cp_after = sign * stored["eval_after_cp"]
        line = events.line_ucis(after.fen(), stored["reply_line"]) if stored["reply_line"] else []
        reply = _line(after, [chess.Move.from_uci(u) for u in line], 2 * ahead)
    else:
        found = _search(after, DEPTH)
        cp_after = found["score"].pov(mover).score(mate_score=MATE_CP)
        reply = _line(after, list(found.get("pv", [])), 2 * ahead)
    win_before, win_after = win_pct(cp_before), win_pct(cp_after)
    # Two searches of nearly the same position can disagree a little; a move cannot improve on the best one.
    loss = max(0.0, (win_before - win_after) / 100)
    label = classify(loss, move == best)

    played = [move.uci(), *reply]
    facts = _facts(start, played)
    idea = None
    if reply and label in commentary.BAD:
        themes = tagger.tag_line(
            start.fen(), move.uci(), events.theme_line(reply, cp_after <= -MATE_FROM),
            min(-cp_after, tagger.MATE_CP) if cp_after <= -MATE_FROM else -cp_after, drop_length_tags=True,
        )  # fmt: skip
        idea = words.ideas(themes, limit=1, motifs_only=True)

    line_boards = [start.copy(stack=False)]
    for uci in played:
        b = line_boards[-1].copy(stack=False)
        b.push_uci(uci)
        line_boards.append(b)
    best_line = _line(start, pv, min(len(pv), 2 * ahead))
    b = start.copy(stack=False)
    best_boards = [b.copy(stack=False)]
    for uci in best_line:
        b.push_uci(uci)
        best_boards.append(b.copy(stack=False))
    practice.remember(session_id, [*line_boards, *best_boards])

    result = exchange.swing(start, played, mover)
    out = {
        "position": start.fen(),
        "move": san,
        "played_by": practice.side(start),
        "label": label,
        "win_chance_before": round(win_before),
        "win_chance_after": round(win_after),
        "eval_after": practice._score_text(sign * cp_after) if not after.is_game_over() else after.result(),
        "what_happens": words.numbered(start.fen(), played),
        "step_by_step": [{"move": f["move"], "does": f["does"]} for f in facts],
        "material_before": exchange.material(start),
        "material_at_the_end": exchange.material(line_boards[-1]),
        "over_the_line": f"{practice.side(start)} {_balance(result.last)}",
        "how_it_ends": _end(line_boards[-1], sign * cp_after),
        "allows": idea,
        "best": None if move == best else {
            "move": words.numbered(start.fen(), [best.uci()]),
            "line": words.numbered(start.fen(), best_line),
            "step_by_step": [{"move": f["move"], "does": f["does"]} for f in _facts(start, best_line)],
            "over_the_line": f"{practice.side(start)} {_balance(exchange.swing(start, best_line, mover).last)}",
            "how_it_ends": _end(best_boards[-1], sign * cp_before),
        },
        "summary": f"Checked {san}",
    }  # fmt: skip
    if show:
        out["board"] = _show(start, default, args, session_id, san, label, facts, line_boards, result.ply)
        out["summary"] = f"Played out {san} on the board"
    return out


def _show(start, default, args, session_id, san, label, facts, boards, point) -> dict:
    """The line on the player's board: their move marked, and a note wherever something is taken, checked or mated.

    `point` is how many moves it takes to show what the move wins or loses; the board stops there first."""
    verdict = {"Best": "the best move", "Excellent": "a good move", "Good": "a good move"}.get(
        label, f"{'an' if label == 'Inaccuracy' else 'a'} {label.lower()}"
    )
    first = chess.Move.from_uci(facts[0]["uci"])
    tone = "bad" if label in commentary.BAD else "good"
    moves = []
    for b, f in zip(boards, facts, strict=False):
        does = f["does"]
        note = f"{practice.side(b)} {does}." if does and does.startswith(("takes", "promotes")) else does
        moves.append({"uci": f["uci"], "san": b.san(chess.Move.from_uci(f["uci"])),
                      "note": f"{note[0].upper()}{note[1:].rstrip('.')}." if note else None})  # fmt: skip
    event = practice._event(
        "line", start, practice._orientation(args, default), f"{san} is {verdict}. This is what comes next.",
        [{"from": chess.square_name(first.from_square), "to": chess.square_name(first.to_square), "tone": tone}], [],
        moves=moves, point=point or None,
    )  # fmt: skip
    practice._store(event, session_id, boards)
    return event

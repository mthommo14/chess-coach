"""Puzzles from the player's own games, verified with the same Stockfish build.

Three flavours per error event:
- missed_chance (tactic): the position where the opponent had erred and he missed the punishment, solved as himself.
- refute_mine (tactic): the position after his error, solved from the opponent's side, his move as the lead-in.
- safe_move: the position before his error; any move that keeps the position is correct.

Tactics need a clearly best move (two lines at depth 20): at least +200 centipawns or a forced mate for the solver,
and a win chance at least 35 points above the second-best move (the Lichess generator's 0.7 on its -1 to 1 scale).
The solution is built the way the Lichess generator does: play the best move, the engine's best reply, and keep going
while the solver's next move is still clearly best; it ends on a solver move and has at most 5 solver moves.

Safe-move puzzles evaluate every legal move (one search at depth 14 with as many lines as legal moves).
A move is acceptable if the mover's win chance after it is within 5 points of the best; the puzzle is kept only if
at least one move is acceptable and the move he played is at least 10 points worse than the best at this depth too;
it is dropped when more than a quarter of the legal moves are acceptable, because then it is not a puzzle.

Every puzzle that passes gets a second look at the game-analysis depth (18), because depth 14 is noisy: run twice,
it ranks moves within a few points of each other differently. For safe-move puzzles the moves that scored within 20
points of the best in a quick scan are searched again at depth 18. A move is accepted if it is within 5 points of the
best at depth 18, or if the first search accepted it and depth 18 puts it fewer than 10 points behind; the puzzle is
dropped if the move he played is not 10 points worse at depth 18 too. That second look also records the engine's line
after the best move (safe moves) or after the solution (tactics), which the explanation quotes.

Engine results are cached per puzzle id and position in parquet/puzzle_checks.parquet and
parquet/puzzle_refine.parquet, so re-runs only verify new candidates. Puzzle ids are
`mine:<game_id>:<ply>:<flavour>`, stable across re-runs.
"""

from __future__ import annotations

import os
from collections import Counter
from dataclasses import dataclass

import chess
import chess.engine

from chess_coach import brilliant_games, checks, commentary, db, exchange, stockfish, tagger
from chess_coach.analyse import Progress, write_parquet
from chess_coach.config import games_parquet, parquet_dir
from chess_coach.events import EVAL_TAGS, line_ucis
from chess_coach.lazy import pl, schemas
from chess_coach.stockfish import MATE_CP, win_pct
from chess_coach.words import MOTIFS, ideas, numbered, severity, standing

TACTIC_DEPTH = 20
SAFE_DEPTH = 14
MIN_CP = 200
MIN_GAP = 35.0  # win-chance points between best and second-best
MAX_SOLVER_MOVES = 5
SAFE_WITHIN = 5.0
PLAYED_WORSE_BY = 10.0
MAX_SAFE_SHARE = 0.25  # a safe-move puzzle where more than a quarter of the legal moves are safe is not a puzzle
PREFILTER_CP = 100  # tactics whose stored depth-18 score is below +1.00 for the solver are not searched again
REFUTATION_PLIES = 8
CHECKS_VERSION = 1  # bump to invalidate the engine cache when the verification rules change
REFINE_DEPTH = 18  # the game-analysis depth
REFINE_SCAN_DEPTH = 12
REFINE_SCAN_WITHIN = 20.0  # moves this close to the best in the quick scan are searched again at REFINE_DEPTH
REFINE_MAX_MOVES = 16
FIRST_PASS_KEEP_WITHIN = (
    10.0  # a move the depth-14 search accepted stays accepted unless depth 18 puts it this far behind
)
LINE_PLIES = 6  # how much of the engine's line an explanation quotes
LEFT = "left_for_the_next_run"  # Stockfish gave no answer
A_PIECE = 3  # pawns: what a line has won by its first quiet moment to have won a piece
REFINE_VERSION = 1  # bump to invalidate parquet/puzzle_refine.parquet


@dataclass
class Candidate:
    id: str
    flavour: str
    fen: str
    lead_in: str | None
    fen_before_lead_in: str | None
    event: dict
    stored_cp: int | None  # solver's depth-18 score from the game analysis


def candidates(events: pl.DataFrame) -> list[Candidate]:
    out = []
    for e in events.sort("event_id").iter_rows(named=True):
        base = f"mine:{e['game_id']}:{e['ply']}"
        if e["kind"] == "missed_chance":
            out.append(Candidate(f"{base}:missed_chance", "missed_chance", e["fen_before"], e["prev_uci"],
                                 e["prev_fen"], e, e["cp_before"]))  # fmt: skip
        if e["loss"] >= 0.10:
            after = chess.Board(e["fen_before"])
            after.push_uci(e["uci"])
            out.append(Candidate(f"{base}:refute_mine", "refute_mine", after.fen(), e["uci"], e["fen_before"], e,
                                 -e["cp_after"]))  # fmt: skip
            out.append(Candidate(f"{base}:safe_move", "safe_move", e["fen_before"], e["prev_uci"], e["prev_fen"], e,
                                 None))  # fmt: skip
    return out


# ---------- engine checks ----------


def _cp(info: dict, pov: chess.Color) -> int:
    return info["score"].pov(pov).score(mate_score=MATE_CP)


def _is_mate(info: dict, pov: chess.Color) -> bool:
    mate = info["score"].pov(pov).mate()
    return mate is not None and mate > 0


def clearly_best(infos: list[dict], pov: chess.Color, board: chess.Board) -> tuple[bool, str]:
    """Is the top engine line a clearly best, winning move for `pov`? Returns (ok, reason when not)."""
    best = infos[0]
    if board.legal_moves.count() == 1:
        return False, "only_move"
    if not (_is_mate(best, pov) or _cp(best, pov) >= MIN_CP):
        return False, "not_winning"
    if _is_mate(best, pov) and best["score"].pov(pov).mate() == 1:
        return True, ""  # any mate in one is accepted by the app, so alternative mates are fine
    if len(infos) > 1 and win_pct(_cp(best, pov)) - win_pct(_cp(infos[1], pov)) < MIN_GAP:
        return False, "not_clearly_best"
    return True, ""


def check_tactic(engine: stockfish.Engine, fen: str) -> dict:
    board = chess.Board(fen)
    solver = board.turn
    limit = chess.engine.Limit(depth=TACTIC_DEPTH)
    infos = engine.analyse(board, limit, multipv=2)
    ok, reason = clearly_best(infos, solver, board)
    if not ok:
        return {"ok": False, "reason": reason, "cp": _cp(infos[0], solver)}
    solver_cp = _cp(infos[0], solver)
    second_cp = _cp(infos[1], solver) if len(infos) > 1 else None
    line = [infos[0]["pv"][0]]
    board.push(line[0])
    while len(line) // 2 + 1 < MAX_SOLVER_MOVES and not board.is_game_over():
        reply = engine.analyse(board, limit)["pv"][0]
        board.push(reply)
        if board.is_game_over():
            board.pop()
            break
        nxt = engine.analyse(board, limit, multipv=2)
        if not clearly_best(nxt, solver, board)[0]:
            board.pop()
            break
        line += [reply, nxt[0]["pv"][0]]
        board.push(nxt[0]["pv"][0])
    return {"ok": True, "reason": "", "cp": solver_cp, "second_cp": second_cp, "line": [m.uci() for m in line]}


def check_safe(engine: stockfish.Engine, fen: str, played: str) -> dict:
    board = chess.Board(fen)
    mover = board.turn
    n = board.legal_moves.count()
    infos = engine.analyse(board, chess.engine.Limit(depth=SAFE_DEPTH), multipv=n)
    scored = [(info["pv"][0].uci(), round(win_pct(_cp(info, mover)), 2), info.get("pv", [])) for info in infos]
    best_win = max(w for _, w, _ in scored)
    by_move = {u: (w, pv) for u, w, pv in scored}
    if played not in by_move:
        return {"ok": False, "reason": "played_not_evaluated"}
    acceptable = sorted(((u, w) for u, w, _ in scored if w >= best_win - SAFE_WITHIN), key=lambda t: (-t[1], t[0]))
    played_win, played_pv = by_move[played]
    result = {
        "acceptable": acceptable,
        "played_win": played_win,
        "best_win": best_win,
        "legal": n,
        "played_pv": [m.uci() for m in played_pv[1:]],
    }
    if not acceptable:
        return result | {"ok": False, "reason": "no_acceptable_move"}
    if played_win > best_win - PLAYED_WORSE_BY:
        return result | {"ok": False, "reason": "played_not_bad_at_depth_14"}
    return result | {"ok": True, "reason": ""}


def refine_safe(engine: stockfish.Engine, fen: str, played: str, first: dict) -> dict:
    """The second look at a safe-move puzzle that passed the depth-14 check (see the module docstring)."""
    board = chess.Board(fen)
    mover = board.turn
    n = board.legal_moves.count()
    scan = engine.analyse(board, chess.engine.Limit(depth=REFINE_SCAN_DEPTH), multipv=n)
    ranked = sorted(((win_pct(_cp(i, mover)), i["pv"][0].uci()) for i in scan), key=lambda t: (-t[0], t[1]))
    picks = [u for w, u in ranked if w >= ranked[0][0] - REFINE_SCAN_WITHIN][:REFINE_MAX_MOVES]
    first_ok = [u for u, _ in first["acceptable"]]
    moves = list(dict.fromkeys([*picks, *first_ok, played]))
    infos = engine.analyse(
        board,
        chess.engine.Limit(depth=REFINE_DEPTH),
        multipv=len(moves),
        root_moves=[chess.Move.from_uci(u) for u in moves],
    )
    scored = {i["pv"][0].uci(): (_cp(i, mover), [m.uci() for m in i["pv"]]) for i in infos}
    win = {u: win_pct(cp) for u, (cp, _) in scored.items()}
    best_win = max(win.values())
    accepted = [
        u for u in win
        if win[u] >= best_win - SAFE_WITHIN or (u in first_ok and win[u] > best_win - FIRST_PASS_KEEP_WITHIN)
    ]  # fmt: skip
    accepted.sort(key=lambda u: (-win[u], u))
    best = accepted[0]
    result = {
        "acceptable": [[u, round(win[u], 2)] for u in accepted],
        "legal": n,
        "best_cp": scored[best][0],
        "best_line": scored[best][1][:LINE_PLIES],
        "played_cp": scored[played][0] if played in scored else None,
        "played_win": round(win[played], 2) if played in win else None,
    }
    if played not in win:
        return result | {"ok": False, "reason": "played_not_evaluated"}
    if played in accepted or win[played] > best_win - PLAYED_WORSE_BY:
        return result | {"ok": False, "reason": "played_not_bad_at_depth_18"}
    return result | {"ok": True, "reason": ""}


def refine_tactic(engine: stockfish.Engine, fen: str, first: dict) -> dict:
    """The engine's line after a tactic's solution, at the game-analysis depth, for the explanation and themes."""
    board = chess.Board(fen)
    for u in first["line"]:
        board.push_uci(u)
    if board.is_game_over():
        return {"ok": True, "reason": "", "continuation": []}
    info = engine.analyse(board, chess.engine.Limit(depth=REFINE_DEPTH))
    return {"ok": True, "reason": "", "continuation": [m.uci() for m in info.get("pv", [])[:LINE_PLIES]]}


def _key(c: Candidate) -> str:
    return f"{c.id}|{c.fen}"


def run_checks(cands: list[Candidate], workers: int, on_progress: Progress | None = None) -> dict[str, dict]:
    """Engine checks for every candidate, reusing kept results; returns id -> result."""

    def check(c: Candidate) -> checks.Check:
        if c.flavour == "safe_move":
            return lambda engine: check_safe(engine, c.fen, c.event["uci"])
        return lambda engine: check_tactic(engine, c.fen)

    settled = {
        c.id: {"ok": False, "reason": "not_winning_at_depth_18", "cp": c.stored_cp}
        for c in cands
        if c.flavour != "safe_move" and c.stored_cp is not None and c.stored_cp < PREFILTER_CP
    }
    left = [c for c in cands if c.id not in settled]
    found = checks.run("puzzle_checks", CHECKS_VERSION, {_key(c): check(c) for c in left}, workers, on_progress)
    return settled | {c.id: found[_key(c)] for c in left if _key(c) in found}


def run_refine(
    cands: list[Candidate], first: dict[str, dict], workers: int, on_progress: Progress | None = None
) -> dict[str, dict]:
    """The second look for every candidate that passed the first checks; returns id -> result."""

    def check(c: Candidate) -> checks.Check:
        if c.flavour == "safe_move":
            return lambda engine: refine_safe(engine, c.fen, c.event["uci"], first[c.id])
        return lambda engine: refine_tactic(engine, c.fen, first[c.id])

    found = checks.run("puzzle_refine", REFINE_VERSION, {_key(c): check(c) for c in cands}, workers, on_progress)
    return {c.id: found[_key(c)] for c in cands if _key(c) in found}


# ---------- building puzzles ----------


def _moves(fen: str, ucis: list[str]) -> list[dict]:
    board = chess.Board(fen)
    out = []
    for u in ucis:
        m = chess.Move.from_uci(u)
        out.append({"uci": u, "san": board.san(m)})
        board.push(m)
    return out


def _tagger_cp(cp: int) -> int:
    return tagger.MATE_CP if cp >= MATE_CP - 1000 else cp


def _went(played: str, cp: int) -> str:
    """What came of the move the player chose. `cp` is their score after it, told in words: a number would be from
    their side here, and from White's beside the board."""
    if cp <= -(MATE_CP - 1000):
        return f"You played {played}, which let them mate in {MATE_CP + cp}."
    stood = standing(cp)
    return f"You played {played}, and {'the game was' if stood == 'about level' else 'you were'} {stood}."


Lead = tuple[str, str] | None  # the position before a move, and that move


def _takes(lead: Lead) -> bool:
    return lead is not None and chess.Board(lead[0]).is_capture(chess.Move.from_uci(lead[1]))


def _can_be_undone(fen: str, lead: tuple[str, str]) -> bool:
    """Whether taking back now wins what `lead` took, or less than a piece short of it. If not, that trade is over."""
    board, before = chess.Board(fen), chess.Board(lead[0])
    took = exchange.balance(before, board.turn) - exchange.balance(board, board.turn)
    back = exchange.gain(board, chess.Move.from_uci(lead[1]).to_square)
    return back > 0 and took - back < A_PIECE


def _gain(fen: str, line: list[str], color: chess.Color, lead: Lead, cp: int | None = None) -> str | None:
    """What `color` wins over a line, as a player would say it ("a rook"), or None when nothing is counted, or when
    `cp`, the score for `color`, does not bear it out (`exchange.borne_out`): far along a line, much can still be taken
    back.

    When the move before it, `lead`, already took something, the count starts before that, so that half a trade is
    never called a gain. For the side that made that move it only does while the other side can take back: what was
    gone by then is not what the next move lets them win. Once a piece is won, that is what the puzzle is about: what
    the line takes later is often what a player would have taken back at once."""
    if cp is not None and not exchange.borne_out(chess.Board(fen), line, color, cp):
        return None
    taken = lead is not None and _takes(lead) and (chess.Board(fen).turn == color or _can_be_undone(fen, lead))
    if lead is not None and taken:
        fen, line = lead[0], [lead[1], *line]
    board = chess.Board(fen)
    found = exchange.swing(board, line, color)
    if not found.ply or found.last < 1:
        return None
    at_once = A_PIECE <= found.first < found.last and not (taken and board.turn == color)  # not what `lead` took
    upto = exchange.settled(board, line)[0][0] if at_once else found.ply
    return exchange.won(board, line[:upto], color)


def _opened(fen: str, line: list[str]) -> str | None:
    """The file in front of the other king that a line strips of its pawn, when that king is still beside it."""
    board = chess.Board(fen)
    foe = not board.turn
    end = board.copy(stack=False)
    for uci in line:
        end.push_uci(uci)
    king = end.king(foe)
    if king is None or chess.square_rank(king) != (0 if foe else 7) or chess.square_file(king) in (3, 4):
        return None
    for file in sorted(range(8), key=lambda f: abs(f - chess.square_file(king))):
        if abs(file - chess.square_file(king)) > 1:
            return None
        pawns = [len(b.pieces(chess.PAWN, foe) & chess.BB_FILES[file]) for b in (board, end)]
        if pawns[0] and not pawns[1]:
            return chess.FILE_NAMES[file]
    return None


def _purpose(fen: str, line: list[str], lead: Lead, cp: int | None = None) -> str | None:
    """What the best move is for: what it wins, or what anyone can see it do. `cp` is its score."""
    board, best = chess.Board(fen), chess.Move.from_uci(line[0])
    if board.is_capture(best) and lead is not None and _takes(lead) and lead[1][2:4] == line[0][2:4]:
        return f"takes back on {chess.square_name(best.to_square)}"
    won = _gain(fen, line, board.turn, lead, cp)
    if won and won != "material":
        # A pawn alone seldom explains a winning score: an opened king often does.
        file = _opened(fen, line) if won == "a pawn" else None
        return f"wins {won}" + (f" and opens the {file}-file in front of their king" if file else "")
    if (does := commentary.what_it_does(board, best)) is not None:
        return does
    if board.is_capture(best):
        taken = board.piece_type_at(best.to_square) or chess.PAWN  # None: taken in passing
        return f"takes the {commentary.PIECES[taken]} on {chess.square_name(best.to_square)}"
    return None


def explain(flavour: str, *, fen: str, lead_fen: str | None, lead_uci: str | None, event: dict, res: dict,
            themes: list[str], follow_up: list[str] | None = None) -> str:  # fmt: skip
    """The puzzle's explanation: short sentences built only from engine numbers and moves, written the way a club
    coach would text them. Tactics quote the engine's line after the solution; safe moves the line after the best
    move. The app shows the solution or the accepted moves separately, so the explanation does not repeat them."""
    lead: Lead = (lead_fen, lead_uci) if lead_fen and lead_uci else None
    solver = chess.Board(fen).turn
    after = f"After {numbered(lead_fen, [lead_uci])}, " if lead_fen and lead_uci else ""
    # The solution's own themes come first; the motifs of the engine's follow-up only when those name nothing.
    idea = ideas(themes, motifs_only=True) or ideas(follow_up or [], motifs_only=True)
    if flavour in ("missed_chance", "refute_mine"):
        first = numbered(fen, res["line"][:1])
        cp = res["cp"]
        board = chess.Board(fen)
        for u in res["line"]:
            board.push_uci(u)
        more = numbered(board.fen(), res.get("continuation") or [])
        if flavour == "missed_chance":
            n = MATE_CP - cp
            won = _gain(fen, [*res["line"], *(res.get("continuation") or [])], solver, lead, cp)
            if cp >= MATE_CP - 1000:
                wins = "mates" if n == 1 else f"mates in {n}"
            else:
                wins = f"wins {won}" if won else "wins"
            out = [f"{after}{first} {wins}."]
            if idea:
                out.append(f"The idea is {idea}.")
            if more and not won:
                out.append(f"The engine goes on {more}.")
            out.append(_went(numbered(fen, [event["uci"]]), event["cp_after"]))
            return " ".join(out)
        opp = "Black" if chess.Board(fen).turn == chess.BLACK else "White"  # the solver is his opponent
        mate = cp >= MATE_CP - 1000
        won = _gain(fen, [*res["line"], *(res.get("continuation") or [])], solver, lead, cp)
        out = [f"Your {numbered(lead_fen, [lead_uci])} was a {severity(event['loss'])}."]
        if mate:
            n = MATE_CP - cp
            out.append(f"{opp} mates with {first}." if n == 1 else f"{opp} mates in {n}, starting with {first}.")
        elif won:
            out.append(f"{opp} wins {won}, starting with {first}.")
        else:
            out.append(f"{opp} wins with {first}.")
        if idea:
            out.append(f"The idea is {idea}.")
        if more and not won:
            out.append(f"The engine goes on {more}.")
        out.append(f"Better was {numbered(event['fen_before'], [event['best_uci']])}.")
        return " ".join(out)
    # safe_move
    acceptable = res["acceptable"]
    best_uci = acceptable[0][0]
    best = numbered(fen, [best_uci])
    best_win = acceptable[0][1]
    # What only the best moves keep, and how one stands who has kept it all the same.
    keeps, still = (
        ("your advantage", ("better", "winning")) if best_win >= 60
        else ("the balance", ("about level", "better", "winning")) if best_win >= 40
        else ("you in the game", ())
    )  # fmt: skip
    played_cp = res.get("played_cp")
    kept = played_cp is not None and standing(played_cp) in still  # the player's own move did
    best_cp = res.get("best_cp")
    mate = best_cp is not None and best_cp >= MATE_CP - 1000
    score = f" (mate in {MATE_CP - best_cp})" if mate else ""
    if len(acceptable) == 1:
        if kept:
            out = [f"{after}{best} is clearly the best move{score}."]
        else:
            out = [f"{after}only {best} keeps {keeps}{score}." if after else f"Only {best} keeps {keeps}{score}."]
    elif kept:
        out = [f"{after}{len(acceptable)} moves stand out, and {best} is the best{score}."]
    else:
        out = [f"{after}{len(acceptable)} moves keep {keeps}, and {best} is the best{score}."]
    line = res.get("best_line") or [best_uci]
    if line[0] == best_uci and not mate and (purpose := _purpose(fen, line, lead, best_cp)):
        out.append(f"It {purpose}.")
    elif len(line) > 1 and not mate:
        board = chess.Board(fen)
        board.push_uci(line[0])
        out.append(f"The engine goes on {numbered(board.fen(), line[1:])}.")
    played = numbered(fen, [event["uci"]])
    reply = res.get("played_pv") or []
    theirs = None if played_cp is None else -played_cp
    lost = _gain(fen, [event["uci"], *reply], not solver, lead, theirs) if reply else None
    if played_cp is not None and played_cp <= -(MATE_CP - 1000):
        out.append(_went(played, played_cp))
    elif lost and lost != "material":
        out.append(f"You played {played}, which let them win {lost}.")
    elif played_cp is None:
        out.append(f"You played {played} instead.")
    elif kept:
        out.append(f"You played {played}, still {standing(played_cp)}, but well short of {best}.")
    else:
        out.append(_went(played, played_cp))
    return " ".join(out)


def build(c: Candidate, res: dict, game: dict, cluster_id: int | None) -> dict:
    """The stored puzzle row. `res` is the first engine check merged with the depth-18 second look."""
    e = c.event
    me = e["my_color"]
    board = chess.Board(c.fen)
    orientation = "white" if board.turn == chess.WHITE else "black"
    lead = None
    if c.lead_in and c.fen_before_lead_in:
        lead = _moves(c.fen_before_lead_in, [c.lead_in])[0]
    solution: list[dict] = []
    acceptable: list[dict] = []
    refutation: list[dict] = []
    played_uci = played_san = played_loss = None
    follow_up: list[str] = []  # motifs of the engine's line after a tactic's solution
    if c.flavour == "safe_move":
        acceptable = [{"uci": u, "san": board.san(chess.Move.from_uci(u)), "win": w} for u, w in res["acceptable"]]
        after = board.copy()
        after.push_uci(e["uci"])
        punish = line_ucis(after.fen(), e["punish_line"]) or res.get("played_pv") or []
        refutation = _moves(after.fen(), punish[:REFUTATION_PLIES])
        played_uci, played_san, played_loss = e["uci"], e["san"], e["loss"]
        # Themes of the punishment he walked into; the tagger's equality/advantage/crushing tags would describe the
        # opponent's line, not the solver's task, so they are left out.
        punish = [m["uci"] for m in refutation][:5]
        tagged = tagger.tag_line(e["fen_before"], e["uci"], punish, _tagger_cp(-e["cp_after"]), drop_length_tags=True)
        themes = [t for t in tagged if t not in EVAL_TAGS]
        solver_cp = None
    else:
        solution = _moves(c.fen, res["line"])
        solver_cp = res["cp"]
        themes = []
        if lead:
            themes = tagger.tag_line(c.fen_before_lead_in, c.lead_in, res["line"], _tagger_cp(solver_cp))
            # A short solution often stops before its point (Nf6, and only then the queen is trapped): tag it together
            # with the engine's next moves (up to two more of his) and keep the motifs that line shows.
            more = (res.get("continuation") or [])[:4]
            if len(more) >= 2:
                longer = tagger.tag_line(c.fen_before_lead_in, c.lead_in, res["line"] + more, _tagger_cp(solver_cp))
                follow_up = sorted(set(longer) & MOTIFS)
        if c.flavour == "missed_chance":
            played_uci, played_san, played_loss = e["uci"], e["san"], e["loss"]
    explanation = explain(c.flavour, fen=c.fen, lead_fen=c.fen_before_lead_in if lead else None,
                          lead_uci=c.lead_in if lead else None, event=e, res=res, themes=themes,
                          follow_up=follow_up)  # fmt: skip
    phase = e["phase"]
    themes = sorted(set(themes) | set(follow_up) | {phase})
    return {
        "id": c.id,
        "source": "mine",
        "kind": "safe_move" if c.flavour == "safe_move" else "tactic",
        "flavour": c.flavour,
        "fen": c.fen,
        "orientation": orientation,
        "lead_in": lead,
        "fen_before_lead_in": c.fen_before_lead_in if lead else None,
        "solution": solution,
        "acceptable": acceptable,
        "played_uci": played_uci,
        "played_san": played_san,
        "played_loss": played_loss,
        "refutation": refutation,
        "themes": themes,
        "opening": e["opening"],
        "opening_family": e["opening_family"],
        "phase": phase,
        "cluster_id": cluster_id,
        "event_id": e["event_id"],
        "game_id": e["game_id"],
        "game_url": game["url"],
        "ended_at": game["end_time"],
        "opponent": game["opp_username"],
        "opponent_rating": game["opp_rating"],
        "my_color": me,
        "move_no": e["move_no"],
        "ply": e["ply"],
        "solver_cp": solver_cp,
        "safe_moves": len(acceptable) if c.flavour == "safe_move" else None,
        "legal_moves": res["legal"] if c.flavour == "safe_move" else None,
        "explanation": explanation,
    }


def rejection(c: Candidate, res: dict) -> str | None:
    """Why a checked candidate is not kept, or None. Rules that need no engine work are applied here, after the
    cached engine results, so changing them never forces a re-search. `res` is the first check, merged with the
    depth-18 second look once that has run."""
    if not res["ok"]:
        return res["reason"]
    if c.flavour == "safe_move" and len(res["acceptable"]) > MAX_SAFE_SHARE * res["legal"]:
        return "too_many_safe_moves"
    return None


def compute(workers: int, on_progress: Progress | None = None) -> tuple[pl.DataFrame, Counter, Counter]:
    events = pl.read_parquet(parquet_dir() / "events.parquet")
    games = {g["game_id"]: g for g in pl.read_parquet(games_parquet()).iter_rows(named=True)}
    cands = candidates(events)
    results = run_checks(cands, workers, on_progress)
    rejected, kept = Counter(), Counter()
    passed = []
    for c in cands:
        reason = rejection(c, results[c.id]) if c.id in results else LEFT
        if reason:
            rejected[(c.flavour, reason)] += 1
        else:
            passed.append(c)
    refined = run_refine(passed, results, workers, on_progress)
    rows = []
    for c in passed:
        res = results[c.id] | refined.get(c.id, {})
        reason = rejection(c, res) if c.id in refined else LEFT
        if reason:
            rejected[(c.flavour, reason)] += 1
            continue
        cluster_id = c.event["cluster_id"] if c.event["cluster_id"] else None
        rows.append(build(c, res, games[c.event["game_id"]], cluster_id))
        kept[c.flavour] += 1
    df = pl.DataFrame(rows, schema=schemas.PUZZLES).sort("id")
    return df, kept, rejected


def run(workers: int | None = None, on_progress: Progress | None = None) -> pl.DataFrame:
    n = workers or max(1, (os.cpu_count() or 2) - 1)
    df, kept, rejected = compute(n, on_progress)
    write_parquet(df, parquet_dir() / "puzzles.parquet")
    brilliant_games.run(n, on_progress)
    db.build()
    report(df, kept, rejected)
    return df


def report(df: pl.DataFrame, kept: Counter, rejected: Counter) -> None:
    from chess_coach import catalog, validate

    print(f"\n{df.height} puzzles")
    for flavour in ("missed_chance", "refute_mine", "safe_move"):
        print(f"  {flavour:14s} kept {kept[flavour]}")
    print("Rejected candidates by reason:")
    for (flavour, reason), count in sorted(rejected.items()):
        print(f"  {flavour:14s} {reason:28s} {count}")
    print("By cluster:")
    for cid, count in df.group_by("cluster_id").len().sort("cluster_id").iter_rows():
        print(f"  {cid}: {count}")
    print("By theme:")
    for theme, count in (
        df.select("themes").explode("themes").group_by("themes").len().sort("len", descending=True).iter_rows()
    ):
        print(f"  {theme:22s} {count}")
    served = [catalog.mine_to_api(row, {}) for row in df.iter_rows(named=True)]
    bad = [(p["id"], validate.problems(p)) for p in served]
    bad = [(i, probs) for i, probs in bad if probs]
    print(f"Validator: {df.height - len(bad)}/{df.height} pass")
    for i, probs in bad[:20]:
        print(f"  {i}: {probs}")

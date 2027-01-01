"""Error events: one row per instructive moment in the player's analysed games, with interpretable features.

- missed_chance: the opponent's previous move lost 0.10 or more expected points and his reply lost 0.05 or more.
- error: any other move of his that lost 0.10 or more (the Mistake and Blunder bands).
- Positions that were already decided are skipped: his win chance before the move under 15, or still over 85 after.
"""

from __future__ import annotations

import re

import chess

from chess_coach import db, exchange, tagger
from chess_coach.analyse import write_parquet
from chess_coach.config import STUDY, games_parquet, moves_parquet, parquet_dir
from chess_coach.lazy import pl, schemas
from chess_coach.stockfish import MATE_CP

MISSED_PREV_LOSS = 0.10
MISSED_REPLY_LOSS = 0.05
ERROR_LOSS = 0.10
DECIDED_BELOW = 15.0
DECIDED_ABOVE = 85.0

OPENING_MOVES = 10  # moves 1-10 are the opening
ENDGAME_NON_PAWN = 26  # 26 or fewer non-pawn points on the board (both sides) is an endgame
INSTANT_S = 3.0  # time spent on the move
LONG_S = 20.0
MATE_THRESHOLD = MATE_CP - 1000  # centipawn scores at or beyond this are forced mates
THEME_PLIES = 3  # plies of a non-mating engine line given to the tagger: move, reply, follow-up
PIECE_NAMES = {chess.PAWN: "pawn", chess.KNIGHT: "knight", chess.BISHOP: "bishop", chess.ROOK: "rook",
               chess.QUEEN: "queen", chess.KING: "king"}  # fmt: skip
EXCHANGE_VALUES = exchange.VALUES
_exchange_gain = exchange.gain  # the coach's modules still ask for it by this name
VALUES = EXCHANGE_VALUES | {chess.KING: 99}  # where the king counts as worth more than anything
_FAMILY_END = re.compile(r"^(.*?\b(?:Opening|Defense|Game|Gambit|Countergambit|Attack|System))\b")
EVAL_TAGS = frozenset({"equality", "advantage", "crushing"})  # restate the size of the swing, not a pattern


# ---------- small feature helpers (each tested on hand-built positions) ----------


def event_kind(prev_loss: float | None, loss: float, win_before: float, win_after: float) -> str | None:
    """missed_chance, error, or None for a move that is not an event."""
    if win_before < DECIDED_BELOW or win_after > DECIDED_ABOVE:
        return None
    if prev_loss is not None and prev_loss >= MISSED_PREV_LOSS and loss >= MISSED_REPLY_LOSS:
        return "missed_chance"
    if loss >= ERROR_LOSS:
        return "error"
    return None


def is_set_up(rows: list[dict]) -> bool:
    """Whether the game with these moves began from another position than the usual one."""
    return rows[0]["fen_before"].split()[:3] != chess.STARTING_FEN.split()[:3]


def phase(move_no: int, non_pawn: int, set_up: bool) -> str:
    """The part of the game. One from a set-up position has no opening, whatever the number of its moves."""
    if move_no <= OPENING_MOVES and not set_up:
        return "opening"
    if non_pawn <= ENDGAME_NON_PAWN:
        return "endgame"
    return "middlegame"


def clock_band(clock_s: float | None) -> str:
    if clock_s is None:
        return "unknown"
    if clock_s < 60:
        return "under_1m"
    if clock_s <= 180:
        return "1_to_3m"
    return "over_3m"


def spent_band(spent_s: float | None) -> str:
    if spent_s is None:
        return "unknown"
    if spent_s < INSTANT_S:
        return "instant"
    if spent_s > LONG_S:
        return "long"
    return "normal"


def standing(win_before: float) -> str:
    """His standing before the move, from his win chance (0-100)."""
    if win_before < 40:
        return "losing"
    if win_before < 60:
        return "equal"
    if win_before < 85:
        return "winning"
    return "clearly_won"


def move_traits(board: chess.Board, move: chess.Move) -> dict:
    capture = board.is_capture(move)
    check = board.gives_check(move)
    return {"capture": capture, "check": check, "quiet": not capture and not check and move.promotion is None}


def exchange_balance(board_before: chess.Board, my_move: chess.Move, reply: chess.Move) -> int:
    """His material balance on the destination square: what his move captured (plus any promotion gain) minus what
    the opponent wins there, starting with the engine's capturing reply and then trading optimally."""
    square = my_move.to_square
    if board_before.is_en_passant(my_move):
        gained = EXCHANGE_VALUES[chess.PAWN]
    else:
        victim = board_before.piece_at(square)
        gained = EXCHANGE_VALUES[victim.piece_type] if victim else 0
    if my_move.promotion:
        gained += EXCHANGE_VALUES[my_move.promotion] - 1
    after = board_before.copy()
    after.push(my_move)
    target = after.piece_at(square)
    lost = EXCHANGE_VALUES[target.piece_type] if target else 0
    after.push(reply)
    opponent_gain = lost - exchange.gain(after, square)
    return gained - opponent_gain


def hung_moved_piece(board_before: chess.Board, my_move: chess.Move, reply: chess.Move | None) -> bool:
    """The engine's best reply captures the piece he just moved, and he ends the exchange on that square down
    material compared with before his move (an even trade or a winning capture is not hung)."""
    if reply is None or reply.to_square != my_move.to_square:
        return False
    after = board_before.copy()
    after.push(my_move)
    if reply not in after.legal_moves or not after.is_capture(reply):
        return False
    return exchange_balance(board_before, my_move, reply) < 0


def left_piece_hanging(board_after: chess.Board, my_move: chess.Move, reply: chess.Move | None) -> bool:
    """The engine's best reply wins a different piece of his that is undefended or attacked by a cheaper piece."""
    if reply is None or reply.to_square == my_move.to_square or not board_after.is_capture(reply):
        return False
    target = board_after.piece_at(reply.to_square)
    attacker = board_after.piece_at(reply.from_square)
    if target is None or attacker is None or target.piece_type == chess.PAWN:
        return False
    undefended = not board_after.attackers(target.color, reply.to_square)
    return undefended or VALUES[attacker.piece_type] < VALUES[target.piece_type]


def opening_family(opening: str | None) -> str | None:
    """The name up to its first Opening/Defense/Game/... word.

    'Sicilian Defense Dragon Variation' -> 'Sicilian Defense', 'Kings Pawn Opening 1...e5' -> 'Kings Pawn Opening'.
    """
    if not opening:
        return None
    m = _FAMILY_END.match(opening)
    return m.group(1) if m else opening


def line_ucis(fen: str, san_line: str | None) -> list[str]:
    """Parse an engine line given in SAN from `fen` into UCI moves (stops at the first unparsable move)."""
    if not san_line:
        return []
    board = chess.Board(fen)
    out = []
    for word in san_line.split():
        # A move number stands alone ("12.") or is joined to Black's first move ("12...Qg5").
        san = re.sub(r"^\d+\.+", "", word)
        if not san:
            continue
        try:
            move = board.parse_san(san)
        except ValueError:
            break
        out.append(move.uci())
        board.push(move)
    return out


def last_answer(board: chess.Board, move: chess.Move, cp: int) -> list[str]:
    """What answers the last move of a game, which is played on `board` and leaves its side with `cp`. Many games end by
    giving up right after the blunder, and Stockfish's line after a move is stored with the next one. So it is the
    capture that anybody sees: one that wins more than a pawn in all, if the score agrees with it. What is taken back on
    its square comes after it, and `exchange.played_out` counts the two together. A mate is said without its moves."""
    if cp <= -MATE_THRESHOLD:
        return []
    after = board.copy(stack=False)
    after.push(move)
    took = exchange.balance(after, board.turn) - exchange.balance(board, board.turn)
    takes = exchange.plain_capture(after, -cp, max(0, took) + 2)
    return exchange.in_turn(after, takes.to_square) if takes else []


def theme_line(line: list[str], mate: bool) -> list[str]:
    """The part of an engine line worth tagging: the whole line when it mates, else the first few plies."""
    return line if mate else line[:THEME_PLIES]


def features(row: dict) -> list[str]:
    """The flat yes/no feature names used for clustering and lift."""
    out = [
        f"kind_{row['kind']}",
        f"phase_{row['phase']}",
        f"clock_{row['clock_band']}",
        f"spent_{row['spent_band']}",
        f"standing_{row['standing']}",
        f"piece_{row['piece']}",
    ]
    for name in ("played_capture", "played_check", "played_quiet", "hung_moved_piece", "left_piece_hanging",
                 "walked_into_mate", "best_is_capture", "best_is_check", "best_is_mate", "best_is_quiet"):  # fmt: skip
        if row[name]:
            out.append(name)
    out += [f"missed_{t}" for t in row["missed_themes"] if t not in EVAL_TAGS]
    out += [f"allowed_{t}" for t in row["allowed_themes"] if t not in EVAL_TAGS]
    return sorted(set(out))


# ---------- the step ----------


def build_event(game: dict, prev: dict | None, row: dict, nxt: dict | None, set_up: bool = False) -> dict | None:
    kind = event_kind(prev["loss"] if prev else None, row["loss"], row["mover_win_before"], row["mover_win_after"])
    if kind is None:
        return None
    me = chess.WHITE if row["color"] == "w" else chess.BLACK
    sign = 1 if me == chess.WHITE else -1
    board = chess.Board(row["fen_before"])
    move = chess.Move.from_uci(row["uci"])
    piece = board.piece_at(move.from_square)
    played = move_traits(board, move)
    best = chess.Move.from_uci(row["best_uci"]) if row["best_uci"] else None
    best_traits = move_traits(board, best) if best else {"capture": False, "check": False, "quiet": False}
    my_cp_before = sign * row["eval_before_cp"]
    my_cp_after = sign * row["eval_after_cp"]
    best_is_mate = row["mate_before"] is not None and sign * row["mate_before"] > 0

    board_after = board.copy()
    board_after.push(move)
    answers = [nxt["best_uci"]] if nxt else last_answer(board, move, my_cp_after)
    reply = chess.Move.from_uci(answers[0]) if answers and answers[0] else None

    missed_themes: list[str] = []
    if prev:
        best_line = line_ucis(row["fen_before"], row["best_line"])
        cp = tagger.MATE_CP if best_is_mate else my_cp_before
        missed_themes = tagger.tag_line(
            prev["fen_before"], prev["uci"], theme_line(best_line, best_is_mate), cp, drop_length_tags=True
        )
    allowed_themes: list[str] = []
    walked_into_mate = my_cp_after <= -MATE_THRESHOLD
    if nxt:
        punish = line_ucis(nxt["fen_before"], nxt["best_line"])
        cp = tagger.MATE_CP if walked_into_mate else -my_cp_after
        allowed_themes = tagger.tag_line(
            row["fen_before"], row["uci"], theme_line(punish, walked_into_mate), cp, drop_length_tags=True
        )

    ev = {
        "event_id": f"{row['game_id']}:{row['ply']}",
        "game_id": row["game_id"],
        "ply": row["ply"],
        "move_no": row["move_no"],
        "end_time": game["end_time"],
        "my_color": "white" if me == chess.WHITE else "black",
        "kind": kind,
        "fen_before": row["fen_before"],
        "uci": row["uci"],
        "san": row["san"],
        "best_uci": row["best_uci"],
        "best_san": row["best_san"],
        "best_line": row["best_line"],
        "punish_line": nxt["best_line"] if nxt else None,
        "loss": row["loss"],
        "cls": row["cls"],
        "win_before": row["mover_win_before"],
        "win_after": row["mover_win_after"],
        "cp_before": my_cp_before,
        "cp_after": my_cp_after,
        "prev_fen": prev["fen_before"] if prev else None,
        "prev_uci": prev["uci"] if prev else None,
        "prev_san": prev["san"] if prev else None,
        "prev_loss": prev["loss"] if prev else None,
        "clock_s": row["clock_s"],
        "spent_s": row["spent_s"],
        "phase": phase(row["move_no"], row["non_pawn"], set_up),
        "clock_band": clock_band(row["clock_s"]),
        "spent_band": spent_band(row["spent_s"]),
        "standing": standing(row["mover_win_before"]),
        "piece": PIECE_NAMES[piece.piece_type] if piece else None,
        "played_capture": played["capture"],
        "played_check": played["check"],
        "played_quiet": played["quiet"],
        "hung_moved_piece": hung_moved_piece(board, move, reply),
        "left_piece_hanging": left_piece_hanging(board_after, move, reply),
        "walked_into_mate": walked_into_mate,
        "best_is_capture": best_traits["capture"],
        "best_is_check": best_traits["check"],
        "best_is_mate": best_is_mate,
        "best_is_quiet": best_traits["quiet"],
        "missed_themes": missed_themes,
        "allowed_themes": allowed_themes,
        "eco": game["eco"],
        "opening": game["opening"],
        "opening_family": opening_family(game["opening"]),
        "cluster_id": None,
    }
    ev["features"] = features(ev)
    return ev


def compute(moves: pl.DataFrame, games: pl.DataFrame) -> pl.DataFrame:
    by_id = {g["game_id"]: g for g in games.iter_rows(named=True)}
    out = []
    for (game_id,), rows in moves.sort("game_id", "ply").group_by("game_id", maintain_order=True):
        game = by_id.get(game_id)
        if game is None:
            continue
        rs = rows.to_dicts()
        set_up = is_set_up(rs)
        for i, row in enumerate(rs):
            if not row["mine"]:
                continue
            prev = rs[i - 1] if i > 0 and rs[i - 1]["ply"] == row["ply"] - 1 else None
            nxt = rs[i + 1] if i + 1 < len(rs) and rs[i + 1]["ply"] == row["ply"] + 1 else None
            ev = build_event(game, prev, row, nxt, set_up)
            if ev:
                out.append(ev)
    return pl.DataFrame(out, schema=schemas.EVENTS).sort("end_time", "ply")


def run() -> pl.DataFrame:
    games = pl.read_parquet(games_parquet()).filter(pl.col("rules") != STUDY)
    moves = pl.read_parquet(moves_parquet())
    events = compute(moves, games)
    parquet_dir().mkdir(parents=True, exist_ok=True)
    write_parquet(events, parquet_dir() / "events.parquet")
    db.build()
    report(events)
    return events


def report(events: pl.DataFrame) -> None:
    n = events.height
    print(f"{n} error events from {events['game_id'].n_unique()} games")
    for kind, count in events.group_by("kind").len().sort("kind").iter_rows():
        print(f"  {kind:14s} {count:5d}  {100 * count / n:5.1f}%")
    if not n:
        return
    shares = events.select("features").explode("features").group_by("features").len().sort("len", descending=True)
    print("Share of events with each feature:")
    for feat, count in shares.iter_rows():
        print(f"  {feat:40s} {count:5d}  {100 * count / n:5.1f}%")

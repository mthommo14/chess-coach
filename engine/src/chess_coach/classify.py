"""Deterministic labels for mistakes and whole games, from the stored Stockfish analysis. No model and no engine time.

- `pattern`: what kind of mistake an error event was. Exactly one per event, by the first rule that fits.
- `contexts`: the circumstances (clock, thinking time, standing, phase). Any number per event.
- `story`: how a whole game went, from the player's win chance after every move.

Unlike the clusters, which are found by unsupervised learning and need a few hundred mistakes, these labels work from
the first game, always mean the same thing, and can be compared from week to week.
"""

from __future__ import annotations

import re
from collections import Counter
from itertools import groupby, pairwise

import chess
import duckdb

from chess_coach import db, exchange, game_accuracy, words
from chess_coach.analyse import write_parquet
from chess_coach.config import STUDY, games_parquet, moves_parquet, parquet_dir
from chess_coach.events import is_set_up, line_ucis, phase
from chess_coach.kpis import MIN_GAMES
from chess_coach.lazy import pl, schemas
from chess_coach.stockfish import whole

WINNING = 80.0  # win chance that counts as a winning position
LOSING = 20.0
HELD_PLIES = 2  # a winning or losing position counts once it lasted this many plies in a row
EARLY_PLY = 24  # the position after move 12
EARLY_BAD = 25.0
EVEN = 50.0
OPEN = 40.0  # from here on a position is not lost
GAVE_UP = ("resigned", "abandoned")  # how a game ends when the other side resigns it or leaves it
SWING = 0.20  # expected points lost by one move: Chess.com's Blunder band
KEY_MOMENTS = 5

TACTICS = ("fork", "pin", "skewer", "discoveredAttack", "doubleCheck", "trappedPiece", "deflection", "attraction",
           "intermezzo", "xRayAttack", "backRankMate", "promotion", "capturingDefender")  # fmt: skip

# pattern -> (short name, what it means, Lichess themes that train it)
PATTERNS: dict[str, tuple[str, str, list[str]]] = {
    "missed_mate": ("Missed a forced mate", "Stockfish had a forced mate for you.", ["mateIn2", "mateIn1"]),
    "walked_into_mate": ("Walked into mate", "Your move let the opponent force mate.", ["defensiveMove", "mateIn2"]),
    "hung_moved_piece": ("Moved to a losing square", "The piece you moved could be taken at a loss.",
                         ["defensiveMove", "hangingPiece"]),
    "left_piece_hanging": ("Left a piece hanging", "Another of your pieces could be won.",
                           ["defensiveMove", "hangingPiece"]),
    "missed_free_material": ("Missed a winning capture", "The best move was a capture and you played something else.",
                             ["hangingPiece"]),
    "missed_tactic": ("Missed a tactic", "You had a tactical shot such as a fork or a pin.", ["fork", "pin"]),
    "allowed_tactic": ("Allowed a tactic", "Your move gave the opponent a tactical shot.",
                       ["defensiveMove", "fork", "pin"]),
    "lost_material": ("Gave away material", "Your move let the opponent win a piece or a pawn soon after.",
                      ["defensiveMove", "hangingPiece"]),
    "missed_check": ("Missed a strong check", "The best move was a check.", ["exposedKing"]),
    "opening_slip": ("Slipped in the opening", "A costly quiet mistake in the first ten moves.", ["opening"]),
    "endgame_slip": ("Slipped in the endgame", "A costly mistake with few pieces left.", ["endgame"]),
    "quiet_mistake": ("Slipped in the middlegame", "A costly mistake with no capture, check or tactic behind it.",
                      ["quietMove"]),
}  # fmt: skip

# Each as something a player keeps doing, for somebody who knows no words of chess: "What costs you most is ...".
PLAIN: dict[str, str] = {
    "missed_mate": "not seeing that you can force checkmate",
    "walked_into_mate": "making a move that lets them force checkmate",
    "hung_moved_piece": "moving a piece to a square where they can win it",
    "left_piece_hanging": "leaving a piece where they can win it",
    "missed_free_material": "not taking a piece or a pawn that you could win",
    "missed_tactic": "not seeing a trick that wins something, such as one piece attacking two at once",
    "allowed_tactic": "letting them play a trick that wins something, such as one piece attacking two at once",
    "lost_material": "making a move that loses a piece or a pawn soon after",
    "missed_check": "not giving check when that is your best move",
    "opening_slip": "making a move in the first ten that loses nothing at once but makes your position much worse",
    "endgame_slip": "going wrong near the end, when few pieces are left",
    "quiet_mistake": "making a move in the middle of the game that loses nothing at once but makes your position much worse",
}

# What a puzzle set for each pattern is called: the habit to build, not the mistake.
DRILLS: dict[str, str] = {
    "missed_mate": "Finish the attack",
    "walked_into_mate": "Spot their mate first",
    "hung_moved_piece": "Is the square safe?",
    "left_piece_hanging": "Leave nothing hanging",
    "missed_free_material": "Take what is there",
    "missed_tactic": "Find the tactic",
    "allowed_tactic": "Stop their tactic",
    "lost_material": "Hold on to your pieces",
    "missed_check": "Look at every check",
    "opening_slip": "Safer opening moves",
    "endgame_slip": "Steadier endgames",
    "quiet_mistake": "Better quiet moves",
}

# The one thing to do about each, before or while they move.
HABITS: dict[str, str] = {
    "missed_mate": "When you are winning, look at every check before anything else.",
    "walked_into_mate": "Before you move, look at every check they will have.",
    "hung_moved_piece": "Before you let go of a piece, ask what can take it on its new square.",
    "left_piece_hanging": "Before you move, ask which of your pieces is no longer guarded.",
    "missed_free_material": "Before you move, look at everything you can take.",
    "missed_tactic": "Before you move, look at every check and capture you have.",
    "allowed_tactic": "Before you move, look at every check and capture they will have.",
    "lost_material": "Before you move, look at everything they can take after it.",
    "missed_check": "Before you move, look at every check you have.",
    "opening_slip": "In the first ten moves, ask what their last move attacks before you make yours.",
    "endgame_slip": "In the endgame, work out what each pawn move does before you make it.",
    "quiet_mistake": "When nothing is forced, ask what they want to do next before you move.",
}

# The kinds with no check, capture or tactic in them. One look at every check and capture would stop all the others.
QUIET = ("opening_slip", "endgame_slip", "quiet_mistake")

STORIES: dict[str, str] = {
    "lost_on_time": "Lost on time in a playable position",
    "lost_from_winning": "Winning, then lost it",
    "lost_in_opening": "In trouble from the opening",
    "early_blunder": "One early blunder decided it",
    "one_blunder": "One blunder decided it",
    "outplayed": "Slipped away over several moves",
    "lost_from_the_start": "Began in a losing position",
    "gave_up": "Gave up a position that was not lost",
    "lost": "You lost",
    "comeback": "Came back from a losing position",
    "won_on_time": "Won on time without a winning position",
    "opponent_gave_up": "They gave up a position that was not lost",
    "won_throughout": "Winning from the start to the end",
    "controlled_win": "Never in trouble",
    "hard_fought_win": "Won after a real fight",
    "won": "You won",
    "drew_from_winning": "Winning, then only drew",
    "saved_draw": "Saved a losing position",
    "level_draw": "Level draw",
}


# The same about a game of others, told of the side the review is for.
STORIES_OF_OTHERS: dict[str, str] = {
    "lost_on_time": "{side} lost on time in a playable position",
    "lost_from_winning": "{side} was winning, then lost it",
    "lost_in_opening": "{side} was in trouble from the opening",
    "outplayed": "The game slipped away from {side} over several moves",
    "lost_from_the_start": "{side} began in a losing position",
    "gave_up": "{side} gave up a position that was not lost",
    "lost": "{side} lost",
    "comeback": "{side} came back from a losing position",
    "won_on_time": "{side} won on time without a winning position",
    "opponent_gave_up": "{side} won when the other side gave up a position that was not lost",
    "won_throughout": "{side} was winning from the start to the end",
    "controlled_win": "{side} was never in trouble",
    "hard_fought_win": "{side} won after a real fight",
    "won": "{side} won",
    "drew_from_winning": "{side} was winning, then only drew",
    "saved_draw": "{side} saved a losing position",
}


# ---------- one mistake ----------


def gains(event: dict) -> tuple[int, int]:
    """Material the player would have won with Stockfish's line, and what the line after the move played wins them."""
    board = chess.Board(event["fen_before"])
    best = line_ucis(event["fen_before"], event["best_line"])
    after = board.copy(stack=False)
    after.push_uci(event["uci"])
    played = [event["uci"], *line_ucis(after.fen(), event["punish_line"])]
    return exchange.swing(board, best, board.turn).last, exchange.swing(board, played, board.turn).last


def pattern(event: dict, best_gain: int, played_gain: int) -> str:
    """The one kind of mistake this event was. The order of the rules is the order of what a coach would say first.

    A tactic or a capture is only named when its line wins something (`gains`), and a piece only counts as left hanging
    when the better move would have kept it."""
    missed = set(event["missed_themes"] or [])
    allowed = set(event["allowed_themes"] or [])
    wins = best_gain >= 1 and best_gain > played_gain
    if event["best_is_mate"]:
        return "missed_mate"
    if event["walked_into_mate"]:
        return "walked_into_mate"
    if event["hung_moved_piece"]:
        return "hung_moved_piece"
    if event["left_piece_hanging"] and best_gain > played_gain:
        return "left_piece_hanging"
    if event["kind"] == "missed_chance" and event["best_is_capture"] and wins:
        return "missed_free_material"
    if missed & set(TACTICS) and wins:
        return "missed_tactic"
    if allowed & set(TACTICS) and played_gain <= -1:
        return "allowed_tactic"
    if event["best_is_capture"] and wins:
        return "missed_free_material"
    if played_gain <= -1 and played_gain < best_gain:
        return "lost_material"
    if event["best_is_check"]:
        return "missed_check"
    if event["phase"] == "opening":
        return "opening_slip"
    if event["phase"] == "endgame":
        return "endgame_slip"
    return "quiet_mistake"


def contexts(event: dict) -> list[str]:
    out = [event["phase"]]
    if event["clock_band"] == "under_1m":
        out.append("under_a_minute")
    if event["spent_band"] == "instant":
        out.append("played_instantly")
    if event["spent_band"] == "long":
        out.append("after_a_long_think")
    if event["standing"] in ("winning", "clearly_won"):
        out.append("while_ahead")
    if event["standing"] == "losing":
        out.append("while_behind")
    if event["prev_loss"] is not None and event["kind"] == "missed_chance":
        out.append("right_after_their_mistake")
    return out


# ---------- one game ----------


def win_curve(moves: list[dict]) -> list[float]:
    """The player's win chance after every ply."""
    return [m["mover_win_after"] if m["mine"] else 100 - m["mover_win_after"] for m in moves]


def _standing(moves: list[dict]) -> list[float]:
    """The player's win chance at the start and after every ply, so that the index is how many plies were made."""
    first = moves[0]["mover_win_before"]
    return [first if moves[0]["mine"] else 100 - first, *win_curve(moves)]


def _last_held(stood: list[float], test) -> int:
    """The last ply that ends HELD_PLIES in a row for which `test` was true, so a one-ply spike the next move takes back
    is not it. 0 when there is none."""
    run = last = 0
    for ply, w in enumerate(stood):
        run = run + 1 if test(w) else 0
        if run >= HELD_PLIES:
            last = ply
    return last


def story(outcome: str, my_result: str, opp_result: str, moves: list[dict], set_up: bool = False) -> str:
    """How the game went. One from a set-up position had no opening to go wrong, and can be lost when it begins."""
    stood = _standing(moves)
    start, end = stood[0], stood[-1]

    def was(test) -> bool:
        """Whether that was so at some time. No move takes back how it stood at the start and at the end."""
        return _last_held(stood, test) > 0 or test(start) or test(end)

    was_winning, was_losing = was(lambda w: w >= WINNING), was(lambda w: w <= LOSING)
    if outcome == "L":
        if end >= OPEN and my_result == "timeout":
            return "lost_on_time"
        if end >= OPEN and my_result in GAVE_UP:
            return "gave_up"
        if was_winning:
            return "lost_from_winning"
        if end >= OPEN:
            return "lost"
        if set_up and start <= LOSING:
            return "lost_from_the_start"
        return _how_it_was_lost(moves, stood, set_up)
    if outcome == "W":
        if opp_result == "timeout" and end <= 100 - OPEN:
            return "won_on_time"
        if opp_result in GAVE_UP and end <= 100 - OPEN:
            return "opponent_gave_up"
        if opp_result != "checkmated" and end < OPEN:
            return "won"
        if was_losing:
            return "comeback"
        lowest = min(stood[:-1])  # the final ply can be the mate itself, which does not say how the game went
        if set_up and lowest >= WINNING:
            return "won_throughout"
        return "controlled_win" if lowest >= OPEN else "hard_fought_win"
    if was_winning:
        return "drew_from_winning"
    return "saved_draw" if was_losing else "level_draw"


def _how_it_was_lost(moves: list[dict], stood: list[float], set_up: bool) -> str:
    """The story of a game that was lost on the board and never won. What the player had put right again decided
    nothing, so it is told from when they last stood level."""
    was_open = _last_held(stood, lambda w: w >= OPEN)
    since = [m for m in moves[_last_held(stood, lambda w: w >= EVEN) :] if m["mine"]]
    slips = [m for m in since if m["loss"] >= 0.10]
    # Fine until one move threw it away is not the same as drifting into a bad position.
    thrown = [
        m for m in slips
        if m["loss"] >= SWING and m["mover_win_before"] >= OPEN and m["ply"] > was_open and not _let_go(m, stood)
    ]  # fmt: skip
    if stood[: EARLY_PLY + 1][-1] <= EARLY_BAD and was_open <= EARLY_PLY and not set_up:
        early = [m for m in moves[:EARLY_PLY] if m["mine"] and m["loss"] >= 0.10]
        return "early_blunder" if len(early) == 1 and early[0] in thrown else "lost_in_opening"
    if len(thrown) == 1 and len(slips) <= 2:
        return "one_blunder"
    return "outplayed" if sum(m["loss"] >= 0.02 for m in since) > 1 else "lost"


def _let_go(m: dict, stood: list[float]) -> bool:
    """Whether the player stood badly, was given one winning move and did not find it, which is not the same as having
    been winning."""
    return m["mover_win_before"] >= WINNING and stood[max(0, m["ply"] - 2)] < OPEN


def turning_point(outcome: str, moves: list[dict]) -> dict | None:
    """The move that turned the game: the loser's costliest one since they last stood level, while the game was still
    open. None in a draw, when the position at the end was not lost, and when the loser never stood level."""
    if outcome not in ("W", "L"):
        return None
    lost = outcome == "L"
    loser = [w if lost else 100 - w for w in _standing(moves)]
    level = [ply for ply, w in enumerate(loser) if w >= EVEN]
    if loser[-1] >= OPEN or not level:
        return None
    last = level[-1]
    # Right beside the move that crossed the line the loser may have thrown more away; that is the move to talk about.
    near = [m for i, m in enumerate(moves[last:]) if i <= 2 or loser[last + i] >= OPEN]
    if last >= 2 and loser[last - 1] >= EVEN:  # not what the other side gave straight back
        near.append(moves[last - 2])
    turn = max((m for m in near if m["mine"] == lost), key=lambda m: (m["loss"], m is moves[last]), default=None)
    return turn if turn and turn["loss"] >= 0.05 else None  # by enough to matter


_WHITE, _BLACK = (re.compile(rf'\[{side} "([^"]*)"') for side in ("White", "Black"))


def others(game: dict) -> str | None:
    """ "Morphy against Duke Karl", for a game that the player had no part in. None for one against Stockfish here,
    which has them as "You" and counts in nothing either."""
    if game["rules"] != STUDY:
        return None
    names = []
    for side, tag in (("White", _WHITE), ("Black", _BLACK)):
        found = tag.search(game["pgn"] or "")
        names.append(words.short(found.group(1)) if found and found.group(1).strip("?") else side)
    return None if "You" in names else " against ".join(names)


def numbered(m: dict) -> str:
    return f"{m['move_no']}{'.' if m['color'] == 'w' else '...'}{m['san']}"


def verdict(name: str, outcome: str, moves: list[dict], *, neutral: bool = False) -> str:
    """One plain line about the game, built only from stored numbers. A `neutral` one is told of White and Black."""
    text = STORIES[name]
    if neutral:
        white = (moves[0]["color"] == "w") == moves[0]["mine"]
        text = STORIES_OF_OTHERS.get(name, text).format(side="White" if white else "Black")
    if name == "lost_on_time" and moves and win_curve(moves)[-1] >= WINNING:
        text = text.replace("a playable", "a winning")
    turn = turning_point(outcome, moves)
    if turn is None:
        return f"{text}."
    before, after = whole(turn["mover_win_before"]), whole(turn["mover_win_after"])
    who, side = ("you", "your") if turn["mine"] else ("they", "their")
    if neutral:
        who, side = ("White", "White's") if turn["color"] == "w" else ("Black", "Black's")
    if outcome == "L" and name != "lost_from_winning" and _let_go(turn, _standing(moves)):
        text += ", then missed one way back"
    change = f"{side} win chance went from {before}% to {after}%"
    return f"{text}. The turn came when {who} played {numbered(turn)}: {change}."


def _by_phase(mine: list[dict], set_up: bool) -> dict[str, list[dict]]:
    return {p: [m for m in mine if phase(m["move_no"], m["non_pawn"], set_up) == p]
            for p in ("opening", "middlegame", "endgame")}  # fmt: skip


def accuracies(moves: list[dict]) -> dict:
    """What a report says about how accurate the game was: the player, their opponent, and the player in each phase.
    It needs every move of the game, of both sides and in their order."""
    cost = dict(zip((m["ply"] for m in moves), game_accuracy.costs_of(moves), strict=True))

    def of(some: list[dict]) -> float | None:
        found = game_accuracy.accuracy(cost[m["ply"]] for m in some)
        return None if found is None else round(found, 1)

    mine = [m for m in moves if m["mine"]]
    phases = _by_phase(mine, is_set_up(moves))
    return {"accuracy": of(mine), "opp_accuracy": of([m for m in moves if not m["mine"]])} | {
        f"accuracy_{name}": of(part) for name, part in phases.items()
    }


def game_report(game: dict, moves: list[dict], mistakes: list[dict]) -> dict:
    set_up = is_set_up(moves)
    name = story(game["outcome"], game["my_result"], game["opp_result"], moves, set_up)
    turn = turning_point(game["outcome"], moves)
    mine = [m for m in moves if m["mine"]]
    lost = {p: round(sum(m["loss"] for m in ms), 3) for p, ms in _by_phase(mine, set_up).items()}
    chances = punished = 0
    for before, reply in pairwise(moves):
        if not before["mine"] and reply["mine"] and before["loss"] >= 0.10:
            chances += 1
            punished += reply["loss"] < 0.05
    low = next((m["move_no"] for m in mine if m["clock_s"] is not None and m["clock_s"] < 60), None)
    counts = Counter(m["pattern"] for m in mistakes)
    return {
        "game_id": game["game_id"],
        "end_time": game["end_time"],
        "time_class": game["time_class"],
        "story": name,
        "verdict": verdict(name, game["outcome"], moves, neutral=others(game) is not None),
        "turning_ply": turn["ply"] if turn else None,
        **accuracies(moves),
        "accuracy_rule": game_accuracy.ACCURACY_RULE,
        "worst_phase": max(lost, key=lambda p: lost[p]) if sum(lost.values()) > 0 else None,
        "mistakes": sum(m["cls"] == "Mistake" for m in mine),
        "blunders": sum(m["cls"] == "Blunder" for m in mine),
        "chances": chances,
        "chances_taken": punished,
        "best_win": round(max(win_curve(moves)), 1),
        "worst_win": round(min(win_curve(moves)), 1),
        # Its moves can be numbered from any number, so the twentieth says nothing about the time that was used.
        "clock_move_20": None if set_up else next((m["clock_s"] for m in mine if m["move_no"] >= 20), None),
        "under_a_minute_from": low,
        "top_pattern": min(counts, key=lambda p: (-counts[p], p)) if counts else None,
        "patterns": sorted(counts, key=lambda p: (-counts[p], p)),
    }


def key_moments(moves: list[dict], limit: int = KEY_MOMENTS) -> list[int]:
    """Plies worth looking at: the largest expected-point losses by either side, in game order.

    Losses in a position that was already decided are left out, as they are for the error events.
    """
    live = [m for m in moves if m["loss"] >= 0.10 and m["mover_win_before"] >= 15 and m["mover_win_after"] <= 85]
    top = sorted(live, key=lambda m: (-m["loss"], m["ply"]))[:limit]
    return sorted(m["ply"] for m in top)


# ---------- one rule for all games ----------

# What `accuracies` reads of a move.
SCORED = ("ply", "mine", "move_no", "non_pawn", "fen_before", "color", "uci", "best_uci", "eval_before_cp",
          "eval_after_cp")  # fmt: skip


def by_one_rule(con: duckdb.DuckDBPyConnection) -> bool:
    """Whether every report in this database has its accuracies by today's rule. One whose moves are not there, or are
    from before one of the columns that the rule reads, cannot be made again and is not counted."""
    columns = con.execute("SELECT column_name FROM information_schema.columns WHERE table_name = 'moves'").fetchall()
    if not {name for (name,) in columns}.issuperset(SCORED):
        return True
    old = "SELECT count(*) FROM game_reports WHERE {} game_id IN (SELECT game_id FROM moves)"
    try:
        found = con.execute(old.format("accuracy_rule IS DISTINCT FROM ? AND"), [game_accuracy.ACCURACY_RULE])
    except duckdb.BinderException:  # the table is from before the rule was kept
        found = con.execute(old.format(""))
    except duckdb.CatalogException:  # and this database from before there were reports
        return True
    return found.fetchone()[0] == 0


def rescore(con: duckdb.DuckDBPyConnection) -> bool:
    """Work the accuracies of every report out again from the moves when some go by an older rule, and change nothing
    else. Two rules side by side would look like a player who got worse. Returns whether there was anything to do.

    It needs none of the pipeline's packages, because the hosted copy does this to what was published before."""
    if by_one_rule(con):
        return False
    moves = db.fetch_dicts(con.execute(
        f"SELECT game_id, {', '.join(SCORED)} FROM moves "
        "WHERE game_id IN (SELECT game_id FROM game_reports) ORDER BY game_id, ply"
    ))  # fmt: skip
    found = {game_id: accuracies(list(rows)) for game_id, rows in groupby(moves, key=lambda m: m["game_id"])}
    names = list(next(iter(found.values())))
    con.execute("ALTER TABLE game_reports ADD COLUMN IF NOT EXISTS accuracy_rule INTEGER")
    con.execute(
        f"UPDATE game_reports r SET accuracy_rule = ?, {', '.join(f'{name} = new.{name}' for name in names)} "
        f"FROM (SELECT unnest(?::VARCHAR[]) AS game_id, "
        f"{', '.join(f'unnest(?::DOUBLE[]) AS {name}' for name in names)}) new WHERE r.game_id = new.game_id",
        [game_accuracy.ACCURACY_RULE, list(found), *([one[name] for one in found.values()] for name in names)],
    )
    return True


# ---------- across games ----------


def recurring(mistakes: list[dict], analysed_games: int) -> dict:
    """The mistake patterns ranked by expected points lost, with the sample size and what it can support."""
    total = sum(m["loss"] for m in mistakes)
    rows = []
    for name, (title, meaning, themes) in PATTERNS.items():
        ms = [m for m in mistakes if m["pattern"] == name]
        if not ms:
            continue
        games = {m["game_id"] for m in ms}
        around = Counter(c for m in ms for c in m["contexts"])
        rows.append({
            "pattern": name, "title": title, "meaning": meaning, "train_themes": themes,
            "count": len(ms), "games": len(games),
            "share_of_games": round(len(games) / analysed_games, 2) if analysed_games else None,
            "points_lost": round(sum(m["loss"] for m in ms), 2),
            "share_of_loss": round(sum(m["loss"] for m in ms) / total, 3) if total else 0.0,
            "often": [{"context": c, "count": n} for c, n in around.most_common(4)],
            "examples": [m["event_id"] for m in sorted(ms, key=lambda m: -m["loss"])[:3]],
        })  # fmt: skip
    rows.sort(key=lambda r: (-r["points_lost"], r["pattern"]))
    enough = analysed_games >= MIN_GAMES
    return {
        "analysed_games": analysed_games,
        "mistakes": len(mistakes),
        "enough_games": enough,
        "note": (
            f"Based on {analysed_games} games."
            if enough
            else f"Only {analysed_games} analysed games. About {MIN_GAMES} are needed, so this is a first hint, "
            "not a settled pattern."
        ),
        "patterns": rows,
    }


# ---------- the step ----------


def compute(games: pl.DataFrame, moves: pl.DataFrame, events: pl.DataFrame) -> tuple[pl.DataFrame, pl.DataFrame]:
    """(mistakes, game reports) for every analysed game."""
    rows = []
    for e in events.iter_rows(named=True):
        rows.append({k: e[k] for k in ("event_id", "game_id", "ply", "end_time", "loss")}
                    | {"pattern": pattern(e, *gains(e)), "contexts": contexts(e)})  # fmt: skip
    by_game: dict[str, list[dict]] = {}
    for r in rows:
        by_game.setdefault(r["game_id"], []).append(r)
    info = {g["game_id"]: g for g in games.iter_rows(named=True)}
    reports = []
    for (game_id,), part in moves.sort("game_id", "ply").group_by("game_id", maintain_order=True):
        if game_id in info:
            reports.append(game_report(info[game_id], part.to_dicts(), by_game.get(game_id, [])))
    return (
        pl.DataFrame(rows, schema=schemas.MISTAKES).sort("end_time", "ply"),
        pl.DataFrame(reports, schema=schemas.GAME_REPORTS).sort("end_time"),
    )


def run() -> None:
    out = parquet_dir()
    events = pl.read_parquet(out / "events.parquet")
    mistakes, reports = compute(pl.read_parquet(games_parquet()), pl.read_parquet(moves_parquet()), events)
    write_parquet(mistakes, out / "mistakes.parquet")
    write_parquet(reports, out / "game_reports.parquet")
    db.build()
    found = recurring(mistakes.to_dicts(), reports.height)
    print(f"{reports.height} games and {mistakes.height} mistakes classified. {found['note']}")
    for name, n in reports.group_by("story").len().sort("len", "story", descending=[True, False]).iter_rows():
        print(f"  {STORIES[name]:42s} {n}")
    for r in found["patterns"]:
        print(f"  {r['title']:36s} {r['count']:4d} in {r['games']:3d} games, {r['share_of_loss']:.0%} of points lost")

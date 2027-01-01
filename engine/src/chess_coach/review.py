"""The player's games as the app and the coach read them: a list with one-line verdicts, and one game in full."""

import contextlib
import io
import re
import unicodedata
from collections import Counter
from datetime import datetime
from functools import lru_cache

import chess.pgn

from chess_coach import (
    brilliant_games,
    classify,
    commentary,
    config,
    db,
    jobs,
    labelled_games,
    openings,
    queries,
    quick,
)
from chess_coach.config import STUDY, coach_db
from chess_coach.lazy import pl
from chess_coach.stockfish import whole

GAME_URL = re.compile(r"chess\.com/(?:[a-z]{2}/)?(?:game/|analysis/game/)?(?:live|daily)?/?(?:game/)?(\d{6,})", re.I)
LICHESS_GAME = re.compile(
    r"lichess\.org/(?:game/(?:export/)?|embed/(?:game/)?)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:$|[/?#])", re.I
)
_LICHESS_PAGES = {"analysis", "training", "practice", "streamer", "insights", "features"}  # as long as a game's id
_ID = re.compile(r"\d+|pgn[0-9a-f]{12}")
OUTCOMES = {"W": "won", "L": "lost", "D": "drew"}
_REPORTS = f"FROM game_reports r JOIN games g USING (game_id) WHERE g.rules <> '{STUDY}'"  # of the player's own games


class UnknownGameError(ValueError):
    """No game of the player's has that id or address."""


def game_id_from(text: str) -> str:
    """The game id from an address on Chess.com or Lichess, or from the id itself."""
    text = text.strip()
    if _ID.fullmatch(text) or (config.site() == config.LICHESS and re.fullmatch(r"[A-Za-z0-9]{8}", text)):
        return text
    if found := GAME_URL.search(text):
        return found.group(1)
    if game_id := on_lichess(text):
        return game_id
    raise UnknownGameError(
        "That is not the address of a game, such as https://www.chess.com/game/live/123 or https://lichess.org/abcd1234."
    )


def on_lichess(address: str) -> str | None:
    """The id of the game at this address on Lichess, also when it is one player's own link to it."""
    found = LICHESS_GAME.search(address)
    return found.group(1) if found and found.group(1).lower() not in _LICHESS_PAGES else None


def games_against(opponent: str) -> list[str]:
    """The ids of the player's games against `opponent`, newest first. "the London vs example_friend" names them too."""
    with db.connect() as con:
        found = con.execute("SELECT game_id FROM games WHERE rules = 'chess' AND list_contains(?, lower(opp_username)) "
                            "ORDER BY end_time DESC", [re.findall(r"[\w-]+", opponent.lower())]).fetchall()  # fmt: skip
    return [r[0] for r in found]


# What is not known of a game before it is analysed.
_OPEN = dict.fromkeys(
    ("story", "verdict", "accuracy", "opponent_accuracy", "mistakes", "misses", "blunders", "report", "depth")
)


def _summary(r: dict) -> dict:
    yours = r["rules"] != STUDY
    return {
        "id": r["game_id"], "url": r["url"], "ended_at": queries.iso(r["end_time"]), "time_class": r["time_class"],
        "time_control": r["time_control"], "color": "white" if r["my_color"] == "w" else "black",
        "outcome": OUTCOMES[r["outcome"]], "how": r["my_result"] if r["outcome"] == "L" else r["opp_result"],
        "rating": r["my_rating"], "opponent": r["opp_username"], "opponent_rating": r["opp_rating"],
        "opening": queries.readable_opening(r["opening"]), "analysed": r["story"] is not None,
        "story": r["story"], "verdict": r["verdict"],
        "accuracy": r["accuracy"], "opponent_accuracy": r["opp_accuracy"], "mistakes": r["mistakes"],
        "blunders": r["blunders"], "patterns": r["patterns"] or [], "yours": yours,
        "players": classify.others(r),
    }  # fmt: skip


_LIST_SQL = """
    SELECT g.*, r.* EXCLUDE (game_id, end_time, time_class)
    FROM games g LEFT JOIN game_reports r USING (game_id) WHERE
"""


_DATE = re.compile(r"\d{4}-\d\d(-\d\d)?")
_RESULT_WORDS = {"W": ("won", "win"), "L": ("lost", "loss"), "D": ("drew", "draw")}


def _plain(text: str) -> str:
    """The bare small letters and figures, run together, with one spelling of defence."""
    letters = unicodedata.normalize("NFKD", text.casefold())
    return "".join(c for c in letters if c.isalnum()).replace("defence", "defense")


def _fits(words: list[str], game: dict, opening: str, played: datetime) -> bool:
    """Whether every word is in the opponent's or the opening's name, or starts a result, a kind of game or a date. A
    game of others is found by both names."""
    players = classify.others(game) or game["opp_username"] or ""
    names = f"{_plain(players)} {opening}"
    day, month = f"{played:%Y-%m-%d}", f"{played:%B}".lower()
    starts = (*_RESULT_WORDS[game["outcome"]], game["time_class"], day, month)

    def fits(word: str) -> bool:
        if _DATE.fullmatch(word):
            return day.startswith(word)
        if word.isdecimal() and len(word) <= 2 and int(word) == played.day:
            return True
        # Two figures are a day and not the start of every year.
        return _plain(word) in names or (len(word) > 2 and any(start.startswith(word) for start in starts))

    return all(fits(word) for word in words)


def _found(con, q: str, chosen: str, params: list) -> list[str]:
    """The ids of the games that `q` finds."""
    words = [word for word in q.casefold().split() if _plain(word)]
    if not words:
        return []
    games = queries.fetch_dicts(con.execute(
        "SELECT g.game_id, g.opp_username, g.opening, g.outcome, g.time_class, g.end_time, g.rules, "
        f"CASE WHEN g.rules = '{STUDY}' THEN g.pgn END AS pgn FROM ({chosen}) g",
        params,
    ))  # fmt: skip
    openings = {name: _plain(queries.readable_opening(name) or "") for name in {g["opening"] for g in games}}
    zone = config.time_zone()
    return [g["game_id"] for g in games if _fits(words, g, openings[g["opening"]], g["end_time"].astimezone(zone))]


# What a list of games can be in the order of.
SORTS = {
    "played": "g.end_time",
    "opponent": "lower(g.opp_username)",
    "opening": "lower(nullif(g.opening, 'Undefined'))",
    "accuracy": "r.accuracy",
}


def list_games(limit: int = 20, offset: int = 0, time_class: str | None = None, analysed: bool | None = None,
               outcome: str | None = None, q: str = "", yours: bool = True, sort: str = "played",
               rising: bool = False) -> tuple[list[dict], int]:  # fmt: skip
    """The newest first, or in the order of one of `SORTS`, and those that have nothing there at the end. `q` is words
    to find a game by, and `yours` false gives the games of others that were kept. Returns (games, how many match)."""
    mine = f"{_LIST_SQL} g.rules = '{'chess' if yours else STUDY}'"
    where, params = "", []
    if time_class:
        where += " AND g.time_class = ?"
        params.append(time_class)
    if analysed is not None:
        where += f" AND r.story IS {'NOT ' if analysed else ''}NULL"
    if outcome:
        where += " AND g.outcome = ?"
        params.append({v: k for k, v in OUTCOMES.items()}[outcome])
    with db.connect() as con:
        if q.strip():
            where, params = " AND list_contains(?, g.game_id)", [_found(con, q, mine + where, params)]
        total = con.execute(f"SELECT count(*) FROM ({mine}{where})", params).fetchone()[0]
        order = f"{SORTS[sort]} {'ASC' if rising else 'DESC'} NULLS LAST, g.end_time DESC, g.game_id"
        page = f"{mine}{where} ORDER BY {order} LIMIT ? OFFSET ?"
        rows = queries.fetch_dicts(con.execute(page, [*params, limit, offset]))
    return [_summary(r) for r in rows], total


def graphs(game_ids: list[str]) -> dict[str, dict]:
    """How each of these games went, for those that are analysed: the player's win chance after every move, and the move
    that turned it."""
    if not game_ids:
        return {}
    with db.connect() as con:
        rows = con.execute(
            "SELECT m.game_id, list(round(CASE WHEN m.mine THEN m.mover_win_after ELSE 100 - m.mover_win_after END)"
            "::INTEGER ORDER BY m.ply), any_value(r.turning_ply) "
            "FROM moves m JOIN game_reports r USING (game_id) WHERE list_contains(?, m.game_id) GROUP BY m.game_id",
            [game_ids],
        ).fetchall()
    return {game_id: {"win": win, "turned": turned} for game_id, win, turned in rows}


_TITLES = {"W": "Win over", "L": "Loss to", "D": "Draw with"}


def titles(game_ids: list[str]) -> dict[str, str]:
    """What to call these games in a list, without the ones that are not here."""
    if not game_ids or not coach_db().exists():
        return {}
    with db.connect() as con:
        rows = con.execute(
            "SELECT game_id, outcome, opp_username, rules, pgn FROM games WHERE list_contains(?, game_id)", [game_ids]
        ).fetchall()
    return {
        game_id: classify.others({"rules": rules, "pgn": pgn}) or f"{_TITLES[outcome]} {opponent}"
        for game_id, outcome, opponent, rules, pgn in rows
    }


def of_others(game_id: str) -> str | None:
    """Who played this game, White first, when the player did not: "Morphy against Duke Karl"."""
    with contextlib.suppress(UnknownGameError):
        return classify.others(find_game(game_id))
    return None


def find_game(game_id: str) -> dict:
    """One of the player's games, or a game of others that they pasted for a review. One that was kept a moment ago is
    not in the database yet."""
    from chess_coach import pasted  # which reads addresses with this module

    found = []
    with contextlib.suppress(db.DatabaseMissingError), db.connect() as con:
        found = queries.fetch_dicts(
            con.execute(f"{_LIST_SQL} g.rules IN ('chess', '{STUDY}') AND g.game_id = ?", [game_id])
        )
    if not found and (kept := pasted.find(game_id)):
        unknown = ("story", "verdict", "accuracy", "opp_accuracy", "mistakes", "blunders", "patterns")
        return kept | dict.fromkeys(unknown)
    if not found:
        raise UnknownGameError(
            f"Game {game_id} is not one of the player's games. Only the player's own standard games and the ones they "
            "pasted can be reviewed; unless they say they have just played it, tell them so and look no further."
        )
    return found[0]


def not_looked_at(game: dict) -> dict:
    """The review of a game that is not analysed: its moves from its PGN, so that it can be played through too."""
    read = chess.pgn.read_game(io.StringIO(game["pgn"] or "")) or chess.pgn.Game()
    line = [{"uci": node.move.uci(), "san": node.san()} for node in read.mainline()]
    return _summary(game) | {
        "moments": [], "moves": [], "report": None, "depth": None, "line": line, "start_fen": read.board().fen(),
        "labelled_by": None, "misses": None,
    }  # fmt: skip


def opening_played(start_fen: str, moves: list[dict]) -> str | None:
    """The longest opening of the book that these moves are, by the name a lesson can be started with."""
    if start_fen != chess.STARTING_FEN:
        return None
    try:
        found = openings.book().deepest_name([m["uci"] for m in moves])
    except openings.BookMissingError:
        return None
    return found.name if found else None


def moment(m: dict, before: dict | None, label: dict | None) -> dict:
    """One move worth looking at, with everything the coach may say about it."""
    return {
        "ply": m["ply"], "move": classify.numbered(m), "by": "you" if m["mine"] else "opponent", "label": m["cls"],
        "fen": m["fen_before"], "their_last_move": classify.numbered(before) if before else None,
        "win_before": round(m["mover_win_before"], 1), "win_after": round(m["mover_win_after"], 1),
        "best_move": m["best_san"], "best_line": m["best_line"], "clock_s": m["clock_s"], "spent_s": m["spent_s"],
        "pattern": classify.PATTERNS[label["pattern"]][0] if label else None,
        "contexts": label["contexts"] if label else [],
    }  # fmt: skip


def _ending(summary: dict) -> str | None:
    """How a game ended when the board does not show it."""
    how, lost = summary["how"], summary["outcome"] == "lost"
    if summary["outcome"] == "drew":
        agreed = "They agreed a draw here." if summary["players"] else "You agreed a draw here."
        return {"agreed": agreed, "repetition": "The game was drawn by repetition here."}.get(how)
    if summary["players"]:
        loser = "White" if lost == (summary["color"] == "white") else "Black"
    else:
        loser = "You" if lost else "Your opponent"
    ended = {"timeout": "ran out of time", "resigned": "resigned", "abandoned": "left the game"}.get(how)
    return f"{loser} {ended} here." if ended else None


def _label(m: dict) -> str:
    return "Best" if m["san"].endswith("#") and m["cls"] != "Great" else m["cls"]


def labels_shown(game_id: str) -> dict[int, tuple[str, str | None]]:
    """By ply, the label that the board shows for each move of a stored game, and the sentence that says when it was a
    close call. For what needs no more of a review than that."""
    rows, _ = _rows(game_id)
    return {row["ply"]: (_label(row), close) for row, close in zip(rows, commentary.close_calls(rows), strict=True)}


def build(game: dict, moves: list[dict], labels: dict[int, dict], report: dict, by: str = "bands") -> dict:
    """The review of one game from its rows, whether they are stored or fresh from a quick scan. `by` says what gave
    each move its `cls`: the "bands" of the win chance it lost, or the "rules" of `move_labels`."""
    by_ply = {m["ply"]: m for m in moves}
    curve = classify.win_curve(moves)
    summary = _summary(game | report)
    told = commentary.comments(moves, _ending(summary), others=summary["players"] is not None)
    moments = sorted({*classify.key_moments(moves), *commentary.good_moments(moves, told)})
    shown = Counter(m["cls"] for m in moves if m["mine"])
    return summary | {
        "labelled_by": by, "mistakes": shown["Mistake"], "misses": shown["Miss"], "blunders": shown["Blunder"],
        "report": {k: report[k] for k in ("accuracy_opening", "accuracy_middlegame", "accuracy_endgame", "worst_phase",
                                          "chances", "chances_taken", "best_win", "worst_win", "clock_move_20",
                                          "under_a_minute_from", "turning_ply")},
        "moments": [moment(by_ply[p], by_ply.get(p - 1), labels.get(p)) for p in moments],
        "moves": [
            {"ply": m["ply"], "san": m["san"], "uci": m["uci"], "fen_before": m["fen_before"],
             "label": _label(m),
             "by": "you" if m["mine"] else "opponent", "eval_cp": m["eval_after_cp"], "win": round(w, 1),
             "best": m["best_san"], "clock_s": m["clock_s"], "spent_s": m["spent_s"]} | c
            for m, w, c in zip(moves, curve, told, strict=True)
        ],
        "depth": min(m["depth"] for m in moves), "note": "One game is noise: use it to learn, not to judge progress.",
        "line": [], "start_fen": moves[0]["fen_before"],
    }  # fmt: skip


def review(game_id: str) -> dict:
    """The review of one game, kept until the data is rebuilt: writing one takes about a second. While a job looks at
    the game it is as far as that has come.

    The caller gets the kept object, so it must not change it."""
    if found := jobs.found_so_far(game_id):
        return _so_far(found["quick_review"], found.get("settled"))
    # Two players can have the same game, each from their own side, so the file is part of what is kept.
    return _review(game_id, str(coach_db()), coach_db().stat().st_mtime_ns if coach_db().exists() else 0)


@lru_cache(maxsize=64)
def _review(game_id: str, _file: str, _built: int) -> dict:
    """A stored, fully analysed game. Raises UnknownGameError; `analysed` is false when there is nothing to review."""
    game = find_game(game_id)
    if game["story"] is None:
        return not_looked_at(game)
    with db.connect() as con:
        labels = {
            r["ply"]: r for r in queries.fetch_dicts(con.execute("SELECT * FROM mistakes WHERE game_id = ?", [game_id]))
        }
    rows, by = _rows(game_id)
    return build(game, rows, labels, game, by=by)


def _rows(game_id: str) -> tuple[list[dict], str]:
    """The stored moves of a game as its review shows them, and what gave them their `cls`: the "bands" or the
    "rules"."""
    with db.connect() as con:
        moves = queries.fetch_dicts(con.execute("SELECT * FROM moves WHERE game_id = ? ORDER BY ply", [game_id]))
    brilliants, shown = brilliant_games.in_game(game_id), labelled_games.in_game(game_id, moves)
    rows = [_merged(m, brilliants.get(m["ply"], {}), shown.get(m["ply"], {})) for m in moves]
    return rows, "rules" if shown else "bands"


def _merged(move: dict, brilliant: dict, label: dict) -> dict:
    """A stored move with what is known of it as a brilliant one and with the label of its own. The two go by different
    searches and can disagree about a sacrifice. Then the bad label stands, and the move is not brilliant."""
    row = move | brilliant | label
    return row | {"brilliant": None} if row["cls"] in commentary.BAD else row


def _so_far(found: dict, settled: int | None) -> dict:
    """As much of a review as will stay: the first moves, up to the first that is still in doubt, and nothing yet about
    the game as a whole. `settled` is how many moves that are, or None for all of them."""
    if found["depth"] == quick.DEEP_DEPTH:
        return found
    moves = found["moves"][:settled]
    return found | _OPEN | {
        "analysed": False, "patterns": [], "moves": moves,
        "moments": [m for m in found["moments"] if m["ply"] <= len(moves)],
        "line": [{"uci": m["uci"], "san": m["san"]} for m in found["moves"]],
    }  # fmt: skip


def rows_around(game_id: str, ply: int) -> list[dict]:
    """The analysis of a move with that of the ones before and after it, with the labels that the board shows. Empty
    when there is none."""
    if (found := jobs.found_so_far(game_id)) and ply <= found.get("settled", ply):
        return [r for r in found["rows"] if ply - 1 <= r["ply"] <= ply + 1]
    find_game(game_id)
    with contextlib.suppress(db.DatabaseMissingError), db.connect() as con:
        rows = queries.fetch_dicts(con.execute(
            "SELECT * FROM moves WHERE game_id = ? AND ply BETWEEN ? AND ? ORDER BY ply", [game_id, ply - 1, ply + 1]
        ))  # fmt: skip
        shown = labels_shown(game_id) if rows else {}
        return [row | {"cls": shown[row["ply"]][0]} for row in rows]
    return []


def quick_review(game: dict, moves: list[dict]) -> dict:
    """The same review from rows that are not stored (`one_game.look`)."""
    from chess_coach import events

    games = pl.DataFrame([game], schema_overrides={"end_time": pl.Datetime("us", "UTC")})
    counted = games.filter(pl.col("rules") != STUDY)  # as in the stored review
    found = events.compute(pl.DataFrame(moves, infer_schema_length=None), counted).to_dicts()
    labels = {
        e["ply"]: {"pattern": classify.pattern(e, *classify.gains(e)), "contexts": classify.contexts(e)} for e in found
    }
    return build(game, moves, labels, classify.game_report(game, moves, list(labels.values())))


def mistakes(days: int | None = None, time_class: str | None = None) -> dict:
    """The recurring mistake patterns over the analysed games, newest `days` only when given."""
    time_class = time_class or config.time_class()
    recent = f" AND g.end_time >= now() - INTERVAL {int(days)} DAY" if days else ""
    with db.connect() as con:
        rows = queries.fetch_dicts(
            con.execute(
                f"SELECT m.* FROM mistakes m JOIN games g USING (game_id) WHERE g.time_class = ?{recent}", [time_class]
            )
        )
        reports = f"FROM game_reports r JOIN games g USING (game_id) WHERE g.time_class = ?{recent}"
        n = con.execute(f"SELECT count(*) {reports}", [time_class]).fetchone()[0]
        stories = con.execute(
            f"SELECT r.story, count(*) {reports} GROUP BY r.story ORDER BY count(*) DESC, r.story", [time_class]
        ).fetchall()
    return classify.recurring(rows, n) | {
        "stories": [{"story": s, "title": classify.STORIES[s], "games": c} for s, c in stories],
        "time_class": time_class, "days": days,
    }  # fmt: skip


def thrown_away(limit: int = 3, time_class: str | None = None) -> list[dict]:
    """Games the player was winning and did not win, the biggest drop first, each with the move that did it."""
    time_class = time_class or config.time_class()
    with db.connect() as con:
        rows = queries.fetch_dicts(con.execute(
            "SELECT m.game_id, m.ply, m.move_no, m.san, m.fen_before, m.uci, m.best_san, m.mover_win_before, "
            "m.mover_win_after, m.spent_s, m.clock_s, g.opp_username, g.end_time, g.outcome FROM moves m "
            "JOIN games g USING (game_id) WHERE m.mine AND g.time_class = ? AND g.outcome <> 'W' "
            "AND m.mover_win_before >= 70 AND m.mover_win_after <= 50 "
            "QUALIFY row_number() OVER "
            "(PARTITION BY m.game_id ORDER BY m.mover_win_before - m.mover_win_after DESC) = 1 "
            "ORDER BY m.mover_win_before - m.mover_win_after DESC, m.game_id LIMIT ?", [time_class, limit],
        ))  # fmt: skip
    return rows


def examples(themes: tuple[str, ...], patterns: tuple[str, ...], limit: int = 2) -> dict:
    """The player's costliest mistakes on what a note teaches: by its themes, or by its patterns when it names none."""
    named = [t for t in themes if t not in ("opening", "endgame", "advantage")]
    fits = "list_has_any(list_concat(e.missed_themes, e.allowed_themes), $names)" if named else "m.pattern IN $names"
    try:
        with db.connect() as con:
            rows = queries.fetch_dicts(con.execute(
                "SELECT e.game_id, e.ply, e.move_no, left(e.my_color, 1) AS color, e.san, e.best_san, e.win_before, "
                "e.win_after, g.opp_username FROM events e LEFT JOIN mistakes m USING (event_id) "
                "JOIN games g ON g.game_id = e.game_id "
                f"WHERE {fits} ORDER BY e.loss DESC, e.event_id", {"names": named or list(patterns)},
            ))  # fmt: skip
            analysed = con.execute(f"SELECT count(*) {_REPORTS}").fetchone()[0]
    except db.DatabaseMissingError:
        return {"count": 0, "costliest": []}
    return {
        "count": len(rows), "games": len({r["game_id"] for r in rows}), "of_analysed_games": analysed,
        "costliest": [
            {"game_id": r["game_id"], "ply": r["ply"], "opponent": r["opp_username"], "you_played":
             classify.numbered(r), "better": r["best_san"],
             "win_chance": f"yours went from {whole(r['win_before'])}% to {whole(r['win_after'])}%"}
            for r in rows[:limit]
        ],
    }  # fmt: skip


def freshness() -> dict:
    """How current the data is, so the coach knows when to fetch games before talking about "the last game"."""
    with db.connect() as con:
        newest, analysed = con.execute(
            f"SELECT (SELECT max(end_time) FROM games WHERE rules <> '{STUDY}'), (SELECT max(r.end_time) {_REPORTS})"
        ).fetchone()
        waiting = con.execute(
            "SELECT count(*) FROM games g WHERE g.rules = 'chess' AND g.time_class = $kind "
            "AND g.game_id NOT IN (SELECT game_id FROM game_reports) AND (g.end_time > coalesce("
            "(SELECT max(r.end_time) FROM game_reports r JOIN games a USING (game_id) WHERE a.time_class = $kind), "
            f"TIMESTAMPTZ '1970-01-01') OR g.end_time >= now() - INTERVAL {jobs.REFRESH_DAYS} DAY)",
            {"kind": config.time_class()},
        ).fetchone()[0]
    return {
        "newest_game": queries.iso(newest), "newest_analysed_game": queries.iso(analysed),
        "rapid_games_waiting": waiting, "fetched_at": queries.fetched_at(),
        "running_jobs": [{k: j[k] for k in ("id", "step", "done", "total")} for j in jobs.active()],
    }  # fmt: skip

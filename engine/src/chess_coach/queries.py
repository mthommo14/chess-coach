"""Read-side queries shared by the API and the coach's tools.

Every function opens its own short-lived read-only connection, so a pipeline rebuild can swap coach.duckdb at
any moment between calls.
"""

import contextlib
import json
import re
import secrets
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from pathlib import Path

import duckdb

from chess_coach import catalog, db, openings, published, state
from chess_coach.config import (
    STUDY,
    TIME_CLASSES,
    PlayerNotSetError,
    coach_db,
    coaching,
    hosted,
    level,
    library_db,
    player_name,
    raw_dir,
    site,
    time_class,
    time_zone,
    username,
)

fetch_dicts = db.fetch_dicts
TOP_FEATURES_SHOWN = 5
MOST_DAYS = 30  # with puzzles, of all the time there is


# The name of an opening in the databases as `openings.norm` writes it. Theirs are all spelled as in American English.
NORMED = "regexp_replace(lower(strip_accents({})), '[^a-z0-9]', '', 'g')"


def _has_in_it(name: str) -> str:
    """For LIKE: every name that has this one in it. None has one in letters that are not ours, of which nothing is
    left."""
    return f"%{openings.norm(name) or name}%"


def iso(ts: datetime | None) -> str | None:
    return ts.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ") if ts else None


def iso_from_seconds(seconds: float) -> str:
    return datetime.fromtimestamp(seconds, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


library_ready = db.library_ready


@contextlib.contextmanager
def library() -> Iterator[duckdb.DuckDBPyConnection | None]:
    """Read-only connection to the Lichess library, or None when it has not been imported."""
    if not library_ready():
        yield None
        return
    con = duckdb.connect(str(library_db()), read_only=True)
    try:
        yield con
    finally:
        con.close()


def library_from() -> int:
    """The rating of the easiest puzzle in the library, without fetching it. 0 where there is no library."""
    if hosted():
        return published.library_from()
    path = library_db()
    return _lowest(path, path.stat().st_mtime_ns) if path.exists() else 0


@lru_cache(maxsize=1)  # closing the file can take DuckDB a second
def _lowest(path: Path, _changed: int) -> int:
    with contextlib.closing(duckdb.connect(str(path), read_only=True)) as con:
        return con.execute("SELECT min(rating) FROM puzzles").fetchone()[0] or 0


# ---------- counts and profile ----------


def counts() -> dict:
    out = {"games": 0, "analysed_games": 0, "error_events": 0, "clusters": 0, "my_puzzles": 0, "library_puzzles": 0}
    with contextlib.suppress(db.DatabaseMissingError), db.connect() as con:
        out["games"] = con.execute("SELECT count(*) FROM games WHERE rules <> ?", [STUDY]).fetchone()[0]
        out["analysed_games"] = con.execute(
            "SELECT count(DISTINCT m.game_id) FROM moves m JOIN games g USING (game_id) WHERE g.rules <> ?",
            [STUDY],
        ).fetchone()[0]
        out["error_events"] = con.execute("SELECT count(*) FROM events").fetchone()[0]
        out["clusters"] = con.execute("SELECT count(*) FROM clusters WHERE listed").fetchone()[0]
        out["my_puzzles"] = con.execute("SELECT count(*) FROM puzzles").fetchone()[0]
    if hosted():  # only counted here: fetching it is left to what needs it
        out["library_puzzles"] = published.library_puzzles()
        return out
    with library() as lib:
        if lib is not None:
            out["library_puzzles"] = int(lib.execute("SELECT value FROM meta WHERE key = 'row_count'").fetchone()[0])
    return out


def cluster_titles() -> dict[int, str]:
    with db.connect() as con:
        return dict(con.execute("SELECT cluster_id, title FROM clusters").fetchall())


def clusters() -> list[dict]:
    """Listed clusters in the API's Cluster shape, largest share of loss first."""
    with db.connect() as con:
        rows = fetch_dicts(
            con.execute(
                """
                SELECT c.*, (SELECT count(*) FROM puzzles p WHERE p.cluster_id = c.cluster_id) AS puzzle_count
                FROM clusters c WHERE listed ORDER BY share_of_loss DESC, cluster_id
                """
            )
        )
        feats = fetch_dicts(con.execute("SELECT * FROM cluster_features ORDER BY cluster_id, rank"))
    out = []
    for r in rows:
        top = [f for f in feats if f["cluster_id"] == r["cluster_id"]][:TOP_FEATURES_SHOWN]
        out.append(
            {
                "id": r["cluster_id"],
                "title": r["title"],
                "summary": r["summary"] or "",
                "advice": r["advice"] or "",
                "events": r["events"],
                "games": r["games"],
                "share_of_loss": r["share_of_loss"],
                "top_features": [{"feature": f["feature"], "share": f["share"], "lift": f["lift"]} for f in top],
                "puzzle_count": r["puzzle_count"],
            }
        )
    return out


def fetched_at() -> str | None:
    """When the player's games were last fetched."""
    path = raw_dir() / "stats.json"
    return iso_from_seconds(path.stat().st_mtime) if path.exists() else None


def rating_of(kind: str) -> int | None:
    """The player's newest rating at one kind of game, as their site gives it. None too before anybody is set up."""
    try:
        if not username():
            return None
    except PlayerNotSetError:
        return None
    path = raw_dir() / "stats.json"
    if path.exists():
        with contextlib.suppress(KeyError, ValueError, TypeError):
            return int(json.loads(path.read_text(encoding="utf-8"))[f"chess_{kind}"]["last"]["rating"])
    return _in_their_games(kind)[0]


def _in_their_games(kind: str) -> tuple[int | None, int]:
    """The rating in the player's newest game of one kind, and how many rated ones are here."""
    by_kind = {}
    with contextlib.suppress(db.DatabaseMissingError, OSError):  # Windows may hold it while it is replaced
        by_kind = _by_kind(coach_db(), coach_db().stat().st_mtime_ns)
    return by_kind.get(kind, (None, 0))


@lru_cache(maxsize=64)
def _by_kind(_file: Path, _built: int) -> dict[str, tuple[int | None, int]]:
    """Kept until the data is rebuilt: the coach asks for the player's level many times in one answer. Each player has
    a file of their own, so it is part of what is kept."""
    with db.connect() as con:
        rows = con.execute(
            "SELECT time_class, first(my_rating ORDER BY end_time DESC), count(*) FILTER (rated) FROM games GROUP BY 1"
        ).fetchall()
    return {kind: (rating, games) for kind, rating, games in rows}


def rapid_rating() -> int | None:
    return rating_of("rapid")


def rating() -> dict | None:
    """The rating that says most about the player: at what they play most, or at the slowest kind they have one in."""
    for kind in dict.fromkeys((time_class(), *TIME_CLASSES)):
        if value := rating_of(kind):
            return {"site": site(), "time_class": kind, "value": value}
    return None


def rated_games(kind: str) -> int:
    """How many rated games of one kind are here, which is what the rating at it rests on."""
    return _in_their_games(kind)[1]


def player() -> dict:
    with db.connect() as con:
        n, first, last = con.execute(
            "SELECT count(DISTINCT m.game_id), min(g.end_time), max(g.end_time) "
            "FROM (SELECT DISTINCT game_id FROM moves) m JOIN games g USING (game_id) WHERE g.time_class = ?",
            [time_class()],
        ).fetchone()
    return {
        "username": username(),
        "name": player_name(),
        "rapid_rating": rapid_rating(),
        "level": level().as_dict(),
        "analysed_games": n,
        "analysed_from": iso(first),
        "analysed_to": iso(last),
    }


def top_openings(limit: int = 5) -> list[dict]:
    """His most played openings (by family) among the analysed games, with game counts."""
    from chess_coach.events import opening_family

    with db.connect() as con:
        rows = con.execute(
            "SELECT g.opening, count(*) FROM (SELECT DISTINCT game_id FROM moves) m JOIN games g USING (game_id) "
            "WHERE g.opening IS NOT NULL AND g.rules = 'chess' GROUP BY g.opening"
        ).fetchall()
    families: dict[str, int] = {}
    for opening, n in rows:
        fam = opening_family(opening)
        families[fam] = families.get(fam, 0) + n
    ranked = sorted(families.items(), key=lambda kv: (-kv[1], kv[0]))[:limit]
    return [{"opening_family": f, "games": n} for f, n in ranked]


ENOUGH_GAMES = 10  # fewer that began the same way say nothing
MOST_BEGINNINGS = 8


def beginnings(kind: str) -> list[dict]:
    """The player's games of one kind by the moves they began with, the most played first: two moves for their games as
    Black, three as White. The names cannot be counted for this, because games that began with quite different moves
    get the same one."""
    with db.connect() as con:
        if not con.execute("SELECT 1 FROM information_schema.tables WHERE table_name = 'opening_moves'").fetchone():
            return []
        return fetch_dicts(con.execute(
            "WITH begun AS (SELECT game_id, max(san) FILTER (ply = 1) AS a, max(san) FILTER (ply = 2) AS b, "
            "max(san) FILTER (ply = 3) AS c, list(uci ORDER BY ply) AS ucis "
            "FROM opening_moves WHERE ply < 4 GROUP BY game_id) "
            "SELECT my_color, CASE my_color WHEN 'b' THEN '1.' || a || ' ' || b "
            "ELSE '1.' || a || ' ' || b || ' 2.' || c END AS moves, "
            "ucis[:CASE my_color WHEN 'b' THEN 2 ELSE 3 END] AS ucis, count(*) AS games, "
            "count(*) FILTER (outcome = 'W') AS won, count(*) FILTER (outcome = 'D') AS drew, "
            "count(*) FILTER (outcome = 'L') AS lost, "
            "100 * avg(CASE outcome WHEN 'W' THEN 1 WHEN 'D' THEN 0.5 ELSE 0 END) AS score "
            "FROM games JOIN begun USING (game_id) WHERE time_class = ? AND outcome IS NOT NULL "
            "GROUP BY ALL ORDER BY games DESC, score DESC",
            [kind],
        ))  # fmt: skip


def by_first_moves() -> dict | None:
    """How the player scores by the moves their games began with, in the kind of game they play most. None when no
    beginning has enough games."""
    kind = time_class()
    rows = beginnings(kind)

    def side(color: str) -> list[dict]:
        found = [
            {"moves": r["moves"], "games": r["games"], "score_pct": round(r["score"])}
            for r in rows
            if r["my_color"] == color and r["moves"] and r["games"] >= ENOUGH_GAMES
        ]
        return found[:MOST_BEGINNINGS]

    white, black = side("w"), side("b")
    if not white and not black:
        return None
    return {
        "what": f"all {sum(r['games'] for r in rows)} {kind} games, analysed or not; a draw counts half",
        "as_white": white,
        "as_black": black,
        "note": "Under 30 games a score can be luck: say how many games it is. The moves are theirs and the other "
        "side's; only the player's own are their choice.",
    }


# Chess.com writes opening names without apostrophes or hyphens ("Kings Pawn", "Caro Kann").
_READABLE = {"Kings": "King's", "Queens": "Queen's", "Bishops": "Bishop's", "Alekhines": "Alekhine's",
             "Petrovs": "Petrov's", "Owens": "Owen's", "Birds": "Bird's", "Larsens": "Larsen's"}  # fmt: skip
_GENERIC_END = ("Opening", "Defense", "Game")


def readable_family(family: str) -> str:
    """'Kings Pawn Opening' -> "King's Pawn", 'Caro Kann Defense' -> 'Caro-Kann', 'Bishops Opening' -> "Bishop's
    Opening": the name a player would say."""
    words = [_READABLE.get(w, w) for w in family.split()]
    text = " ".join(words).replace("Caro Kann", "Caro-Kann")
    for end in _GENERIC_END:
        stem = text.removesuffix(f" {end}")
        if stem != text and not stem.endswith("'s"):
            return stem
    return text


_MOVE_TAIL = re.compile(r"\s+\d+\..*$")


def readable_opening(opening: str | None) -> str | None:
    """'Petrovs Defense Classical Variation 3.d3 Nc6' -> "Petrov's Defense: Classical Variation"."""
    from chess_coach.events import opening_family

    name = _MOVE_TAIL.sub("", opening or "")
    if name in ("", "Undefined"):
        return None
    family = opening_family(name)
    rest = name[len(family) :].strip()

    def words(text: str) -> str:
        text = " ".join(_READABLE.get(w, w) for w in text.split())
        return text.replace("Caro Kann", "Caro-Kann").replace("Van t ", "Van 't ")

    return f"{words(family)}: {words(rest)}" if rest else words(family)


def suggestions(cl: list[dict], openings: list[dict]) -> list[str]:
    """3 or 4 starter prompts for the empty chat screen, worded the way the player would ask, from his data:
    his most played opening, and his endgame or opening cluster when he has one."""
    out = ["10 puzzles on my biggest weakness"]
    if openings:
        out.append(f"10 puzzles from my {readable_family(openings[0]['opening_family'])} games")
    phases = {f["feature"] for c in cl for f in c["top_features"][:1]}
    if "phase_endgame" in phases:
        out.append("Why do I keep losing endgames?")
    elif "phase_opening" in phases:
        out.append("Why do I go wrong in the opening?")
    else:
        out.append("What should I work on this week?")
    out.append("How have my recent games gone?")
    return out[:4]


# For somebody whose games say nothing yet, by how well they play.
_FIRST_SUGGESTIONS = {
    "new": ["Show me how the pieces move", "What is checkmate?", "Teach me the first moves of a game",
            "Play a game with me and help me"],
    "beginner": ["Teach me how to stop losing pieces", "What should I do in the first ten moves?",
                 "Give me 5 easy puzzles", "Show me the simplest checkmates"],
    "club": ["Give me 10 puzzles", "Teach me an opening for White", "How do I win a pawn endgame?",
             "What should I work on this week?"],
    "strong": ["Give me 10 hard puzzles", "Teach me a sharp opening for Black",
               "Which rook endgames do I have to know?", "How do I play against an isolated pawn?"],
}  # fmt: skip


def profile() -> dict:
    cl, who = clusters(), player()
    found = suggestions(cl, top_openings(3))
    if not who["analysed_games"]:
        found = _FIRST_SUGGESTIONS.get(who["level"]["name"], _FIRST_SUGGESTIONS["strong"])
    return {"player": who, "clusters": cl, "suggestions": found}


def kpi_summary() -> dict:
    from chess_coach import kpis

    rep = kpis.compute()
    earlier, later = ("benchmark", "since_benchmark") if rep.benchmark else ("games_before", "last_games")
    note = f"About {kpis.MIN_GAMES} games are needed before calling a change; a single game is noise."
    if not rep.benchmark:
        note += f" This player has no benchmark: last_games are the last {kpis.MIN_GAMES}, games_before all the others."
    return {
        earlier: {"games": len(rep.before), **kpis.summary(rep.before)} if rep.before else None,
        later: {"games": len(rep.recent), **kpis.summary(rep.recent)} if rep.recent else None,
        "note": note,
        "coaching_focus": coaching().focus,
    }


def by_time_spent() -> dict:
    """How often a move goes wrong by the time the player spent on it, after the opening and while the game is open."""
    with db.connect() as con:
        rows = fetch_dicts(con.execute(
            "SELECT CASE WHEN m.spent_s < 3 THEN 'under 3 s' WHEN m.spent_s < 10 THEN '3 to 10 s' "
            "WHEN m.spent_s < 30 THEN '10 to 30 s' ELSE '30 s or more' END AS spent, min(m.spent_s) AS low, "
            "count(*) AS moves, count(DISTINCT m.game_id) AS games, "
            "round(100.0 * count(*) FILTER (m.loss >= 0.10) / count(*), 1) AS went_wrong_pct, "
            "round(100.0 * count(*) FILTER (g.outcome = 'W') / sum(count(*) FILTER (g.outcome = 'W')) OVER (), 1) "
            "AS share_of_moves_in_wins, "
            "round(100.0 * count(*) FILTER (g.outcome = 'L') / sum(count(*) FILTER (g.outcome = 'L')) OVER (), 1) "
            "AS share_of_moves_in_losses "
            "FROM moves m JOIN games g USING (game_id) WHERE m.mine AND g.time_class = ? AND m.move_no > 8 "
            "AND m.spent_s IS NOT NULL AND m.mover_win_before BETWEEN 15 AND 85 GROUP BY 1 ORDER BY low",
            [time_class()],
        ))  # fmt: skip
    return {
        "what": f"analysed {time_class()} games, from move 9, while the win chance was 15 to 85",
        "bands": [{k: v for k, v in r.items() if k != "low"} for r in rows],
    }


# ---------- puzzles ----------


def get_puzzles(ids: list[str]) -> dict[str, dict]:
    """Puzzles by id from both sources, in the API's Puzzle shape; unknown ids are left out."""
    out: dict[str, dict] = {}
    mine = [i for i in ids if i.startswith("mine:")]
    lich = [i.removeprefix("lichess:") for i in ids if i.startswith("lichess:")]
    if mine:
        with db.connect() as con:
            titles = dict(con.execute("SELECT cluster_id, title FROM clusters").fetchall())
            for row in fetch_dicts(con.execute("SELECT * FROM puzzles WHERE list_contains(?, id)", [mine])):
                out[row["id"]] = catalog.mine_to_api(row, titles)
    if lich:
        with library() as lib:
            if lib is not None:
                rows = fetch_dicts(lib.execute("SELECT * FROM puzzles WHERE list_contains(?, puzzle_id)", [lich]))
                out |= {p["id"]: p for p in _from_library(rows)}
    return out


def _from_library(rows: list[dict]) -> list[dict]:
    from chess_coach import level  # only now: it reads the rating from here

    if not rows:
        return []
    name = level.current().name
    return [catalog.library_to_api(row, strong=name in level.STRONG, new=name == "new") for row in rows]


# The ids in a list are left out, and may be thousands: `list_contains` goes through them all for each puzzle.
NONE_OF = "{} NOT IN (SELECT unnest(?::VARCHAR[]))"
ORDERS = {
    "recent": "ended_at DESC, id",
    "fewest_safe_moves": "safe_moves NULLS LAST, safe_moves / legal_moves NULLS LAST, ended_at DESC, id",
}


def search_my_puzzles(
    cluster: int | None = None,
    themes: list[str] | None = None,
    opening: str | None = None,
    phase: str | None = None,
    flavour: str | None = None,
    exclude_solved: bool = True,
    limit: int = 10,
    order: str = "recent",
    pattern: str | None = None,
    without: frozenset[str] = frozenset(),
) -> list[dict]:
    """His puzzles matching the filters, each as {"puzzle": Puzzle, "safe_moves": n, "legal_moves": n}. Those whose ids
    are in `without` are left out.

    `order` is "recent" (newest game first) or "fewest_safe_moves" (hardest safe-move puzzles first: fewest
    acceptable moves, then the smallest share of legal moves; tactics, which have no count, come last).
    """
    if order not in ORDERS:
        raise ValueError(f"order must be one of {', '.join(ORDERS)}")
    where, params = ["TRUE"], []
    if cluster is not None:
        where.append("cluster_id = ?")
        params.append(cluster)
    if themes:
        where.append("list_has_all(themes, ?)")
        params.append(themes)
    if opening:
        names = (NORMED.format(f"coalesce({column}, '')") for column in ("opening", "opening_family"))
        where.append(f"({' OR '.join(f'{name} LIKE ?' for name in names)})")
        params += [_has_in_it(opening)] * 2
    if phase:
        where.append("phase = ?")
        params.append(phase)
    if flavour:
        where.append("flavour = ?")
        params.append(flavour)
    if pattern:
        where.append("event_id IN (SELECT event_id FROM mistakes WHERE pattern = ?)")
        params.append(pattern)
    left_out = without | state.solved_ids() if exclude_solved else without
    if left_out:
        where.append(NONE_OF.format("id"))
        params.append(sorted(left_out))
    params.append(max(1, min(limit, 100)))
    with db.connect() as con:
        titles = dict(con.execute("SELECT cluster_id, title FROM clusters").fetchall())
        rows = fetch_dicts(
            con.execute(
                f"SELECT * FROM puzzles WHERE {' AND '.join(where)} ORDER BY {ORDERS[order]} LIMIT ?",
                params,
            )
        )
    return [
        {"puzzle": catalog.mine_to_api(r, titles), "safe_moves": r["safe_moves"], "legal_moves": r["legal_moves"]}
        for r in rows
    ]


def search_library(
    themes: list[str] | None = None,
    opening: str | None = None,
    rating_min: int | None = None,
    rating_max: int | None = None,
    min_popularity: int | None = None,
    exclude_attempted: bool = True,
    limit: int = 10,
    salt: str | None = None,
) -> tuple[list[dict], int]:
    """Random library puzzles within the filter (a new random order on every call). Returns (puzzles, matches)."""
    where, params = ["TRUE"], []
    if themes:
        where.append("list_has_all(themes, ?)")
        params.append(themes)
    if opening:
        where.append(f"len(list_filter(opening_tags, lambda t: {NORMED.format('t')} LIKE ?)) > 0")
        params.append(_has_in_it(opening))
    if rating_min is not None:
        where.append("rating >= ?")
        params.append(rating_min)
    if rating_max is not None:
        where.append("rating <= ?")
        params.append(rating_max)
    if min_popularity is not None:
        where.append("popularity >= ?")
        params.append(min_popularity)
    if exclude_attempted:
        tried = sorted(i.removeprefix("lichess:") for i in state.attempted_ids() if i.startswith("lichess:"))
        if tried:
            where.append(NONE_OF.format("puzzle_id"))
            params.append(tried)
    cond = " AND ".join(where)
    with library() as lib:
        if lib is None:
            return [], 0
        # One pass over the millions of puzzles for both the number and the choice. The chosen few are then read by id.
        total, ids = lib.execute(
            f"SELECT count(*), min_by(puzzle_id, hash(puzzle_id || ?), {max(1, min(limit, 100))}) "
            f"FROM puzzles WHERE {cond}",
            [salt or secrets.token_hex(8), *params],
        ).fetchone()
        marks = ", ".join("?" * len(ids or []))
        rows = fetch_dicts(lib.execute(f"SELECT * FROM puzzles WHERE puzzle_id IN ({marks})", ids)) if ids else []
    rows.sort(key=lambda r: ids.index(r["puzzle_id"]))
    return _from_library(rows), total


def library_by_tags(
    tags: list[str], solver: str, rating_min: int, rating_max: int, min_popularity: int, limit: int, salt: str
) -> list[dict]:
    """Library puzzles with any of these exact opening tags, solved as `solver` ('white' or 'black'), not yet
    attempted, in a random order fixed by `salt`."""
    # Lichess's FEN is the position before the opponent's move, so the solver is the side not to move in it.
    to_move = "b" if solver == "white" else "w"
    tried = sorted(i.removeprefix("lichess:") for i in state.attempted_ids() if i.startswith("lichess:"))
    with library() as lib:
        if lib is None:
            return []
        rows = fetch_dicts(
            lib.execute(
                "SELECT * FROM puzzles WHERE list_has_any(opening_tags, ?) AND split_part(fen, ' ', 2) = ? "
                f"AND rating BETWEEN ? AND ? AND popularity >= ? AND {NONE_OF.format('puzzle_id')} "
                "ORDER BY hash(puzzle_id || ?) LIMIT ?",
                [tags, to_move, rating_min, rating_max, min_popularity, tried, salt, max(1, min(limit, 100))],
            )
        )
    return _from_library(rows)


def my_puzzles_in_games(game_ids: list[str], limit: int) -> list[dict]:
    """His puzzles from these games, newest game first."""
    if not game_ids:
        return []
    with db.connect() as con:
        titles = dict(con.execute("SELECT cluster_id, title FROM clusters").fetchall())
        rows = fetch_dicts(
            con.execute(
                "SELECT * FROM puzzles WHERE list_contains(?, game_id) ORDER BY ended_at DESC, id LIMIT ?",
                [game_ids, max(1, min(limit, 100))],
            )
        )
    return [catalog.mine_to_api(r, titles) for r in rows]


def list_openings(query: str, limit: int = 15) -> dict:
    """Opening names matching `query` in his games and in the library, with counts."""
    pattern = _has_in_it(query)
    with db.connect() as con:
        mine = fetch_dicts(
            con.execute(
                f"""
                SELECT opening, count(*) AS games,
                       count(*) FILTER (WHERE game_id IN (SELECT game_id FROM moves)) AS analysed_games
                FROM games
                WHERE time_class = ? AND {NORMED.format("coalesce(opening, '')")} LIKE ?
                GROUP BY opening ORDER BY games DESC, opening LIMIT ?
                """,
                [time_class(), pattern, limit],
            )
        )
        puzzles = fetch_dicts(
            con.execute(
                f"""
                SELECT opening_family, count(*) AS puzzles FROM puzzles
                WHERE {NORMED.format("coalesce(opening, '')")} LIKE ?
                GROUP BY opening_family ORDER BY puzzles DESC LIMIT ?
                """,
                [pattern, limit],
            )
        )
    lib_rows: list[dict] = []
    with library() as lib:
        if lib is not None:
            lib_rows = fetch_dicts(
                lib.execute(
                    f"SELECT tag, puzzles FROM openings WHERE {NORMED.format('tag')} LIKE ? "
                    "ORDER BY puzzles DESC LIMIT ?",
                    [pattern, limit],
                )
            )
    library_matches = [
        {"opening": catalog.readable_opening(r["tag"]), "tag": r["tag"], "puzzles": r["puzzles"]} for r in lib_rows
    ]
    return {"my_games": mine, "my_puzzles_by_family": puzzles, "library": library_matches}


# ---------- puzzle sets ----------


def puzzle_set(set_id: str) -> dict | None:
    """A set with its puzzles, refreshed from the databases when possible, else from the stored snapshot."""
    summary = state.get_set_summary(set_id)
    if summary is None:
        return None
    snapshots = state.get_set_items(set_id)
    fresh: dict[str, dict] = {}
    with contextlib.suppress(db.DatabaseMissingError, duckdb.Error):
        fresh = get_puzzles([p["id"] for p in snapshots])
    return summary | {"puzzles": [fresh.get(p["id"], p) for p in snapshots]}


def puzzles_of(attempts: list[dict]) -> dict[str, dict]:
    """The puzzles these attempts were about, by id. One that is in no database any more comes from its set."""
    known: dict[str, dict] = {}
    with contextlib.suppress(db.DatabaseMissingError, duckdb.Error):
        known = get_puzzles(sorted({a["puzzle_id"] for a in attempts}))
    for set_id in {a["set_id"] for a in attempts if a["puzzle_id"] not in known and a["set_id"]}:
        for p in state.get_set_items(set_id):
            known.setdefault(p["id"], p)
    return known


def training_history(days: int | None = None) -> dict:
    """Attempts and first-try success rate by theme, cluster and day: of the last `days` days, or of all time."""
    rows, zone = state.attempts(), time_zone()
    lesson_part = lesson_history()

    def day_of(attempt: dict) -> date:
        return datetime.fromisoformat(attempt["created_at"]).astimezone(zone).date()

    when = f"in the last {days} days" if days else "of all time"
    if rows and days:
        first = datetime.now(zone).date() - timedelta(days - 1)
        rows = [r for r in rows if day_of(r) >= first]
        if not rows:
            return {"attempts": 0, "period": when, "lessons": lesson_part, "summary": f"No puzzle attempts {when}"}
    if not rows:
        return {"attempts": 0, "lessons": lesson_part, "summary": "No puzzle attempts recorded yet."}
    known = puzzles_of(rows)

    def bucket() -> dict:
        return {"attempts": 0, "solved": 0, "good_move": 0, "skipped": 0, "first_try": 0}

    by_theme: dict[str, dict] = {}
    by_cluster: dict[str, dict] = {}
    by_day: dict[str, dict] = {}
    by_source: dict[str, dict] = {}
    in_all: dict[str, dict] = {}
    for r in rows:
        p = known.get(r["puzzle_id"], {})
        keys = [
            *((by_theme, t) for t in p.get("themes", [])),
            (by_cluster, p["cluster"]["title"] if p.get("cluster") else "none"),
            (by_day, f"{day_of(r)}"),
            (by_source, r["puzzle_id"].split(":", 1)[0]),
            (in_all, "all"),
        ]
        for table, key in keys:
            b = table.setdefault(key, bucket())
            b["attempts"] += 1
            b["solved"] += r["result"] == "solved"
            b["good_move"] += r["result"] == "good"
            b["skipped"] += r["result"] == "skipped"
            b["first_try"] += bool(r["first_try"])

    def finish(table: dict, top: int | None = None) -> list[dict]:
        items = sorted(table.items(), key=lambda kv: (-kv[1]["attempts"], kv[0]))[:top]
        return [{"key": k, **v, "first_try_rate": rate(v)} for k, v in items]

    def rate(counted: dict) -> float | None:
        # A good move that is not the answer is neither right nor wrong, and one that was skipped says nothing.
        judged = counted["attempts"] - counted["good_move"] - counted["skipped"]
        return round(counted["first_try"] / judged, 2) if judged else None

    every = in_all["all"]
    return {
        "period": when,
        "attempts": every["attempts"],
        "good_move": every["good_move"],
        "skipped": every["skipped"],
        "first_try_rate": rate(every),
        "by_source": finish(by_source),
        "by_cluster": finish(by_cluster),
        "by_theme": finish(by_theme, 15),
        "by_day": sorted(finish(by_day), key=lambda d: d["key"])[-(days or MOST_DAYS) :],
        "time_zone": zone.key,
        "lessons": lesson_part,
        "summary": f"{every['attempts']} attempts{f' {when}' if days else ''}, {every['first_try']} solved first try",
    }


def lesson_history() -> list[dict]:
    """His opening lessons and the drills he finished in each, line by line, newest lesson first."""
    drills = state.lesson_drills()
    out = []
    for summary in state.list_lessons():
        lesson = state.get_lesson(summary["id"])
        if lesson is None:
            continue
        mine = [d for d in drills if d["lesson_id"] == summary["id"] and d["completed"]]
        out.append({
            "id": summary["id"], "title": summary["title"], "opening": summary["opening"]["name"],
            "side": summary["side"], "created_at": summary["created_at"],
            "drills": len(mine), "last_drill_at": mine[-1]["created_at"] if mine else None,
            "lines": [{"id": ln["id"], "name": ln["name"], "drills": ln["drills"],
                       "last_mistakes": ln["last_mistakes"]} for ln in lesson["lines"]],
            "puzzle_set_id": summary["puzzle_set_id"],
        })  # fmt: skip
    return out

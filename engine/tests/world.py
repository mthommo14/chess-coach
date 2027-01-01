"""A small but complete data directory for API and coach tests: two games, one event, clusters, three own puzzles
and a three-puzzle Lichess library."""

from datetime import UTC, datetime

import polars as pl
import zstandard

from chess_coach import config, db, library, openings, puzzles, schemas

BEFORE = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3"
FEN = "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4"
END = datetime(2026, 11, 2, 3, 0, tzinfo=UTC)
START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
# 3.Qxe5+ takes a pawn and loses the queen to 3...Nxe5.
HANGS = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"

LIBRARY_HEADER = "PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags,DailyDate"
LIBRARY_ROWS = [
    (
        "00sHx",
        "q3k1nr/1pp1nQpp/3p4/1P2p3/4P3/B1PP1b2/B5PP/5K2 b k - 0 17",
        "e8d7 a2e6 d7d8 f7f8",
        "1760",
        "80",
        "83",
        "72",
        "mate mateIn2 middlegame short",
        "https://lichess.org/yyznGmXs/black#34",
        "",
        "1619447610905",
    ),
    (
        "tst01",
        BEFORE,
        "g8f6 h5f7",
        "900",
        "75",
        "95",
        "1000",
        "mate mateIn1 opening oneMove",
        "https://lichess.org/x",
        "Kings_Pawn_Game Kings_Pawn_Game_Wayward_Queen_Attack",
        "",
    ),
    (
        "tst02",
        "rnbqkbnr/ppppp1pp/5p2/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq - 0 2",
        "g7g5 d1h5",
        "650",
        "75",
        "90",
        "800",
        "mate mateIn1 opening oneMove kingsideAttack",
        "https://lichess.org/y",
        "Queens_Pawn_Game",
        "",
    ),
]
LIBRARY_CSV = "\n".join([LIBRARY_HEADER, *(",".join(r) for r in LIBRARY_ROWS)]) + "\n"


def refused(reply, status: int, code: str) -> str:
    """The request was turned down like this. Returns what the player is told."""
    assert (reply.status_code, reply.json()["error"]["code"]) == (status, code), reply.text
    return reply.json()["error"]["message"]


def board_json(**kw) -> dict:
    """The board as the app sends it (docs/api.md, BoardState): a free board at the start, changed by `kw`."""
    base = {
        "mode": "free", "event_id": None, "puzzle": None, "lesson": None, "game": None, "orientation": "white",
        "start_fen": START, "moves": [], "fen": START, "answer": None,
    }  # fmt: skip
    return base | kw


def opening_book(line: str = "C25\tVienna Game\t1. e4 e5 2. Nc3") -> None:
    """An opening book with this one line in it, as it is downloaded and read."""
    openings.openings_dir().mkdir()
    for part in openings.PARTS:
        (openings.openings_dir() / f"{part}.tsv").write_text(f"eco\tname\tpgn\n{line}\n")
    openings.import_book()


def event(**kw) -> dict:
    base = {c: None for c in schemas.EVENTS} | {
        "event_id": "1:7", "game_id": "1", "ply": 7, "move_no": 4, "end_time": END, "my_color": "white",
        "kind": "missed_chance", "fen_before": FEN, "uci": "h5f3", "san": "Qf3", "best_uci": "h5f7",
        "best_san": "Qxf7#", "best_line": "Qxf7#", "punish_line": "Nd4 Qd3", "loss": 0.45, "cls": "Blunder",
        "win_before": 84.0, "win_after": 55.0, "cp_before": 9999, "cp_after": 40, "prev_fen": BEFORE,
        "prev_uci": "g8f6", "prev_san": "Nf6", "prev_loss": 0.6, "phase": "opening", "standing": "winning",
        "missed_themes": ["mate", "mateIn1"], "allowed_themes": [], "opening_family": "Kings Pawn Opening",
        "opening": "Kings Pawn Opening Wayward Queen Attack", "features": ["best_is_mate", "kind_missed_chance"],
        "cluster_id": 1,
    }  # fmt: skip
    return base | kw


def build(data_dir, opponent: str = "opp", outcome: str = "W") -> None:
    """The data of whoever `config.playing_as` names. The game ids are always the same; `opponent` tells them apart."""
    pq = config.parquet_dir()
    pq.mkdir(parents=True, exist_ok=True)
    games = [
        {c: None for c in schemas.GAMES}
        | {
            "game_id": gid,
            "url": f"https://www.chess.com/game/live/{gid}",
            "end_time": END,
            "time_class": "rapid",
            "rules": "chess",
            "my_result": "win",
            "my_color": "w",
            "my_rating": 1134,
            "opp_username": f"{opponent}{gid}",
            "opp_rating": 1150,
            "outcome": outcome,
            "eco": "C20",
            "opening": "Kings Pawn Opening Wayward Queen Attack",
            "pgn": "1. e4 e5 *",
        }
        for gid in ("1", "2")
    ]
    pl.DataFrame(games, schema=schemas.GAMES).write_parquet(config.games_parquet())
    moves = [
        {c: None for c in schemas.MOVES}
        | {"game_id": "1", "ply": p, "mine": p % 2 == 1, "color": "w" if p % 2 else "b", "move_no": 1,
           "cls": "Best", "loss": 0.0,
           "mover_win_before": 50.0, "mover_win_after": 50.0, "non_pawn": 62, "depth": 18,
           "eval_before_cp": 0, "eval_after_cp": 0,
           "accuracy": 100.0,
           "san": san, "uci": uci, "best_san": san, "best_uci": uci, "clock_s": 300.0, "spent_s": 5.0,
           "fen_before": fen}
        for p, san, uci, fen in ((1, "e4", "e2e4", START), (2, "e5", "e7e5", AFTER_E4))
    ]  # fmt: skip
    pl.DataFrame(moves, schema=schemas.MOVES).write_parquet(config.moves_parquet())
    ev = pl.DataFrame([event()], schema=schemas.EVENTS)
    ev.write_parquet(pq / "events.parquet")
    clusters = [
        {"cluster_id": 1, "title": "Missed mates", "summary": "You miss mates.", "advice": "Look for checks.",
         "fallback_title": "Missed mates", "labelled_by": "claude", "events": 20, "games": 9, "share_of_loss": 0.7,
         "listed": True},
        {"cluster_id": 2, "title": "Slow endgames", "summary": None, "advice": None, "fallback_title": "Slow endgames",
         "labelled_by": "fallback", "events": 16, "games": 8, "share_of_loss": 0.2, "listed": True},
        {"cluster_id": 0, "title": "Other errors", "summary": None, "advice": None, "fallback_title": "Other errors",
         "labelled_by": "fallback", "events": 3, "games": 3, "share_of_loss": 0.1, "listed": False},
    ]  # fmt: skip
    pl.DataFrame(clusters, schema=schemas.CLUSTERS).write_parquet(pq / "clusters.parquet")
    feats = [{"cluster_id": 1, "rank": 1, "feature": "best_is_mate", "share": 0.9, "lift": 3.2},
             {"cluster_id": 2, "rank": 1, "feature": "phase_endgame", "share": 1.0, "lift": 4.0}]  # fmt: skip
    pl.DataFrame(feats, schema=schemas.CLUSTER_FEATURES).write_parquet(pq / "cluster_features.parquet")
    game = games[0]
    c_missed, c_refute, c_safe = puzzles.candidates(ev)
    rows = [
        puzzles.build(c_missed, {"ok": True, "cp": 9999, "line": ["h5f7"]}, game, 1),
        puzzles.build(c_refute, {"ok": True, "cp": 250, "line": ["c6d4"]}, game, 1),
        puzzles.build(
            c_safe,
            {
                "ok": True,
                "acceptable": [["h5f7", 100.0], ["d2d3", 96.0]],
                "played_win": 55.0,
                "legal": 40,
                "played_pv": ["c6d4"],
            },
            game,
            1,
        ),
    ]
    pl.DataFrame(rows, schema=schemas.PUZZLES).write_parquet(pq / "puzzles.parquet")
    db.build()
    if config.library_db().exists():  # which all players share
        return
    library.csv_path().parent.mkdir(parents=True, exist_ok=True)
    library.csv_path().write_bytes(zstandard.ZstdCompressor().compress(LIBRARY_CSV.encode()))
    library.import_csv()

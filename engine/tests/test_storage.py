import json
import os
import random
import sqlite3
import threading
import time
from datetime import UTC, datetime

import duckdb
import polars as pl
import pytest

from chess_coach import config, db, schemas, state


def _write_games(n: int) -> None:
    config.parquet_dir().mkdir(parents=True, exist_ok=True)
    rows = [
        {
            "game_id": str(i),
            "url": f"https://www.chess.com/game/live/{i}",
            "end_time": datetime(2026, 11, 1, tzinfo=UTC),
        }
        for i in range(n)
    ]
    pl.DataFrame(rows).cast({"end_time": pl.Datetime("us", "UTC")}).select(
        [
            pl.col(c) if c in ("game_id", "url", "end_time") else pl.lit(None, t).alias(c)
            for c, t in schemas.GAMES.items()
        ]
    ).write_parquet(config.games_parquet())


def test_build_without_parquet_creates_empty_tables(data_dir):
    counts = db.build()
    assert set(counts) == {
        "games",
        "moves",
        "events",
        "clusters",
        "cluster_features",
        "cluster_selection",
        "puzzles",
        "opening_moves",
        "mistakes",
        "game_reports",
        "brilliants",
    }
    assert set(counts.values()) == {0}
    with db.connect() as con:
        cols = [r[0] for r in con.execute("DESCRIBE events").fetchall()]
    assert "features" in cols and "cluster_id" in cols


def test_rebuild_then_read(data_dir):
    _write_games(3)
    assert db.build()["games"] == 3
    with db.connect() as con:
        assert con.execute("SELECT count(*) FROM games").fetchone()[0] == 3
        built_at = con.execute("SELECT value FROM meta WHERE key = 'built_at'").fetchone()[0]
    assert built_at.endswith("Z")

    _write_games(5)
    assert db.build()["games"] == 5
    with db.connect() as con:
        assert con.execute("SELECT count(*) FROM games").fetchone()[0] == 5
    leftovers = [p.name for p in data_dir.iterdir() if ".build-" in p.name]
    assert leftovers == []


def test_connections_are_read_only(data_dir):
    db.build()
    with db.connect() as con, pytest.raises(duckdb.Error):
        con.execute("CREATE TABLE x (a INT)")


def test_state_survives_rebuild(data_dir):
    _write_games(2)
    db.build()
    summary = state.create_set("Forks", "Because forks.", [{"id": "mine:1:10:missed_chance", "fen": "x"}])
    state.record_attempt("mine:1:10:missed_chance", "solved", True, 0, 0, 1000, summary["id"])

    _write_games(4)
    db.build()

    sets = state.list_sets()
    assert [s["id"] for s in sets] == [summary["id"]]
    assert sets[0]["count"] == 1 and sets[0]["attempted"] == 1 and sets[0]["solved_first_try"] == 1
    assert state.get_set_items(summary["id"])[0]["id"] == "mine:1:10:missed_chance"


@pytest.mark.skipif(os.name != "nt", reason="only Windows refuses to replace an open file")
def test_rebuild_while_reader_holds_file_fails_clearly_and_keeps_old_db(data_dir):
    _write_games(2)
    db.build()
    _write_games(7)
    with db.connect() as con:
        with pytest.raises(db.DatabaseBusyError, match="run the command again"):
            db.build(retry_seconds=0.5)
        assert con.execute("SELECT count(*) FROM games").fetchone()[0] == 2
    with db.connect() as con:
        assert con.execute("SELECT count(*) FROM games").fetchone()[0] == 2
    assert db.build()["games"] == 7


def test_a_rebuild_gets_its_turn_while_pages_go_on_reading(data_dir):
    """Each reader begins before the one before it is done, so that on Windows the file is never free by itself."""
    _write_games(2)
    db.build()
    _write_games(7)
    over, open_now = threading.Event(), threading.Barrier(4)

    def read() -> None:
        first = True
        while not over.is_set():
            with db.connect() as con:
                if first:
                    open_now.wait(10)
                    first = False
                con.execute("SELECT count(*) FROM games").fetchone()
                time.sleep(0.1 + random.random() / 5)
                with db.connect() as again:  # as a page does that puts several answers together
                    again.execute("SELECT count(*) FROM games").fetchone()

    readers = [threading.Thread(target=read) for _ in range(3)]
    for one in readers:
        one.start()
    try:
        open_now.wait(10)
        db.build(retry_seconds=5)
    finally:
        over.set()
        for one in readers:
            one.join()
    with db.connect() as con:
        assert con.execute("SELECT count(*) FROM games").fetchone()[0] == 7
    assert [f.name for f in config.coach_db().parent.glob("coach.duckdb*")] == ["coach.duckdb"]


def test_a_rebuild_that_was_ended_while_it_waited_keeps_no_page(data_dir, monkeypatch):
    db.build()
    # The first read of a new file can take more than a second by itself when the computer is busy.
    monkeypatch.setattr(db, "STANDS_BACK", 20.0)
    sign = db._sign(config.coach_db())
    sign.touch()
    old = time.time() - 60
    os.utime(sign, (old, old))
    began = time.monotonic()
    with db.connect():
        assert time.monotonic() - began < db.STANDS_BACK / 2


def test_connect_before_build_is_a_clear_error(data_dir):
    with pytest.raises(db.DatabaseMissingError, match="chess-coach refresh"), db.connect():
        pass


def test_first_try_counts_only_the_first_attempt(data_dir):
    s = state.create_set("t", "r", [{"id": "a"}, {"id": "b"}])
    state.record_attempt("a", "failed", False, 2, 0, 500, s["id"])
    state.record_attempt("a", "solved", True, 0, 0, 500, s["id"])  # a retry does not count as first try
    state.record_attempt("b", "solved", True, 0, 0, 500, s["id"])
    got = state.get_set_summary(s["id"])
    assert got["attempted"] == 2 and got["solved_first_try"] == 1


def test_a_puzzle_that_ended_with_a_good_move_is_done_and_counted_by_itself(data_dir):
    s = state.create_set("t", "r", [{"id": "a"}, {"id": "b"}, {"id": "c"}])
    state.record_attempt("a", "good", False, 0, 0, 500, s["id"])
    state.record_attempt("a", "solved", True, 0, 0, 500, s["id"])
    state.record_attempt("b", "solved", True, 0, 0, 500, s["id"])
    state.record_attempt("b", "good", False, 0, 0, 500, s["id"])
    got = state.get_set_summary(s["id"])
    assert (got["attempted"], got["solved_first_try"], got["good"]) == (2, 1, 1)
    assert [a["result"] for a in state.attempts()] == ["good", "solved", "solved", "good"]


def test_state_is_sqlite_with_expected_tables(data_dir):
    state.init()
    con = sqlite3.connect(config.state_db())
    names = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    con.close()
    assert {"puzzle_sets", "puzzle_set_items", "attempts", "chat_sessions"} <= names


class TestSandbox:
    @pytest.fixture
    def built(self, data_dir):
        _write_games(3)
        db.build()
        state.create_set("t", "r", [{"id": "a"}])
        (data_dir / "secret.txt").write_text("secret")
        return data_dir

    def test_select_works_across_databases(self, built):
        res = db.run_readonly_query("SELECT count(*) AS n FROM games")
        assert res == {"columns": ["n"], "rows": [[3]], "truncated": False}
        res = db.run_readonly_query("SELECT title FROM state.puzzle_sets")
        assert res["rows"] == [["t"]]

    def test_row_limit(self, built):
        res = db.run_readonly_query("SELECT * FROM range(10)", max_rows=4)
        assert len(res["rows"]) == 4 and res["truncated"] is True

    def test_a_long_text_is_cut_short_and_says_so(self, built):
        res = db.run_readonly_query("SELECT repeat('é', 5000) AS a, 'short' AS b, [repeat('x', 5000)] AS c")
        [[long, short, listed]] = res["rows"]
        assert long.startswith("é" * 1000) and long.endswith("(cut short, 5000 characters)") and len(long) < 2100
        assert short == "short" and listed.endswith("(cut short, 5004 characters)") and len(listed) < 2100
        assert res["truncated"] is False

    def test_a_big_answer_stops_and_says_so(self, built):
        res = db.run_readonly_query("SELECT repeat('x', 1500) AS a FROM range(100)")
        assert 0 < len(res["rows"]) < 100 and res["truncated"] is True
        assert len(json.dumps(res)) < 45_000
        many = ", ".join(f"repeat('x', 9000) AS c{i}" for i in range(100))
        one = db.run_readonly_query(f"SELECT {many}")
        assert len(one["rows"]) == 1 and len(json.dumps(one)) < 50_000

    @pytest.mark.parametrize(
        "sql",
        [
            "INSERT INTO games (game_id) VALUES ('x')",
            "CREATE TABLE x AS SELECT 1",
            "CREATE TEMP TABLE x AS SELECT 1",
            "COPY (SELECT 1) TO 'out.csv'",
            "ATTACH 'other.duckdb' AS other",
            "SET enable_external_access = true",
            "INSTALL httpfs",
            "PRAGMA database_list",
            "SELECT 1; SELECT 2",
            "DETACH state",
        ],
    )
    def test_non_select_rejected(self, built, sql):
        with pytest.raises(db.QueryRejectedError):
            db.run_readonly_query(sql)

    @pytest.mark.parametrize("fn", ["read_text", "read_csv", "read_parquet", "read_json", "glob"])
    def test_cannot_read_other_files(self, built, fn):
        path = str(built / "secret.txt").replace("'", "''")
        with pytest.raises(duckdb.Error, match=r"(?i)permission|disabled|access"):
            db.run_readonly_query(f"SELECT * FROM {fn}('{path}')")

    def test_cannot_read_own_parquet_files_directly(self, built):
        path = str(config.games_parquet()).replace("'", "''")
        with pytest.raises(duckdb.Error):
            db.run_readonly_query(f"SELECT * FROM read_parquet('{path}')")

    def test_timeout(self, built):
        with pytest.raises(db.QueryRejectedError, match="longer than"):
            db.run_readonly_query("SELECT count(*) FROM range(10000000000) a", timeout_s=0.5)


def test_sandbox_alongside_open_connections(data_dir):
    """The coach's SQL tool runs while other requests hold read-only connections (a bug seen in a live check)."""
    _write_games(3)
    db.build()
    with db.connect() as con:
        assert db.run_readonly_query("SELECT count(*) FROM games")["rows"] == [[3]]
        assert con.execute("SELECT count(*) FROM games").fetchone()[0] == 3
    # and in the other order, twice, so locked settings never leak between sandboxes
    for _ in range(2):
        assert db.run_readonly_query("SELECT count(*) FROM games")["rows"] == [[3]]
        with db.connect() as con:
            assert con.execute("SELECT count(*) FROM games").fetchone()[0] == 3
    assert db.build()["games"] == 3  # nothing left holding the file


def _fill_state() -> None:
    puzzle = {"id": "mine:1:7:safe_move"}
    s = state.create_set("Test set", "Because.", [puzzle, {"id": "lichess:00sHx"}], session_id="ses-1")
    state.record_attempt("lichess:00sHx", "solved", True, 0, 0, 1000, s["id"])
    state.record_attempt("mine:1:7:safe_move", "failed", False, 1, 1, 2000, s["id"])
    state.save_chat_session("ses-1", "ses-1")
    state.save_board_event({"id": "board_1", "kind": "position", "fen": "8/8/8/8/8/8/8/K6k w - - 0 1"}, "ses-1")


def test_reset_state_empties_every_table_and_backs_up_first(data_dir, tmp_path):
    _fill_state()
    filled = {"puzzle_sets": 1, "puzzle_set_items": 2, "attempts": 2, "chat_sessions": 1, "board_events": 1}
    filled = dict.fromkeys(state.STATE_TABLES, 0) | filled
    assert state.counts() == filled
    copy = state.backup(tmp_path / "backups")
    state.report_file().write_text("what they said")
    assert state.reset() == filled
    assert not state.report_file().exists()
    assert state.counts() == dict.fromkeys(state.STATE_TABLES, 0)
    assert state.list_sets() == [] and state.attempts() == [] and state.get_chat_session("ses-1") is None
    assert state.get_board_event("board_1") is None
    with sqlite3.connect(copy) as con:  # the backup still has everything
        assert con.execute("SELECT count(*) FROM attempts").fetchone()[0] == 2
    # Ids start again, and the app can use the store at once.
    _fill_state()
    assert [a["id"] for a in state.attempts()] == [1, 2]


def test_reset_state_leaves_nothing_in_any_table_the_database_has(data_dir):
    """The tables are asked of the database, so that one added later cannot be forgotten."""
    state.init()
    word = "said-to-the-coach"
    with sqlite3.connect(config.state_db()) as con:  # without foreign keys and checks: only the rows matter here
        con.execute("PRAGMA ignore_check_constraints = ON")
        sql = (
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'migrations'"
        )
        tables = [name for (name,) in con.execute(sql)]
        for table in tables:
            columns = con.execute(f"PRAGMA table_info({table})").fetchall()
            row = [word if kind == "TEXT" else 7 for _, _, kind, *_ in columns]
            con.execute(f"INSERT INTO {table} VALUES ({', '.join('?' * len(row))})", row)
    con.close()
    assert word.encode() in config.state_db().read_bytes()

    assert state.reset() == dict.fromkeys(tables, 1)
    with state.connect() as con:
        assert {t: con.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in tables} == dict.fromkeys(tables, 0)
        assert con.execute("SELECT count(*) FROM migrations").fetchone()[0] > 0
    kept = b"".join(f.read_bytes() for f in data_dir.glob(f"{config.state_db().name}*"))
    assert word.encode() not in kept


def test_reset_state_command_asks_first(data_dir, monkeypatch, capsys, tmp_path):
    from chess_coach import cli

    backups = tmp_path / "backups"
    _fill_state()
    monkeypatch.setattr("builtins.input", lambda prompt: "no")
    cli.main(["reset-state", "--backup-dir", str(backups)])
    assert "Nothing deleted." in capsys.readouterr().out
    assert state.counts()["attempts"] == 2 and not backups.exists()

    monkeypatch.setattr("builtins.input", lambda prompt: "yes")
    cli.main(["reset-state", "--backup-dir", str(backups)])
    out = capsys.readouterr().out
    assert "Backed up to" in out and "Deleted." in out
    assert state.counts() == dict.fromkeys(state.STATE_TABLES, 0)
    assert len(list(backups.glob("state-*.sqlite"))) == 1

    cli.main(["reset-state", "--yes"])
    assert "already empty" in capsys.readouterr().out


def test_reset_state_with_yes_does_not_ask(data_dir, monkeypatch, tmp_path):
    from chess_coach import cli

    _fill_state()
    monkeypatch.setattr("builtins.input", lambda prompt: pytest.fail("asked although --yes was given"))
    cli.main(["reset-state", "--yes", "--backup-dir", str(tmp_path / "backups")])
    assert state.counts() == dict.fromkeys(state.STATE_TABLES, 0)

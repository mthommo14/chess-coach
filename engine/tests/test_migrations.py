"""The state's tables change by numbered steps. What a player has saved comes through every one of them, in SQLite and
in Postgres. `data/` holds a state as it was before there were steps, made by the code of that day."""

import sqlite3
import threading
import time
from pathlib import Path

import psycopg
import pytest

from chess_coach import accounts_store, config, migrations, state
from chess_coach.migrations import Migration

DATA = Path(__file__).parent / "data"
NEXT = migrations.MIGRATIONS[-1].number + 1
# Only the hosted copy has accounts, a queue and a count of Stockfish's time, once for everyone.
ACCOUNTS = {
    "accounts", "account_sessions", "account_players", "account_links", "sign_in_codes", "work", "shelves", "workers",
    "engine_use",
}  # fmt: skip


@pytest.fixture(params=["sqlite", "postgres"])
def database(request, data_dir):
    if request.param == "postgres":
        request.getfixturevalue("shared")
    return request.param


@pytest.fixture
def before(database) -> str:
    """The database holds a state from before there were steps."""
    if database == "sqlite":
        con = sqlite3.connect(config.state_db())
        con.executescript((DATA / "state-before-migrations.sql").read_text())
        con.close()
    else:
        from chess_coach import postgres

        with psycopg.connect(**postgres.settings(), autocommit=True) as con:
            con.execute((DATA / "state-before-migrations.postgres.sql").read_text())
    return database


def raw(database: str, sql: str) -> list[tuple]:
    """Straight from the database, past the code under test."""
    if database == "sqlite":
        con = sqlite3.connect(config.state_db())
        try:
            return con.execute(sql).fetchall()
        finally:
            con.close()
    from chess_coach import postgres

    with psycopg.connect(**postgres.settings(), autocommit=True) as con:
        con.execute(f"SET search_path TO {postgres.SCHEMA_NAME}")
        return con.execute(sql).fetchall()


def columns(database: str, table: str) -> list[str]:
    if database == "sqlite":
        return [r[1] for r in raw(database, f"PRAGMA table_info({table})")]
    sql = "SELECT column_name FROM information_schema.columns WHERE table_schema = 'chess_coach' AND table_name = "
    return [r[0] for r in raw(database, f"{sql}'{table}' ORDER BY ordinal_position")]


def tables(database: str) -> list[str]:
    if database == "sqlite":
        found = raw(database, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    else:
        found = raw(database, "SELECT tablename FROM pg_tables WHERE schemaname = 'chess_coach'")
    return sorted(r[0] for r in found)


def everything(database: str, of: dict[str, list[str]]) -> dict[str, list[tuple]]:
    """Every row of these tables, in these columns."""
    quoted = {t: ", ".join(f'"{c}"' for c in named) for t, named in of.items()}
    return {t: sorted(raw(database, f"SELECT {named} FROM {t}"), key=repr) for t, named in quoted.items()}


def test_a_state_from_before_there_were_steps_is_taken_as_it_is(before):
    was = {t: columns(before, t) for t in tables(before)}
    rows = everything(before, was)
    assert rows["attempts"] and rows["lessons"] and rows["chat_messages"] and rows["puzzle_set_items"]

    state.counts()

    assert everything(before, was) == rows
    assert [r[0] for r in raw(before, "SELECT number FROM migrations ORDER BY number")] == [
        m.number for m in migrations.MIGRATIONS
    ]
    only_hosted = {"invites", "guest_sign_ins"} | ACCOUNTS if before == "postgres" else set()
    assert set(tables(before)) - set(was) == {
        "migrations", "chat_history", "model_spend_by", "player_settings", "walks", "plans", "turn_traces",
        "threads", "said_wrong",
    } | only_hosted  # fmt: skip
    [made] = state.list_sets()
    assert (made["title"], made["count"], made["attempted"], made["solved_first_try"]) == ("100% forks?", 2, 2, 1)
    assert state.chat_messages("s1")[0]["content"] == "What about 50%?"
    assert state.get_lesson("les_1")["lines"][0]["drills"] == 1
    state.record_attempt("lichess:a", "solved", True, 0, 0, 1, made["id"])
    assert [a["id"] for a in state.attempts()] == [1, 2, 3, 4]


def test_a_new_state_has_the_tables_an_old_one_ends_up_with(before, tmp_path_factory, monkeypatch):
    state.counts()
    old = {t: columns(before, t) for t in tables(before)}
    if before == "sqlite":
        monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(tmp_path_factory.mktemp("new")))
    else:
        from chess_coach import postgres

        postgres.close()
        with psycopg.connect(**postgres.settings(), autocommit=True) as con:
            con.execute("DROP SCHEMA chess_coach CASCADE")
    state.counts()
    assert {t: columns(before, t) for t in tables(before)} == old


def add(monkeypatch, *sql: str) -> None:
    """A later version of the program, with one more step."""
    from chess_coach import postgres

    postgres.close()
    step = Migration(NEXT, "test", "\n".join(sql))
    monkeypatch.setattr(migrations, "MIGRATIONS", (*migrations.MIGRATIONS, step))


def test_a_later_step_reaches_a_state_that_is_in_use(before, monkeypatch):
    state.counts()
    add(monkeypatch, "ALTER TABLE attempts ADD COLUMN note TEXT; -- why; and when", "CREATE TABLE more (a TEXT);")
    assert [a["note"] for a in state.attempts()] == [None] * 3
    assert columns(before, "more") == ["a"]
    state.counts()  # and is not run again


def test_a_step_that_fails_leaves_nothing_behind_and_is_tried_again(before, monkeypatch):
    state.counts()
    good = migrations.MIGRATIONS
    add(monkeypatch, "ALTER TABLE attempts ADD COLUMN note TEXT;", "INSERT INTO nowhere VALUES (1);")
    for _ in range(2):
        with pytest.raises((sqlite3.OperationalError, psycopg.Error), match="nowhere"):
            state.counts()
    assert "note" not in columns(before, "attempts") and len(raw(before, "SELECT * FROM attempts")) == 3
    monkeypatch.setattr(migrations, "MIGRATIONS", good)
    add(monkeypatch, "ALTER TABLE attempts ADD COLUMN note TEXT;")
    assert state.attempts()[0]["note"] is None


def test_an_older_program_still_works_on_newer_tables(database, monkeypatch):
    """While a new version goes live, and if it has to be taken back."""
    older = migrations.MIGRATIONS
    add(monkeypatch, "ALTER TABLE attempts ADD COLUMN note TEXT;")
    state.counts()
    monkeypatch.setattr(migrations, "MIGRATIONS", older)
    state.record_attempt("lichess:a", "solved", True, 0, 0, 1, None)
    assert len(state.attempts()) == 1


def test_the_program_before_passes_over_a_puzzle_that_ended_with_a_good_move(before):
    """It knows three results, and the table lets no other one in: a good move must not look like a failure to it."""
    state.record_attempt("lichess:a", "good", False, 1, 0, 1, None)
    assert [a["result"] for a in state.attempts()][3:] == ["good"]
    assert raw(before, "SELECT result, good FROM attempts ORDER BY id")[3:] == [("skipped", 1)]


def test_programs_that_start_together_take_each_step_once(before):
    errors = []

    def start() -> None:
        try:
            if before == "sqlite":
                state.counts()
            else:
                from chess_coach import postgres

                kwargs = postgres.settings() | {"autocommit": True, "row_factory": postgres._rows}
                with psycopg.connect(**kwargs) as con:
                    postgres.migrate(con, postgres.SCHEMA_NAME)
        except Exception as err:
            errors.append(err)

    threads = [threading.Thread(target=start) for _ in range(5)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert errors == []
    assert len(raw(before, "SELECT number FROM migrations")) == len(migrations.MIGRATIONS)


def test_a_schema_that_another_copy_makes_meanwhile_is_taken_as_it_is(shared):
    """Two copies of the server started together, and the second player's first page failed once."""
    name = "chess_coach_friend"
    kwargs = shared.settings() | {"autocommit": True, "row_factory": shared._rows}
    errors = []

    def start(con: psycopg.Connection) -> None:
        try:
            shared.migrate(con, name)
        except Exception as err:
            errors.append(err)

    with psycopg.connect(**kwargs) as first, psycopg.connect(**kwargs) as late, psycopg.connect(**kwargs) as watch:
        # As in a server that has shown the usual player before. A fresh connection never failed.
        shared.migrate(late, shared.SCHEMA_NAME)
        starts = threading.Thread(target=start, args=(late,))
        with first.transaction():
            first.execute("SELECT pg_advisory_xact_lock(%s)", (shared.lock_of(name),))
            starts.start()  # it looks for the schema, finds none, and waits for the lock
            waits = "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted"
            until = time.monotonic() + 10
            while not watch.execute(waits).fetchone()[0]:
                assert time.monotonic() < until and not errors, errors
                time.sleep(0.01)
            first.execute(f"CREATE SCHEMA {name}")
        starts.join()
        assert errors == []
        steps = watch.execute(f"SELECT count(*) FROM {name}.migrations").fetchone()[0]
    assert steps == len(migrations.MIGRATIONS)


def test_each_player_can_have_a_schema_and_only_the_usual_one_knows_who_is_signed_in(shared):
    state.counts()
    with psycopg.connect(**shared.settings(), autocommit=True, row_factory=shared._rows) as con:
        shared.migrate(con, "chess_coach_friend")
        sql = "SELECT tablename FROM pg_tables WHERE schemaname = %s"
        usual, friend = ({r[0] for r in con.execute(sql, (name,))} for name in ("chess_coach", "chess_coach_friend"))
        closed = con.execute(
            "SELECT bool_and(relrowsecurity) FROM pg_class c JOIN pg_namespace n ON n.oid = relnamespace "
            "WHERE nspname = 'chess_coach_friend' AND relkind = 'r'"
        ).fetchone()[0]
    assert usual - friend == {"sign_ins", "sign_in_tries", "invites", "guest_sign_ins"} | ACCOUNTS and friend < usual
    assert "chat_turns" in friend and closed


def test_a_step_that_is_not_whole_is_not_taken():
    """SQLite would have left out what follows the last semicolon, and Postgres not."""
    whole = "CREATE TABLE a (x TEXT);  -- one\nCREATE TABLE b (y TEXT);\n"
    assert len(list(migrations.statements(whole))) == 2
    with pytest.raises(ValueError, match="semicolon"):
        list(migrations.statements("CREATE TABLE a (x TEXT); CREATE TABLE b (y TEXT)"))


def test_the_steps_are_numbered_in_order():
    assert [m.number for m in migrations.MIGRATIONS] == list(range(1, len(migrations.MIGRATIONS) + 1))


@pytest.fixture(params=["sqlite", "postgres"])
def hosted_tables(request, data_dir):
    """The tables of the hosted copy, in SQLite too, so that this runs where there is no Postgres."""
    if request.param == "postgres":
        request.getfixturevalue("shared")
        return
    with state.common() as con:
        for step in migrations.MIGRATIONS:
            for sql in migrations.statements(step.hosted_once):
                con.execute(sql)


def _account(account_id: str, email: str, deleted_at: float | None = None) -> None:
    with state.common() as con:
        con.execute(
            "INSERT INTO accounts (id, email, created_at, signed_in_at, seen_at, deleted_at) VALUES (?, ?, 1, 1, 1, ?)",
            (account_id, email, deleted_at),
        )
        con.execute(
            "INSERT INTO account_players (id, account_id, site, username, name, since, time_zone, time_class, "
            "created_at) "
            "VALUES (?, ?, 'lichess', 'example_player', 'Alex', '2026-10-01', 'Europe/Amsterdam', 'blitz', 1)",
            (f"p{account_id}", account_id),
        )


def test_an_account_has_its_own_player_and_no_other(hosted_tables):
    _account("a1", "alex@example.com")
    _account("a2", "sam@example.com")
    _account("a3", "gone@example.com", deleted_at=2.0)
    [alex] = accounts_store.players_of("a1")
    assert (alex.id, alex.username, alex.site, alex.since) == ("pa1", "example_player", "lichess", "2026-10-01")
    assert (alex.coaching.time_zone.key, alex.coaching.time_class) == ("Europe/Amsterdam", "blitz")
    assert alex.added_here and alex.data == config.shared_dir() / "players" / "pa1"
    assert accounts_store.player("pa2").id == "pa2" and accounts_store.account_of("pa2") == "a2"
    assert accounts_store.player("main") is None and accounts_store.account_of("main") is None
    assert accounts_store.players_of("a3") == [] and accounts_store.player("pa3") is None  # being deleted


def test_the_queue_holds_a_part_once_and_runs_one_part_of_a_player_at_a_time(hosted_tables):
    add = (
        "INSERT INTO work (id, player_id, kind, args_json, priority, status, step, not_before, created_at, updated_at) "
        "VALUES (?, ?, ?, '{}', 1, ?, 'Waiting', 1, 1, 1)"
    )
    broken = (sqlite3.IntegrityError, psycopg.errors.UniqueViolation)

    def put(*row: str) -> None:
        with state.common() as con:
            con.execute(add, row)

    put("w1", "pa1", "first", "running")
    with pytest.raises(broken):
        put("w2", "pa1", "first", "queued")  # it is there already
    with pytest.raises(broken):
        put("w3", "pa1", "refresh", "running")  # something of theirs is running
    put("w4", "pa1", "refresh", "queued")
    put("w5", "pa2", "first", "running")
    put("w6", "pa1", "first", "done")

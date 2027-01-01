"""The backup of the hosted copy's database: what comes back is what was there, nobody can read the file without the
key, and nothing that is there already is touched."""

import io
import os
import time
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

import psycopg
import pytest
from cryptography.fernet import Fernet
from psycopg.conninfo import conninfo_to_dict, make_conninfo

from chess_coach import accounts_store, alive, backup, backup_cli, cli, config, migrations, postgres, state
from tests import hosted, queue_world, saved

ALEX, SAM = "acct_aaaaaaaaaa", "acct_bbbbbbbbbb"


@pytest.fixture
def folder(tmp_path, monkeypatch):
    """Where the backups go, with a key for them."""
    there = tmp_path / "backups"
    there.mkdir()
    monkeypatch.setenv(backup.FOLDER, str(there))
    monkeypatch.setenv(backup.KEY, Fernet.generate_key().decode())
    return there


@pytest.fixture
def people(shared, data_dir):
    """The owner and two accounts, and everything that each of them can have saved."""
    for player_id, word in ((None, "ownerword"), (ALEX, "alexword"), (SAM, "samword")):
        player = None
        if player_id:
            queue_world.add(player_id)
            player = config.Player(player_id, "example_friend", "Sam", data_dir / player_id)
        with config.playing_as(player):
            saved.fill(player_id or "main", word)
            state.add_memory("goal", 'Tab\t, a line\nand another, \\N, \\n, "é" and ♞')
    with state.common() as con:
        con.execute("DELETE FROM attempts")  # the number of the row is not given again, and a backup keeps that
    return shared


@pytest.fixture
def empty():
    """A second database on the same server, with nothing in it."""
    here = conninfo_to_dict(os.environ["CHESS_COACH_TEST_PG"])
    name = f"{here['dbname']}_restored"
    with psycopg.connect(**here, autocommit=True) as con:
        con.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")
        con.execute(f"CREATE DATABASE {name}")
        yield make_conninfo(**here | {"dbname": name})
        con.execute(f"DROP DATABASE {name} WITH (FORCE)")


def everything(where: str) -> dict:
    """Every row of every table, and what Postgres would number the next row."""
    with psycopg.connect(where, autocommit=True) as con:
        tables = con.execute(
            "SELECT schemaname, tablename FROM pg_tables WHERE starts_with(schemaname, 'chess_coach') ORDER BY 1, 2"
        ).fetchall()
        found = {t: sorted(map(repr, con.execute(f"SELECT * FROM {t[0]}.{t[1]}"))) for t in tables}
        for schema, name, last in con.execute("SELECT schemaname, sequencename, last_value FROM pg_sequences"):
            found[schema, name] = last
        for row in con.execute(
            "SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes WHERE starts_with(schemaname, 'chess_')"
        ):
            found[row[:3]] = row[3]
        for row in con.execute(
            "SELECT schemaname, tablename, rowsecurity FROM pg_tables WHERE starts_with(schemaname, 'chess_')"
        ):
            found[(*row[:2], "private")] = row[2]
        return found


def test_what_is_brought_back_is_everything_that_was_there(people, folder, empty, monkeypatch, capsys):
    before = everything(os.environ["CHESS_COACH_TEST_PG"])
    cli.main(["backup"])
    [file] = folder.iterdir()
    body = file.read_bytes()
    assert b"alexword" not in body and b"backup.json" not in body and b"example.com" not in body

    cli.main(["restore", str(file), "--to", empty])
    after = everything(empty)
    assert after == before
    assert sum(len(rows) for rows in before.values() if isinstance(rows, list)) > 60
    said = capsys.readouterr().out
    assert "of 3 schemas" in said and "Brought back" in said

    # And ChessBrain itself finds a talk there, and can go on.
    postgres.close()
    monkeypatch.setattr(postgres, "settings", lambda: conninfo_to_dict(empty))
    with config.playing_as(config.Player(ALEX, "example_friend", "Sam", folder)):
        [turn] = state.chat_turns(f"chat_{ALEX}")
        assert turn["message"] == "alexword question"
        state.add_chat_turn(f"chat_{ALEX}", "One more", None)
        assert len(state.chat_turns(f"chat_{ALEX}")) == 2


def test_a_session_from_before_the_backup_lets_nobody_in_after_a_restore(shared, folder, empty, monkeypatch):
    """Somebody can have signed a lost phone out since then, and nobody would know that it is signed in again."""
    monkeypatch.setenv("ALLOWED_EMAIL", hosted.OWNER)
    monkeypatch.setenv("CHESS_COACH_SIGN_UP", "open")
    queue_world.add(ALEX)

    def sign_in() -> str:
        with state.common() as con:
            return accounts_store.sign_in(con, f"{ALEX}@example.com", time.time())

    phone = sign_in()
    made = backup.make()
    accounts_store.sign_out_everywhere(accounts_store.session(phone).account.id)
    back = backup.restore(made.file, empty)

    postgres.close()
    monkeypatch.setattr(postgres, "settings", lambda: conninfo_to_dict(empty))
    assert accounts_store.session(phone) is None
    [player] = accounts_store.session(sign_in()).account.players
    assert player.id == ALEX, "the account is there, and can be signed in to again"
    assert back.rows == made.rows - 1, "the session is not counted as brought back"


def test_a_backup_of_an_older_version_is_brought_up_to_date(shared, folder, empty, monkeypatch):
    every = migrations.MIGRATIONS
    with monkeypatch.context() as before:
        before.setattr(migrations, "MIGRATIONS", every[:13])
        with state.common() as con:
            con.execute("INSERT INTO player_settings VALUES ('level', 'club', 'then')")
        file = backup.make().file
    backup.restore(file, empty)
    postgres.close()
    monkeypatch.setattr(postgres, "settings", lambda: conninfo_to_dict(empty))
    assert state.get_setting("level") == "club"
    with state.common() as con:
        assert con.execute("SELECT count(*) FROM migrations").fetchone()[0] == len(every)
        assert con.execute("SELECT count(*) FROM accounts").fetchone()[0] == 0


def test_a_backup_of_a_newer_version_is_refused(people, folder, empty, monkeypatch):
    file = backup.make().file
    monkeypatch.setattr(migrations, "MIGRATIONS", migrations.MIGRATIONS[:-1])
    with pytest.raises(backup.BackupError, match="newer version"):
        backup.restore(file, empty)
    assert everything(empty) == {}


def test_a_database_with_something_in_it_is_left_alone(people, folder):
    """Above all the one that is live, which the settings name."""
    file = backup.make().file
    with config.playing_as(config.Player(ALEX, "example_friend", "Sam", folder)):
        state.add_memory("goal", "since the backup")
    before = everything(os.environ["CHESS_COACH_TEST_PG"])
    with pytest.raises(SystemExit, match="That database is not empty"):
        cli.main(["restore", str(file)])
    assert everything(os.environ["CHESS_COACH_TEST_PG"]) == before


def test_what_goes_wrong_half_way_leaves_the_database_empty_for_another_try(people, folder, empty, monkeypatch):
    file = backup.make().file
    write = backup._write

    def fails_at_sam(con, one, pack):
        write(con, one, pack)
        if one["name"].endswith(SAM):
            raise psycopg.OperationalError("the line went dead")

    with monkeypatch.context() as broken:
        broken.setattr(backup, "_write", fails_at_sam)
        with pytest.raises(psycopg.OperationalError):
            backup.restore(file, empty)
    assert everything(empty) == {}
    assert backup.restore(file, empty).schemas == 3


def test_a_file_that_is_damaged_or_has_another_key_is_refused(people, folder, empty, monkeypatch):
    file = backup.make().file
    good = file.read_bytes()
    file.write_bytes(good[:-100])
    with pytest.raises(backup.BackupError, match="damaged"):
        backup.restore(file, empty)
    file.write_bytes(good)
    monkeypatch.setenv(backup.KEY, Fernet.generate_key().decode())
    with pytest.raises(backup.BackupError, match="does not open"):
        backup.restore(file, empty)
    assert everything(empty) == {}


def test_backups_older_than_thirty_days_go_and_nothing_else_does(people, folder):
    def named(days: float) -> str:
        return f"chessbrain-{datetime.now(UTC) - timedelta(days=days):%Y%m%d-%H%M%S}.backup"

    old, young = [named(31), named(400)], [named(29), named(1)]
    others = ["chessbrain-notes.txt", f"{named(400)}.copy", "holiday.jpg"]
    for name in (*old, *young, *others):
        (folder / name).write_text("x")
        os.utime(folder / name, (time.time(),) * 2)  # as when the folder was copied from another disk
    made = backup.make()
    assert made.deleted == 2
    assert {file.name for file in folder.iterdir()} == {made.file.name, *young, *others}


def test_no_backup_goes_when_a_new_one_cannot_be_made(shared, folder):
    """The database is empty here, as when a setting names the wrong one."""
    (folder / "chessbrain-20260101-000000.backup").write_text("x")
    with pytest.raises(backup.BackupError, match="nothing of ChessBrain"):
        backup.make()
    assert [file.name for file in folder.iterdir()] == ["chessbrain-20260101-000000.backup"]


def test_somebody_who_is_deleted_meanwhile_does_not_stop_it(people, folder, monkeypatch):
    schemas = backup._schemas

    def and_then_sam_goes(con):
        found = schemas(con)
        with psycopg.connect(os.environ["CHESS_COACH_TEST_PG"], autocommit=True) as other:
            other.execute(f"DROP SCHEMA IF EXISTS chess_coach_{SAM} CASCADE")
        return found

    monkeypatch.setattr(backup, "_schemas", and_then_sam_goes)
    assert backup.make().schemas == 2


# ---------- without a database ----------


@pytest.mark.parametrize("lacks", [backup.FOLDER, backup.KEY])
def test_a_setting_that_is_missing_is_named(folder, monkeypatch, lacks):
    monkeypatch.delenv(lacks)
    with pytest.raises(SystemExit, match=lacks):
        cli.main(["backup"])


def test_a_folder_that_is_not_there_is_not_made(folder, monkeypatch):
    """It can be on a disk that is not connected, and then the backups would pile up somewhere else."""
    monkeypatch.setenv(backup.FOLDER, str(folder / "unplugged"))
    with pytest.raises(SystemExit, match="is not there"):
        cli.main(["backup"])
    assert list(folder.iterdir()) == []


def test_a_key_that_is_none_is_refused_without_showing_it(folder, monkeypatch):
    monkeypatch.setenv(backup.KEY, "my-password")
    with pytest.raises(SystemExit) as refused:
        cli.main(["backup"])
    assert backup.KEY in str(refused.value) and "my-password" not in str(refused.value)


def test_an_old_backup_that_cannot_be_deleted_does_not_hide_the_new_one(folder, monkeypatch, capsys):
    """A program that copies the folder can have a file open, and Windows then refuses to delete it."""
    held, old = "chessbrain-20260101-000000.backup", "chessbrain-20260102-000000.backup"
    for name in (held, old):
        (folder / name).write_text("x")
    unlink, told = Path.unlink, []

    def unless_held(file, **how):
        if file.name == held:
            raise PermissionError(13, "It is being used by another process")
        unlink(file, **how)

    def nobody(_):
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as pack:
            pack.writestr(backup.ABOUT, '{"schemas": []}')
        return out.getvalue()

    monkeypatch.setattr(Path, "unlink", unless_held)
    monkeypatch.setattr(backup, "_read", nobody)
    monkeypatch.setattr(alive, "tell", told.append)
    cli.main(["backup"])
    said = capsys.readouterr().out
    [new] = {file.name for file in folder.iterdir()} - {held}
    assert new != old and f"{folder / new}" in said
    assert "Deleted 1 older" in said and f"Could not delete {held}" in said
    assert told == [alive.BACKUP]


def test_only_a_backup_that_was_made_gives_a_sign_of_life(tmp_path, monkeypatch, capsys):
    told = []
    monkeypatch.setattr(alive, "tell", told.append)
    monkeypatch.setattr(backup, "make", lambda: (_ for _ in ()).throw(backup.BackupError("no")))
    with pytest.raises(SystemExit):
        backup_cli._backup(None)
    assert told == []
    file = tmp_path / "one.backup"
    file.write_text("x")
    monkeypatch.setattr(backup, "make", lambda: backup.Found(file, 1, 2))
    backup_cli._backup(None)
    assert told == [alive.BACKUP]

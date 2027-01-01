"""Every accuracy goes by today's rule, also in what a version before today's stored, so that no page and no average
ever has games on two scales."""

import contextlib
import logging
import os
import subprocess
import sys

import duckdb
import polars as pl
import pytest

from chess_coach import (  # fmt: skip
    analyse,
    classify,
    cli,
    config,
    db,
    events,
    game_accuracy,
    jobs,
    lock,
    newcomer,
    one_game,
    openings,
    published,
    schemas,
)
from tests import games
from tests.test_light import LEFT_OUT

SCORES = ("accuracy", "opp_accuracy", "accuracy_opening", "accuracy_middlegame", "accuracy_endgame")
# White's evaluation after every ply of a game that went a little wrong for both.
UNEVEN = [30, 30, 60, 20, 90, 10, 120, -40, 60, -90, 40, -60, 50, 10, 30]


def reports() -> dict[str, dict]:
    with db.connect() as con:
        return {r["game_id"]: r for r in db.fetch_dicts(con.execute("SELECT * FROM game_reports"))}


def stored() -> dict[str, dict]:
    """The same table in the parquet file, which the next game is added to."""
    rows = pl.read_parquet(config.parquet_dir() / "game_reports.parquet").to_dicts()
    return {r["game_id"]: r for r in rows}


def scores(report: dict) -> list:
    return [report[name] for name in SCORES]


def make_older(rule: int | None = None) -> None:
    """The chosen player's tables as an older version made them, with other numbers in them: the first had the plain
    average and said nothing of a rule."""
    path = config.coach_db()
    made = path.stat().st_mtime_ns - 60_000_000_000
    with contextlib.closing(duckdb.connect(str(path))) as con:
        con.execute(f"UPDATE game_reports SET {', '.join(f'{name} = round(50 + {name} / 2, 1)' for name in SCORES)}")
        if rule is None:
            con.execute("ALTER TABLE game_reports DROP accuracy_rule")
        else:
            con.execute("UPDATE game_reports SET accuracy_rule = ?", [rule])
        target = config.parquet_dir() / "game_reports.parquet"
        con.execute(f"COPY game_reports TO '{target.as_posix()}' (FORMAT parquet)")
    for file in (*config.parquet_dir().iterdir(), path):  # the database is made last
        os.utime(file, ns=(made, made))


@pytest.fixture
def right(data_dir) -> dict[str, dict]:
    """What the reports of three analysed games say, in tables that the version before has made since."""
    here = [games.game("900001"), games.game("900002", color="b", outcome="W"), games.game("900003", outcome="W")]
    moves = [r for g, evals in zip(here, (None, None, UNEVEN), strict=True) for r in games.rows(g, evals)]
    config.parquet_dir().mkdir(parents=True)
    analyse.write_parquet(pl.DataFrame(here, schema=schemas.GAMES), config.games_parquet())
    analyse.write_parquet(pl.DataFrame(moves, schema=schemas.MOVES), config.moves_parquet())
    events.run()
    classify.run()
    db.build()
    found = reports()
    make_older()
    return found


@pytest.mark.parametrize("rule", [None, 2])
def test_older_tables_are_made_again_before_anybody_reads_them(right, rule):
    if rule:
        with contextlib.closing(duckdb.connect(str(config.coach_db()))) as con:
            con.execute("ALTER TABLE game_reports ADD accuracy_rule INTEGER")
        make_older(rule)
    assert all(scores(r) != scores(right[i]) and r.get("accuracy_rule") == rule for i, r in stored().items())
    assert reports() == right and stored() == right
    assert {r["accuracy_rule"] for r in right.values()} == {game_accuracy.ACCURACY_RULE}


def test_the_coachs_queries_read_the_same(right):
    found = db.run_readonly_query("SELECT game_id, accuracy FROM game_reports ORDER BY game_id")
    assert found["rows"] == [[i, r["accuracy"]] for i, r in sorted(right.items())]


def test_a_second_time_changes_nothing(right):
    reports()
    files = [config.coach_db(), *config.parquet_dir().iterdir()]
    before = {f: (f.stat().st_mtime_ns, f.read_bytes()) for f in files}
    db._looked_at.cache_clear()  # as when the program starts again
    db._by_one_rule.cache_clear()
    with jobs.alone():
        assert reports() == right
    assert {f: (f.stat().st_mtime_ns, f.read_bytes()) for f in files} == before


def test_a_new_game_never_stands_beside_older_numbers(right):
    new = games.game("900004", outcome="W")
    with jobs.alone():
        one_game.add(new, games.rows(new, UNEVEN))
    found = reports()
    assert found == stored() and {i: found[i] for i in right} == right
    assert scores(found["900004"]) == scores(right["900003"])


def test_nor_does_one_that_was_added_without_a_look_at_the_others(right):
    new = games.game("900004", outcome="W")
    one_game.add(new, games.rows(new, UNEVEN))
    found = stored()
    assert {i: found[i] for i in right} == right and scores(found["900004"]) == scores(right["900003"])


def test_a_command_brings_them_up_before_it_begins(right):
    seen = []
    cli._locked(lambda _: seen.append(stored()))(None)
    assert seen == [right]


def no_bytes(_: bytes) -> bytes:
    return b""


def other_bytes(good: bytes) -> bytes:
    return b"not a database " * (len(good) // 15)


def first_half_of_the_header(good: bytes) -> bytes:
    return good[:6000]


def wrong_blocks(good: bytes) -> bytes:
    """The header is as it was, so that the file opens, and nothing after it is."""
    return good[:12288] + bytes(len(good) - 12288)


DAMAGES = [no_bytes, other_bytes, first_half_of_the_header, wrong_blocks]


@pytest.mark.parametrize("damage", DAMAGES)
def test_the_command_that_makes_the_database_again_mends_a_damaged_one(right, damage):
    config.coach_db().write_bytes(damage(config.coach_db().read_bytes()))
    with pytest.raises(duckdb.Error):
        reports()
    cli.main(["build-db"])
    assert reports() == right and stored() == right


@pytest.mark.parametrize("damage", DAMAGES)
def test_a_job_goes_on_after_a_damaged_one(right, damage):
    config.coach_db().write_bytes(damage(config.coach_db().read_bytes()))
    with jobs.alone():
        assert reports() == right


def test_one_that_another_program_has_open_is_not_taken_for_damaged(right):
    path = config.coach_db()
    before = path.read_bytes()
    code = "import duckdb, sys; con = duckdb.connect(sys.argv[1]); print('open', flush=True); sys.stdin.read()"
    asked = [sys.executable, "-c", code, str(path)]
    with subprocess.Popen(asked, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as other:
        assert other.stdout.readline().strip() == "open"
        with pytest.raises(duckdb.IOException):
            cli.main(["build-db"])
        other.stdin.close()
        other.wait()
    assert path.read_bytes() == before


def test_who_reads_while_a_job_has_the_tables_waits_for_it_and_then_does_without(right, monkeypatch, caplog):
    monkeypatch.setattr(db, "BRING_UP_SECONDS", 0.1)
    with lock.pipeline(), caplog.at_level(logging.WARNING):
        assert reports().keys() == right.keys()
        assert reports()["900003"]["accuracy"] != right["900003"]["accuracy"]
    assert caplog.text.count("older rule") == 1  # and waits only once
    with jobs.alone():
        pass
    assert reports() == right


def test_work_that_was_cut_short_is_still_known_as_that(right):
    os.utime(config.moves_parquet())
    assert newcomer.cut_short()
    assert reports() == right and newcomer.cut_short()


def test_a_report_whose_moves_are_not_here_stays_as_it_is(built):
    path = config.parquet_dir() / "game_reports.parquet"
    row = dict.fromkeys(schemas.GAME_REPORTS) | {"game_id": "elsewhere", "accuracy": 71.0}
    pl.DataFrame([row], schema=schemas.GAME_REPORTS).write_parquet(path)
    db.build()
    before = path.read_bytes()
    assert reports()["elsewhere"]["accuracy"] == 71.0 and path.read_bytes() == before


def without_a_column() -> dict[str, dict]:
    """The older reports, whose moves are from before one of the columns that the rule reads."""
    with contextlib.closing(duckdb.connect(str(config.coach_db()))) as con:
        con.execute("ALTER TABLE moves DROP best_uci")
    pl.read_parquet(config.moves_parquet()).drop("best_uci").write_parquet(config.moves_parquet())
    return stored()


def test_moves_from_before_a_column_was_kept_leave_the_reports_as_they_are(right):
    before = without_a_column()
    made = config.coach_db().stat().st_mtime_ns
    assert reports() == before == stored() and scores(before["900003"]) != scores(right["900003"])
    assert config.coach_db().stat().st_mtime_ns == made  # and nobody tries again at every page
    db.build()
    assert reports() == before


@pytest.fixture
def site(right, supabase, tmp_path_factory, monkeypatch):
    """Do the block as the hosted copy that has just started and has fetched what is published."""
    openings.openings_dir().mkdir()
    for part in openings.PARTS:
        (openings.openings_dir() / f"{part}.tsv").write_text("eco\tname\tpgn\nC25\tVienna Game\t1. e4 e5 2. Nc3\n")
    openings.import_book()

    @contextlib.contextmanager
    def there():
        with monkeypatch.context() as hosted, config.playing_as(None):
            hosted.setenv("CHESS_COACH_DATA_DIR", str(tmp_path_factory.mktemp("hosted")))
            hosted.setenv("CHESS_COACH_HOSTED", "1")
            published.ensure()
            yield

    return there


def test_what_is_published_goes_by_todays_rule(right, site):
    published.publish()
    with contextlib.closing(duckdb.connect(str(config.coach_db()), read_only=True)) as con:
        assert classify.by_one_rule(con)
    with site():
        assert reports() == right


def test_the_hosted_copy_puts_right_what_the_version_before_published(right, site):
    for shelf in (published.SHARED, "main"):
        published._publish(shelf)  # without the look that `publish` takes first, which that version did not have
    made = config.coach_db().stat().st_mtime
    with site():
        assert reports() == right
        assert config.coach_db().stat().st_mtime == pytest.approx(made)  # which says when the games were fetched
        assert not [p.name for p in config.data_dir().iterdir() if p.name.startswith("coach.duckdb.")]


def test_the_hosted_copy_shows_what_it_cannot_put_right(right, site):
    before = without_a_column()
    for shelf in (published.SHARED, "main"):
        published._publish(shelf)
    with site():
        assert reports() == before


def test_it_needs_no_package_that_the_hosted_copy_leaves_out(right):
    code = (
        f"import sys; sys.modules.update(dict.fromkeys({LEFT_OUT!r}))\n"
        "from chess_coach import config, db; db.rescore(config.coach_db())"
    )
    run = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=False)
    assert run.returncode == 0, run.stderr
    assert reports() == right


def test_a_database_from_before_there_were_reports_is_left_alone(tmp_path):
    with contextlib.closing(duckdb.connect(str(tmp_path / "old.duckdb"))) as con:
        assert classify.by_one_rule(con) and not classify.rescore(con)

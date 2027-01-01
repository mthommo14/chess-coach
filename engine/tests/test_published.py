"""Publishing the data to the private bucket, and the hosted copy fetching it."""

import contextlib
import json
import os
import time

import duckdb
import pytest
import zstandard

from chess_coach import (
    config,
    db,
    library,
    openings,
    path,
    players,
    published,
    queries,
    review,
    so_far,
    state,
    training,
)
from chess_coach import supabase as storage
from tests import world


@pytest.fixture
def sent(built, supabase):
    """A world that has been published."""
    openings.openings_dir().mkdir()
    for part in openings.PARTS:
        rows = "eco\tname\tpgn\nC25\tVienna Game\t1. e4 e5 2. Nc3\n"
        (openings.openings_dir() / f"{part}.tsv").write_text(rows)
    openings.import_book()
    config.raw_dir().mkdir(parents=True)
    (config.raw_dir() / "stats.json").write_text('{"chess_rapid": {"last": {"rating": 1130}}}')
    os.utime(config.raw_dir() / "stats.json", (1_700_000_000, 1_700_000_000))
    published.publish()
    return supabase


@pytest.fixture
def there(sent, tmp_path_factory, monkeypatch):
    """The hosted copy's empty folder."""
    monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(tmp_path_factory.mktemp("hosted")))
    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    with config.playing_as(None):  # as `players.Choose` does for each request
        yield sent


def test_the_bucket_is_private_and_names_nobody(sent):
    assert sent.buckets == {"chess-coach": False}
    assert sorted(n.split(".")[0] for n in sent.objects) == [
        "main/coach", "main/manifest", "main/stats", "shared/library", "shared/manifest", "shared/openings",
    ]  # fmt: skip
    assert b"example_player" not in sent.objects["main/manifest.json"]


def test_a_public_bucket_is_refused(built, supabase):
    supabase.buckets["chess-coach"] = True
    with pytest.raises(storage.StorageError, match="public"):
        published.publish()
    assert not supabase.objects


def test_only_what_changed_is_uploaded_and_the_version_before_is_kept(sent):
    first = dict(sent.objects)
    sent.uploads.clear()
    published.publish()
    assert sent.uploads == ["shared/manifest.json", "main/manifest.json"]
    for rating in (1131, 1132):
        (config.raw_dir() / "stats.json").write_text(json.dumps({"chess_rapid": {"last": {"rating": rating}}}))
        published.publish()
    stats = [n for n in sent.objects if n.startswith("main/stats")]
    assert len(stats) == 2 and not set(stats) & set(first)  # this version and the one before it


def test_the_hosted_copy_reads_what_was_published(there):
    with pytest.raises(db.DatabaseMissingError), db.connect():
        pass
    published.ensure()
    with db.connect() as con:
        assert con.execute("SELECT count(*) FROM games").fetchone()[0] > 0
    assert openings.book() and queries.rapid_rating() == 1130
    assert review.freshness()["fetched_at"] == "2023-11-14T22:13:20Z"  # when they were fetched, not published


def test_the_hosted_copy_knows_how_a_puzzle_came_about(there):
    published.ensure()
    puzzle = {"game": {"id": "1"}, "lead_in": {"uci": "e7e5"}, "fen_before_lead_in": world.AFTER_E4}
    assert so_far.with_games([puzzle])[0]["game_so_far"] == {"start_fen": world.START, "moves": ["e2e4"]}


def test_the_library_waits_until_it_is_needed(there):
    published.ensure()
    assert queries.counts()["library_puzzles"] == 3 and not config.library_db().exists()
    assert queries.library_from() == library.part_for(1130)["low"] == 600
    db.run_readonly_query("SELECT count(*) FROM games")
    assert not config.library_db().exists()
    assert db.run_readonly_query("SELECT count(*) FROM library.puzzles")["rows"] == [[3]]
    assert queries.search_library(limit=5)[1] == 3


def test_a_newer_version_is_noticed(there, monkeypatch):
    published.ensure()
    manifest = json.loads(there.objects["main/manifest.json"])
    before = queries.rapid_rating()
    entry, packed = published._pack("main", "stats.json", _stats(1300))
    there.objects[entry["object"]] = packed
    manifest["files"]["stats.json"] = entry
    there.objects["main/manifest.json"] = json.dumps(manifest).encode()
    published.ensure()
    assert queries.rapid_rating() == before  # it was looked at a moment ago
    monkeypatch.setattr(published, "CHECK_SECONDS", -1)
    published.ensure()
    assert queries.rapid_rating() == 1300


def test_a_look_that_found_nothing_new_moves_the_time_of_the_last_look(there, monkeypatch):
    published.ensure()
    manifest = json.loads(there.objects["main/manifest.json"])
    manifest["files"]["stats.json"]["changed"] = 1_700_009_000
    there.objects["main/manifest.json"] = json.dumps(manifest).encode()
    monkeypatch.setattr(published, "CHECK_SECONDS", -1)
    published.ensure()
    assert review.freshness()["fetched_at"] == "2023-11-15T00:43:20Z"


def _stats(rating: int):
    path = config.data_dir() / "newer.json"
    path.write_text(json.dumps({"chess_rapid": {"last": {"rating": rating}}}))
    return path


def test_when_storage_is_away_old_data_still_works_and_no_data_is_said(there, monkeypatch):
    there.away = True
    with pytest.raises(published.NotPublishedError):
        published.ensure()
    there.away = False
    published.ensure()
    there.away = True
    monkeypatch.setattr(published, "CHECK_SECONDS", -1)
    published.ensure()
    assert queries.rapid_rating() == 1130


def test_a_damaged_file_is_not_used(there):
    name = next(n for n in there.objects if n.startswith("main/coach"))
    there.objects[name] = there.objects[next(n for n in there.objects if n.startswith("shared/openings"))]
    with pytest.raises(published.NotPublishedError, match="damaged"):
        published.ensure()
    assert not config.coach_db().exists()


def test_evaluations_made_there_are_kept(built, there):
    from chess_coach import lessons

    path = lessons.evals_db()
    path.parent.mkdir(parents=True)
    path.write_bytes(b"its own")
    manifest = json.loads(there.objects["shared/manifest.json"])
    manifest["files"]["evals.sqlite"] = {"object": "none", "sha256": "", "bytes": 0, "packed_bytes": 0, "changed": 0}
    there.objects["shared/manifest.json"] = json.dumps(manifest).encode()
    published.ensure()
    assert path.read_bytes() == b"its own"


def test_the_part_of_the_library_is_fair(built, monkeypatch):
    monkeypatch.setattr(library, "PER_THEME", 1)
    monkeypatch.setattr(library, "PER_OPENING", 0)
    part = library.part_for(1130)
    assert (part["low"], part["high"]) == (600, 1900) and library.part_for(1149) == part
    both = library.part_for(1130, 1620)
    assert (both["low"], both["high"]) == (600, 2400)
    target = config.lichess_dir() / "part.duckdb"
    about = library.write_part(target, part)
    assert 0 < about["puzzles"] <= about["of"] == 3 and "Left out" in about["left_out"]
    started = time.monotonic()
    library.write_part(target, part)  # and again over the old one
    assert time.monotonic() - started < 120


@pytest.fixture
def of_all_ratings(built, monkeypatch):
    """A library with six puzzles at every rating from 400 to 3399, and none of its brilliant moves looked for."""
    monkeypatch.setattr(library, "PER_THEME", 40)
    one = world.LIBRARY_ROWS[1]
    themes = ("mateIn1 short opening", "fork short middlegame", "hangingPiece endgame")
    rows = (
        (f"p{rating}{n}", *one[1:3], str(rating), *one[4:7], themes[n % 3], one[8], one[9] if n % 2 else "", one[10])
        for rating in range(400, 3400) for n in range(6)
    )  # fmt: skip
    csv = "\n".join([world.LIBRARY_HEADER, *(",".join(row) for row in rows)])
    library.csv_path().write_bytes(zstandard.ZstdCompressor().compress(csv.encode()))
    library.import_csv(force=True)


def _in_levels(file) -> dict[str, int]:
    with contextlib.closing(duckdb.connect(str(file), read_only=True)) as con:
        count = "SELECT count(*) FROM puzzles WHERE rating BETWEEN ? AND ?"
        return {name: con.execute(count, band).fetchone()[0] for name, band in training.LEVELS.items()}


def test_a_site_that_anyone_can_join_has_puzzles_for_every_level(of_all_ratings, monkeypatch):
    """And no more of them than the owner alone would have, whose own there are fewer of."""
    target = config.lichess_dir() / "part.duckdb"
    alone = library.write_part(target, library.part_for(1130))["puzzles"]
    before = _in_levels(target)
    assert before["master"] == 0 and before["strong"] < before["club"] / 2
    part = library.part_for(1130, everyone=True)
    assert (part["low"], part["high"]) == (400, 3400) and json.loads(json.dumps(part)) == part
    about = library.write_part(target, part)
    there = _in_levels(target)
    assert 0.99 * alone < about["puzzles"] <= alone and set(there.values()) == {about["puzzles"] // len(there)}
    with contextlib.closing(duckdb.connect(str(target), read_only=True)) as con:
        fewest = con.execute(
            "SELECT min(n) FROM (SELECT count(*) AS n FROM (SELECT rating // 100 AS r, unnest(themes) AS theme "
            "FROM puzzles) GROUP BY ALL)"
        ).fetchone()[0]
    assert fewest > 5, "every idea is there at every rating"


def test_what_is_published_goes_by_who_may_have_an_account(of_all_ratings, supabase, tmp_path_factory, monkeypatch):
    openings.openings_dir().mkdir()
    for part in openings.PARTS:
        (openings.openings_dir() / f"{part}.tsv").write_text("eco\tname\tpgn\nC25\tVienna Game\t1. e4 e5 2. Nc3\n")
    openings.import_book()
    alone = published.publish()["shared"]["library"]
    assert (alone["part"]["low"], alone["part"]["high"]) == (600, 1900) and "levels" not in alone["part"]
    supabase.uploads.clear()
    monkeypatch.setenv("CHESS_COACH_SIGN_UP", "open")
    opened = published.publish()["shared"]["library"]
    assert opened["puzzles"] <= alone["puzzles"] and opened["file"]["object"] in supabase.uploads
    supabase.uploads.clear()
    published.publish()
    assert opened["file"]["object"] not in supabase.uploads, "it is made anew only when it changes"

    monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(tmp_path_factory.mktemp("hosted")))
    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    with config.playing_as(None):
        published.ensure()
        state.init()
        for name in training.LEVELS:
            assert training.build(count=10, level=name, source="library")["count"] == 10
        one = {"theme": "mateIn1", "level": "new", "count": 8}
        assert path._there({"puzzles": [one]}, "beginner") == [one]


def test_each_player_has_a_shelf_and_the_rest_is_stored_once(friend, supabase, tmp_path_factory, monkeypatch):
    openings.openings_dir().mkdir()
    for part in openings.PARTS:
        (openings.openings_dir() / f"{part}.tsv").write_text("eco\tname\tpgn\nC25\tVienna Game\t1. e4 e5 2. Nc3\n")
    openings.import_book()
    manifests = published.publish()
    assert list(manifests) == ["shared", "main", "friend"]
    assert sum("library" in n for n in supabase.objects) == sum("openings" in n for n in supabase.objects) == 1
    assert {n.split("/")[0] for n in supabase.objects if "coach.duckdb" in n} == {"main", "friend"}

    monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(tmp_path_factory.mktemp("hosted")))
    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    monkeypatch.setenv("CHESS_COACH_MORE_PLAYERS", '[{"id": "friend", "username": "example_friend"}]')
    seen = {}
    for who in (None, *players.more(), None):
        with config.playing_as(who):
            published.ensure()
            with db.connect() as con:
                seen[config.username()] = con.execute("SELECT min(opp_username) FROM games").fetchone()[0]
    assert seen == {"example_player": "opp1", "example_friend": "pal1"}


def test_each_players_coaching_settings_are_published(friend, supabase, tmp_path_factory, monkeypatch):
    openings.openings_dir().mkdir()
    for part in openings.PARTS:
        (openings.openings_dir() / f"{part}.tsv").write_text("eco\tname\tpgn\nC25\tVienna Game\t1. e4 e5 2. Nc3\n")
    openings.import_book()
    monkeypatch.setenv("CHESS_COACH_COACHING_START", "2026-11-01T11:45")
    monkeypatch.setenv("CHESS_COACH_COACHING_FOCUS", "Look twice.")
    mine = config.coaching()
    listed = json.loads(os.environ["CHESS_COACH_MORE_PLAYERS"])
    monkeypatch.setenv("CHESS_COACH_MORE_PLAYERS", json.dumps([listed[0] | {"time_zone": "Europe/London"}]))
    published.publish()
    assert not [n for n in (b"example_", b"Example_", b"Alex", b"Sam") if n in supabase.objects["shared/manifest.json"]]

    for name in config.COACHING_VARIABLES.values():
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(tmp_path_factory.mktemp("hosted")))
    monkeypatch.setenv("CHESS_COACH_HOSTED", "1")
    monkeypatch.setenv("CHESS_COACH_MORE_PLAYERS", '[{"id": "friend", "username": "example_friend"}]')
    with config.playing_as(None):
        assert config.coaching() == config.Coaching()  # nothing was fetched yet
        published.ensure()
        assert config.coaching() == mine and mine.start and "benchmark" in queries.kpi_summary()
        assert config.time_zone().key == "Australia/Perth"
    with config.playing_as(players.more()[0]):
        assert config.time_zone().key == "Europe/London"
        published.ensure()
        assert config.coaching().start is None and config.coaching().focus is None
        assert "benchmark" not in queries.kpi_summary()


def test_nothing_is_sent_while_a_player_has_no_data(friend, supabase):
    with config.playing_as(friend):
        config.coach_db().unlink()
    with pytest.raises(SystemExit, match="friend"):
        published.publish()
    assert not supabase.objects

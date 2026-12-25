"""Progress: it says what the numbers can carry and no more."""

from datetime import UTC, datetime, timedelta

import pytest

from chess_coach import classify, config, db, progress, queries, schemas, state
from chess_coach.lazy import pl
from tests import games as whole

START = datetime(2026, 1, 1, 12, tzinfo=UTC)
NOW = datetime(2026, 12, 20, 3, 0, tzinfo=UTC)  # 11 in the morning in Perth


def games(*accuracies: float, kind: str = "rapid", hits: int = 0) -> None:
    """One analysed game a day with these accuracies; the first `hits` of them with a missed mate."""
    empty = {c: None for c in schemas.GAME_REPORTS}
    rows = [
        empty | {"game_id": f"{kind}{i}", "end_time": START + timedelta(days=i), "time_class": kind, "accuracy": value,
                 "mistakes": 2, "blunders": 1, "patterns": ["missed_mate"] if i < hits else []}
        for i, value in enumerate(accuracies)
    ]  # fmt: skip
    config.parquet_dir().mkdir(exist_ok=True)
    pl.DataFrame(rows, schema=schemas.GAME_REPORTS).write_parquet(config.parquet_dir() / "game_reports.parquet")
    db.build()


def spread(middle: float, wide: float) -> list[float]:
    return [middle - wide, middle + wide] * 10


# ---------- games ----------


@pytest.mark.parametrize(("count", "blocks"), [(0, 0), (1, 0), (19, 0), (20, 1), (39, 1), (40, 2), (150, 6)])
def test_only_whole_groups_are_told(data_dir, count, blocks):
    games(*[70.0 + i % 3 for i in range(count)])
    found = progress.over_time(None)
    assert len(found["blocks"]) == blocks and all(b["games"] == 20 for b in found["blocks"])
    if blocks < 2:
        assert found["change"] is None and "It takes 40" in found["says"]
    if blocks:  # counted back from the newest
        assert found["blocks"][-1]["to"] == queries.iso(START + timedelta(days=count - 1))


@pytest.mark.parametrize(("before", "last", "change", "says"), [
    (spread(70, 8), spread(72.6, 8), "unclear", "2.6 points more accurate than the 20 before. That is within what"),
    (spread(70, 2), spread(75, 2), "better", "5 points more accurate than the 20 before. That is more than chance"),
    (spread(75, 2), spread(74, 0.5), "worse", "1 point less accurate"),
    (spread(75, 2), spread(75, 2), "unclear", "as accurate as the 20 before."),
])  # fmt: skip
def test_a_change_is_only_claimed_when_chance_would_hardly_do_it(data_dir, before, last, change, says):
    games(*before, *last, hits=3)
    found = progress.over_time("missed_mate")
    assert found["change"] == change and says in found["says"]
    assert [b["affected"] for b in found["blocks"]] == [3, 0] and found["blocks"][0]["mistakes_per_game"] == 3


def test_chance_alone_is_called_a_change_about_once_in_twenty(data_dir):
    """The promise in the contract, on players who do not change at all."""
    import random

    roll = random.Random(7)
    groups = [[[{"accuracy": roll.gauss(72, 9)} for _ in range(20)] for _ in range(2)] for _ in range(3000)]
    claimed = sum(progress._compared(pair, 40)[0] != "unclear" for pair in groups) / len(groups)
    assert 0.035 < claimed < 0.065


def test_the_margin_holds_the_true_average_nineteen_times_in_twenty():
    import random

    roll = random.Random(7)
    inside = 0
    for _ in range(3000):
        block = progress._block([
            {"accuracy": roll.gauss(72, 9), "end_time": START, "wrong": 1, "hit": False} for _ in range(20)
        ])  # fmt: skip
        inside += abs(block["accuracy"] - 72) <= block["margin"]
    assert 0.935 < inside / 3000 < 0.965


def test_the_games_are_of_the_kind_the_player_plays(data_dir, monkeypatch):
    games(*spread(70, 2), kind="blitz")
    assert progress.over_time(None)["blocks"] == []
    monkeypatch.setenv("CHESS_COACH_TIME_CLASS", "blitz")
    assert len(progress.over_time(None)["blocks"]) == 1


ODDS = "rnbqkbnr/pppppppp/8/8/8/8/PPP1PPPP/RNBQKBNR w KQkq - 0 1"  # White gave the d-pawn
ENDING = "8/8/4k3/3pp3/8/8/4R3/4K3 b - - 0 1"


@pytest.mark.parametrize(("start", "moves", "evals", "part", "ply"), [
    (None, whole.MOVES, whole.EVALS, "opening", 7),
    (ODDS, whole.MOVES, whole.EVALS, "middlegame", 7),
    (ENDING, "1... d4 2. Rxe5+ Kxe5 3. Kd2 Ke4", [300, 300, -600, -600, -600, -600], "endgame", 2),
])  # fmt: skip
def test_a_game_from_a_set_up_position_was_never_lost_in_the_opening(data_dir, start, moves, evals, part, ply):
    text = whole.PGN.format(result="0-1", moves=moves)
    game = whole.game(pgn=f'[SetUp "1"]\n[FEN "{start}"]\n{text}' if start else text)
    rows = whole.rows(game, evals)
    config.parquet_dir().mkdir()
    for name, found, schema in (
        ("games", [game], schemas.GAMES),
        ("moves", rows, schemas.MOVES),
        ("game_reports", [classify.game_report(game, rows, [])], schemas.GAME_REPORTS),
    ):
        pl.DataFrame(found, schema=schema).write_parquet(config.parquet_dir() / f"{name}.parquet")
    db.build()
    found = progress.lost_in()
    assert found["games"] == 1
    assert {p["phase"]: p["newest"] for p in found["parts"] if p["games"]} == {part: {"game_id": "900001", "ply": ply}}


# ---------- puzzles ----------


def solve(puzzle_id: str, first_try: bool, set_id: str | None = None, result: str = "solved") -> None:
    state.record_attempt(puzzle_id, result, first_try, 0, 0, 900, set_id)


def test_a_puzzle_counts_once_by_its_first_attempt(data_dir):
    puzzles = [{"id": f"p{i}", "themes": ["fork", "short", "crushing"] + ["pin"] * (i < 4)} for i in range(12)]
    made = state.create_set("Forks", "why", puzzles)["id"]
    solve("p0", False, made, "failed")
    solve("p0", True, made)  # the second time says nothing about how well they see it
    solve("p11", False, made, "skipped")
    solve("p10", False, made, "good")  # not the answer, and not wrong
    solve("p10", True, made)
    for i in range(1, 10):
        solve(f"p{i}", i > 4, made)
    found = progress.puzzles()
    assert (found["tried"], found["first_try"], found["good"], found["rate"]) == (10, 5, 1, 0.5)
    fork, pin = found["themes"]
    assert (fork["theme"], fork["title"], fork["tried"], fork["rate"]) == ("fork", "Fork", 10, 0.5)
    assert (pin["tried"], pin["first_try"], pin["rate"]) == (4, 0, None)  # four are too few for a rate


def test_no_puzzles_yet(data_dir):
    assert progress.puzzles() == {"tried": 0, "first_try": 0, "rate": None, "good": 0, "enough": 10, "themes": []}


# ---------- lessons ----------


def drilled(line: str, *drills: tuple[int, int]) -> None:
    """(days ago, mistakes) for each drill, oldest first."""
    for ago, mistakes in drills:
        state.record_drill("les_1", line, mistakes, True)
        with state.connect() as con:
            at = (NOW - timedelta(days=ago)).strftime("%Y-%m-%dT%H:%M:%SZ")
            con.execute("UPDATE lesson_drills SET created_at = ? WHERE id = (SELECT max(id) FROM lesson_drills)", (at,))


@pytest.fixture
def lesson(data_dir):
    lines = [{"id": f"l{i}", "name": f"Line {i}", "moves": []} for i in range(1, 7)]
    state.create_lesson("les_1", {
        "title": "The Vienna", "opening": {"name": "Vienna Game", "eco": "C25"}, "side": "white", "intro": "i",
        "lines": lines, "links": [],
    }, None, None)  # fmt: skip


def test_a_line_comes_back_later_each_time_it_went_well(lesson):
    drilled("l1", (2, 0))  # after one day
    drilled("l2", (10, 0), (6, 0))  # after three
    drilled("l3", (9, 0), (9, 0), (2, 0))  # two on one day are one step, so in one day
    drilled("l4", (30, 0), (20, 0), (0, 2))  # went wrong today: tomorrow
    drilled("l5", (30, 0), (20, 1), (2, 0))  # one good day since the mistake
    found = progress.lessons(NOW)
    assert (found["lines"], found["learned"]) == (6, 4)
    assert [d["line_id"] for d in found["due"]] == ["l2", "l1", "l5"]  # longest waiting first
    assert found["due"][0]["title"] == "The Vienna" and found["due"][0]["name"] == "Line 2"
    assert found["next_due_at"] == "2026-12-21T03:00:00Z"


def test_a_drill_that_was_not_finished_teaches_nothing(lesson):
    state.record_drill("les_1", "l1", 0, False)
    assert progress.lessons(NOW) == {"lines": 6, "learned": 0, "due": [], "next_due_at": None}


# ---------- days ----------


def came(monkeypatch, *at: str) -> int:
    monkeypatch.setattr(state, "active_at", lambda: list(at))
    return progress.days_in_a_row(NOW)


def test_days_are_the_players_own_and_today_is_not_over(data_dir, monkeypatch):
    # 17:00 UTC is already the next day in Perth.
    assert came(monkeypatch, "2026-12-18T17:00:00Z", "2026-12-17T17:00:00Z", "2026-12-14T17:00:00Z") == 2
    assert came(monkeypatch, "2026-12-20T01:00:00Z", "2026-12-18T17:00:00Z") == 2
    assert came(monkeypatch, "2026-12-17T03:00:00Z") == 0
    assert came(monkeypatch) == 0


def test_what_counts_as_a_day(lesson):
    solve("p1", False, result="skipped")
    state.record_drill("les_1", "l1", 0, False)
    assert state.active_at() == []
    solve("p1", False, result="good")
    assert len(state.active_at()) == 1

import contextlib
import random
from datetime import UTC, datetime
from types import SimpleNamespace

import chess
import pytest

from chess_coach import analyse, config, kpis, queries
from chess_coach.stockfish import MATE_CP, chance, told_from, whole, win_pct


def test_data_dir_override(data_dir):
    assert config.data_dir() == data_dir
    assert config.moves_parquet() == data_dir / "parquet" / "moves.parquet"
    assert config.coach_db() == data_dir / "coach.duckdb"


def test_data_dir_default(monkeypatch):
    monkeypatch.delenv("CHESS_COACH_DATA_DIR", raising=False)
    assert config.data_dir() == config.ENGINE_ROOT / "data"


def test_win_pct():
    assert win_pct(0) == 50
    assert win_pct(10_000) == pytest.approx(100, abs=1e-6)
    assert win_pct(200) == pytest.approx(67.6, abs=0.1)
    assert win_pct(-200) == pytest.approx(100 - win_pct(200))


def test_only_a_mate_is_told_as_100_and_0():
    assert [chance(cp) for cp in (0, 13, 136, -136, 1300, 8000, -8000)] == [50, 51, 62, 38, 99, 99, 1]
    assert [chance(sign * (MATE_CP - n)) for n in (0, 3, 40) for sign in (1, -1)] == [100, 0] * 3
    assert all(chance(cp) + chance(-cp) == 100 for cp in range(3000))
    assert [whole(win) for win in (100.0, 0.0, 99.7, 0.3, 62.4, 100 - 1e-13)] == [100, 0, 99, 1, 62, 100]


def test_a_game_is_told_from_50_and_50():
    after = chess.Board()
    after.push_san("e4")
    assert (told_from(chess.Board(), 26), told_from(after, 39)) == (0, 39)


@pytest.mark.parametrize(
    ("loss", "best", "label"),
    [
        (0.3, True, "Best"),
        (0.0, False, "Excellent"),
        (0.0199, False, "Excellent"),
        (0.02, False, "Good"),
        (0.05, False, "Inaccuracy"),
        (0.10, False, "Mistake"),
        (0.20, False, "Blunder"),
    ],
)
def test_classify_bands(loss, best, label):
    assert analyse.classify(loss, best) == label


def test_accuracy():
    assert analyse.accuracy(60, 60) == 100.0
    assert analyse.accuracy(60, 40) == pytest.approx(40.02, abs=0.01)
    assert analyse.accuracy(100, 0) == 0.0


def test_a_games_accuracy_doubles_what_the_average_is_short_of_100():
    assert analyse.game_accuracy([100.0] * 40) == 100.0
    assert analyse.game_accuracy([100.0, 80.0]) == 80.0
    assert analyse.game_accuracy(iter([None, 90.0, None])) == 80.0  # a move that was never looked at is left out
    assert analyse.game_accuracy([]) is None and analyse.game_accuracy([None]) is None  # which is not a 0
    assert analyse.game_accuracy([10.0, 20.0]) == 0.0


def test_a_games_accuracy_is_rounded_once_and_at_the_end():
    moves = [87.02, 87.03, 87.03]  # 87.0267 on average: rounded before it is doubled, that would give 74.0
    assert analyse.game_accuracy(moves) == 74.1


def test_a_worse_move_never_raises_a_games_accuracy():
    chosen = random.Random(41)
    for _ in range(300):
        moves = [round(chosen.uniform(0, 100), 2) for _ in range(chosen.randint(1, 60))]
        found = analyse.game_accuracy(moves)
        i = chosen.randrange(len(moves))
        moves[i] = round(moves[i] * chosen.random(), 2)
        assert 0 <= analyse.game_accuracy(moves) <= found <= 100


def test_parse_time_control():
    assert analyse.parse_time_control("600") == (600, 0)
    assert analyse.parse_time_control("600+5") == (600, 5)
    assert analyse.parse_time_control("1/86400") == (None, None)


def test_game_row():
    g = {
        "url": "https://www.chess.com/game/live/123",
        "end_time": 1_700_000_000,
        "time_class": "rapid",
        "time_control": "600",
        "rated": True,
        "rules": "chess",
        "white": {"username": "Someone", "rating": 1150, "result": "checkmated"},
        "black": {"username": "Example_Player", "rating": 1134, "result": "win"},
        "eco": "https://www.chess.com/openings/Caro-Kann-Defense-Advance-Variation",
        "pgn": '[ECO "B12"]\n\n1. e4 c6 *',
        "accuracies": {"white": 70.0, "black": 80.0},
    }
    row = analyse.game_row(g)
    assert row["game_id"] == "123"
    assert row["my_color"] == "b"
    assert row["outcome"] == "W"
    assert row["eco"] == "B12"
    assert row["opening"] == "Caro Kann Defense Advance Variation"
    assert row["chesscom_acc_me"] == 80.0
    assert row["base_s"] == 600 and row["inc_s"] == 0


def _move(ply, mine, loss, cls, san="e4", uci="e2e4", best_san="e4", best_uci="e2e4", clock=500.0):
    return {
        "game_id": "g1", "ply": ply, "mine": mine, "loss": loss, "cls": cls, "accuracy": 90.0,
        "san": san, "uci": uci, "best_san": best_san, "best_uci": best_uci, "clock_s": clock, "spent_s": 5.0,
    }  # fmt: skip


def test_kpis_per_game():
    moves = [
        _move(1, True, 0.0, "Best"),
        _move(2, False, 0.15, "Mistake"),  # opponent error...
        _move(3, True, 0.01, "Excellent"),  # ...punished
        _move(4, False, 0.0, "Best", best_san="Nxe5", best_uci="f6e5"),
        _move(5, True, 0.25, "Blunder", uci="d4e5", best_uci="d4d5"),  # hung: their best reply takes on e5
        _move(6, False, 0.0, "Best", best_san="Nxe5", best_uci="f6e5"),
    ]
    row = kpis.per_game(moves)["g1"]
    assert row["moves"] == 3
    assert row["errors"] == 1 and row["blunders"] == 1
    assert row["chances"] == 1 and row["punished"] == 1
    assert row["hung"] == 1
    assert row["err_rate"] == pytest.approx(1 / 3)
    assert row["accuracy"] == 80.0  # of moves that all have 90


def test_kpis_without_a_benchmark_still_prints(built, monkeypatch, capsys):
    """Someone who began playing after their coaching began has no games in it."""
    monkeypatch.setenv("CHESS_COACH_COACHING_START", "2001-01-01T00:00")
    kpis.run()
    out = capsys.readouterr().out
    assert "Benchmark (0" in out and "Accuracy" in out


def _report(monkeypatch, days: list[int], **settings):
    """The report on games that ended at noon in Perth on these days of November 2026, one a day."""
    for name, value in settings.items():
        monkeypatch.setenv(f"CHESS_COACH_{name.upper()}", value)
    games = [{"game_id": str(d), "end_time": datetime(2026, 11, d, 4, tzinfo=UTC), "rules": "chess"} for d in days]
    monkeypatch.setattr(kpis.db, "fetch_dicts", lambda result: result)
    asked = iter([games, []])
    fake = SimpleNamespace(execute=lambda *_: next(asked))
    monkeypatch.setattr(kpis.db, "connect", lambda: contextlib.nullcontext(fake))
    monkeypatch.setattr(kpis, "per_game", lambda _: {str(d): {"err_rate": 0.1} for d in days if d != 2})
    return kpis.compute()


def test_with_a_coaching_start_the_month_before_it_is_the_benchmark(monkeypatch):
    rep = _report(monkeypatch, list(range(1, 29)), coaching_start="2026-11-20T12:00")
    assert [g["game_id"] for g in rep.before] == [str(d) for d in range(1, 21) if d != 2]
    assert rep.missing == 1 and [g["game_id"] for g in rep.recent] == [str(d) for d in range(20, 29)]
    assert rep.benchmark == (datetime(2026, 10, 21, 4, tzinfo=UTC), datetime(2026, 11, 20, 4, tzinfo=UTC))


def test_without_one_the_last_twenty_are_compared_with_those_before(monkeypatch):
    rep = _report(monkeypatch, list(range(1, 29)))
    assert rep.benchmark is None and rep.missing == 0
    assert [g["game_id"] for g in rep.recent] == [str(d) for d in range(9, 29)]
    assert [g["game_id"] for g in rep.before] == [str(d) for d in range(1, 9) if d != 2]
    few = _report(monkeypatch, [1, 3, 4])
    assert few.before == [] and len(few.recent) == 3


def test_the_coach_is_told_which_comparison_it_is(built, monkeypatch):
    found = queries.kpi_summary()
    assert "benchmark" not in found and found["last_games"]["games"] and "no benchmark" in found["note"]
    assert found["coaching_focus"] is None
    monkeypatch.setenv("CHESS_COACH_COACHING_START", "2001-01-01")
    monkeypatch.setenv("CHESS_COACH_COACHING_FOCUS", "Look twice.")
    found = queries.kpi_summary()
    assert found["benchmark"] is None and found["since_benchmark"]["games"] and "last_games" not in found
    assert found["coaching_focus"] == "Look twice."

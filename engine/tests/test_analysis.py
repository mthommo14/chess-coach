from datetime import UTC, datetime

import pytest

from chess_coach import analyse, config, kpis
from chess_coach.stockfish import win_pct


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


def test_kpis_without_a_benchmark_still_prints(built, monkeypatch, capsys):
    """Someone who began playing after the benchmark ended has no games in it."""
    past = datetime(2001, 1, 1, tzinfo=UTC)
    monkeypatch.setattr(kpis, "BENCH_START", past)
    monkeypatch.setattr(kpis, "BENCH_END", past)
    kpis.run()
    out = capsys.readouterr().out
    assert "Benchmark (0" in out and "Accuracy" in out

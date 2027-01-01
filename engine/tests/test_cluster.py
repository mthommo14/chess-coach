import numpy as np
import polars as pl
import pytest

from chess_coach import cluster


def synthetic_events(seed: int = 1) -> pl.DataFrame:
    """Four planted patterns of 40 events over 20 games each, a tiny pattern of 6 events, and some noise features."""
    rng = np.random.default_rng(seed)
    patterns = {
        "a": ["phase_endgame", "clock_under_1m", "spent_instant"],
        "b": ["phase_opening", "best_is_capture", "missed_fork"],
        "c": ["phase_middlegame", "hung_moved_piece", "standing_winning"],
        "d": ["phase_middlegame", "walked_into_mate", "allowed_mateIn2"],
    }
    noise = ["played_quiet", "piece_knight", "piece_rook", "spent_long"]
    rows = []
    for name, feats in patterns.items():
        for i in range(40):
            extra = [f for f in noise if rng.random() < 0.3]
            loss = 0.1 + 0.01 * (ord(name) - 96)
            rows.append({"event_id": f"{name}{i:03d}", "game_id": f"{name}-{i % 20}", "loss": loss,
                         "features": sorted(set(feats + extra))})  # fmt: skip
    for i in range(6):  # too small to stand alone: folds into "other" if it forms its own cluster
        rows.append({"event_id": f"z{i:03d}", "game_id": f"z-{i}", "loss": 0.5,
                     "features": ["phase_opening", "walked_into_mate", "piece_king"]})  # fmt: skip
    return pl.DataFrame(rows)


@pytest.fixture(autouse=True)
def fewer_bootstraps(monkeypatch):
    monkeypatch.setattr(cluster, "BOOTSTRAPS", 5)
    monkeypatch.setattr(cluster, "SEEDS", 3)


def test_fold_small_by_events_and_games():
    labels = np.array([0] * 20 + [1] * 14 + [2] * 20)
    games = np.array([f"g{i}" for i in range(20)] + [f"h{i}" for i in range(14)] + [f"k{i % 7}" for i in range(20)])
    folded = cluster.fold_small(labels, games)
    assert (folded[:20] == 0).all()
    assert (folded[20:34] == -1).all()  # 14 events < 15
    assert (folded[34:] == -1).all()  # 20 events but only 7 games < 8


def test_compute_is_deterministic_and_finds_planted_patterns():
    ev = synthetic_events()
    out1, clusters1, feats1, cands1, best1 = cluster.compute(ev)
    out2, clusters2, feats2, _, best2 = cluster.compute(ev.sample(fraction=1.0, shuffle=True, seed=3))
    assert out1.sort("event_id")["cluster_id"].to_list() == out2.sort("event_id")["cluster_id"].to_list()
    assert clusters1.equals(clusters2) and feats1.equals(feats2)
    assert (best1.algorithm, best1.k) == (best2.algorithm, best2.k)
    assert len(cands1) == len(cluster.ALGORITHMS) * len(cluster.K_RANGE)
    # each planted pattern lands in a single cluster
    for p in "abcd":
        assert out1.filter(pl.col("event_id").str.starts_with(p))["cluster_id"].n_unique() == 1


def test_size_rules_and_ids():
    out, clusters, _feats, _, _best = cluster.compute(synthetic_events())
    listed = clusters.filter(pl.col("listed"))
    assert 4 <= listed.height <= 10
    assert (listed["events"] >= cluster.MIN_EVENTS).all() and (listed["games"] >= cluster.MIN_GAMES).all()
    # ids are 1.. by share of loss, 0 is "other"
    assert listed["cluster_id"].to_list() == list(range(1, listed.height + 1))
    shares = listed.sort("cluster_id")["share_of_loss"].to_list()
    assert shares == sorted(shares, reverse=True)
    assert set(out["cluster_id"].unique().to_list()) <= {0, *listed["cluster_id"].to_list()}
    assert abs(clusters["share_of_loss"].sum() - 1.0) < 0.01
    assert clusters["events"].sum() == out.height


def test_top_features_share_and_lift():
    out, _clusters, feats, _, _ = cluster.compute(synthetic_events())
    n = out.height
    assert feats.height
    for row in feats.iter_rows(named=True):
        members = out.filter(pl.col("cluster_id") == row["cluster_id"])
        share = members["features"].list.contains(row["feature"]).mean()
        overall = out["features"].list.contains(row["feature"]).sum() / n
        assert row["share"] == pytest.approx(share, abs=1e-3)
        assert row["lift"] == pytest.approx(share / overall, abs=1e-2)
        assert row["share"] >= cluster.TOP_FEATURE_MIN_SHARE


def test_fallback_title():
    assert cluster.fallback_title(["phase_endgame", "best_is_capture", "standing_winning"]) == (
        "Missed captures, in the endgame, when winning"
    )
    assert cluster.fallback_title(["missed_discoveredAttack"]) == "Missed discovered attack"
    assert cluster.fallback_title([]) == "Mixed errors"

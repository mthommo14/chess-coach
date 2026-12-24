"""Error clusters: an unsupervised grouping of the error events by their yes/no features.

Model selection is by measurement, not by eye:
- candidates: k-means, Ward agglomerative and average-linkage agglomerative on Jaccard distance, k = 4..10;
- quality: silhouette (Hamming distance, which is what k-means and Ward minimise on 0/1 data);
- stability: adjusted Rand index (ARI) between the full-data clustering and clusterings fitted on bootstrap
  resamples (all events then assigned to the nearest resample centroid), and across random seeds;
- size rule: after folding groups smaller than 15 events or 8 games into "other", 4 to 10 clusters must remain.
The chosen candidate is the most stable valid one (highest mean bootstrap ARI), ties broken by silhouette.
Everything is seeded and the input is sorted, so the same data gives the same clusters.
"""

import json
import re
from dataclasses import dataclass

import numpy as np
import polars as pl
from sklearn.cluster import AgglomerativeClustering, KMeans
from sklearn.metrics import adjusted_rand_score, silhouette_score
from sklearn.metrics.pairwise import pairwise_distances

from chess_coach import db
from chess_coach.analyse import write_parquet
from chess_coach.config import parquet_dir
from chess_coach.schemas import CLUSTER_FEATURES, CLUSTERS, EVENTS

SEED = 20261220
K_RANGE = range(4, 11)
MIN_EVENTS = 15
MIN_GAMES = 8
MIN_CLUSTERS = 4
MIN_FEATURE_EVENTS = 10  # a feature must appear in at least this many events...
MIN_FEATURE_SHARE = 0.02  # ...and this share of events to be used for clustering
BOOTSTRAPS = 20
SEEDS = 10
TOP_FEATURES = 8
TOP_FEATURE_MIN_SHARE = 0.25  # a top feature must describe at least a quarter of the cluster
ALGORITHMS = ("kmeans", "ward", "average_jaccard")
OTHER = 0
SELECTION = {
    "algorithm": pl.String,
    "k": pl.Int64,
    "silhouette": pl.Float64,
    "boot_ari": pl.Float64,
    "boot_ari_sd": pl.Float64,
    "seed_ari": pl.Float64,
    "listed": pl.Int64,
    "other_share": pl.Float64,
    "valid": pl.Boolean,
    "chosen": pl.Boolean,
}


# ---------- features ----------


def feature_matrix(events: pl.DataFrame) -> tuple[np.ndarray, list[str]]:
    """0/1 matrix (events x features) over the features common enough to cluster on, columns sorted by name."""
    n = events.height
    counts = events.select("features").explode("features").drop_nulls().group_by("features").len()
    keep = sorted(
        f
        for f, c in counts.iter_rows()
        if c >= MIN_FEATURE_EVENTS and c / n >= MIN_FEATURE_SHARE and c / n <= 1 - MIN_FEATURE_SHARE
    )
    index = {f: j for j, f in enumerate(keep)}
    x = np.zeros((n, len(keep)), dtype=np.float64)
    for i, feats in enumerate(events["features"].to_list()):
        for f in feats or []:
            j = index.get(f)
            if j is not None:
                x[i, j] = 1.0
    return x, keep


# ---------- algorithms ----------


def fit(algorithm: str, x: np.ndarray, k: int, seed: int) -> np.ndarray:
    if algorithm == "kmeans":
        return KMeans(n_clusters=k, n_init=10, random_state=seed).fit_predict(x)
    if algorithm == "ward":
        return AgglomerativeClustering(n_clusters=k, linkage="ward").fit_predict(x)
    if algorithm == "average_jaccard":
        dist = pairwise_distances(x.astype(bool), metric="jaccard")
        return AgglomerativeClustering(n_clusters=k, metric="precomputed", linkage="average").fit_predict(dist)
    raise ValueError(algorithm)


def assign_nearest(x_fit: np.ndarray, labels: np.ndarray, x_all: np.ndarray) -> np.ndarray:
    """Assign every row of x_all to the nearest centroid of the clusters found on x_fit."""
    ids = np.unique(labels)
    centroids = np.stack([x_fit[labels == c].mean(axis=0) for c in ids])
    d = ((x_all[:, None, :] - centroids[None, :, :]) ** 2).sum(axis=2)
    return ids[d.argmin(axis=1)]


def fold_small(labels: np.ndarray, game_ids: np.ndarray) -> np.ndarray:
    """Relabel clusters with fewer than MIN_EVENTS events or MIN_GAMES distinct games as -1 ("other")."""
    out = labels.copy()
    for c in np.unique(labels):
        mask = labels == c
        if mask.sum() < MIN_EVENTS or len(np.unique(game_ids[mask])) < MIN_GAMES:
            out[mask] = -1
    return out


@dataclass
class Candidate:
    algorithm: str
    k: int
    silhouette: float
    boot_ari: float  # mean ARI, bootstrap fits vs the full fit
    boot_ari_sd: float
    seed_ari: float  # mean ARI across seeds vs the first seed (1.0 for deterministic algorithms)
    listed: int  # clusters left after folding small ones
    other_share: float  # share of events folded into "other"
    valid: bool
    labels: np.ndarray


def evaluate(algorithm: str, x: np.ndarray, k: int, game_ids: np.ndarray) -> Candidate:
    labels = fit(algorithm, x, k, SEED)
    sil = float(silhouette_score(x, labels, metric="hamming")) if len(np.unique(labels)) > 1 else -1.0
    rng = np.random.default_rng(SEED)
    aris = []
    for _ in range(BOOTSTRAPS):
        idx = rng.choice(len(x), size=len(x), replace=True)
        boot = fit(algorithm, x[idx], k, int(rng.integers(1 << 31)))
        aris.append(adjusted_rand_score(labels, assign_nearest(x[idx], boot, x)))
    if algorithm == "kmeans":
        seed_aris = [adjusted_rand_score(labels, fit(algorithm, x, k, SEED + s)) for s in range(1, SEEDS)]
    else:
        seed_aris = [1.0]
    folded = fold_small(labels, game_ids)
    listed = len(set(folded.tolist()) - {-1})
    return Candidate(
        algorithm=algorithm,
        k=k,
        silhouette=round(sil, 4),
        boot_ari=round(float(np.mean(aris)), 4),
        boot_ari_sd=round(float(np.std(aris)), 4),
        seed_ari=round(float(np.mean(seed_aris)), 4),
        listed=listed,
        other_share=round(float((folded == -1).mean()), 4),
        valid=MIN_CLUSTERS <= listed <= 10,
        labels=folded,
    )


def choose(cands: list[Candidate]) -> Candidate:
    pool = [c for c in cands if c.valid] or cands
    return max(pool, key=lambda c: (c.boot_ari, c.silhouette, -c.k, c.algorithm))


# ---------- description ----------

_PHRASES = {
    "kind_missed_chance": "missed chances",
    "kind_error": "own errors",
    "phase_opening": "in the opening",
    "phase_middlegame": "in the middlegame",
    "phase_endgame": "in the endgame",
    "clock_under_1m": "under a minute",
    "clock_1_to_3m": "1 to 3 minutes left",
    "clock_over_3m": "plenty of clock",
    "clock_unknown": "no clock data",
    "spent_instant": "instant moves",
    "spent_normal": "normal thinking time",
    "spent_long": "long thinks",
    "spent_unknown": "no clock data",
    "standing_losing": "when losing",
    "standing_equal": "in equal positions",
    "standing_winning": "when winning",
    "standing_clearly_won": "when clearly winning",
    "played_capture": "playing a capture",
    "played_check": "playing a check",
    "played_quiet": "quiet moves",
    "hung_moved_piece": "hanging the moved piece",
    "left_piece_hanging": "leaving a piece hanging",
    "walked_into_mate": "walking into mate",
    "best_is_capture": "missed captures",
    "best_is_check": "missed checks",
    "best_is_mate": "missed mates",
    "best_is_quiet": "missed quiet moves",
}


def _words(camel: str) -> str:
    return re.sub(r"(?<=[a-z0-9])([A-Z])", r" \1", camel).lower()


def phrase(feature: str) -> str:
    if feature in _PHRASES:
        return _PHRASES[feature]
    if feature.startswith("piece_"):
        return f"{feature.removeprefix('piece_')} moves"
    if feature.startswith("missed_"):
        return f"missed {_words(feature.removeprefix('missed_'))}"
    if feature.startswith("allowed_"):
        return f"allowing {_words(feature.removeprefix('allowed_'))}"
    return _words(feature)


def _title_order(feature: str) -> int:
    """What went wrong reads first, then the piece, then the situation, then the clock."""
    if feature.startswith("piece_"):
        return 1
    if feature.startswith(("phase_", "standing_")):
        return 2
    if feature.startswith(("clock_", "spent_")):
        return 3
    return 0


def fallback_title(top: list[str]) -> str:
    """A deterministic title from the cluster's top features, e.g. 'Missed captures, in the endgame, when winning'."""
    parts: list[str] = []
    for f in sorted(top[:5], key=_title_order):
        p = phrase(f)
        if p not in parts:
            parts.append(p)
        if len(parts) == 3:
            break
    text = ", ".join(parts) if parts else "Mixed errors"
    return text[0].upper() + text[1:]


def describe(events: pl.DataFrame, labels: np.ndarray) -> tuple[pl.DataFrame, pl.DataFrame, np.ndarray]:
    """Cluster and feature tables; cluster ids are 1.. by share of loss, 0 is "other"."""
    loss = events["loss"].to_numpy()
    total_loss = loss.sum()
    game_ids = events["game_id"].to_numpy()
    feats = events["features"].to_list()
    all_feats = sorted({f for fs in feats for f in fs})
    overall = {f: sum(f in fs for fs in feats) / len(feats) for f in all_feats}

    groups = sorted(set(labels.tolist()) - {-1}, key=lambda c: (-loss[labels == c].sum(), c))
    new_id = {c: i + 1 for i, c in enumerate(groups)} | {-1: OTHER}
    ids = np.array([new_id[c] for c in labels.tolist()], dtype=np.int32)

    cluster_rows, feature_rows = [], []
    for cid in sorted(set(ids.tolist())):
        mask = ids == cid
        members = [fs for fs, m in zip(feats, mask, strict=True) if m]
        shares = {f: sum(f in fs for fs in members) / len(members) for f in all_feats}
        ranked = sorted(
            (f for f in all_feats if shares[f] >= TOP_FEATURE_MIN_SHARE),
            key=lambda f: (-shares[f] / overall[f], -shares[f], f),
        )[:TOP_FEATURES]
        for rank, f in enumerate(ranked, 1):
            feature_rows.append(
                {
                    "cluster_id": cid,
                    "rank": rank,
                    "feature": f,
                    "share": round(shares[f], 4),
                    "lift": round(shares[f] / overall[f], 3),
                }
            )
        title = fallback_title(ranked) if cid != OTHER else "Other errors"
        cluster_rows.append(
            {
                "cluster_id": cid,
                "title": title,
                "summary": None,
                "advice": None,
                "fallback_title": title,
                "labelled_by": "fallback",
                "events": int(mask.sum()),
                "games": len(np.unique(game_ids[mask])),
                "share_of_loss": round(float(loss[mask].sum() / total_loss), 4) if total_loss else 0.0,
                "listed": cid != OTHER,
            }
        )
    return pl.DataFrame(cluster_rows, schema=CLUSTERS), pl.DataFrame(feature_rows, schema=CLUSTER_FEATURES), ids


# ---------- the step ----------


def compute(events: pl.DataFrame) -> tuple[pl.DataFrame, pl.DataFrame, pl.DataFrame, list[Candidate], Candidate | None]:
    events = events.sort("event_id")
    if events.height < MIN_CLUSTERS * MIN_EVENTS or events["game_id"].n_unique() < MIN_GAMES:
        # No grouping of so few errors could pass the size rule, so do not pretend to have found one.
        clusters, features, ids = describe(events, np.full(events.height, -1))
        return events.with_columns(cluster_id=pl.Series(ids, dtype=pl.Int32)), clusters, features, [], None
    x, _names = feature_matrix(events)
    game_ids = events["game_id"].to_numpy()
    cands = [evaluate(a, x, k, game_ids) for a in ALGORITHMS for k in K_RANGE]
    best = choose(cands)
    clusters, features, ids = describe(events, best.labels)
    events = events.with_columns(cluster_id=pl.Series(ids, dtype=pl.Int32))
    return events, clusters, features, cands, best


def run() -> None:
    events = pl.read_parquet(parquet_dir() / "events.parquet")
    events, clusters, features, cands, best = compute(events)
    selection = pl.DataFrame(
        [{k: getattr(c, k) for k in SELECTION if k != "chosen"} | {"chosen": c is best} for c in cands],
        schema=SELECTION,
    )
    out = parquet_dir()
    write_parquet(events.select(list(EVENTS)).sort("end_time", "ply"), out / "events.parquet")
    write_parquet(clusters, out / "clusters.parquet")
    write_parquet(features, out / "cluster_features.parquet")
    write_parquet(selection, out / "cluster_selection.parquet")
    db.build()
    report(clusters, features, selection, len(feature_matrix(events)[1]))


def report(clusters: pl.DataFrame, features: pl.DataFrame, selection: pl.DataFrame, n_features: int) -> None:
    pl.Config.set_tbl_rows(100)
    pl.Config.set_tbl_width_chars(200)
    if selection.is_empty():
        print("Too few errors to group: every one is listed under other errors.")
        return
    print(f"Model selection over {n_features} features (silhouette on Hamming distance; ARI = adjusted Rand index):")
    print(selection.sort("algorithm", "k"))
    chosen = selection.filter(pl.col("chosen")).row(0, named=True)
    print(f"Chosen: {json.dumps(chosen)}")
    print("\nClusters (0 = other, not listed by the API):")
    for c in clusters.sort("cluster_id").iter_rows(named=True):
        top = features.filter(pl.col("cluster_id") == c["cluster_id"]).sort("rank").head(5)
        tops = "; ".join(f"{r['feature']} {r['share']:.0%} x{r['lift']:.1f}" for r in top.iter_rows(named=True))
        print(
            f"  [{c['cluster_id']}] {c['title']}: {c['events']} events, {c['games']} games, "
            f"{c['share_of_loss']:.1%} of loss | {tops}"
        )

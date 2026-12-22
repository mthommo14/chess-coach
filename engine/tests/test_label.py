import polars as pl
import pytest

from chess_coach import config, label
from tests import world

GOOD = {
    "title": "Missed mates when ahead",
    "summary": "You miss mating moves when you are already winning. It happens in 9 games.",
    "advice": "Look at every check before you move.",
}


def test_acceptable():
    assert label.acceptable(GOOD) == []
    assert label.acceptable(GOOD | {"title": "One two three four five six seven"})
    assert label.acceptable(GOOD | {"summary": "You miss mates."})
    assert label.acceptable(GOOD | {"summary": "He misses mates. He is ahead."})
    assert label.acceptable(GOOD | {"advice": "Look at checks. Then captures."})
    assert label.acceptable(GOOD | {"advice": "Look at checks \u2014 always."})


def test_cluster_brief(data_dir):
    world.build(data_dir)
    out = config.parquet_dir()
    clusters = pl.read_parquet(out / "clusters.parquet")
    brief = label.cluster_brief(
        clusters.row(0, named=True), pl.read_parquet(out / "cluster_features.parquet"),
        pl.read_parquet(out / "events.parquet"),
    )  # fmt: skip
    assert "20 mistakes from 9 games, 70% of all expected points" in brief
    assert "missed mates [best_is_mate]: 90%, x3.2" in brief
    assert "played Qf3, the engine preferred Qxf7#, lost 0.45" in brief


@pytest.mark.parametrize("answer", [RuntimeError("no login"), None, {"title": "x", "summary": "bad", "advice": "a"}])
def test_fallback_kept_when_claude_fails(data_dir, monkeypatch, answer):
    world.build(data_dir)

    async def fake(brief):
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(label, "ask_claude", fake)
    out = label.run()
    listed = out.filter(pl.col("listed"))
    assert (listed["labelled_by"] == "fallback").all()
    assert listed["title"].to_list() == listed["fallback_title"].to_list()
    assert listed["summary"].is_null().all()


def test_claude_label_stored(data_dir, monkeypatch):
    world.build(data_dir)

    async def fake(brief):
        return GOOD

    monkeypatch.setattr(label, "ask_claude", fake)
    label.run()
    from chess_coach import queries

    cl = queries.clusters()
    assert cl[0]["title"] == GOOD["title"] and cl[0]["summary"] == GOOD["summary"] and cl[0]["advice"] == GOOD["advice"]
    other = pl.read_parquet(config.parquet_dir() / "clusters.parquet").filter(~pl.col("listed"))
    assert other["labelled_by"].to_list() == ["fallback"]  # "other" is never sent to Claude
    # Puzzles show the new title too.
    p = queries.get_puzzles(["mine:1:7:missed_chance"])["mine:1:7:missed_chance"]
    assert p["cluster"]["title"] == GOOD["title"]

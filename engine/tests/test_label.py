import asyncio

import polars as pl
import pytest
from claude_agent_sdk import ResultMessage, SystemMessage

from chess_coach import config, label, state
from chess_coach.coach import chat, paid
from tests import world
from tests.chat_fakes import FakeClient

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

    async def fake(brief, pays):
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(label, "ask_claude", fake)
    out = label.run()
    listed = out.filter(pl.col("listed"))
    assert (listed["labelled_by"] == "fallback").all()
    assert listed["title"].to_list() == listed["fallback_title"].to_list()
    assert listed["summary"].is_null().all()


def labelled(usd: float | None, source: str) -> list:
    """What Claude Code says for one label: where its credential came from, and the label with what it cost."""
    said = ResultMessage(subtype="success", duration_ms=1, duration_api_ms=1, is_error=False, num_turns=1,
                         session_id="s", total_cost_usd=usd, structured_output=GOOD)  # fmt: skip
    return [SystemMessage(subtype="init", data={"apiKeySource": source}), said]


def test_a_label_on_a_key_is_set_aside_before_it_and_counted_after_it(data_dir, monkeypatch):
    monkeypatch.setattr(label, "ClaudeSDKClient", FakeClient)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "a-key-for-the-test")
    monkeypatch.setenv("CHESS_COACH_DAILY_USD", "0.08")
    aside, connect, pays = [], FakeClient.connect, chat.WhoPays()

    async def connected(self):
        aside.append(state.spent_today())
        await connect(self)

    monkeypatch.setattr(FakeClient, "connect", connected)
    FakeClient.instances, FakeClient.script = [], labelled(0.02, "ANTHROPIC_API_KEY")
    assert asyncio.run(label.ask_claude("a brief", pays)) == GOOD
    assert (
        aside == [label.MOST_A_LABEL_USD] and FakeClient.instances[0].options.max_budget_usd == label.MOST_A_LABEL_USD
    )
    assert state.spent_today() == pytest.approx(0.02)
    assert asyncio.run(label.ask_claude("a brief", pays)) == GOOD and state.spent_today() == pytest.approx(0.04)
    with pytest.raises(paid.OverBudgetError):  # 0.04 is spent, and a label may cost 0.05 more
        asyncio.run(label.ask_claude("a brief", pays))
    assert len(FakeClient.instances) == 2


def test_a_key_that_only_claude_code_knows_holds_from_the_second_label_on(data_dir, monkeypatch):
    """No key in the environment: the first label says who pays, and the others of the run are set aside."""
    world.build(data_dir)
    out = config.parquet_dir()
    clusters = pl.read_parquet(out / "clusters.parquet").with_columns(listed=pl.lit(True))
    clusters.write_parquet(out / "clusters.parquet")
    monkeypatch.setattr(label, "ClaudeSDKClient", FakeClient)
    monkeypatch.setenv("CHESS_COACH_DAILY_USD", "0.08")
    FakeClient.instances, FakeClient.script = [], labelled(0.04, "/login managed key")
    by = label.run()["labelled_by"].to_list()
    assert len(by) >= 2 and by == ["claude"] + ["fallback"] * (len(by) - 1)  # 0.04 is spent, and one may cost 0.05
    assert state.spent_today() == pytest.approx(0.04)


def test_a_label_on_a_key_is_counted_whatever_answers_in_the_chat(data_dir, monkeypatch):
    monkeypatch.setattr(label, "ClaudeSDKClient", FakeClient)
    monkeypatch.setenv("CHESS_COACH_PROVIDER", "openrouter")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "a-key-for-the-test")
    FakeClient.instances, FakeClient.script = [], labelled(0.02, "ANTHROPIC_API_KEY")
    assert asyncio.run(label.ask_claude("a brief", chat.WhoPays())) == GOOD
    assert FakeClient.instances[0].options.max_budget_usd == label.MOST_A_LABEL_USD
    assert state.spent_today() == pytest.approx(0.02)


def test_a_label_on_the_claude_plan_is_not_counted_and_not_capped(data_dir, monkeypatch):
    monkeypatch.setattr(label, "ClaudeSDKClient", FakeClient)
    monkeypatch.setenv("CHESS_COACH_DAILY_USD", "0.01")
    FakeClient.instances, FakeClient.script, pays = [], labelled(0.02, "none"), chat.WhoPays()
    for _ in range(2):
        assert asyncio.run(label.ask_claude("a brief", pays)) == GOOD
    assert state.spent_today() == 0
    assert [made.options.max_budget_usd for made in FakeClient.instances] == [None, None]


def test_a_day_without_room_for_a_label_keeps_the_fallback_title(data_dir, monkeypatch):
    world.build(data_dir)
    monkeypatch.setattr(label, "ClaudeSDKClient", FakeClient)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "a-key-for-the-test")
    monkeypatch.setenv("CHESS_COACH_DAILY_USD", "0.01")
    FakeClient.instances, FakeClient.script = [], labelled(0.02, "ANTHROPIC_API_KEY")
    listed = label.run().filter(pl.col("listed"))
    assert (listed["labelled_by"] == "fallback").all() and FakeClient.instances == []


def test_claude_label_stored(data_dir, monkeypatch):
    world.build(data_dir)

    async def fake(brief, pays):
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

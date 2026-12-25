"""Cluster names: Claude writes a title, a two-sentence summary and one sentence of advice per cluster, from the
cluster's statistics and five example events. The deterministic fallback title stays when Claude is unavailable or
its answer does not meet the rules.
"""

import asyncio
import dataclasses
import json
import re
import uuid

import polars as pl
from claude_agent_sdk import ClaudeSDKClient, ResultMessage

from chess_coach import db
from chess_coach.analyse import write_parquet
from chess_coach.cluster import phrase
from chess_coach.coach import chat
from chess_coach.config import parquet_dir

EXAMPLES = 5
MOST_A_LABEL_USD = 0.05  # set aside for one label when an API key pays for Claude, and where it is stopped
SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string", "description": "six words or fewer, sentence case"},
        "summary": {"type": "string", "description": "exactly two sentences, second person"},
        "advice": {"type": "string", "description": "exactly one sentence"},
    },
    "required": ["title", "summary", "advice"],
    "additionalProperties": False,
}
SYSTEM = """You name the patterns in one player's chess mistakes for his coaching app. He plays on Chess.com
and reads this on his phone.
Each pattern is a group of his mistakes found by clustering yes/no features.
Use only the statistics and example moves you are given; never invent moves, positions or numbers.

Write like a club coach who knows him, not like a report:
- title: six words or fewer, sentence case, the name he would give the habit. Good: "Missing their mistakes",
  "Long thinks, wrong move", "Endgames on a short clock", "Loose pawn moves in the opening". Avoid labels like
  "errors despite plenty of time" or "slips in equal positions".
- summary: exactly two sentences to him ("you"), saying when it happens and what goes wrong, with one number, at most
  two. Do not open with "You make these mistakes" or "These mistakes"; start with the situation or the habit.
- advice: exactly one sentence, an instruction he can use at the board in his next game.

Plain words. Say "mistakes" or "points", never "events", "features", "lift" or "expected points".
No em dashes, no semicolons, no parentheses, no colons inside sentences."""


def _sentences(text: str) -> int:
    return len([s for s in re.split(r"(?<=[.!?])\s+", text.strip()) if s])


def acceptable(label: dict) -> list[str]:
    """Problems with a label; empty when it meets the rules."""
    out = []
    if len(label.get("title", "").split()) > 6 or not label.get("title", "").strip():
        out.append("title must be one to six words")
    if _sentences(label.get("summary", "")) != 2:
        out.append("summary must be two sentences")
    if not re.search(r"\byou(r)?\b", label.get("summary", ""), re.IGNORECASE):
        out.append("summary must be in the second person")
    if _sentences(label.get("advice", "")) != 1:
        out.append("advice must be one sentence")
    if any("\u2014" in label.get(k, "") for k in ("title", "summary", "advice")):
        out.append("no em dashes")
    return out


def _txt(value: str | None) -> str:
    return (value or "unknown").replace("_", " ")


def cluster_brief(cluster: dict, features: pl.DataFrame, events: pl.DataFrame) -> str:
    feats = features.filter(pl.col("cluster_id") == cluster["cluster_id"]).sort("rank")
    members = events.filter(pl.col("cluster_id") == cluster["cluster_id"])
    examples = members.sort(["loss", "event_id"], descending=[True, False]).head(EXAMPLES)
    lines = [
        f"Cluster {cluster['cluster_id']}: {cluster['events']} mistakes from {cluster['games']} games, "
        f"{cluster['share_of_loss']:.0%} of all expected points he lost in mistakes.",
        "Most over-represented features (share of the cluster, lift versus all mistakes):",
    ]
    for f in feats.iter_rows(named=True):
        lines.append(f"- {phrase(f['feature'])} [{f['feature']}]: {f['share']:.0%}, x{f['lift']:.1f}")
    lines.append("Example mistakes (largest first):")
    for e in examples.iter_rows(named=True):
        lines.append(
            f"- move {e['move_no']} as {e['my_color']}, {_txt(e['phase'])}, {_txt(e['standing'])}, "
            f"clock {_txt(e['clock_band'])}: played {e['san']}, the engine preferred {e['best_san']}, "
            f"lost {e['loss']:.2f} expected points ({_txt(e['kind'])})"
        )
    return "\n".join(lines)


async def ask_claude(brief: str, pays: chat.WhoPays) -> dict | None:
    async with pays.set_aside(MOST_A_LABEL_USD) as call:  # the day's limit, as for the chat, when a key pays
        most = MOST_A_LABEL_USD if call else None
        opts = dataclasses.replace(
            chat.options(str(uuid.uuid4()), resume=False, mcp_server=None, with_tools=False, most=most),
            system_prompt=SYSTEM,
            output_format={"type": "json_schema", "schema": SCHEMA},
            include_partial_messages=False,
            max_turns=4,
        )
        client = ClaudeSDKClient(options=opts)
        await client.connect()
        try:
            pays.asking(call)
            await client.query(brief)
            found = None
            async for msg in client.receive_response():
                await pays.count(msg, call)
                if isinstance(msg, ResultMessage) and not msg.is_error and isinstance(msg.structured_output, dict):
                    found = msg.structured_output
            return found
        finally:
            await client.disconnect()


def run() -> pl.DataFrame:
    pays = chat.WhoPays()  # one for all the labels, because the first one says whether a key pays
    out = parquet_dir()
    clusters = pl.read_parquet(out / "clusters.parquet")
    features = pl.read_parquet(out / "cluster_features.parquet")
    events = pl.read_parquet(out / "events.parquet")
    rows = []
    for c in clusters.sort("cluster_id").iter_rows(named=True):
        c = c | {"title": c["fallback_title"], "summary": None, "advice": None, "labelled_by": "fallback"}
        if c["listed"]:
            brief = cluster_brief(c, features, events)
            label = None
            try:
                label = asyncio.run(ask_claude(brief, pays))
            except Exception as err:  # Claude unavailable: keep the fallback
                print(f"  cluster {c['cluster_id']}: Claude unavailable ({type(err).__name__}: {err})")
            problems = acceptable(label) if label else ["no answer"]
            if label and not problems:
                c |= {k: label[k].strip() for k in ("title", "summary", "advice")} | {"labelled_by": "claude"}
            else:
                print(f"  cluster {c['cluster_id']}: keeping the fallback title ({'; '.join(problems)})")
        rows.append(c)
    labelled = pl.DataFrame(rows, schema=clusters.schema)
    write_parquet(labelled, out / "clusters.parquet")
    db.build()
    report(labelled, features)
    return labelled


def report(clusters: pl.DataFrame, features: pl.DataFrame) -> None:
    for c in clusters.filter(pl.col("listed")).sort("cluster_id").iter_rows(named=True):
        top = features.filter(pl.col("cluster_id") == c["cluster_id"]).sort("rank").head(5)
        tops = "; ".join(f"{r['feature']} {r['share']:.0%} x{r['lift']:.1f}" for r in top.iter_rows(named=True))
        print(f"[{c['cluster_id']}] {c['title']} ({c['labelled_by']}; fallback: {c['fallback_title']})")
        print(f"    {c['events']} events, {c['games']} games, {c['share_of_loss']:.1%} of loss | {tops}")
        print(f"    Summary: {c['summary']}")
        print(f"    Advice: {c['advice']}")
    print(json.dumps({"labelled_by_claude": int((clusters["labelled_by"] == "claude").sum())}))

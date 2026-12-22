"""The player's KPIs from the parquet files: the October benchmark against games played since.

Benchmark: the rapid games that ended in the 30 days up to 2026-11-01 11:45 AWST, the point coaching started.
Run `chess-coach analyse` first so the games are engine-analysed.
"""

from dataclasses import dataclass
from datetime import UTC, datetime

import polars as pl

from chess_coach.config import BENCH_END, BENCH_START, PERTH, games_parquet, moves_parquet

MIN_GAMES = 20  # below this, a shift in the KPIs is indistinguishable from game-to-game noise


def per_game(moves: pl.DataFrame) -> pl.DataFrame:
    """One row per game with that game's KPIs, from my moves (and my replies to opponent errors)."""
    mine = pl.col("mine")
    err = pl.col("cls").is_in(["Mistake", "Blunder"])
    blunder = pl.col("cls") == "Blunder"
    opp_error = ~mine & (pl.col("loss") >= 0.10)
    m = moves.sort("game_id", "ply").with_columns(
        next_loss=pl.col("loss").shift(-1).over("game_id"),
        next_best_san=pl.col("best_san").shift(-1).over("game_id"),
        next_best_uci=pl.col("best_uci").shift(-1).over("game_id"),
    )
    return (
        m.group_by("game_id")
        .agg(
            moves=mine.sum(),
            errors=(mine & err).sum(),
            blunders=(mine & blunder).sum(),
            accuracy=pl.col("accuracy").filter(mine).mean(),
            chances=(opp_error & pl.col("next_loss").is_not_null()).sum(),
            punished=(opp_error & (pl.col("next_loss") < 0.05)).sum(),
            # my blunder where the opponent's best reply captures on the square I just moved to
            hung=(
                mine
                & blunder
                & pl.col("next_best_san").str.contains("x", literal=True)
                & (pl.col("next_best_uci").str.slice(2, 2) == pl.col("uci").str.slice(2, 2))
            ).sum(),
            clock20=pl.col("clock_s").filter(mine & (pl.col("ply") >= 39)).first(),
            slow_low=(mine & (pl.col("clock_s") < 120) & (pl.col("spent_s") > 15)).sum(),
        )
        .with_columns(err_rate=pl.col("errors") / pl.col("moves"))
    )


def summary(df: pl.DataFrame) -> dict:
    res = df["outcome"].value_counts()
    count = dict(zip(res["outcome"], res["count"], strict=True))
    acc_cc = df["chesscom_acc_me"].drop_nulls()
    chances = df["chances"].sum()
    punished = df["punished"].sum()
    return {
        "Results W-D-L": f"{count.get('W', 0)}-{count.get('D', 0)}-{count.get('L', 0)}",
        "Mistake rate per move (median game)": f"{100 * df['err_rate'].median():.1f}%",
        "Blunders per game": f"{df['blunders'].mean():.2f}",
        "Accuracy, Lichess formula (median)": f"{df['accuracy'].median():.1f}",
        "Accuracy, Chess.com (median, reviewed)": f"{acc_cc.median():.1f} (n={acc_cc.len()})" if acc_cc.len() else "-",
        "Opponent errors punished": f"{100 * punished / chances:.0f}% ({punished}/{chances})" if chances else "-",
        "Hung the piece just moved, per game": f"{df['hung'].mean():.2f}",
        "Clock at move 20 (median)": clock(df["clock20"].median()),
        ">15s thinks under 2 min, per game": f"{df['slow_low'].mean():.2f}",
        "Lost on time": str(df.filter(pl.col("my_result") == "timeout").height),
    }


def clock(s) -> str:
    return "-" if s is None else f"{int(s) // 60}:{int(s) % 60:02d}"


def better_than(bench: pl.Series, value, higher_is_better: bool) -> str:
    vals = bench.drop_nulls()
    if value is None or not vals.len():
        return ""
    n = (vals < value).sum() if higher_is_better else (vals > value).sum()
    return f"{100 * n / vals.len():.0f}%"


@dataclass
class Report:
    bench: pl.DataFrame  # per-game KPIs of the benchmark games
    recent: pl.DataFrame  # per-game KPIs of the games since `since`
    expected_bench: int  # benchmark games that exist, analysed or not
    since: datetime


def compute(since: str | None = None, time_class: str = "rapid") -> Report:
    games = pl.read_parquet(games_parquet()).filter(pl.col("time_class") == time_class)
    moves = pl.read_parquet(moves_parquet())
    kpi = per_game(moves).join(games, on="game_id").sort("end_time")
    start = datetime.strptime(since, "%Y-%m-%d").replace(tzinfo=PERTH).astimezone(UTC) if since else BENCH_END
    bench_games = games.filter(pl.col("end_time").is_between(BENCH_START, BENCH_END) & (pl.col("rules") == "chess"))
    return Report(
        bench=kpi.filter(pl.col("end_time").is_between(BENCH_START, BENCH_END)),
        recent=kpi.filter(pl.col("end_time") >= start),
        expected_bench=bench_games.height,
        since=start,
    )


def run(since: str | None = None, time_class: str = "rapid") -> None:
    rep = compute(since, time_class)
    bench, recent = rep.bench, rep.recent
    if bench.height < rep.expected_bench:
        print(
            f"Warning: only {bench.height}/{rep.expected_bench} benchmark games are analysed; "
            "run chess-coach analyse --since 2026-10-02"
        )
    if not recent.height:
        print(f"No analysed {time_class} games since {rep.since.astimezone(PERTH):%Y-%m-%d %H:%M} AWST.")
        return

    b, r = summary(bench), summary(recent)
    first = f"{BENCH_START.astimezone(PERTH):%d %b} - {BENCH_END.astimezone(PERTH):%d %b %Y}"
    head = f"Benchmark ({bench.height}, {first})"
    print(f"\n{'KPI':40s} {head:34s} Since ({recent.height})")
    for k in b:
        print(f"{k:40s} {b[k]:34s} {r[k]}")

    print(
        "\nGames since (AWST)    Col Opponent              Res Mistakes  Acc   Clock@20 Punished Hung  "
        "Mistake rate better than"
    )
    for g in recent.iter_rows(named=True):
        when = g["end_time"].astimezone(PERTH).strftime("%a %d %b %H:%M")
        opp = f"{g['opp_username'][:14]} ({g['opp_rating']})"
        print(
            f"{when:21s} {g['my_color']:3s} {opp:21s} {g['outcome']:3s} {100 * g['err_rate']:5.1f}%   "
            f"{g['accuracy']:5.1f} {clock(g['clock20']):>8s} {g['punished']}/{g['chances']:<6} {g['hung']:<5} "
            f"{better_than(bench['err_rate'], g['err_rate'], False)} of benchmark games"
        )
    if recent.height < MIN_GAMES:
        print(f"\nOnly {recent.height} games since: too few to call a real change (about {MIN_GAMES} needed).")

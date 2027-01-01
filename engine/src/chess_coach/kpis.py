"""The player's KPIs from the analysed games, before and after.

A player whose coaching began on a known day (`config.Coaching`) has a benchmark, the games that ended in the 30 days
before it, and it is set against the games since. For anyone else it is their last 20 games against the ones before.
Run `chess-coach analyse` first so the games are engine-analysed.
"""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from itertools import groupby
from statistics import fmean, median

from chess_coach import config, db, game_accuracy
from chess_coach.config import coaching, time_zone

MIN_GAMES = 20  # below this, a shift in the KPIs is indistinguishable from game-to-game noise
BENCHMARK = timedelta(days=30)


def _known(values) -> list:
    return [v for v in values if v is not None]


def per_game(moves: list[dict]) -> dict[str, dict]:
    """Each game's KPIs, from my moves (and my replies to opponent errors), by game id. It needs those of both sides."""
    out = {}
    ordered = sorted(moves, key=lambda m: (m["game_id"], m["ply"]))
    for game_id, rows in groupby(ordered, key=lambda m: m["game_id"]):
        played = list(rows)
        after = [*played[1:], None]
        mine = [(m, reply) for m, reply in zip(played, after, strict=True) if m["mine"]]
        chances = [
            reply
            for m, reply in zip(played, after, strict=True)
            if not m["mine"] and m["loss"] >= 0.10 and reply is not None and reply["loss"] is not None
        ]
        errors = sum(m["cls"] in ("Mistake", "Blunder") for m, _ in mine)
        out[game_id] = {
            "moves": len(mine),
            "errors": errors,
            "blunders": sum(m["cls"] == "Blunder" for m, _ in mine),
            "accuracy": game_accuracy.accuracy(
                cost for m, cost in zip(played, game_accuracy.costs_of(played), strict=True) if m["mine"]
            ),
            "chances": len(chances),
            "punished": sum(reply["loss"] < 0.05 for reply in chances),
            # my blunder where the opponent's best reply captures on the square I just moved to
            "hung": sum(
                m["cls"] == "Blunder"
                and reply is not None
                and "x" in (reply["best_san"] or "")
                and reply["best_uci"][2:4] == m["uci"][2:4]
                for m, reply in mine
            ),
            "clock20": next((m["clock_s"] for m, _ in mine if m["ply"] >= 39), None),
            "slow_low": sum(
                m["clock_s"] is not None and m["spent_s"] is not None and m["clock_s"] < 120 and m["spent_s"] > 15
                for m, _ in mine
            ),
            "err_rate": errors / len(mine) if mine else None,
        }
    return out


def _median(values) -> float | None:
    known = _known(values)
    return median(known) if known else None


def summary(games: list[dict]) -> dict:
    def outcomes(letter: str) -> int:
        return sum(g["outcome"] == letter for g in games)

    acc_cc = _known(g["chesscom_acc_me"] for g in games)
    chances = sum(g["chances"] for g in games)
    punished = sum(g["punished"] for g in games)
    return {
        "Results W-D-L": f"{outcomes('W')}-{outcomes('D')}-{outcomes('L')}",
        "Mistake rate per move (median game)": f"{100 * (_median(g['err_rate'] for g in games) or 0):.1f}%",
        "Blunders per game": f"{fmean(g['blunders'] for g in games):.2f}",
        "Accuracy (median game)": f"{_median(g['accuracy'] for g in games) or 0:.1f}",
        "Accuracy, Chess.com (median, reviewed)": f"{median(acc_cc):.1f} (n={len(acc_cc)})" if acc_cc else "-",
        "Opponent errors punished": f"{100 * punished / chances:.0f}% ({punished}/{chances})" if chances else "-",
        "Hung the piece just moved, per game": f"{fmean(g['hung'] for g in games):.2f}",
        "Clock at move 20 (median)": clock(_median(g["clock20"] for g in games)),
        ">15s thinks under 2 min, per game": f"{fmean(g['slow_low'] for g in games):.2f}",
        "Lost on time": str(sum(g["my_result"] == "timeout" for g in games)),
    }


def clock(s) -> str:
    return "-" if s is None else f"{int(s) // 60}:{int(s) % 60:02d}"


def better_than(bench: list, value, higher_is_better: bool) -> str:
    vals = _known(bench)
    if value is None or not vals:
        return ""
    n = sum(v < value if higher_is_better else v > value for v in vals)
    return f"{100 * n / len(vals):.0f}%"


@dataclass
class Report:
    before: list[dict]  # the games to compare with, with their KPIs: the benchmark when there is one
    recent: list[dict]  # the games after them, with theirs
    benchmark: tuple[datetime, datetime] | None  # when it began and ended
    missing: int  # benchmark games that are not analysed
    since: datetime | None  # when `recent` begins, if a time decides it and not their number


def compute(since: str | None = None, time_class: str | None = None) -> Report:
    time_class = time_class or config.time_class()
    with db.connect() as con:
        games = db.fetch_dicts(
            con.execute("SELECT * EXCLUDE (pgn) FROM games WHERE time_class = ? ORDER BY end_time", [time_class])
        )
        moves = db.fetch_dicts(
            con.execute(
                "SELECT game_id, ply, color, mine, loss, cls, uci, best_san, best_uci, eval_before_cp, eval_after_cp, "
                "clock_s, spent_s "
                "FROM moves WHERE game_id IN (SELECT game_id FROM games WHERE time_class = ?)",
                [time_class],
            )
        )
    found = per_game(moves)
    kpi = [found[g["game_id"]] | g for g in games if g["game_id"] in found]
    began, zone = coaching().start, time_zone()
    since_at = datetime.strptime(since, "%Y-%m-%d").replace(tzinfo=zone).astimezone(UTC) if since else began
    if began:
        first = began - BENCHMARK
        before = [g for g in kpi if first <= g["end_time"] <= began]
        expected = sum(first <= g["end_time"] <= began and g["rules"] == "chess" for g in games)
        recent = [g for g in kpi if g["end_time"] >= since_at]
        return Report(before, recent, (first, began), max(0, expected - len(before)), since_at)
    if since_at:
        before = [g for g in kpi if g["end_time"] < since_at]
        return Report(before, kpi[len(before) :], None, 0, since_at)
    return Report(kpi[:-MIN_GAMES], kpi[-MIN_GAMES:], None, 0, None)


def run(since: str | None = None, time_class: str | None = None) -> None:
    time_class = time_class or config.time_class()
    rep, zone = compute(since, time_class), time_zone()
    before, recent = rep.before, rep.recent
    if rep.missing:
        print(
            f"Warning: {rep.missing} of the {rep.missing + len(before)} benchmark games are not analysed; "
            f"run chess-coach analyse --since {rep.benchmark[0].astimezone(zone):%Y-%m-%d}"
        )
    if not recent:
        after = f" since {rep.since.astimezone(zone):%Y-%m-%d %H:%M %Z}" if rep.since else ""
        print(f"No analysed {time_class} games{after}.")
        return

    r = summary(recent)
    b = summary(before) if before else dict.fromkeys(r, "-")
    head = f"Before ({len(before)})"
    if rep.benchmark:
        first, last = (at.astimezone(zone) for at in rep.benchmark)
        head = f"Benchmark ({len(before)}, {first:%d %b} - {last:%d %b %Y})"
    print(f"\n{'KPI':40s} {head:34s} {'Since' if rep.since else 'Last'} ({len(recent)})")
    for k in b:
        print(f"{k:40s} {b[k]:34s} {r[k]}")

    ended = f"Games ({recent[-1]['end_time'].astimezone(zone):%Z})"
    print(
        f"\n{ended:21s} Col Opponent              Res Mistakes  Acc   Clock@20 Punished Hung  Mistake rate better than"
    )
    for g in recent:
        when = g["end_time"].astimezone(zone).strftime("%a %d %b %H:%M")
        opp = f"{g['opp_username'][:14]} ({g['opp_rating']})"
        print(
            f"{when:21s} {g['my_color']:3s} {opp:21s} {g['outcome']:3s} {100 * g['err_rate']:5.1f}%   "
            f"{g['accuracy']:5.1f} {clock(g['clock20']):>8s} {g['punished']}/{g['chances']:<6} {g['hung']:<5} "
            f"{better_than([b['err_rate'] for b in before], g['err_rate'], False)} of the games before"
        )
    if len(recent) < MIN_GAMES:
        print(f"\nOnly {len(recent)} games to compare: too few to call a real change (about {MIN_GAMES} needed).")

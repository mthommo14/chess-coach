"""Download the player's games from Chess.com or Lichess into <data>/raw/<username>/.

Writes games/YYYY-MM.json (one file per month, in the shape of Chess.com's monthly archives), plus profile.json and
stats.json. From Chess.com older months are cached; the newest two are always refetched, because it files games by US
date, so games played early on the 1st (Perth time) land in the previous month's archive.

A player who was added in the app starts with their newest games only (`ENOUGH`), because years of them take minutes to
fetch. Months before the oldest one that is here are fetched only when they are asked for (`collect --all`).
"""

import json
import os
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path

from chess_coach import endpoints, lichess
from chess_coach.config import LICHESS, offline, raw_dir, site, username

ENOUGH = 200  # of the newest games to start a new player with
MOST_MONTHS = 12  # that are looked through for them
LICHESS_MOST = 1000  # games in one answer, which sends about 20 a second
LATE_MS = 30 * 86_400_000  # a correspondence game can end this long after a newer one


def save(path: Path, data: dict) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data), encoding="utf-8")
    os.replace(tmp, path)


def played_in(game: dict) -> bool:
    """Whether the player is on either side of this game."""
    return username() in (game["white"]["username"].lower(), game["black"]["username"].lower())


def _month(path: Path) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))["games"]


def run(refetch_all: bool = False) -> None:
    raw = raw_dir()
    if offline():
        print(f"Offline: using the games already in {raw / 'games'}")
        return
    if not username():
        print("This player has no account to fetch games from.")
        return
    (raw / "games").mkdir(parents=True, exist_ok=True)
    fetched = _from_lichess(raw, refetch_all) if site() == LICHESS else _from_chess_com(raw, refetch_all)
    total = sum(len(_month(p)) for p in (raw / "games").glob("*.json"))
    print(f"{fetched}, {total} games in {raw / 'games'}")


def _from_chess_com(raw: Path, refetch_all: bool) -> str:
    save(raw / "profile.json", endpoints.get(endpoints.profile()))
    save(raw / "stats.json", endpoints.get(endpoints.stats()))
    months = [tuple(url.rstrip("/").split("/")[-2:]) for url in endpoints.get(endpoints.archives())["archives"]]
    oldest = min((p.stem for p in (raw / "games").glob("*.json")), default=None)
    fetched = found = 0
    for i, (year, mon) in enumerate(reversed(months)):  # newest first, so that a start that is cut short has no gap
        path = raw / "games" / f"{year}-{mon}.json"
        further_back = oldest is None or path.stem < oldest
        if further_back and not refetch_all and (found >= ENOUGH or i >= MOST_MONTHS):
            break
        if refetch_all or i < 2 or not path.exists() or not all(map(played_in, _month(path))):
            save(path, endpoints.get(endpoints.month(int(year), int(mon))))
            fetched += 1
        found += len(_month(path))
    return f"{len(months)} monthly archives ({fetched} fetched now)"


def _from_lichess(raw: Path, refetch_all: bool) -> str:
    account = endpoints.get(endpoints.lichess_profile())
    save(raw / "profile.json", {"username": account["id"]})
    save(raw / "stats.json", lichess.stats(account))
    months = {p.stem: {g["url"]: g for g in _month(p)} for p in (raw / "games").glob("*.json")}
    newest = max((g["end_time"] for games in months.values() for g in games.values()), default=None)
    since = None if newest is None or refetch_all else newest * 1000 - LATE_MS
    most = ENOUGH if newest is None and not refetch_all else LICHESS_MOST
    new: dict[str, dict[str, dict]] = defaultdict(dict)
    found = [g for g in map(lichess.game, endpoints.get_lines(endpoints.lichess_games(most, since))) if g]
    for g in found:
        new[f"{datetime.fromtimestamp(g['end_time'], UTC):%Y-%m}"][g["url"]] = g
    for month, games in new.items():
        save(raw / "games" / f"{month}.json", {"games": list((months.get(month, {}) | games).values())})
    return f"{len(found)} games fetched from Lichess"

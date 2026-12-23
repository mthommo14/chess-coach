"""Download the player's Chess.com data into <data>/raw/<username>/.

Writes games/YYYY-MM.json (one file per monthly archive), plus profile.json and stats.json.
Older months are cached; the newest two are always refetched, because Chess.com files games by US date,
so games played early on the 1st (Perth time) land in the previous month's archive.
"""

import json
import os
from pathlib import Path

from chess_coach import endpoints
from chess_coach.config import offline, raw_dir, username


def save(path: Path, data: dict) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data))
    os.replace(tmp, path)


def played_in(game: dict) -> bool:
    """Whether the player is on either side of this game."""
    return username() in (game["white"]["username"].lower(), game["black"]["username"].lower())


def _month(path: Path) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))["games"]


def run(refetch_all: bool = False) -> None:
    if offline():
        print(f"Offline: using the games already in {raw_dir() / 'games'}")
        return
    raw = raw_dir()
    (raw / "games").mkdir(parents=True, exist_ok=True)
    save(raw / "profile.json", endpoints.get(endpoints.profile()))
    save(raw / "stats.json", endpoints.get(endpoints.stats()))

    urls = endpoints.get(endpoints.archives())["archives"]
    fetched = 0
    for i, url in enumerate(urls):
        year, mon = url.rstrip("/").split("/")[-2:]
        path = raw / "games" / f"{year}-{mon}.json"
        if path.exists() and not refetch_all and i < len(urls) - 2 and all(map(played_in, _month(path))):
            continue
        save(path, endpoints.get(endpoints.month(int(year), int(mon))))
        fetched += 1

    total = sum(len(_month(p)) for p in (raw / "games").glob("*.json"))
    print(f"{len(urls)} monthly archives ({fetched} fetched now), {total} games in {raw / 'games'}")

"""Download the player's games from Chess.com or Lichess into <data>/raw/<username>/.

Writes games/YYYY-MM.json (one file per month, in the shape of Chess.com's monthly archives), plus profile.json and
stats.json. From Chess.com older months are cached; the newest two are always refetched, because it files games by US
date, so games played early on the 1st (Perth time) land in the previous month's archive.

A player who said from which day on they want their games (`Player.since`) has all of those, up to `MOST`. Anyone else
who was added in the app starts with their newest games only (`ENOUGH`), because years of them take minutes to fetch.
Months before the oldest one that is here are then fetched only when they are asked for (`collect --all`), or when too
few of the kind they play are here for the number they chose (`look_back`), which also settles their day.

A month's file also has the site's `tag` for it, so that a month that has not changed is not sent again. With a day to
start from it says `from` which moment on it is whole, in seconds since 1970.
"""

import json
import re
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from pathlib import Path

from chess_coach import endpoints, files, lichess
from chess_coach.config import FIRST_DAY, LICHESS, offline, player, raw_dir, site, time_zone, username

ENOUGH = 200  # of the newest games to start a new player with
MOST_MONTHS = 12  # that are looked through for them
MOST = 5000  # of the newest games from the player's day on, and with so many here `look_back` goes no further
LICHESS_MOST = 1000  # games in one answer, which sends about 20 a second
US_DATE = timedelta(hours=10)  # Chess.com's day begins at most so long after that of UTC
HAS_A_MOVE = r"(?m)^\d+\."  # in a game's PGN. One that ended before that has nothing in it
LATE_MS = 30 * 86_400_000  # a correspondence game can end this long after a newer one


def save(path: Path, data: dict) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data), encoding="utf-8")
    files.replace(tmp, path)  # the app can be reading the ratings just then


def played_in(game: dict) -> bool:
    """Whether the player is on either side of this game."""
    return username() in (game["white"]["username"].lower(), game["black"]["username"].lower())


def starts() -> float | None:
    """When the day begins from which the player wants their games, in seconds since 1970."""
    chosen = player()
    if chosen is None or not chosen.since:
        return None
    return datetime.strptime(chosen.since, "%Y-%m-%d").replace(tzinfo=time_zone()).timestamp()


def _read(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _month(path: Path) -> list[dict]:
    return _read(path)["games"]


def _here(raw: Path) -> int:
    return sum(len(_month(p)) for p in (raw / "games").glob("*.json"))


def run(refetch_all: bool = False, quickly: bool = False) -> None:
    """`quickly` is for somebody who is waiting: from Lichess, which sends 25 games a second, only the newest come at
    first. `unfinished` says so, and the next run fetches the rest."""
    raw = raw_dir()
    if offline():
        print(f"Offline: using the games already in {raw / 'games'}")
        return
    if not username():
        print("This player has no account to fetch games from.")
        return
    (raw / "games").mkdir(parents=True, exist_ok=True)
    start = starts()
    if site() == LICHESS:
        fetched = _from_lichess(raw, refetch_all) if start is None else _from_lichess_since(raw, start, quickly)
    else:
        fetched = _from_chess_com(raw, refetch_all) if start is None else _from_chess_com_since(raw, start)
    print(f"{fetched}, {_here(raw)} games in {raw / 'games'}")


def _months_of_chess_com(raw: Path) -> list[tuple[Path, str]]:
    """Each month with games, newest first: its file and its address. The ratings come first."""
    save(raw / "profile.json", endpoints.get(endpoints.profile()))
    save(raw / "stats.json", endpoints.get(endpoints.stats()))
    named = [url.rstrip("/").split("/")[-2:] for url in endpoints.get(endpoints.archives())["archives"]]
    return [(raw / "games" / f"{year}-{mon}.json", endpoints.month(int(year), int(mon))) for year, mon in named[::-1]]


def _fetch_month(path: Path, url: str) -> dict:
    """The month as the site has it now, whole."""
    kept = _read(path) if path.exists() else {}
    whole = "tag" in kept and "from" not in kept and all(map(played_in, kept["games"]))
    found, tag = endpoints.get_if_new(url, kept["tag"] if whole else None)
    return kept if found is None else {"games": found["games"]} | ({"tag": tag} if tag else {})


def _from_chess_com(raw: Path, refetch_all: bool) -> str:
    months = _months_of_chess_com(raw)
    oldest = min((p.stem for p in (raw / "games").glob("*.json")), default=None)
    fetched = found = 0
    for i, (path, url) in enumerate(months):  # newest first, so that a start that is cut short has no gap
        further_back = oldest is None or path.stem < oldest
        if further_back and not refetch_all and (found >= ENOUGH or i >= MOST_MONTHS):
            break
        if refetch_all or i < 2 or not path.exists() or not all(map(played_in, _month(path))):
            save(path, _fetch_month(path, url))
            fetched += 1
        found += len(_month(path))
    return f"{len(months)} monthly archives ({fetched} fetched now)"


def _from_chess_com_since(raw: Path, start: float) -> str:
    """Every month from the one with that moment on. A game early on the 1st can be in the month before."""
    months = _months_of_chess_com(raw)
    first = f"{datetime.fromtimestamp(start, UTC) - US_DATE:%Y-%m}"
    fetched = found = 0
    for i, (path, url) in enumerate(months):
        if path.stem < first or found >= MOST:
            break
        kept = _read(path) if path.exists() else None
        # A month that was cut where there were enough has `full`, and would be cut there again.
        lacks = kept is not None and kept.get("from", start) > start and not kept.get("full")
        if i < 2 or kept is None or lacks or not all(map(played_in, kept["games"])):
            kept = _cut(_fetch_month(path, url), start, MOST - found)
            save(path, kept)
            fetched += 1
        found += len(kept["games"])
    return f"{len(months)} monthly archives ({fetched} fetched now)"


def look_back(wanted: int, kind: str | None) -> str | None:
    """Fetch further back, until so many games of this kind are here, or of any when it is None, or `MOST` in all, or
    the site has no older ones. Returns the day from which on all games are here by then, `FIRST_DAY` when that is every
    one, and None when nobody can be asked."""
    raw = raw_dir()
    if offline() or not username():
        return None
    further = _back_on_lichess if site() == LICHESS else _back_on_chess_com
    if further(raw, wanted, kind):
        return FIRST_DAY.isoformat()
    oldest = min(g["end_time"] for g in _all(raw))
    return max(FIRST_DAY, datetime.fromtimestamp(oldest, time_zone()).date()).isoformat()


def _all(raw: Path) -> list[dict]:
    return [g for p in (raw / "games").glob("*.json") for g in _month(p)]


def _count(games: list[dict], kind: str | None) -> int:
    """How many of them are of this kind, or of any when it is None, and can be analysed."""
    return sum(
        kind in (None, g["time_class"])
        and g["rules"] == "chess"
        and re.search(HAS_A_MOVE, g.get("pgn", "")) is not None
        for g in games
    )


def _back_on_chess_com(raw: Path, wanted: int, kind: str | None) -> bool:
    """Returns whether all games are here now."""
    here = found = 0
    for path, url in _months_of_chess_com(raw):  # newest first, so that one that is cut short leaves no gap
        if found >= wanted or here >= MOST:
            return False
        month = _read(path) if path.exists() else None
        if month is None or "from" in month:
            month = _fetch_month(path, url)
            save(path, month)
        here += len(month["games"])
        found += _count(month["games"], kind)
    return True


def _back_on_lichess(raw: Path, wanted: int, kind: str | None) -> bool:
    """The same. They are asked for by when they began, and all that began since the oldest one here ended are here."""
    while True:
        games, until = _all(raw), _reached(raw)
        if _count(games, kind) >= wanted or len(games) >= MOST:
            return False
        if until is None:
            if not games:  # the newest were asked for, and there are none
                return True
            until = min(g["end_time"] for g in games) * 1000
        sent = endpoints.get_lines(endpoints.lichess_games(ENOUGH, until_ms=until))
        _add_from_lichess(raw, sent)
        whole = len(sent) < ENOUGH
        save(_reach(raw), {"from": 0 if whole else min(g["createdAt"] for g in sent)})
        if whole:
            return True


def _cut(month: dict, start: float, room: int) -> dict:
    """What there is of it from that moment on, the newest first where there is no room for all."""
    games = [g for g in month["games"] if g["end_time"] >= start]
    if len(games) > room:
        kept = sorted(games, key=lambda g: g["end_time"])[-room:]
        return {"games": kept, "from": kept[0]["end_time"], "full": True}
    # Only a month that lost a game to it has to be fetched again for an earlier day.
    return month if len(games) == len(month["games"]) else {"games": games, "from": start}


def _lichess_account(raw: Path) -> None:
    account = endpoints.get(endpoints.lichess_profile())
    save(raw / "profile.json", {"username": account["id"]})
    save(raw / "stats.json", lichess.stats(account))


def _add_from_lichess(raw: Path, sent: list[dict]) -> int:
    """Put the games that were sent beside those that are here, by month. Returns how many there were."""
    new: dict[str, dict[str, dict]] = defaultdict(dict)
    found = [g for g in map(lichess.game, sent) if g]
    for g in found:
        new[f"{datetime.fromtimestamp(g['end_time'], UTC):%Y-%m}"][g["url"]] = g
    for month, games in new.items():
        path = raw / "games" / f"{month}.json"
        kept = {g["url"]: g for g in _month(path)} if path.exists() else {}
        save(path, {"games": list((kept | games).values())})
    return len(found)


def _newest(raw: Path) -> int | None:
    return max((g["end_time"] for p in (raw / "games").glob("*.json") for g in _month(p)), default=None)


def _from_lichess(raw: Path, refetch_all: bool) -> str:
    _lichess_account(raw)
    newest = _newest(raw)
    since = None if newest is None or refetch_all else newest * 1000 - LATE_MS
    most = ENOUGH if newest is None and not refetch_all else LICHESS_MOST
    found = _add_from_lichess(raw, endpoints.get_lines(endpoints.lichess_games(most, since)))
    return f"{found} games fetched from Lichess"


def _reach(raw: Path) -> Path:
    """The moment in milliseconds from which on all games from Lichess are here."""
    return raw / "reach.json"


def _reached(raw: Path) -> int | None:
    try:
        return _read(_reach(raw))["from"]
    except (OSError, ValueError, KeyError):
        return None


def unfinished() -> bool:
    """Whether there are games since the player's day that a quick run has left."""
    start = starts()
    if site() != LICHESS or start is None or offline():
        return False
    reached = _reached(raw_dir())
    return reached is None or reached > int(start * 1000)


def _from_lichess_since(raw: Path, start: float, quickly: bool) -> str:
    _lichess_account(raw)
    start_ms, reached, newest = int(start * 1000), _reached(raw), _newest(raw)
    if reached is None or newest is None:
        most = ENOUGH if quickly else MOST
        sent = endpoints.get_lines(endpoints.lichess_games(most, start_ms))
        found = _add_from_lichess(raw, sent)
        reached = min(g["createdAt"] for g in sent) if quickly and len(sent) >= most else start_ms
    else:
        since = max(start_ms, newest * 1000 - LATE_MS)
        found = _add_from_lichess(raw, endpoints.get_lines(endpoints.lichess_games(MOST, since)))
        if reached > start_ms and not quickly:
            if (room := MOST - _here(raw)) > 0:
                sent = endpoints.get_lines(endpoints.lichess_games(room, start_ms, until_ms=reached))
                found += _add_from_lichess(raw, sent)
            reached = start_ms
    save(_reach(raw), {"from": reached})
    return f"{found} games fetched from Lichess"

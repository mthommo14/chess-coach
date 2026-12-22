"""Chess.com public API (PubAPI) endpoints.

Read-only, no auth, public data only.
Docs: https://www.chess.com/news/view/published-data-api
"""

import json
import time
import urllib.error
import urllib.request

from chess_coach.config import USER_AGENT, username

BASE = "https://api.chess.com/pub"


def profile(user: str | None = None) -> str:
    return f"{BASE}/player/{user or username()}"


def stats(user: str | None = None) -> str:
    return f"{BASE}/player/{user or username()}/stats"


def archives(user: str | None = None) -> str:
    """List of monthly archive URLs, oldest first."""
    return f"{BASE}/player/{user or username()}/games/archives"


def month(year: int, mon: int, user: str | None = None) -> str:
    """All games in one monthly archive."""
    return f"{BASE}/player/{user or username()}/games/{year}/{mon:02d}"


def get(url: str, retries: int = 3) -> dict:
    """GET a PubAPI URL and return the decoded JSON, backing off on rate limits (HTTP 429)."""
    for attempt in range(retries):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as err:
            if err.code == 429 and attempt < retries - 1:
                time.sleep(2 * (attempt + 1))
                continue
            raise
    raise RuntimeError(f"unreachable: {url}")

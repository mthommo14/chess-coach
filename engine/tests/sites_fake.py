"""Stand-ins for Chess.com and Lichess behind `urlopen`, so everything of ours runs up to the network."""

import hashlib
import io
import json
import threading
import urllib.error
from urllib.parse import parse_qs, urlsplit

JOINED = 1_600_000_000
NOW = 1_797_000_000  # what the tests take for now, when they make up games
DAY = 86_400


def pgn(moves: str, white: str, black: str, result: str, **more: str) -> str:
    headers = {"White": white, "Black": black, "Result": result} | more
    return "\n".join(f'[{k} "{v}"]' for k, v in headers.items()) + f"\n\n{moves} {result}\n"


def chess_com_game(number: int, white: str, black: str, ended: int, kind: str = "rapid", moves: str = "1. e4 e5",
                   control: str = "600") -> dict:  # fmt: skip
    link = f"https://www.chess.com/game/live/{number}"
    return {
        "url": link, "time_class": kind, "time_control": control, "end_time": ended, "rated": True, "rules": "chess",
        "pgn": pgn(moves, white, black, "1-0", ECO="C20", Link=link), "eco": "https://www.chess.com/openings/Kings-Pawn",
        "white": {"username": white, "rating": 1150, "result": "win"},
        "black": {"username": black, "rating": 1134, "result": "resigned"},
    }  # fmt: skip


def lichess_game(game_id: str, white: str, black: str, ended: int, **more) -> dict:
    return {
        "id": game_id, "rated": True, "variant": "standard", "speed": "blitz", "perf": "blitz", "status": "resign",
        "createdAt": ended * 1000 - 60_000, "lastMoveAt": ended * 1000, "winner": "white", "moves": "e4 e5",
        "players": {"white": {"user": {"name": white, "id": white.lower()}, "rating": 1500},
                    "black": {"user": {"name": black, "id": black.lower()}, "rating": 1480}},
        "clock": {"initial": 300, "increment": 3, "totalTime": 420},
        "opening": {"eco": "C20", "name": "King's Pawn Game"},
        "pgn": pgn("1. e4 { [%clk 0:05:00] } 1... e5 { [%clk 0:05:00] }", white, black, "1-0", ECO="C20",
                   Site=f"https://lichess.org/game/{game_id}"),
    } | more  # fmt: skip


class Answer(io.BytesIO):
    def __init__(self, body: bytes, tag: str | None = None):
        super().__init__(body)
        self.headers = {"ETag": tag} if tag else {}


class Sites:
    """`chess_com` and `lichess` map a username to its games. `refuse` answers the next requests with these codes.
    `unchanged` has the addresses that were asked for with the tag they still have."""

    def __init__(self):
        self.chess_com: dict[str, list[dict]] = {}
        self.lichess: dict[str, list[dict]] = {}
        self.rapid = 1134
        self.closed: set[str] = set()
        self.refuse: list[int] = []
        self.asked: list[str] = []
        self.unchanged: list[str] = []
        self.headers: list[dict] = []
        self.at_once = self.most_at_once = 0
        self._lock = threading.Lock()

    def __call__(self, request, timeout: float):
        url = urlsplit(request.full_url)
        with self._lock:
            self.asked.append(url.path)
            self.headers.append(dict(request.headers))
            self.at_once += 1
            self.most_at_once = max(self.most_at_once, self.at_once)
        try:
            if self.refuse and (code := self.refuse.pop(0)) != 200:
                raise urllib.error.HTTPError(request.full_url, code, "no", None, None)
            found = (self._lichess if url.netloc == "lichess.org" else self._chess_com)(url.path, parse_qs(url.query))
            if found is None:
                raise urllib.error.HTTPError(request.full_url, 404, "Not Found", None, None)
        finally:
            with self._lock:
                self.at_once -= 1
        body = found if isinstance(found, bytes) else json.dumps(found).encode()
        if url.netloc == "lichess.org":
            return Answer(body)
        tag = f'W/"{hashlib.sha256(body).hexdigest()[:16]}"'
        if request.get_header("If-none-match") == tag:
            self.unchanged.append(url.path)
            raise urllib.error.HTTPError(request.full_url, 304, "Not Modified", None, None)
        return Answer(body, tag)

    def _chess_com(self, path: str, _query: dict) -> dict | None:
        user, *rest = path.removeprefix("/pub/player/").split("/")
        if user not in self.chess_com:
            return None
        if not rest:
            status = "closed" if user in self.closed else "basic"
            return {"username": user, "url": f"https://www.chess.com/member/{user}", "joined": JOINED,
                    "last_online": JOINED, "status": status}  # fmt: skip
        if rest == ["stats"]:
            return {"chess_rapid": {"last": {"rating": self.rapid}}} if self.rapid else {}
        months: dict[str, list[dict]] = {}
        for game in sorted(self.chess_com[user], key=lambda g: g["end_time"]):
            months.setdefault(_month(game["end_time"]), []).append(game)
        if rest == ["games", "archives"]:
            return {"archives": [f"https://api.chess.com/pub/player/{user}/games/{m}" for m in months]}
        return {"games": months["/".join(rest[1:])]}

    def _lichess(self, path: str, query: dict) -> dict | bytes | None:
        if path.startswith("/api/user/"):
            user = path.rsplit("/", 1)[-1]
            if user not in self.lichess:
                return None
            return {"id": user, "username": user.title(), "url": f"https://lichess.org/@/{user.title()}",
                    "createdAt": JOINED * 1000, "seenAt": JOINED * 1000,
                    "perfs": {"blitz": {"games": 9, "rating": 1500, "rd": 60},
                              "rapid": {"games": 0, "rating": 1500, "rd": 500}}}  # fmt: skip
        if path.startswith("/game/export/"):
            wanted = path.rsplit("/", 1)[-1]
            return next((g for games in self.lichess.values() for g in games if g["id"] == wanted), None)
        games = sorted(self.lichess[path.rsplit("/", 1)[-1]], key=lambda g: -g["lastMoveAt"])
        since, until = int(query.get("since", ["0"])[0]), int(query.get("until", ["9" * 15])[0])
        games = [g for g in games if since <= g["createdAt"] <= until][: int(query["max"][0])]
        return b"".join(json.dumps(g).encode() + b"\n" for g in games)


def _month(seconds: int) -> str:
    from datetime import UTC, datetime

    return f"{datetime.fromtimestamp(seconds, UTC):%Y/%m}"

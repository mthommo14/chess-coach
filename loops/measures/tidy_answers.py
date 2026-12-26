"""What a checkout's engine answers, for `tidy` to hold beside what the other side answers.

    python tidy_answers.py <out.json>          with the environment of the checkout and a copy of the made-up player

It asks every address of the API that reads something, goes through what a player does with puzzles, lessons, games and
questions, runs the coach's tools, and writes down all that Claude would be told: the system prompt, the tools and each
question as it is sent. No model is asked: something that only listens stands in its place.
"""

import io
import json
import random
import re
import secrets
import sys
import uuid
from typing import ClassVar

import chess
import chess.pgn
from claude_agent_sdk import AssistantMessage, ResultMessage, TextBlock
from fastapi.testclient import TestClient

WINS = "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4"
ITALIAN = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"
OPERA = """1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5
10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0"""
PGN = '[White "Alex"]\n[Black "Sam"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'
VARIES = (
    (r"\d{4}-\d\d-\d\d(T[\d:.]+(Z|\+00:00)?)?", "<day>"),  # when something was made just now
    (r'"(ms|took|seconds|build|pid)": ?"?[\w.]+"?', r'"\1": "<it>"'),
    (r"\b(just now|\d+ (second|minute)s? ago)\b", "<lately>"),
)


class Listener:
    """In the place of Claude: keeps what it is told, and says one sentence."""

    told: ClassVar[list] = []

    def __init__(self, options):
        Listener.told.append({"system": options.system_prompt, "model": options.model})

    async def connect(self):
        pass

    async def query(self, prompt, *more):
        Listener.told.append({"asked": prompt if isinstance(prompt, str) else str(prompt), "with": repr(more)})

    async def receive_response(self):
        yield AssistantMessage(content=[TextBlock(text="Look at f7.")], model="m")
        yield ResultMessage(subtype="success", duration_ms=1, duration_api_ms=1, is_error=False, num_turns=1,
                            session_id="listener")  # fmt: skip

    async def interrupt(self):
        pass

    async def disconnect(self):
        pass


def board(fen: str, **more) -> dict:
    return {"mode": "free", "event_id": None, "puzzle": None, "lesson": None, "game": None, "orientation": "white",
            "start_fen": fen, "moves": [], "fen": fen, "drawn": None, "answer": None} | more  # fmt: skip


def api(client: TestClient, said: dict) -> None:
    """What a player's app asks for, page by page, and what they do on it."""

    def ask(way: str, address: str, body: dict | None = None):
        reply = client.request(way, f"/api{address}", json=body)
        said[f"{len(said):03} {way} {address} {json.dumps(body)[:90] if body else ''}"] = [
            reply.status_code,
            reply.text,
        ]
        return reply.json() if reply.headers.get("content-type", "").startswith("application/json") else {}

    ask("GET", "/health?counts=true")
    for address in ("/player", "/players/removed", "/profile", "/steps", "/strength", "/progress", "/path", "/notes",
                    "/jobs", "/training-options", "/training-starts", "/training-starts?level=strong", "/brilliant",
                    "/lessons", "/walks", "/chats", "/threads", "/ai-players", "/ai-games", "/encyclopedia",
                    "/nowhere", "/games/nothing", "/lessons/nothing"):  # fmt: skip
        ask("GET", address)
    for words in ("fork", "how do I castle", "sicilian", "Tal", "rook ending"):
        ask("GET", f"/encyclopedia/search?q={words}")
    for one in ask("GET", "/ai-games").get("games", [])[:1]:
        ask("GET", f"/ai-games/{one['id']}")
    shelf = ask("GET", "/encyclopedia").get("topics", [])
    for topic in shelf:
        for note in topic.get("notes", [])[:2]:
            ask("GET", f"/encyclopedia/{note['id']}")
    for game in ask("GET", "/games?limit=20").get("games", [])[:4]:
        found = ask("GET", f"/games/{game['id']}")
        for move in (found.get("moves") or [])[8:20:5]:
            ask("POST", f"/games/{game['id']}/try", {"ply": move["ply"], "move": move["uci"]})
    sets = [ask("POST", "/training-sets", body) for body in (
        {"count": 5}, {"count": 6, "source": "mine"}, {"count": 4, "theme": "fork", "source": "library"},
        {"count": 3, "brilliant": "any"}, {"count": 4, "harder": 1, "level": "club"}, {"count": 99}, {"theme": "x"},
        {"theme": "mateIn2", "endless": True},
    )]  # fmt: skip
    ask("GET", "/puzzle-sets")
    for made in [s for s in sets if "id" in s][:3]:
        puzzles = ask("GET", f"/puzzle-sets/{made['id']}").get("puzzles", [])
        for n, puzzle in enumerate(puzzles[:3]):
            ask("POST", "/attempts", {"id": f"a-{made['id']}-{n}", "set_id": made["id"], "puzzle_id": puzzle["id"],
                "result": ("solved", "failed", "good")[n], "first_try": n == 0, "mistakes": n, "hints": 0, "ms": 9000})  # fmt: skip  # noqa: E501
    ask("GET", "/progress")
    ask("GET", "/path")
    ask("POST", "/wrong-move", {"fen": WINS, "move": "h5e5"})
    ask("POST", "/wrong-move", {"fen": WINS, "move": "a1a8"})
    ask("POST", "/games/read", {"text": PGN})
    ask("POST", "/games/read", {"text": "1. e4 e5 2. Nf9"})
    for body in ({"opening": "Italian Game", "how": "together"}, {"opening": "Italian Game", "how": "you_play"},
                 {"line": {"fen": ITALIAN, "moves": ["f3g5", "d7d5"], "title": "Out to f7"}, "how": "watch"},
                 {"opening": "No Such Opening", "how": "watch"}):  # fmt: skip
        walk = ask("POST", "/walks", {"side": None, "session_id": None} | body)
        for _ in range(4 if "id" in walk else 0):
            ask("POST", f"/walks/{walk['id']}/help", {"show": False})
            ask("POST", f"/walks/{walk['id']}/try", {"move": "a2a3"})
            ask("POST", f"/walks/{walk['id']}/go", {"to": "next", "part": None, "how": None})
    ask("PATCH", "/player", {"level": "beginner"})
    ask("GET", "/player")
    ask("PATCH", "/player", {"level": "nobody"})
    talks: list[tuple[str, dict | None]] = [
        ("What is my biggest weakness?", None), ("What should I play here?", board(WINS)),
        ("What if I take on f7?", board(WINS)), ("Why was e5 bad?", board(ITALIAN)),
        ("Who is winning?", board(ITALIAN)),
        ("Give me puzzles about forks", None), ("What is the Sicilian?", None), (PGN, None),
        ("Show me my last game", None),
    ]  # fmt: skip
    for message, on in talks:
        ask("POST", "/chat", {"session_id": None, "message": message, "board": on})
    ask("GET", "/chats")


def moments() -> list[tuple[str, str, str]]:
    """Every third position of a game that Morphy played in 1858, the move he or his opponents made, and another."""
    game, luck, out = chess.pgn.read_game(io.StringIO(OPERA)), random.Random(5), []
    for node in list(game.mainline())[2::3]:
        before = node.parent.board()
        out.append((before.fen(), node.move.uci(), luck.choice(sorted(m.uci() for m in before.legal_moves))))
    return out


def coach(said: dict) -> None:
    """The tools as Claude reads them, and what they give back."""
    from chess_coach.coach import prompts, tools

    said["the system prompt"] = prompts.app_prompt()
    for spec in tools.SPECS:
        said[f"tool {spec.name}"] = [spec.description, spec.schema, spec.annotations, spec.where]
    asked = {
        "search_knowledge": [{"query": "pin"}], "get_mistakes": [{}], "get_memory": [{}], "the_plan": [{}],
        "find_brilliant_moves": [{}], "analyse_position": [{"fen": ITALIAN}], "whats_next": [{}],
        "explain_move": [{"fen": WINS, "move": "h5f7"}, {"fen": ITALIAN, "move": "f3g5"}], "job_status": [{}],
        "show_board": [{"fen": ITALIAN, "caption": "Look at f7"}], "read_knowledge": [{"id": "rules/castling"}],
    }  # fmt: skip
    for fen, played, other in moments():
        asked["explain_move"] += [{"fen": fen, "move": move} for move in (played, other, "best")]
    for spec in tools.SPECS:
        for args in asked.get(spec.name, ()):
            payload, ok = tools.call(spec, args, None, board=spec.where != "mcp")
            said[f"{spec.name} {json.dumps(args)}"] = [ok, tools.as_text(payload)]


def even(said: dict) -> dict[str, str]:
    """Without what is another every time: days, and the names that are drawn for new things."""
    names: dict[str, str] = {}

    def named(m: re.Match) -> str:
        return names.setdefault(m[0], f"<{m[1] or 'id'} {len(names) + 1}>")

    out = {}
    for what, answer in said.items():
        text = json.dumps(answer, ensure_ascii=False, sort_keys=True, default=str).replace('\\"', '"')
        for pattern, put in VARIES:
            text = re.sub(pattern, put, text)
        drawn = r"\b(?:([a-z]+)_(?:[0-9A-Z]{10,30}|[0-9a-f]{12})|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b"
        out[re.sub(drawn, named, what)] = re.sub(drawn, named, text)
    return out


def same_luck() -> None:
    """Each kind of draw begins at the same place, so the same puzzles are drawn on both sides."""
    salts, names, ids = random.Random(1), random.Random(2), random.Random(3)
    secrets.token_hex = lambda n=16: f"{salts.getrandbits(8 * n):0{2 * n}x}"
    secrets.choice = names.choice
    uuid.uuid4 = lambda: uuid.UUID(int=ids.getrandbits(128), version=4)
    random.seed(4)


def main() -> None:
    same_luck()
    from chess_coach import server
    from chess_coach.coach import chat

    chat.sdk.ClaudeSDKClient, chat.sdk.get_session_info = Listener, lambda *_: None
    said: dict = {}
    coach(said)
    with TestClient(server.create_app(probe=False), base_url="http://localhost") as client:
        api(client, said)
    said |= {f"told {n:02}": told for n, told in enumerate(Listener.told)}
    with open(sys.argv[1], "w", encoding="utf-8") as f:
        json.dump(even(said), f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()

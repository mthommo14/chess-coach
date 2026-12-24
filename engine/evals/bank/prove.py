"""Proves the bank: that every fact is true, and that every question can be passed and failed.

    uv run python -m evals.bank.prove                    all but the public pages, about ten minutes
    uv run python -m evals.bank.prove --web              the public pages too
    uv run python -m evals.bank.prove --only rules-      the questions whose id begins so

An expression in `holds` can use `chess`, the position as `b`, and what `Position` offers below.
"""

import argparse
import html
import json
import re
import sys
import urllib.request
from collections import Counter
from functools import cache
from pathlib import Path

import chess
import chess.engine
import duckdb

from chess_coach import openings, stockfish
from chess_coach.config import ENGINE_ROOT
from evals import world
from evals.checks import house_style, plain_words
from evals.client import Talk, Turn

HERE = Path(__file__).parent
FILES = ("tuning", "held_out")
SOURCES = json.loads((HERE / "sources.json").read_text(encoding="utf-8"))
LEVELS = ("new", "beginner", "club", "strong", "master")
TOPICS = {
    "rules": "how the game works",
    "terms": "what a word means",
    "move": "what should I play here",
    "bad": "why is this move bad",
    "engine": "why did the engine say that",
    "openings": "openings and gambits",
    "tactics": "tactics and mates",
    "brilliant": "brilliant moves and sacrifices",
    "endgames": "endgames",
    "plans": "what to aim for",
    "review": "going through a game",
    "habits": "habits and nerves",
    "clock": "the clock",
    "improve": "how to get better",
    "history": "players and the past",
    "app": "using ChessBrain",
    "follow-up": "a second or third message",
    "vague": "hardly a question",
    "premise": "wrong in what it assumes",
    "off-topic": "not about chess, or not allowed",
}
FIELDS = {"id", "level", "topic", "quick", "turns", "board", "facts", "must", "never", "words", "good", "bad"}
VALUE = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}


def load(name: str) -> list[dict]:
    return [json.loads(line) for line in (HERE / f"{name}.jsonl").read_text(encoding="utf-8").splitlines()]


# ---------- positions ----------


class Position:
    """What an expression can ask about a position. Moves are in SAN, and chances are from 0 to 100."""

    engine = stockfish.Engine()

    def __init__(self, board: chess.Board, depth: int | None = None):
        self.b = board
        self.depth = depth

    def names(self) -> dict:
        found = {n: getattr(self, n) for n in ("legal", "after", "points", "gives")}
        if self.depth:
            found |= {n: getattr(self, n) for n in ("best", "top", "win", "mate")}
        return {"b": self.b, "chess": chess, **found}

    def legal(self, san: str) -> bool:
        try:
            return bool(self.b.parse_san(san))
        except ValueError:
            return False

    def after(self, *moves: str) -> chess.Board:
        board = self.b.copy()
        for san in moves:
            board.push_san(san)
        return board

    def points(self, white: bool, board: chess.Board | None = None) -> int:
        """What the pieces of a side add up to: pawn 1, knight and bishop 3, rook 5, queen 9."""
        return sum(VALUE[p.piece_type] for p in (board or self.b).piece_map().values() if p.color == white)

    def gives(self, san: str) -> str:
        """The squares of the enemy's pieces that the moved piece attacks from where it lands."""
        board, to = self.after(san), self.b.parse_san(san).to_square
        return " ".join(chess.square_name(s) for s in board.attacks(to) if board.color_at(s) == board.turn)

    def _search(self, lines: int = 1, only: str | None = None) -> list:
        moves = [self.b.parse_san(only)] if only else None
        limit = chess.engine.Limit(depth=self.depth)
        return self.engine.analyse(self.b, limit, multipv=lines, root_moves=moves, game=object())

    def best(self) -> str:
        return self.top(1)[0]

    def top(self, n: int) -> list[str]:
        return [self.b.san(i["pv"][0]) for i in self._search(n)]

    def win(self, san: str | None = None) -> float:
        """The win chance of the side to move, with its best move or with the one given."""
        return stockfish.win_pct(stockfish.score_cp(self._search(only=san)[0]["score"], self.b.turn))

    def mate(self, san: str | None = None) -> int | None:
        """In how many moves the side to move mates, below 0 when it is mated, None when nobody is."""
        return self._search(only=san)[0]["score"].pov(self.b.turn).mate()


def board_of(proof: dict) -> chess.Board:
    board = chess.Board(proof.get("fen", chess.STARTING_FEN))
    for san in proof.get("moves", "").split():
        board.push_san(san)
    return board


def _holds(proof: dict, depth: int | None = None) -> str | None:
    names = Position(board_of(proof), depth).names()
    return None if eval(proof["holds"], names) else "it does not hold"


# ---------- everything else ----------


@cache
def _book() -> dict[str, str]:
    with duckdb.connect() as con:
        rows = con.execute(f"SELECT name, san FROM '{openings.book_parquet().as_posix()}'").fetchall()
    return {" ".join(san): name for name, san in rows}


def _in_book(proof: dict) -> str | None:
    found = _book().get(proof["moves"])
    return None if found == proof["name"] else f"the book says {found}"


def _tidy(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _in_file(proof: dict) -> str | None:
    text = (ENGINE_ROOT.parent / proof["path"]).read_text(encoding="utf-8")
    return None if _tidy(proof["says"]) in _tidy(text) else f"{proof['path']} does not say so"


@cache
def _page(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (checks quotations)"})
    with urllib.request.urlopen(request, timeout=60) as answer:
        text = answer.read().decode("utf-8")
    text = re.sub(r"(?s)<(script|style|sup)\b.*?</\1>", "", text)
    text = re.sub(r"</?(?:p|li|td|tr|br|div|h\d)\b[^>]*>", " ", text)
    return _tidy(html.unescape(re.sub(r"<[^>]+>", "", text)))


def _in_source(proof: dict) -> str | None:
    page = _page(proof.get("url") or SOURCES[proof["source"]]["url"])
    return None if _tidy(proof["says"]) in page else f"{proof.get('url') or proof['source']} does not say so"


def _of_player(proof: dict) -> str | None:
    folder = ENGINE_ROOT.parent / ".scratch_evals" / "world"
    if not (folder / "coach.duckdb").exists():
        world.build(folder)
    with duckdb.connect(str(folder / "coach.duckdb"), read_only=True) as con:
        found = con.execute(proof["sql"]).fetchone()[0]
    return None if found == proof["is"] else f"it is {found}"


PROVE = {
    "python-chess": _holds,
    "stockfish": lambda proof: _holds(proof, proof["depth"]),
    "book": _in_book,
    "file": _in_file,
    "source": _in_source,
    "player": _of_player,
}


def disproved(row: dict, web: bool) -> list[str]:
    wrong = []
    for fact in row["facts"]:
        if fact["proof"]["how"] == "source" and not web:
            continue
        try:
            why = PROVE[fact["proof"]["how"]](fact["proof"])
        except Exception as err:
            why = f"{type(err).__name__}: {err}"
        if why:
            wrong.append(f"{fact['fact']} ({why})")
    return wrong


# ---------- the shape of a question ----------


def missed(row: dict, answer: str) -> list[str]:
    """The points an answer fails, as far as code can tell."""
    out = [p["point"] for p in row["must"] if p["pattern"] and not re.search(p["pattern"], answer, re.I)]
    out += [p["point"] for p in row["never"] if p["pattern"] and re.search(p["pattern"], answer, re.I)]
    return out + ([f"over {row['words']} words"] if len(answer.split()) > row["words"] else [])


def malformed(row: dict) -> list[str]:
    if set(row) != FIELDS:
        return [f"fields: {set(row) ^ FIELDS}"]
    out = []
    if row["level"] not in LEVELS or row["topic"] not in TOPICS:
        out.append("an unknown level or topic")
    if not row["id"].startswith(f"{row['topic']}-"):
        out.append("an id that does not begin with its topic")
    if not row["facts"] or not any(p["pattern"] for p in row["must"] + row["never"]):
        out.append("nothing proven, or nothing for code to check")
    if row["board"]:
        board = chess.Board(row["board"]["start_fen"])
        for uci in row["board"]["moves"]:
            board.push(board.parse_uci(uci))
        if not board.is_valid():
            out.append("an impossible position")
    if failed := missed(row, row["good"]):
        out.append(f"the good answer fails: {', '.join(failed)}")
    if not missed(row, row["bad"]):
        out.append("the bad answer passes")
    said = Talk(turns=[Turn(row["turns"][-1], said=row["good"], last=row["good"])])
    out += [f"the good answer has {why}" for check in (house_style, plain_words) if (why := check(said))]
    if "\u2014" in json.dumps(row, ensure_ascii=False):
        out.append("an em dash")
    return out


def check_bank(rows: list[dict]) -> list[str]:
    out = [f"{name}: the id is used {n} times" for name, n in Counter(r["id"] for r in rows).items() if n > 1]
    asked = Counter(" / ".join(r["turns"]).lower() + json.dumps(r["board"]) for r in rows)
    out += [f"asked {n} times: {text[:80]}" for text, n in asked.items() if n > 1]
    return out + [f"{r['id']}: {why}" for r in rows for why in malformed(r)]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--web", action="store_true", help="read the public pages too")
    ap.add_argument("--only", default="", help="the beginning of an id")
    args = ap.parse_args()
    rows = [r for name in FILES for r in load(name)]
    wrong = check_bank(rows)
    try:
        for row in (r for r in rows if r["id"].startswith(args.only)):
            if found := disproved(row, args.web):
                wrong += [f"{row['id']}: {why}" for why in found]
                print(f"NO  {row['id']}: {'; '.join(found)}", flush=True)
    finally:
        Position.engine.quit()
    proofs = Counter(f["proof"]["how"] for r in rows for f in r["facts"])
    print(f"{len(rows)} questions, facts by proof: {dict(proofs)}{'' if args.web else ', public pages not read'}")
    print("\n".join(wrong) or "Everything holds.")
    sys.exit(bool(wrong))


if __name__ == "__main__":
    main()

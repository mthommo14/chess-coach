"""The opening book and the opening moves of his games, which opening lessons are built from.

- The book is the named lines of https://github.com/lichess-org/chess-openings (CC0): files a.tsv to e.tsv with `eco`,
  `name` and `pgn`. `chess-coach openings` downloads them into <data>/openings/ (skipped when present) and imports
  them into <data>/openings/openings.parquet with each line's moves in UCI and SAN.
- His games: the first 30 plies of every standard game, one row per move with the position before and after it, in
  parquet/opening_moves.parquet and so in the `opening_moves` table of coach.duckdb. The same command builds it from
  games.parquet, and so does `refresh` after new games arrive.

Positions in his games are compared by `key`: the piece placement and the side to move, as the shared board does, so
a position reached in another move order is the same position. The book is compared by move sequence, as the
dataset defines its lines.
"""

import difflib
import json
import os
import re
import time
import unicodedata
import urllib.request
from collections import Counter
from dataclasses import dataclass, field
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path

import chess
import polars as pl

from chess_coach import db
from chess_coach.config import USER_AGENT, data_dir, games_parquet, parquet_dir

SOURCE = "https://github.com/lichess-org/chess-openings"
RAW_URL = "https://raw.githubusercontent.com/lichess-org/chess-openings/master/{part}.tsv"
PARTS = ("a", "b", "c", "d", "e")
GAME_PLIES = 30  # lesson lines are at most 16 plies; the rest allows for other move orders

OPENING_MOVES_SCHEMA = {
    "game_id": pl.String,
    "ply": pl.Int32,  # 1 is White's first move, as in the moves table
    "mine": pl.Boolean,
    "uci": pl.String,
    "san": pl.String,
    "key_before": pl.String,  # piece placement and side to move before the move
    "key_after": pl.String,
}
BOOK_SCHEMA = {
    "eco": pl.String,
    "name": pl.String,
    "pgn": pl.String,
    "uci": pl.List(pl.String),
    "san": pl.List(pl.String),
    "plies": pl.Int32,
}


def openings_dir() -> Path:
    return data_dir() / "openings"


def book_parquet() -> Path:
    return openings_dir() / "openings.parquet"


def opening_moves_parquet() -> Path:
    return parquet_dir() / "opening_moves.parquet"


def key(board: chess.Board) -> str:
    return f"{board.board_fen()} {'w' if board.turn else 'b'}"


START_KEY = key(chess.Board())


# ---------- the dataset ----------


def download(force: bool = False) -> int:
    """Download a.tsv to e.tsv unless they are present. Returns how many files were downloaded."""
    folder = openings_dir()
    folder.mkdir(parents=True, exist_ok=True)
    fetched = 0
    for part in PARTS:
        path = folder / f"{part}.tsv"
        if path.exists() and not force:
            continue
        req = urllib.request.Request(RAW_URL.format(part=part), headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=60) as resp:
            body = resp.read()
        tmp = path.with_suffix(".tsv.part")
        tmp.write_bytes(body)
        os.replace(tmp, path)
        fetched += 1
        time.sleep(0.5)  # one file at a time, politely
    return fetched


_MOVE_NUMBER = re.compile(r"^\d+\.+")


def parse_pgn_moves(pgn: str) -> tuple[list[str], list[str]]:
    """'1. e4 e5 2. Nc3' -> (['e2e4', 'e7e5', 'b1c3'], ['e4', 'e5', 'Nc3']); raises ValueError on an illegal move."""
    board = chess.Board()
    ucis, sans = [], []
    for token in pgn.split():
        token = _MOVE_NUMBER.sub("", token)
        if not token:
            continue
        move = board.parse_san(token)
        sans.append(board.san(move))
        ucis.append(move.uci())
        board.push(move)
    return ucis, sans


def read_tsv(path: Path) -> list[dict]:
    """The rows of one dataset file, each with its moves in UCI and SAN."""
    lines = path.read_text(encoding="utf-8").splitlines()
    if not lines or lines[0].split("\t")[:3] != ["eco", "name", "pgn"]:
        raise SystemExit(f"{path} does not start with eco, name and pgn columns.")
    rows = []
    for line in lines[1:]:
        if not line.strip():
            continue
        eco, name, pgn = line.split("\t")[:3]
        ucis, sans = parse_pgn_moves(pgn)
        rows.append({"eco": eco, "name": name, "pgn": pgn, "uci": ucis, "san": sans, "plies": len(ucis)})
    return rows


def import_book() -> int:
    """Parse the downloaded files into openings.parquet. Returns the number of lines."""
    rows = [r for part in PARTS for r in read_tsv(openings_dir() / f"{part}.tsv")]
    df = pl.DataFrame(rows, schema=BOOK_SCHEMA)
    tmp = book_parquet().with_suffix(".tmp")
    df.write_parquet(tmp)
    os.replace(tmp, book_parquet())
    meta = {"source": SOURCE, "imported_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"), "lines": len(rows)}
    (openings_dir() / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    book.cache_clear()
    return len(rows)


@dataclass(frozen=True)
class Opening:
    eco: str
    name: str
    uci: tuple[str, ...]
    san: tuple[str, ...]

    @property
    def family(self) -> str:
        return self.name.split(":")[0].strip()

    @property
    def mover(self) -> str:
        """The side that played the opening's last move: 'white' for 1.e4 e5 2.f4, 'black' for 1.e4 c6."""
        return "white" if len(self.uci) % 2 == 1 else "black"

    def numbered(self) -> str:
        return numbered_san(self.san)


def numbered_san(sans, start_ply: int = 0) -> str:
    """['e4', 'e5', 'Nc3'] -> '1.e4 e5 2.Nc3'; from an odd start_ply the first move gets 'n...'."""
    out = []
    for i, san in enumerate(sans):
        ply = start_ply + i
        if ply % 2 == 0:
            out.append(f"{ply // 2 + 1}.{san}")
        elif i == 0:
            out.append(f"{ply // 2 + 1}...{san}")
        else:
            out.append(san)
    return " ".join(out)


def move_number(ply_index: int, san: str) -> str:
    """The move at 0-based ply index i, numbered: 3.f4 or 3...d5."""
    return f"{ply_index // 2 + 1}{'.' if ply_index % 2 == 0 else '...'}{san}"


@dataclass
class Book:
    """The named lines, with the moves that continue each sequence of moves and how many lines go through each."""

    openings: list[Opening]
    next_moves: dict[tuple[str, ...], Counter] = field(default_factory=dict)
    names_at: dict[tuple[str, ...], list[Opening]] = field(default_factory=dict)

    def __post_init__(self) -> None:
        for o in self.openings:
            for i in range(len(o.uci)):
                self.next_moves.setdefault(o.uci[:i], Counter())[o.uci[i]] += 1
            self.names_at.setdefault(o.uci, []).append(o)

    def continuations(self, moves) -> Counter:
        """The book moves after this sequence, each with how many named lines go through it."""
        return self.next_moves.get(tuple(moves), Counter())

    def is_book(self, moves) -> bool:
        """Whether this sequence of moves is the start of (or a whole) named line."""
        moves = tuple(moves)
        return moves in self.names_at or moves in self.next_moves

    def named(self, moves) -> list[Opening]:
        return self.names_at.get(tuple(moves), [])

    def deepest_name(self, moves) -> Opening | None:
        """The named line that ends deepest along this sequence of moves."""
        moves = tuple(moves)
        for i in range(len(moves), 0, -1):
            found = self.named(moves[:i])
            if found:
                return min(found, key=lambda o: o.name)
        return None

    def by_name(self, name: str) -> Opening | None:
        """The opening with this name (case and punctuation ignored): its shortest line, as the dataset defines it."""
        want = norm(name)
        found = [o for o in self.openings if norm(o.name) == want]
        return min(found, key=lambda o: (len(o.uci), o.uci)) if found else None

    def unique_names(self) -> list[Opening]:
        """One entry per name, with its shortest line."""
        best: dict[str, Opening] = {}
        for o in self.openings:
            if o.name not in best or (len(o.uci), o.uci) < (len(best[o.name].uci), best[o.name].uci):
                best[o.name] = o
        return sorted(best.values(), key=lambda o: (o.eco, o.name))

    def search(self, query: str, after: tuple[str, ...] = (), limit: int = 10) -> tuple[list[Opening], bool]:
        """Openings whose name holds every word of `query`, the closest wording first, then the shortest line.

        `after` keeps only openings whose line starts with those moves (UCI). Returns (openings, exact): when no name
        matches, the closest names by spelling or by a shared word instead, with exact False.
        """
        pool = [o for o in self.unique_names() if o.uci[: len(after)] == after]
        for text in dict.fromkeys([query, _expand(query)]):
            words = [w for w in (norm(w) for w in text.split()) if w]
            phrase = norm(text)
            found = [o for o in pool if words and all(w in norm(o.name) for w in words)]
            if found:
                found.sort(key=lambda o: (phrase not in norm(o.name), len(o.uci), len(o.name), o.name))
                return found[:limit], True
        words = [w for w in (norm(w) for w in query.split()) if w]
        names = {norm(o.name): o for o in pool}
        close = difflib.get_close_matches(norm(query), list(names), n=limit, cutoff=0.6)
        # A name sharing a real word of the query: "Flying Monkey Attack" -> "Monkey's Bum".
        specific = [w for w in words if len(w) >= 4 and w not in _GENERIC]
        shared = sorted((n for n in names if any(w in n for w in specific)), key=lambda n: (len(names[n].uci), n))
        out: list[Opening] = []
        for n in [*shared, *close]:
            if names[n] not in out:
                out.append(names[n])
        return out[:limit], False


# Words in so many names that sharing one says nothing.
_GENERIC = {"attack", "gambit", "defense", "defence", "opening", "game", "variation", "system", "line", "main",
            "countergambit", "accepted", "declined", "the"}  # fmt: skip

# What people call an opening, as the dataset names it; tried when the words as given match nothing.
_ALIASES = {
    "russian game": "petrov",
    "petroff": "petrov",
    "caro kann": "caro-kann",
    "defence": "defense",
    "kings indian": "king's indian",
    "queens gambit": "queen's gambit",
    "kings gambit": "king's gambit",
}


def _expand(query: str) -> str:
    text = " ".join(strip_accents(query).lower().replace("'", "").split())
    for alias, name in _ALIASES.items():
        text = re.sub(rf"\b{re.escape(alias)}\b", name, text)
    return text


def norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", strip_accents(text).lower())


def strip_accents(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))


@lru_cache(maxsize=1)
def book() -> Book:
    path = book_parquet()
    if not path.exists():
        raise BookMissingError("The opening book has not been imported yet: run `chess-coach openings`.")
    df = pl.read_parquet(path)
    return Book([Opening(r["eco"], r["name"], tuple(r["uci"]), tuple(r["san"])) for r in df.iter_rows(named=True)])


class BookMissingError(RuntimeError):
    """The opening book has not been imported."""


def lichess_url(name: str) -> str:
    """Lichess's page for a named opening: 'Vienna Game: Vienna Gambit' -> .../opening/Vienna_Game_Vienna_Gambit."""
    return "https://lichess.org/opening/" + _tag(name)


def _tag(name: str) -> str:
    text = strip_accents(name).replace("'", "").replace(":", "").replace(",", "")
    return "_".join(text.split())


# Lichess renamed Petrov's Defense to the Russian Game; its puzzle library has tags under both names.
_TAG_ALIASES = {"Petrovs_Defense": ["Russian_Game"], "Russian_Game": ["Petrovs_Defense"]}


def library_tags(name: str) -> tuple[list[str], list[str]]:
    """The Lichess puzzle opening tags for a name: (the variation's tags, the family's tags).

    Lichess tags a puzzle with the family ('Vienna_Game') and the family plus its first variation
    ('Vienna_Game_Vienna_Gambit'), so a deeper name ('..., Main Line') maps to its first variation.
    """
    family, _, rest = name.partition(":")
    families = [_tag(family)]
    families += _TAG_ALIASES.get(families[0], [])
    variation = rest.split(",")[0].strip()
    variations = [f"{f}_{_tag(variation)}" for f in families] if variation else []
    return variations, families


# ---------- his games ----------


def _movetext(pgn: str) -> list[str]:
    """The SAN tokens of a PGN's main line: no headers, comments, variations, numbers or result."""
    body = "\n".join(line for line in pgn.splitlines() if not line.startswith("["))
    body = re.sub(r"\{[^}]*\}", " ", body)
    while "(" in body:  # variations, innermost first
        stripped = re.sub(r"\([^()]*\)", " ", body)
        if stripped == body:
            break
        body = stripped
    body = re.sub(r"\$\d+", " ", body)
    tokens = []
    for token in body.split():
        token = _MOVE_NUMBER.sub("", token)
        if not token or token in ("1-0", "0-1", "1/2-1/2", "*"):
            continue
        tokens.append(token)
    return tokens


def game_rows(game_id: str, pgn: str, my_color: str, plies: int = GAME_PLIES) -> list[dict]:
    """The first `plies` moves of one game as opening_moves rows. Games from a set-up position give none."""
    if '[SetUp "1"]' in pgn or "[FEN " in pgn:
        return []
    board = chess.Board()
    mine_white = my_color in ("w", "white")
    rows = []
    for ply, token in enumerate(_movetext(pgn)[:plies], start=1):
        try:
            move = board.parse_san(token)
        except ValueError:
            break
        before = key(board)
        san = board.san(move)
        board.push(move)
        rows.append({"game_id": game_id, "ply": ply, "mine": (ply % 2 == 1) == mine_white, "uci": move.uci(),
                     "san": san, "key_before": before, "key_after": key(board)})  # fmt: skip
    return rows


def build_opening_moves() -> int:
    """Rebuild parquet/opening_moves.parquet from games.parquet. Returns the number of games covered."""
    games = pl.read_parquet(games_parquet(), columns=["game_id", "rules", "my_color", "pgn"])
    rows: list[dict] = []
    covered = 0
    for g in games.filter(pl.col("rules") == "chess").iter_rows(named=True):
        found = game_rows(g["game_id"], g["pgn"] or "", g["my_color"])
        covered += bool(found)
        rows += found
    df = pl.DataFrame(rows, schema=OPENING_MOVES_SCHEMA)
    tmp = opening_moves_parquet().with_suffix(".tmp")
    df.write_parquet(tmp)
    os.replace(tmp, opening_moves_parquet())
    return covered


@dataclass
class GameIndex:
    """His standard games as one side, by position: which games reached it and what was played there."""

    side: str
    games: dict[str, dict]  # game_id -> {outcome, end_time, time_class}
    reached: dict[str, set[str]]  # position -> games that reached it
    played: dict[str, dict[str, set[str]]]  # position -> move -> games that played it there
    sequences: dict[str, list[tuple[str, str, bool]]]  # game_id -> [(key_before, uci, mine)] in order

    def games_at(self, position: str) -> set[str]:
        return self.reached.get(position, set())

    def moves_at(self, position: str) -> dict[str, int]:
        """Each move played at this position, with in how many games."""
        return {uci: len(ids) for uci, ids in self.played.get(position, {}).items()}

    def record(self, position: str) -> dict | None:
        """His results in the games that reached this position, or None when there are none."""
        ids = self.games_at(position)
        if not ids:
            return None
        outcomes = Counter(self.games[g]["outcome"] for g in ids)
        last = max(self.games[g]["end_time"] for g in ids)
        return {
            "games": len(ids),
            "wins": outcomes.get("W", 0),
            "draws": outcomes.get("D", 0),
            "losses": outcomes.get("L", 0),
            "last_played": last.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ") if last else None,
        }


_index_cache: dict[tuple[str, str], GameIndex] = {}


def _has_table(con, name: str) -> bool:
    return con.execute("SELECT count(*) FROM information_schema.tables WHERE table_name = ?", [name]).fetchone()[0] > 0


def game_index(side: str) -> GameIndex | None:
    """His games as `side` ('white' or 'black'), or None when coach.duckdb or its opening moves are missing.

    Cached per build of coach.duckdb, so a refresh is picked up on the next call.
    """
    try:
        with db.connect() as con:
            if not _has_table(con, "opening_moves"):
                return None
            built = con.execute("SELECT value FROM meta WHERE key = 'built_at'").fetchone()
            stamp = built[0] if built else ""
            cached = _index_cache.get((side, stamp))
            if cached is not None:
                return cached
            color = "w" if side == "white" else "b"
            games = con.execute(
                "SELECT game_id, outcome, end_time, time_class FROM games WHERE rules = 'chess' AND my_color = ?",
                [color],
            ).fetchall()
            rows = con.execute(
                "SELECT m.game_id, m.mine, m.uci, m.key_before, m.key_after FROM opening_moves m "
                "JOIN games g USING (game_id) WHERE g.my_color = ? ORDER BY m.game_id, m.ply",
                [color],
            ).fetchall()
    except db.DatabaseMissingError:
        return None
    info = {g[0]: {"outcome": g[1], "end_time": g[2], "time_class": g[3]} for g in games}
    reached: dict[str, set[str]] = {START_KEY: set()}
    played: dict[str, dict[str, set[str]]] = {}
    sequences: dict[str, list[tuple[str, str, bool]]] = {}
    for game_id, mine, uci, before, after in rows:
        if game_id not in info:
            continue
        reached[START_KEY].add(game_id)
        reached.setdefault(after, set()).add(game_id)
        played.setdefault(before, {}).setdefault(uci, set()).add(game_id)
        sequences.setdefault(game_id, []).append((before, uci, bool(mine)))
    index = GameIndex(side, info, reached, played, sequences)
    if len(_index_cache) >= 4:
        _index_cache.clear()
    _index_cache[(side, stamp)] = index
    return index


def run(force: bool = False) -> None:
    fetched = download(force)
    print(f"Opening book: downloaded {fetched} of {len(PARTS)} files into {openings_dir()}" if fetched
          else f"Opening book: the files are already in {openings_dir()}, skipping the download")  # fmt: skip
    print(f"Imported {import_book()} named lines from {SOURCE}")
    if games_parquet().exists():
        refresh_games()
    else:
        print("No games yet, so no opening moves: run `chess-coach collect` and `chess-coach analyse` first.")


def refresh() -> None:
    """The `refresh` step: the book the first time, and the opening moves of any new games."""
    if book_parquet().exists():
        refresh_games()
    else:
        run()


def refresh_games() -> None:
    """Rebuild the opening moves of his games and coach.duckdb (the `refresh` step)."""
    covered = build_opening_moves()
    print(f"Opening moves: the first {GAME_PLIES} plies of {covered} standard games")
    try:
        db.build()
    except db.DatabaseBusyError as err:
        print(err)

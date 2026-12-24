"""Games that were pasted: read from a PGN or from a game's address, and kept beside the fetched ones when asked.

A kept game goes into <data>/raw/pasted.json in the shape of Chess.com's archives, with the side the review is for, so
`analyse` treats it like any other. One that the player did not play has rules of its own (`config.STUDY`), which
keeps it out of their list, their mistakes, their puzzles and their numbers.
"""

import hashlib
import io
import json
import re
import threading
from datetime import UTC, datetime
from pathlib import Path

import chess
import chess.pgn

from chess_coach import accounts, collect, config, db, endpoints, lichess, openings, review, words
from chess_coach.analyse import fits, game_row, time_class_of
from chess_coach.config import CHESS_COM, LICHESS, STUDY

LONGEST = 200_000  # characters
MOST_PLIES = 1000
MOST_WORDS = 120  # characters of a header's value; a name has the 40 of `words.short`, and so has a header's own name
RATINGS = range(100, 4001)
OTHERS_MONTHS, OWN_MONTHS = 3, 2  # how far back a game is looked for by its address
_ILLEGAL = re.compile(r"san: '([^']*)'")
_ADDRESS = re.compile(r"https://\S+(?<!\.\.\.)")  # a whole one: what was cut short leads nowhere
_NO_ADDRESS = (
    "Chess.com does not let other programs look a game up by its address. "
    "Open the game there, press Share, copy the PGN and paste that here."
)
_writing = threading.Lock()


class PastedError(ValueError):
    """What was pasted cannot be used, in words for the player."""


class NoSuchGameError(PastedError):
    """There is no game at that address, or no way to reach it."""


class NotHereError(PastedError):
    """The hosted copy keeps no games."""


def pasted_file() -> Path:
    return config.data_dir() / "raw" / "pasted.json"


# ---------- reading ----------


def read(text: str, whose: str | None = None) -> dict:
    """The game in this text, as docs/api.md has it. Nothing is stored."""
    text = text.strip().lstrip("\ufeff")
    if not text:
        raise PastedError("There is nothing to read yet. Paste a PGN or the address of a game.")
    if len(text) > LONGEST:
        raise PastedError("That is too long. Paste one game at a time.")
    if len(text.split()) == 1 and re.search(r"(chess\.com|lichess\.org)/", text, re.I):
        source, pgn = _at_address(text, whose)
    else:
        source, pgn = "pgn", text
    game, more = _parse(pgn)
    headers = game.headers
    moves, board = [], game.board()
    for node in game.mainline():
        moves.append({"uci": node.move.uci(), "san": board.san(node.move)})
        board.push(node.move)
    return {
        "id": _own_id(headers), "from": source, "white": _header(headers, "White"), "black": _header(headers, "Black"),
        "result": _result(headers, board), "date": _header(headers, "UTCDate") or _header(headers, "Date"),
        "event": _header(headers, "Event"), "time_control": _header(headers, "TimeControl"), "yours": _yours(headers),
        "start_fen": game.board().fen(), "fen": board.fen(), "moves": moves, "pgn": _one(game), "more": more,
    }  # fmt: skip


def _header(headers: chess.pgn.Headers, name: str) -> str | None:
    value = words.one_name(headers.get(name, ""))
    return value if value.strip("?.- ") else None


def _result(headers: chess.pgn.Headers, board: chess.Board) -> str | None:
    """What the PGN says, unless the board says it: a mate is a mate."""
    if board.is_checkmate() or board.is_stalemate():
        return board.result()
    said = headers.get("Result", "*")
    said = said if said in ("1-0", "0-1", "1/2-1/2") else board.result()
    return None if said == "*" else said


def _yours(headers: chess.pgn.Headers) -> str | None:
    name = config.username()
    sides = [side for side in ("White", "Black") if name and headers.get(side, "").strip().lower() == name]
    return sides[0].lower() if len(sides) == 1 else None


def _own_id(headers: chess.pgn.Headers) -> str | None:
    """The id that a game from the player's own account has on their site, and here once it is fetched."""
    if not _yours(headers):
        return None
    if config.site() == LICHESS:
        return review.on_lichess(headers.get("Site", ""))
    found = review.GAME_URL.search(headers.get("Link", ""))
    return found.group(1) if found else None


def _one(game: chess.pgn.Game) -> str:
    """The game's main line with its clocks, without what others wrote into it."""
    for node in game.mainline():
        clock = node.clock()
        node.comment = ""
        node.nags.clear()
        if clock is not None:
            node.set_clock(clock)
    game.comment = ""
    return game.accept(chess.pgn.StringExporter(headers=True, variations=False, comments=True))


def _parse(pgn: str) -> tuple[chess.pgn.Game, int]:
    """The first game in the text and how many more there are."""
    stream = io.StringIO(pgn)
    try:
        game = chess.pgn.read_game(stream)
        board = game.board() if game else None
    except ValueError as err:  # a set-up position or a variant that is none
        raise PastedError("The starting position in that PGN cannot be read.") from err
    if game is None or board is None:
        raise PastedError("There is no game in that. Paste a PGN or the address of a game.")
    if game.errors:
        raise PastedError(_wrong(game))
    if not game.variations:
        raise PastedError("There are no chess moves in that. Paste the whole PGN or the address of a game.")
    if type(board) is not chess.Board or board.chess960:
        raise PastedError("Only standard chess can be read, and that game is a variant.")
    if not board.is_valid():
        raise PastedError("The starting position in that PGN is not a legal one.")
    if passed := next((node for node in game.mainline() if not node.move), None):
        before = passed.parent.board()
        who = "White" if before.turn == chess.WHITE else "Black"
        raise PastedError(f"Move {before.fullmove_number} for {who} is a pass, which is no move in chess.")
    if game.end().ply() > MOST_PLIES:
        raise PastedError(f"That game is longer than {MOST_PLIES // 2} moves.")
    more = 0
    while chess.pgn.skip_game(stream):
        more += 1
    _check(game.headers, board)
    return game, more


def _check(headers: chess.pgn.Headers, start: chess.Board) -> None:
    """Every header as it may be kept, put in a table and told to the coach, whoever wrote it: on one line, without
    a quotation mark that could end the one it is told in, and cut where a name or a place is none any more."""
    for name, value in list(headers.items()):
        said = words.one_name(value).replace('"', "'")
        if len(name) > len(words.short(name)):
            del headers[name]
        else:
            headers[name] = words.short(said) if name in ("White", "Black") else words.short(said, MOST_WORDS)
    if "FEN" in headers:
        headers["FEN"] = start.fen()


def _wrong(game: chess.pgn.Game) -> str:
    """Where the first move is that cannot be played."""
    board = game.end().board()
    found = _ILLEGAL.search(str(game.errors[0]))
    who = "White" if board.turn == chess.WHITE else "Black"
    move = f", {found.group(1)}," if found else ""
    return f"Move {board.fullmove_number} for {who}{move} cannot be played there. Check that part of the PGN."


# ---------- addresses ----------


def _at_address(address: str, whose: str | None) -> tuple[str, str]:
    if "lichess.org" in address.lower():
        found = review.on_lichess(address)
        if not found:
            raise PastedError("That is not the address of a Lichess game, such as https://lichess.org/abcd1234.")
        try:
            return LICHESS, endpoints.get(endpoints.lichess_game(found), at_once=True)["pgn"]
        except endpoints.NotThereError as err:
            raise NoSuchGameError("Lichess has no game at that address.") from err
    try:
        game_id = review.game_id_from(address)
    except review.UnknownGameError as err:
        raise PastedError(str(err)) from err
    return CHESS_COM, _here(game_id) or _in_archives(game_id, whose)


def _here(game_id: str) -> str | None:
    if not config.coach_db().exists():
        return None
    with db.connect() as con:
        row = con.execute("SELECT pgn FROM games WHERE game_id = ? AND rules = 'chess'", [game_id]).fetchone()
    return row[0] if row else None


def _in_archives(game_id: str, whose: str | None) -> str:
    """Chess.com only hands games out by player and month, so somebody who played it must be known."""
    try:
        user = accounts.username_from(whose) if whose else None
    except accounts.AccountError as err:
        raise PastedError(str(err)) from err
    own = config.username() if config.site() == CHESS_COM else None
    if config.offline() or not (user or own):
        raise NoSuchGameError(_NO_ADDRESS)
    try:
        months = endpoints.get(endpoints.archives(user or own), at_once=True)["archives"]
        for url in months[: -(OTHERS_MONTHS if user else OWN_MONTHS) - 1 : -1]:
            year, month = url.rstrip("/").split("/")[-2:]
            for game in endpoints.get(endpoints.month(int(year), int(month), user or own), at_once=True)["games"]:
                if game["url"].rstrip("/").endswith(f"/{game_id}") and game.get("pgn"):
                    return game["pgn"]
    except endpoints.NotThereError as err:
        raise NoSuchGameError(f"There is no player called {user or own} on Chess.com.") from err
    who = f"{user}'s games of the last {OTHERS_MONTHS} months" if user else "your own newest games"
    raise NoSuchGameError(f"That game is not among {who}. {_NO_ADDRESS}")


# ---------- keeping ----------


def keep(pgn: str, side: str, yours: bool, result: str | None = None) -> str:
    """Store the game for `side`'s review and return its id. One from the player's own account goes by the id that it
    has there, and is only stored when it is not here: the site hands out the newest ones, and theirs may be older."""
    if config.hosted():
        raise NotHereError("Games are analysed on your own computer, not on this site.")
    if len(pgn) > LONGEST:
        raise PastedError("That is too long. Paste one game at a time.")
    game, _ = _parse(pgn.strip())
    own = _own_id(game.headers)
    if own and _here(own):
        return own
    if own:
        side, yours = _yours(game.headers), True
    board = game.end().board()
    result = _result(game.headers, board) or result
    if result is None:
        raise PastedError("The PGN does not say how the game ended. Say who won, or that it was a draw.")
    entry = _entry(game, board, side, yours, result) | ({"id": own} if own else {})
    if not fits(game_row(entry)):
        raise PastedError("A header of that PGN cannot be kept. Paste the moves without the lines in square brackets.")
    with _writing:
        path = pasted_file()
        path.parent.mkdir(parents=True, exist_ok=True)
        kept = {g["id"]: g for g in stored()}
        if _header(game.headers, "Date") is None and entry["id"] in kept:
            entry["end_time"] = kept[entry["id"]]["end_time"]
        collect.save(path, {"games": list((kept | {entry["id"]: entry}).values())})
    return entry["id"]


def stored() -> list[dict]:
    """The kept games. One from before the headers were checked where they come in is checked here."""
    try:
        return [_sound(entry) for entry in json.loads(pasted_file().read_text(encoding="utf-8"))["games"]]
    except FileNotFoundError:
        return []


def _sound(entry: dict) -> dict:
    """A kept game with names that are names and ratings that a player can have."""
    sides = {}
    for color in ("white", "black"):
        name = words.short(words.one_name(str(entry[color]["username"]))).replace('"', "'") or color.title()
        sides[color] = entry[color] | {"username": name, "rating": _rating(entry[color].get("rating"))}
    return entry | sides


def _rating(said: object) -> int | None:
    found = re.fullmatch(r"[0-9]{3,4}", str(said))
    return int(found.group()) if found and int(found.group()) in RATINGS else None


def find(game_id: str) -> dict | None:
    """The row for games.parquet of a game that was kept, also before it is there."""
    return next((game_row(entry) for entry in stored() if entry["id"] == game_id), None)


def _entry(game: chess.pgn.Game, board: chess.Board, side: str, yours: bool, result: str) -> dict:
    headers = game.headers
    white, black = (_header(headers, name) or name for name in ("White", "Black"))
    moves = [move.uci() for move in game.mainline_moves()]
    start = game.board().fen()
    usual = start == chess.STARTING_FEN
    told_apart_by = [white, black, headers.get("Date", ""), *([] if usual else [start]), *moves]
    digest = hashlib.sha256("|".join(told_apart_by).encode()).hexdigest()
    clock = _header(headers, "TimeControl") or "-"
    if not yours:
        kind = "other"  # no player's numbers are about these
    elif config.username():
        kind = time_class_of(clock)
    else:
        kind = config.time_class()  # all games of somebody without an account are pasted, and all of them count
    sides = {}
    for color, name in (("white", white), ("black", black)):
        ended = _ended(headers, board, result, color)
        sides[color] = {"username": name, "rating": headers.get(f"{color.title()}Elo"), "result": ended}
    link = headers.get("Link") or headers.get("Site", "")
    opening = _header(headers, "Opening") or (_named(moves) if usual else None)
    return _sound({
        "id": f"pgn{digest[:12]}", "url": link if _ADDRESS.fullmatch(link) else None, "side": side,
        "end_time": int(_when(headers).timestamp()), "time_class": kind, "time_control": clock, "rated": False,
        "rules": "chess" if yours else STUDY, "pgn": _one(game),
    } | sides | ({"eco": f"/{lichess.plain(opening)}"} if opening else {}))  # fmt: skip


def _ended(headers: chess.pgn.Headers, board: chess.Board, result: str, color: str) -> str:
    """How it ended for this side, in Chess.com's words."""
    if result == "1/2-1/2":
        return lichess.why_drawn(board)
    if (result == "1-0") == (color == "white"):
        return "win"
    if board.is_checkmate():
        return "checkmated"
    said = headers.get("Termination", "").lower()
    return "timeout" if "time" in said else "resigned" if "resign" in said else "lose"


def _when(headers: chess.pgn.Headers) -> datetime:
    """The day the PGN names, as much of it as it does, or now."""
    date = _header(headers, "UTCDate") or _header(headers, "Date") or ""
    clock = _header(headers, "UTCTime") or "12:00:00"
    now = datetime.now(UTC)
    found = re.fullmatch(r"(\d{4})(?:[./-](\d\d|\?\?))?(?:[./-](\d\d|\?\?))?", date)
    if not found:
        return now
    year, month, day = (int(part) if part and part.isdigit() else 1 for part in found.groups())
    try:
        hour, minute, second = (int(part) for part in clock.split(":"))
        return min(now, datetime(year, month, day, hour, minute, second, tzinfo=UTC))
    except ValueError:
        return now


def named_again(entry: dict) -> dict:
    """A kept game with the name that the book has for its opening now, unless its PGN says one. The book went by the
    order of the moves before, and games from then have no name or the name of another opening."""
    game = chess.pgn.read_game(io.StringIO(entry["pgn"]))
    if game is None or _header(game.headers, "Opening") or game.board().fen() != chess.STARTING_FEN:
        return entry
    try:
        found = openings.book().deepest_name([move.uci() for move in game.mainline_moves()])
    except openings.BookMissingError:
        return entry
    return entry | {"eco": f"/{lichess.plain(found.name)}"} if found else entry


def _named(moves: list[str]) -> str | None:
    try:
        found = openings.fetched_book().deepest_name(moves)
    except openings.BookMissingError:
        return None
    return found.name if found else None

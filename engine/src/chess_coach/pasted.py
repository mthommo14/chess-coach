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
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import chess
import chess.pgn

from chess_coach import accounts, collect, config, db, endpoints, lichess, openings, review, words
from chess_coach.analyse import DRAWS, fits, game_row, time_class_of
from chess_coach.config import CHESS_COM, LICHESS, STUDY

LONGEST = 200_000  # characters
MOST_PLIES = 1000
LONGEST_WORD = 20  # characters of what cannot be read, when it is told
MOST_WORDS = 120  # characters of a header's value; a name has the 40 of `words.short`, and so has a header's own name
RATINGS = range(100, 4001)
OTHERS_MONTHS, OWN_MONTHS = 3, 2  # how far back a game is looked for by its address
_ILLEGAL = re.compile(r"san: '([^']*)'")
_ADDRESS = re.compile(r"https://\S+(?<!\.\.\.)")  # a whole one: what was cut short leads nowhere
_NO_ADDRESS = (
    "Chess.com does not let other programs look a game up by its address. "
    "Open the game there, press Share, copy the PGN and paste that here."
)
# What a book, a web page or a PDF prints in place of the signs of a keyboard.
_SYMBOL = re.compile("([\u2654-\u265f])[\ufe0e\ufe0f]?[ \xa0]*")  # king, queen, rook, bishop, knight, pawn, twice
_SIGNS = str.maketrans({"\xd7": "x", "\xbd": "1/2"})
_LONG_DASH = re.compile(r"(?<=[0Oo12])[\u2010-\u2015\u2212](?=[0Oo1])")  # in castling and in a result
_SMALL_CASTLING = re.compile(r"\bo-o(?:-o)?\b")
_NO_HEADER = re.compile(r"^(?!\[).+", re.M)
# The king, queen, rook, bishop and knight of German and the Scandinavian languages, Dutch, French, Spanish and Italian,
# Portuguese, and Polish, and where such a letter stands: before a square, or after a pawn that is promoted.
_LETTERS = ("KDTLS", "KDTLP", "RDTFC", "RDTAC", "RDTBC", "KHWGS")
_LETTER = re.compile(r"\b[A-Z](?=[a-h]?[1-8]?[-x]?[a-h][1-8])|(?<=[a-h][18])[A-Z]\b|(?<=[a-h][18]=)[A-Z]")
# The parts of a PGN: comments and headers, and as a group brackets, the ends of lines and words.
_PART = re.compile(r"\{[^}]*\}?|;[^\n]*|^[%\[][^\n]*|([()\n]|[^\s(){};]+)", re.M)
_NUMBER = re.compile(r"([1-9]\d*)([.\u2026]+)(?!00\b)")  # and not the 10 of "10.00"
_ON_ITS_OWN = re.compile(r"-?[a-h1-8x]")  # how a move begins that names no piece
# What can stand for a piece: a letter, or a sign that the chess font of a PDF leaves behind when it is copied. A word
# of its own can also be a name, but not one of the small letters that are files or words, and not "I".
_FONT = "[\xa2-\xa6\ue000-\uf8ff\ufffd]"
_STUCK_TO_A_MOVE = re.compile(rf"(?:[^\W\d_]|(?<![^\W\d_])[^\W\d_]:|{_FONT}:?)$")
_NAMES = (
    "king|queen|rook|bishop|knight|k\xf6nig|dame|turm|l\xe4ufer|springer|roi|tour|fou|cavalier|"
    "rey|dama|torre|alfil|caballo"
)
_NAMES_A_PIECE = re.compile(rf"[^\W\d_a-zI]|[kqrn]|{_FONT}|(?i:{_NAMES})")
_LIKE_A_MOVE = re.compile(
    r"(?:(?=[^\W\d_])[^\W\d_]?[a-hA-H]?\d?[-x:]?[a-hA-H]\d"  # "Nf9", "E4"
    r"|(?!Be\b)[KQRBN](?:[A-Za-z]\w{0,2}\d|x?[a-h])|[a-h]x[a-h]"  # "Nl6", "Nf", "exd"
    r"|[0Oo]{2,3})(?!\w|[:.]\d)"  # "OO", and not the clock in "00:05"
)
_OTHER_LETTER = re.compile(r"[^KQRBNa-h] ?[a-hx]")
# How the tag Termination ends when a game was lost or drawn in a way that the board does not show. Chess.com has it
# after the winner's name, and on Lichess it is the whole tag.
_LOST = {"won by resignation": "resigned", "won on time": "timeout", "time forfeit": "timeout",
         "abandoned": "abandoned"}  # fmt: skip
_DREW = {"timeout vs insufficient material": "timevsinsufficient", "time forfeit": "timevsinsufficient"}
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


class _Builder(chess.pgn.GameBuilder):
    """A bracket that closes no side line is passed over. After a move that cannot be played python-chess takes it for
    the end of the game's own line, and breaks at the next mark."""

    def end_variation(self) -> None:
        if len(self.variation_stack) > 1:
            super().end_variation()


def _parse(pgn: str) -> tuple[chess.pgn.Game, int]:
    """The first game in the text and how many more there are."""
    pgn = _NO_HEADER.sub(lambda line: _as_typed(line[0]), pgn)
    stream = io.StringIO(pgn)
    try:
        game = chess.pgn.read_game(stream, Visitor=_Builder)
        board = game.board() if game else None
    except ValueError as err:  # a set-up position or a variant that is none
        raise PastedError("The starting position in that PGN cannot be read.") from err
    if game is None or board is None:
        raise PastedError("There is no game in that. Paste a PGN or the address of a game.")
    first = pgn[: stream.tell()]
    text = _in_english(first)
    if text != first:
        game = chess.pgn.read_game(io.StringIO(text), Visitor=_Builder)
    if passed_over := _passed_over(text, game):
        node, word = passed_over
        other = _OTHER_LETTER.match(word)
        advice = "Use K, Q, R, B and N for the pieces." if other else "Check that part of the PGN."
        word = words.short(words.one_name(word), LONGEST_WORD)
        raise PastedError(f"{_turn(node.board())}, {word}, cannot be read. {advice}")
    if game.errors:
        raise PastedError(_wrong(game))
    if not game.variations:
        raise PastedError("There are no chess moves in that. Paste the whole PGN or the address of a game.")
    if type(board) is not chess.Board or board.chess960:
        raise PastedError("Only standard chess can be read, and that game is a variant.")
    if not board.is_valid():
        raise PastedError("The starting position in that PGN is not a legal one.")
    if passed := next((node for node in game.mainline() if not node.move), None):
        raise PastedError(f"{_turn(passed.parent.board())} is a pass, which is no move in chess.")
    if game.end().ply() > MOST_PLIES:
        raise PastedError(f"That game is longer than {MOST_PLIES // 2} moves.")
    more = 0
    while chess.pgn.skip_game(stream):
        more += 1
    _check(game.headers, board)
    return game, more


def _as_typed(line: str) -> str:
    """A line of moves with letters for the symbols of the pieces and with short dashes, as python-chess reads them."""
    line = _SYMBOL.sub(lambda found: ("K", "Q", "R", "B", "N", "")[(ord(found[1]) - 0x2654) % 6], line)
    return _SMALL_CASTLING.sub(lambda found: found[0].upper(), _LONG_DASH.sub("-", line.translate(_SIGNS)))


def _in_english(text: str) -> str:
    """The game with the English letters for its pieces, when it has those of another language and one game comes out
    that can be played to its end. A language that lacks one of the letters is not the one it was written in. A "P"
    that is no Dutch knight is a pawn."""
    used = {letter for word in _main_line(text) for letter in _LETTER.findall(word)}
    if used <= set("KQRBN"):
        return text
    games = {}
    for letters in _LETTERS:
        if used <= set(letters):
            spelled = _spelled(text, str.maketrans(letters, "KQRBN"))
            game = chess.pgn.read_game(io.StringIO(spelled), Visitor=_Builder)
            if game and not game.errors and not _passed_over(spelled, game):
                games[tuple(game.mainline_moves())] = spelled
    if not games and used <= set("KQRBNP"):
        return _spelled(text, str.maketrans("", "", "P"))
    return next(iter(games.values())) if len(games) == 1 else text


def _spelled(text: str, table: dict) -> str:
    return _NO_HEADER.sub(lambda line: _LETTER.sub(lambda one: one[0].translate(table), line[0]), text)


def _main_line(text: str) -> Iterator[str]:
    """The words of a game outside its comments and side lines, and "" for each of those. The end of a line is one too
    until the game begins, because a title can stand there."""
    depth, begun, moved = 0, False, False
    for part in _PART.findall(text):
        if part == "(":
            depth += moved  # before the first move python-chess knows no side line
        elif part == ")":
            depth -= depth > 0
        elif part == "\n" and begun:
            continue
        elif part.strip() and not depth:
            moved = moved or any(found[1] for found in chess.pgn.MOVETEXT_REGEX.finditer(part))
            begun = begun or moved or _NUMBER.match(part) is not None
            yield part
            continue
        yield ""


def _passed_over(text: str, game: chess.pgn.Game) -> tuple[chess.pgn.GameNode, str] | None:
    """The first word of the main line that is a move, or a part of one, and that python-chess left out of the game
    without an error, with the place it stands at: "Sf3" and "S f3" are f3 to it, and "Nf9" is nothing."""
    nodes = [game, *game.mainline()]
    start = game.board()
    fits = 2 * start.fullmove_number + (start.turn == chess.BLACK)  # what is left of a move's number without the moves
    moves, begun, before = 0, False, ""  # `before` is the word in front, when it is no move and no number
    missing = None  # looks like a move, and is one unless the next number fits without it
    for part in _main_line(text):
        in_front, before, word = before, "", part
        if found := _NUMBER.match(part):
            in_front, begun, word = "", True, part[found.end() :]
            last, fits = fits, 2 * int(found[1]) + (found[2] != ".") - moves
            if missing and fits != last:
                return missing
            missing = None
        end = 0
        for found in chess.pgn.MOVETEXT_REGEX.finditer(word):
            if found[1]:
                stuck = _STUCK_TO_A_MOVE.search(word[end : found.start()])
                if _ON_ITS_OWN.match(found[0]) and (stuck or _goes_there(in_front, found[0], nodes[moves])):
                    return missing or (nodes[moves], f"{in_front} {word}".strip())
                in_front, begun, moves = "", True, moves + 1
                if moves == len(nodes):  # this one cannot be played
                    return missing
            elif found[7]:
                begun = False  # the result
            end = found.end()
        if end == 0:
            before = word
            if begun and not missing and not in_front and _LIKE_A_MOVE.match(word):
                missing = nodes[moves], word
    return missing


def _goes_there(word: str, move: str, node: chess.pgn.GameNode) -> bool:
    """Whether this word in front of a move is the piece that makes it. Books also print an "N" after a new move and a
    "D" at a diagram, so a letter counts only when a piece that it stands for can go to that square."""
    if not _NAMES_A_PIECE.fullmatch(word):
        return False
    english = [chess.KING, chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT]
    pieces = {english[letters.index(word)] for letters in ("KQRBN", *_LETTERS) if word in letters}
    board, squares = node.board(), re.findall(r"[a-h][1-8]", move)
    return not pieces or any(
        board.piece_type_at(one.from_square) in pieces and chess.square_name(one.to_square) == squares[-1]
        for one in board.legal_moves
    )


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
    found = _ILLEGAL.search(str(game.errors[0]))
    move = f", {found.group(1)}," if found else ""
    return f"{_turn(game.end().board())}{move} cannot be played there. Check that part of the PGN."


def _turn(board: chess.Board) -> str:
    return f"Move {board.fullmove_number} for {'White' if board.turn == chess.WHITE else 'Black'}"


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
    """A kept game with names that are names, ratings that a player can have and the end that its PGN tells."""
    headers = chess.pgn.read_headers(io.StringIO(entry["pgn"])) or chess.pgn.Headers()
    sides = {}
    for color in ("white", "black"):
        name = words.short(words.one_name(str(entry[color]["username"]))).replace('"', "'") or color.title()
        ended = _ended(headers, entry[color]["result"])
        sides[color] = entry[color] | {
            "username": name, "rating": _rating(entry[color].get("rating")), "result": ended,
        }  # fmt: skip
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
        ended = _on_the_board(board, result, color)
        sides[color] = {"username": name, "rating": headers.get(f"{color.title()}Elo"), "result": ended}
    link = headers.get("Link") or headers.get("Site", "")
    opening = _header(headers, "Opening") or (_named(moves) if usual else None)
    return _sound({
        "id": f"pgn{digest[:12]}", "url": link if _ADDRESS.fullmatch(link) else None, "side": side,
        "end_time": int(_when(headers).timestamp()), "time_class": kind, "time_control": clock, "rated": False,
        "rules": "chess" if yours else STUDY, "pgn": _one(game),
    } | sides | ({"eco": f"/{lichess.plain(opening)}"} if opening else {}))  # fmt: skip


def _on_the_board(board: chess.Board, result: str, color: str) -> str:
    """How it ended for this side as far as the board shows it, in Chess.com's words."""
    if result == "1/2-1/2":
        return lichess.why_drawn(board)
    if (result == "1-0") == (color == "white"):
        return "win"
    return "checkmated" if board.is_checkmate() else "lose"


def _ended(headers: chess.pgn.Headers, shown: str) -> str:
    """The same with what the PGN says where the board leaves it open. Words that neither site writes say nothing."""
    if shown in ("win", "checkmated", "stalemate"):
        return shown
    said, drawn = headers.get("Termination", "").strip().lower(), shown in DRAWS
    if said == "normal" and not drawn and review.on_lichess(headers.get("Site", "")):
        return "resigned"  # Lichess has other words for the clock and for a player who left
    ways = _DREW if drawn else _LOST
    return next((ended for end, ended in ways.items() if said.endswith(end)), shown if drawn else "lose")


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

"""The shared Practice board (`BoardState` and `BoardEvent` in docs/api.md).

From the app: `parse_state` checks the board the app sends with a message (every FEN legal, every move legal in
order) and `describe` turns it into the short block the coach reads at the start of its turn.

To the app: `show_position`, `show_line` and `set_find_move` are the coach's board tools. Each checks its input with
the chess rules and Stockfish, stores the event in state.sqlite and returns it for the chat stream's `board` event.
A find-the-move's answers come from Stockfish by the puzzle rules in `puzzles.py`, never from the coach.

A position may go on the board only if it comes from his games, a puzzle, the board he sent, or a Stockfish line or
board event of the same conversation. The databases answer for the first two; `remember` keeps the rest per session.
"""

import contextlib
import re
from collections import OrderedDict
from dataclasses import dataclass, field
from itertools import pairwise

import chess
import chess.engine

from chess_coach import aigame, db, level, queries, review, state
from chess_coach.analyse import classify, read_positions
from chess_coach.coach import engine, facts
from chess_coach.coach.unsolved import CHOOSE, EARLIER, SHOW, Unsolved
from chess_coach.puzzles import (
    MAX_SAFE_SHARE,
    REFINE_DEPTH,
    REFINE_MAX_MOVES,
    REFINE_SCAN_DEPTH,
    REFINE_SCAN_WITHIN,
    SAFE_WITHIN,
    clearly_best,
)
from chess_coach.stockfish import MATE_CP, MATE_FROM, chance, told_from, win_pct
from chess_coach.words import numbered, short

MAX_CAPTION = 120
MAX_PROMPT = 100
MAX_NOTE = 80
MAX_LINE = 16
MAX_ARROWS = 6
MAX_HIGHLIGHTS = 8
SHOW_DEPTH = 16  # the evaluation the coach gets back for a position it shows
LINE_DEPTH = 12  # per position of a line, to label each move the way Chess.com does
ANSWER_DEPTH = 14  # what his answer to a find-the-move leads to
FIND_SECONDS = 8.0  # a find-the-move search stops at depth 18 or after this long, so the coach is not kept waiting
TONES = ("good", "bad", "neutral")


class BoardError(ValueError):
    """The app sent a board that is not legal chess (the API answers 400)."""


class Refused(Exception):
    """A board tool's input that the coach should read and fix."""


# ---------- known positions ----------

_MAX_SESSIONS = 200
_MAX_KEYS = 20_000
_known: OrderedDict[str, set[str]] = OrderedDict()


def key(board: chess.Board) -> str:
    """Piece placement and side to move: what makes a position the same one, whatever the move counters say."""
    return f"{board.board_fen()} {'w' if board.turn else 'b'}"


def remember(session_id: str | None, boards) -> None:
    """Positions the coach has seen in this conversation: from the board he sent, Stockfish lines, board events."""
    if not session_id:
        return
    known = _known.setdefault(session_id, set())
    _known.move_to_end(session_id)
    for b in boards:
        if len(known) < _MAX_KEYS:
            known.add(key(b))
    while len(_known) > _MAX_SESSIONS:
        _known.popitem(last=False)


@dataclass
class Seat:
    """Where the player sits, as the last board they sent says."""

    side: chess.Color | None  # None in a game of others
    solving: str | None = None  # the `key` of the position they are still to find a move in
    unsolved: Unsolved | None = None  # the moves of a puzzle they have not found yet


_seats: OrderedDict[str, Seat] = OrderedDict()


def sit(session_id: str | None, side: chess.Color | None, solving: chess.Board | None = None,
        unsolved: Unsolved | None = None) -> None:  # fmt: skip
    if session_id:
        _seats[session_id] = Seat(side, key(solving) if solving else None, unsolved)
        _seats.move_to_end(session_id)
        while len(_seats) > _MAX_SESSIONS:
            _seats.popitem(last=False)


def player_side(session_id: str | None) -> chess.Color | None:
    """The colour the player has, or None before they have sent a board and in a game of others."""
    seat = _seats.get(session_id or "")
    return seat.side if seat else None


def is_solving(session_id: str | None, board: chess.Board) -> bool:
    seat = _seats.get(session_id or "")
    return seat is not None and seat.solving == key(board)


def unsolved_of(session_id: str | None) -> Unsolved | None:
    """What no tool may tell the coach in this conversation for now."""
    seat = _seats.get(session_id or "")
    return seat.unsolved if seat else None


def forget_all() -> None:
    _known.clear()
    _seats.clear()


def _in_databases(k: str) -> bool:
    prefix = k + " "
    sql = """
        SELECT 1 FROM moves WHERE starts_with(fen_before, $p)
        UNION ALL SELECT 1 FROM puzzles WHERE starts_with(fen, $p) OR starts_with(fen_before_lead_in, $p)
        LIMIT 1
    """
    try:
        with db.connect() as con:
            return con.execute(sql, {"p": prefix}).fetchone() is not None
    except db.DatabaseMissingError:
        return False


def is_known(session_id: str | None, board: chess.Board) -> bool:
    k = key(board)
    return (session_id is not None and k in _known.get(session_id, set())) or _in_databases(k)


# ---------- reading moves ----------


def _looks_uci(text: str) -> bool:
    return len(text) in (4, 5) and text[0] in "abcdefgh" and text[1].isdigit() and text[2] in "abcdefgh"


def parse_move(board: chess.Board, text: str) -> chess.Move:
    """A move in SAN or UCI that is legal in `board`; raises ValueError otherwise."""
    text = text.strip()
    move = chess.Move.from_uci(text) if _looks_uci(text) else board.parse_san(text)
    if move not in board.legal_moves:
        raise ValueError(text)
    return move


def _legal_fen(fen: str) -> chess.Board:
    try:
        board = chess.Board(fen)
    except ValueError as err:
        raise BoardError(f"Not a valid FEN: {fen}.") from err
    if not board.is_valid():
        raise BoardError(f"The position {fen} is not legal.")
    return board


def side(board: chess.Board) -> str:
    return "White" if board.turn else "Black"


# ---------- the board the app sends ----------


@dataclass
class BoardState:
    mode: str
    event_id: str | None
    puzzle: dict | None
    orientation: str
    start: chess.Board
    moves: list[tuple[chess.Move, str]]  # (move, by)
    screen: chess.Board
    answer: chess.Move | None = None
    answer_event: dict | None = None
    wrong: list[tuple[chess.Board, chess.Move]] = field(default_factory=list)
    good: tuple[chess.Board, chess.Move] | None = None  # not the answer to the puzzle, and the app has called it good
    lesson: dict | None = None
    game: dict | None = None  # the reviewed game the question was asked from
    walk: str | None = None  # the lesson on the board, on show or waiting under something else
    arrows: list[tuple[chess.Square, chess.Square]] = field(default_factory=list)  # drawn by the player, oldest first
    squares: list[chess.Square] = field(default_factory=list)  # marked by the player
    crosses: list[chess.Square] = field(default_factory=list)  # crossed out in red by the player

    def path(self) -> list[chess.Board]:
        """The start and the position after every move."""
        board = self.start.copy(stack=False)
        out = [board.copy(stack=False)]
        for move, _ in self.moves:
            board.push(move)
            out.append(board.copy(stack=False))
        return out


def _drawn_square(name: str) -> chess.Square:
    try:
        return chess.parse_square(name)
    except ValueError as err:
        raise BoardError(f"Not a square: {name}.") from err


def _tried(sent: dict) -> tuple[chess.Board, chess.Move]:
    at = _legal_fen(sent["fen"])
    try:
        move = chess.Move.from_uci(sent["uci"])
    except ValueError as err:
        raise BoardError(f"Not a move: {sent['uci']}.") from err
    if move not in at.legal_moves:
        raise BoardError(f"The move {sent['uci']} is not legal in {at.fen()}.")
    return at, move


def parse_state(data: dict) -> BoardState:
    """Check a BoardState from the app (already shaped by the router) against the rules of chess."""
    start = _legal_fen(data["start_fen"])
    board = start.copy(stack=False)
    moves = []
    for m in data.get("moves") or []:
        try:
            move = chess.Move.from_uci(m["uci"])
        except ValueError as err:
            raise BoardError(f"Not a move: {m['uci']}.") from err
        if move not in board.legal_moves:
            raise BoardError(f"The move {m['uci']} is not legal in {board.fen()}.")
        moves.append((move, m["by"]))
        board.push(move)
    screen = _legal_fen(data["fen"])
    puzzle = data.get("puzzle")
    lesson = data.get("lesson") if data["mode"] == "lesson" else None
    wrong = [_tried(w) for holder in (puzzle, lesson) for w in (holder or {}).get("wrong_moves") or []]
    good = (puzzle or {}).get("good_move")
    drawn = data.get("drawn") or {}
    arrows = [(_drawn_square(a["from"]), _drawn_square(a["to"])) for a in drawn.get("arrows") or []]
    if any(start == end for start, end in arrows):
        raise BoardError("An arrow goes from one square to another.")
    parsed = BoardState(
        mode=data["mode"],
        event_id=data.get("event_id"),
        puzzle=puzzle,
        orientation=data.get("orientation") or "white",
        start=start,
        moves=moves,
        screen=screen,
        wrong=wrong,
        good=_tried(good) if good else None,
        lesson=lesson,
        game=data.get("game"),
        walk=(data.get("walk") or {}).get("id"),
        arrows=arrows,
        squares=[_drawn_square(name) for name in drawn.get("squares") or []],
        crosses=[_drawn_square(name) for name in drawn.get("crosses") or []],
    )
    answer = data.get("answer")
    if answer:
        event = state.get_board_event(answer["event_id"])
        if event is None or event["kind"] != "find_move":
            raise BoardError("That position to solve is not known.")
        at = _legal_fen(event["fen"])
        try:
            move = chess.Move.from_uci(answer["uci"])
        except ValueError as err:
            raise BoardError(f"Not a move: {answer['uci']}.") from err
        if move not in at.legal_moves:
            raise BoardError(f"The move {answer['uci']} is not legal in the position to solve.")
        parsed.answer, parsed.answer_event = move, event
    return parsed


BY = {
    "me": "the player", "coach": "shown by the coach", "puzzle": "the puzzle", "lesson": "the lesson",
    "engine": "Stockfish",
}  # fmt: skip


def _moves_text(start: chess.Board, moves: list[tuple[chess.Move, str]]) -> str:
    board = start.copy(stack=False)
    out = []
    for move, by in moves:
        number = f"{board.fullmove_number}." if board.turn else f"{board.fullmove_number}..."
        out.append(f"{number}{board.san(move)} ({BY.get(by, by)})")
        board.push(move)
    return ", ".join(out)


def chance_text(cp: int) -> str:
    """Stockfish's score for a tool to say, always as White's chance: "62% for White"."""
    if abs(cp) >= MATE_FROM:
        n = MATE_CP - abs(cp)
        return f"White mates in {n}" if cp > 0 else f"Black mates in {n}"
    return f"{chance(cp)}% for White"


def _after_move(board: chess.Board, move: chess.Move) -> str:
    """What Stockfish says after `move`: the score and the line it expects."""
    after = board.copy(stack=False)
    after.push(move)
    if after.is_game_over():
        return f"It ends the game: {after.result()}."
    info = engine.analyse(after, chess.engine.Limit(depth=ANSWER_DEPTH))
    cp = info["score"].white().score(mate_score=MATE_CP)
    pv = info.get("pv", [])[:4]
    line = f" and expects {numbered(after.fen(), [m.uci() for m in pv])}" if pv else ""
    return f"After it Stockfish gives {chance_text(cp)}{line}."


def _game_line(at: dict | None) -> str | None:
    """Which of the player's games he pressed Ask in, and at which move."""
    if not at:
        return None
    if played := aigame.find(at["game_id"]):
        own = next((color for color in ("white", "black") if played[color]["id"] == aigame.YOU), None)
        if own:
            other = "black" if own == "white" else "white"
            return (
                f"Mode: the player has {own.capitalize()} in a game against {aigame.name(played[other]['id'])}, and "
                f"asks at ply {at['ply']}. read_ai_game with id {played['id']} and that ply says what the other side "
                "said about its moves."
            )
        return (
            f"Mode: the player is watching a game between two AIs, {aigame.name(played['white']['id'])} with White and "
            f"{aigame.name(played['black']['id'])} with Black, and asks at ply {at['ply']}. The player has no side in "
            f"it, so neither side is you: say White and Black. read_ai_game with id {played['id']} and that ply "
            "says what the sides said about their moves."
        )
    try:
        game = review.find_game(at["game_id"])
    except (review.UnknownGameError, db.DatabaseMissingError):
        return None
    ply = at["ply"]
    where = f"at ply {ply}" if ply else "at the start"
    if others := review.of_others(game["game_id"]):
        return (
            f"Mode: the player pressed Ask in the review of a game of others that they pasted, {where}. It is game_id "
            f'{game["game_id"]}, by the names in it "{others}". That settles which game is meant.'
        )
    return (
        f"Mode: the player pressed Ask in the review of one game, {where}. It is game_id {game['game_id']} against "
        f'"{short(game["opp_username"])}", {game["time_class"]}, ended {queries.iso(game["end_time"])}. '
        "That settles which game is meant."
    )


def stored_puzzle(p: dict) -> dict | None:
    """The puzzle on the board, in the same reading of its set as the app's, so the coach and the player have the same
    words in front of them."""
    shown = queries.puzzle_set(p["set_id"]) if p.get("set_id") else None
    puzzle = next((x for x in (shown or {}).get("puzzles", []) if x["id"] == p["puzzle_id"]), None)
    if puzzle is None:
        with contextlib.suppress(Exception):
            puzzle = queries.get_puzzles([p["puzzle_id"]]).get(p["puzzle_id"])
    return puzzle


def clue(parsed: BoardState, *, more: bool = False) -> str | None:
    """What kind of move the puzzle on the board asks for now, while the player is still solving it."""
    found = _puzzle_asks(parsed)
    return found and facts.clue(*found, more=more)


def puzzle_move(parsed: BoardState) -> str | None:
    """The move itself, which is not for the player yet."""
    found = _puzzle_asks(parsed)
    return found and found[0].san(found[1])


def puzzle_beneath(parsed: BoardState, session_id: str | None) -> BoardState | None:
    """The board with the puzzle, also while a line of the coach's lies over it. The app sends what is on show, so the
    puzzle is then the one of the messages before, unless its answer was what was shown."""
    if parsed.mode == "puzzle":
        return parsed
    if not session_id or not _shown_by_the_coach(parsed.event_id):
        return None
    for turn in reversed(state.chat_turns(session_id)):
        sent = turn["board"] or {}
        if any(e["event"] == "tool_start" and e["data"]["name"] == "puzzle_answer" for e in turn["events"]):
            return None
        if sent.get("mode") == "puzzle":
            with contextlib.suppress(BoardError):
                return parse_state(sent)
        if not _shown_by_the_coach(sent.get("event_id")):
            return None
    return None


def _shown_by_the_coach(event_id: str | None) -> bool:
    return bool(event_id and event_id.startswith("board_"))


def still_unsolved(parsed: BoardState | None) -> Unsolved | None:
    """The moves of the unsolved puzzle on this board that the player still has to find."""
    if parsed is None:
        return None
    p = parsed.puzzle or {}
    if not p.get("puzzle_id") or p.get("status", "solving") != "solving" or p.get("revealed"):
        return None
    if (puzzle := stored_puzzle(p)) is None:
        return None
    b, asked, at = chess.Board(puzzle["fen"]), [], []
    if not puzzle["solution"]:
        asked = [(b, chess.Move.from_uci(m["uci"])) for m in puzzle["acceptable"]]
        at = [0] * len(asked)
    for i, m in enumerate(puzzle["solution"]):
        if key(b) == key(parsed.screen):
            asked, at = [], []  # what came before is found
        if i % 2 == 0:
            asked.append((b.copy(stack=False), chess.Move.from_uci(m["uci"])))
            at.append(i)
        b.push_uci(m["uci"])
    game, ply = _own_game(p["puzzle_id"])
    plies = tuple(ply + i for i in at) if game else ()
    return Unsolved(tuple(asked), clue(parsed) or "", game, plies) if asked else None


def _own_game(puzzle_id: str) -> tuple[str | None, int]:
    """The game and the ply of a puzzle from one of the player's own games, `mine:<game>:<ply>:<kind>`."""
    kind, *rest = puzzle_id.split(":")
    return (rest[0], int(rest[1])) if kind == "mine" and len(rest) >= 2 and rest[1].isdigit() else (None, 0)


def _puzzle_asks(parsed: BoardState) -> tuple[chess.Board, chess.Move] | None:
    p = parsed.puzzle or {}
    if parsed.mode != "puzzle" or not p.get("puzzle_id") or p.get("status", "solving") != "solving":
        return None
    puzzle = stored_puzzle(p)
    if puzzle is None:
        return None
    b, at = chess.Board(puzzle["fen"]), key(parsed.screen)  # a wrong try never stays on it
    for m in puzzle["solution"] or puzzle["acceptable"][:1]:
        if key(b) == at:
            return b, chess.Move.from_uci(m["uci"])
        b.push_uci(m["uci"])
    return None


def _puzzle_block(p: dict, parsed: BoardState) -> list[str]:
    lines = []
    set_id, puzzle_id = p.get("set_id"), p.get("puzzle_id")
    summary = state.get_set_summary(set_id) if set_id else None
    title = f'"{summary["title"]}" ({set_id})' if summary else f"set {set_id}"
    count = summary["count"] if summary else "?"
    if puzzle_id is None:
        lines.append(f"Mode: the summary of the puzzle set {title}; the player has finished it.")
        return lines
    status = p.get("status", "solving")
    said = {
        "solving": "the player is still solving it",
        "solved": "the player solved it",
        "failed": "the player did not solve it and the solution was shown",
        "skipped": "the player skipped it",
        "good": "the player ended it with a good move, which is not the answer: there is a better one",
    }.get(status, status)
    extra = []
    if p.get("hints"):
        extra.append(f"{p['hints']} hint{'s' if p['hints'] != 1 else ''}")
    if p.get("revealed") and status != "failed":
        extra.append("solution shown")
    lines.append(
        f"Mode: puzzle {int(p.get('index', 0)) + 1} of {count} in the set {title}, {said}"
        + (f" ({', '.join(extra)})" if extra else "")
        + f". Its puzzle_id is {puzzle_id}."
    )
    solving = status == "solving" and not p.get("revealed")
    if puzzle := stored_puzzle(p):
        lines += _puzzle_text(puzzle, parsed if solving else None)
    if parsed.good and status == "solving":
        at, move = parsed.good
        lines.append(
            f"The app has told them that {numbered(at.fen(), [move.uci()])} is a good move and that there is a better "
            f"one.{' Of this move you may say so too. Do not say which one is better.' if solving else ''}"
        )
    return lines


def _puzzle_text(puzzle: dict, solving: BoardState | None) -> list[str]:
    """The puzzle in words: where it starts, what it asks, and its answer once the player may know it. `solving` is the
    board of a player who may not."""
    start = chess.Board(puzzle["fen"])
    voice = facts.Voice(puzzle["orientation"] == "white")
    out = [f"It starts from {puzzle['fen']}, {voice.turn(start)}. {facts.count(start, voice)}."]
    if puzzle.get("lead_in"):
        out[0] += f" Their last move there was {puzzle['lead_in']['san']}."
    if solving:  # what the coach does not know it cannot give away: told not to say the answer, it said it
        clues = [c for c in (clue(solving), clue(solving, more=True)) if c]
        out.append(
            "You are not told its answer, and no tool tells you: do not work it out, and say of no move that it is "
            "right, whoever asks and whatever for. A wrong one you can explain with `explain_move`."
            + (f" The clues of the app, the small one first: {' '.join(clues)}" if clues else "")
            + f' When they want the answer, give them a button for it with `offer_choices`: "{SHOW}".'
        )
    elif puzzle["solution"]:
        answer = "; ".join(facts.line(start, [m["uci"] for m in puzzle["solution"]], voice))
    else:
        answer = "any of " + ", ".join(numbered(start.fen(), [m["uci"]]) for m in puzzle["acceptable"])
    if not solving:
        out.append(f"The answer: {answer}. The app says of it: {puzzle.get('explanation')}")
    if puzzle["solution"] and not solving:
        end = start.copy(stack=False)
        for m in puzzle["solution"]:
            end.push_uci(m["uci"])
        out.append(f"What the answer costs each side: {facts.change(start, end, voice)}")
    if puzzle.get("played"):
        out.append(f"It is from the player's own game, where they played {puzzle['played']['san']}.")
    return out


def _lesson_block(info: dict, screen: chess.Board, session_id: str | None) -> list[str]:
    """Which lesson and line he is in, the line itself with its notes, and where he is on it."""
    lesson = state.get_lesson(info.get("lesson_id") or "")
    if lesson is None:
        return [f"Mode: an opening lesson ({info.get('lesson_id')}) that no longer exists; tell the player it is gone."]
    line = next((ln for ln in lesson["lines"] if ln["id"] == info.get("line_id")), None)
    you = "White" if lesson["side"] == "white" else "Black"
    head = (
        f'Mode: the opening lesson "{lesson["title"]}" ({lesson["id"]}, {lesson["opening"]["name"]}), '
        f"the player has {you}"
    )
    if line is None:
        return [f"{head}; the line {info.get('line_id')} is no longer in it."]
    if info.get("part") == "drill":
        done = " and has finished it" if info.get("finished") else ""
        doing = f"the player is drilling it, playing the moves from memory{done}"
    else:
        doing = "the player is stepping through it"
    start = chess.Board()
    ucis = [m["uci"] for m in line["moves"]]
    out = [f'{head}. Line {line["id"]}, "{line["name"]}": {doing}.', f"The line: {numbered(start.fen(), ucis)}."]
    notes = [f"{openings_move(i, m['san'])} {m['note']}" for i, m in enumerate(line["moves"]) if m.get("note")]
    if notes:
        out.append("Its notes (correct_opening_lesson puts a wrong one right): " + " | ".join(notes))
    board = chess.Board()
    where = 0 if key(board) == key(screen) else None
    seen = [board.copy(stack=False)]
    for i, uci in enumerate(ucis, start=1):
        board.push_uci(uci)
        seen.append(board.copy(stack=False))
        if where is None and key(board) == key(screen):
            where = i
    remember(session_id, seen)
    if where == 0:
        out.append("On the line: at the start, before the first move.")
    elif where is not None:
        m = line["moves"][where - 1]
        out.append(f"On the line: after {openings_move(where - 1, m['san'])}, ply {where} of {len(ucis)}.")
    else:
        out.append("The position on screen is off this line.")
    return out


def openings_move(i: int, san: str) -> str:
    return f"{i // 2 + 1}{'.' if i % 2 == 0 else '...'}{san}"


def _event_line(parsed: BoardState) -> str:
    event = state.get_board_event(parsed.event_id) if parsed.event_id else None
    if event is None:
        return {
            "position": "Mode: a position you showed earlier.",
            "line": "Mode: a line you played earlier.",
            "find_move": "Mode: a move you asked the player to find earlier.",
        }.get(parsed.mode, f"Mode: {parsed.mode}.")
    caption = f' Caption: "{event["caption"]}".' if event.get("caption") else ""
    if event["kind"] == "line":
        line = numbered(event["fen"], [m["uci"] for m in event["moves"]])
        return f"Mode: the line you played with show_line ({event['id']}): {line}.{caption}"
    if event["kind"] == "find_move":
        answers = ", ".join(a["san"] for a in event["answers"])
        return (
            f'Mode: the move you asked the player to find with set_find_move ({event["id"]}): "{event["prompt"]}". '
            f"Accepted ({event['answer_kind']}): {answers}.{caption}"
        )
    return f"Mode: the position you showed with show_position ({event['id']}).{caption}"


def on_a_step(parsed: BoardState) -> bool:
    """Whether the lesson on the board is on show, and not waiting under something else."""
    return bool(parsed.walk and parsed.event_id and parsed.event_id.startswith(f"{parsed.walk}:"))


def shows_a_mistake(parsed: BoardState) -> bool:
    """Whether the line of the coach on the board is a bad move and what punishes it."""
    event = state.get_board_event(parsed.event_id) if parsed.mode == "line" and parsed.event_id else None
    return event is not None and any(arrow["tone"] == "bad" for arrow in event["arrows"])


def asks_for_a_move(parsed: BoardState) -> bool:
    """Whether the position on screen asks the player for a move they have not found yet."""
    from chess_coach.coach import walks

    if parsed.mode == "puzzle":
        return bool(parsed.puzzle and parsed.puzzle.get("puzzle_id") and parsed.puzzle.get("status") == "solving")
    asked = None
    if on_a_step(parsed):
        with contextlib.suppress(walks.WalkError):
            asked = walks.now(parsed.walk or "").asks
    elif parsed.mode == "find_move" and (event := state.get_board_event(parsed.event_id or "")):
        asked = chess.Board(event["fen"])
    return asked is not None and key(asked) == key(parsed.screen)


def to_do_first(parsed: BoardState) -> str:
    """What the player has to do before the board of a puzzle takes a move again, in words for them. It takes one only
    at the end of its moves, and none while the app asks how to go on after a good one. Empty where it takes one."""
    if parsed.mode != "puzzle":
        return ""
    *before, end = map(key, parsed.path())
    if key(parsed.screen) != end:
        return EARLIER if key(parsed.screen) in before else ""
    if parsed.good:
        at, move = parsed.good
        after = at.copy(stack=False)
        after.push(move)
        return CHOOSE if key(after) == end else ""
    return ""


def _took_part(parsed: BoardState) -> bool:
    """Whether the moves on the board are a game the player played on from a position, against Stockfish."""
    by = {by for _, by in parsed.moves}
    return parsed.mode == "free" and by == {"me", "engine"}


def costliest_move(parsed: BoardState) -> dict | None:
    """The player's own move to talk about first in what they played on, by the same rules as the app's own verdict."""
    from chess_coach import verdict

    return verdict.to_look_at(_played_out(parsed), parsed.orientation)


def smallest_slip(parsed: BoardState) -> dict | None:
    from chess_coach import verdict

    return verdict.smallest_slip(_played_out(parsed), parsed.orientation)


def nothing_given(parsed: BoardState) -> str:
    """For a game in which the player gave no win chance away: that, and whether their mate could have come sooner."""
    from chess_coach import verdict

    if n := verdict.mate_sooner(_played_out(parsed), parsed.orientation):
        sooner = "one move" if n == 1 else f"{n} moves"
        return f"None of your moves cost anything that mattered: mate was possible {sooner} sooner."
    return "None of your moves gave any of your win chance away."


def _played_out(parsed: BoardState) -> chess.Board:
    b = parsed.start.copy(stack=False)
    for move, _ in parsed.moves:
        b.push(move)
    return b


def _took(start: chess.Board, moves: list[chess.Move], voice: facts.Voice) -> str:
    """Every capture with its owner: "where did my rook go?" is asked long after it went."""
    told = facts.line(start, [m.uci() for m in moves], voice)
    return "; ".join(one for one in told if " takes " in one)


def _played_on(parsed: BoardState, voice: facts.Voice) -> list[str]:
    from chess_coach import verdict

    b, moves = _played_out(parsed), [move for move, _ in parsed.moves]
    mine, theirs = ("White", "Black") if voice.player else ("Black", "White")
    out = [f"The player played on against Stockfish from {parsed.start.fen()}. The whole game, in which every move of "
           f"{mine} is the player's and every move of {theirs} is Stockfish's: "
           f"{numbered(parsed.start.fen(), [m.uci() for m in moves])}."]  # fmt: skip
    if took := _took(parsed.start, moves, voice):
        out.append(f"What was taken, in order: {took}.")
    worst = costliest_move(parsed)
    if worst is not None and "won" in worst:
        out.append(f"The move that lost the player the most material: {worst['move']}. With {worst['taken']} they won "
                   f"{worst['won']}. That is what to talk about first when they ask what went wrong.")  # fmt: skip
        most = verdict.costliest(b, parsed.orientation)
        if most is not None and most["index"] != worst["index"]:
            out.append(f"Only if they ask for more: by win chance {most['move']} cost more. {most['comment']}")
    elif worst is not None:
        out.append(f"The player's move that cost the most: {worst['move']}, a {worst['label'].lower()}. "
                   f"{worst['comment']}")  # fmt: skip
    elif slip := smallest_slip(parsed):
        out.append(f"How the player did: well. No move of theirs lost much, so there was nothing they had to see. The "
                   f"one that gave the most away was {slip['move']}, about {slip['cost']}% of win chance, which is too "
                   "little to matter.")  # fmt: skip
    else:
        out.append(f"How the player did: well. {nothing_given(parsed)}")
    out.append(f"At the end: {facts.count(b, voice)}.")
    return out


def _wrong_try(parsed: BoardState) -> str | None:
    """What the last wrong try runs into, in the app's own words, which count what the move before it took."""
    from chess_coach import verdict

    at, move = parsed.wrong[-1]
    steps = zip(pairwise(parsed.path()), parsed.moves, strict=True)
    lead = next(((led.uci(), b.fen()) for (b, after), (led, _) in steps if key(after) == key(at)), ())
    with contextlib.suppress(Exception):
        found = verdict.runs_into(at.fen(), move.uci(), *lead)
        return f"About {numbered(at.fen(), [move.uci()])}: {found['comment']}"
    return None


def _who_is_better(screen: chess.Board, voice: facts.Voice) -> str | None:
    """Said with every message: left to itself, the coach reads it off the pieces and gets it wrong."""
    from chess_coach.coach import explain

    with contextlib.suppress(Exception):
        return explain.standing(screen, voice)
    return None


def _in_danger(parsed: BoardState, voice: facts.Voice) -> str | None:
    """What somebody new to chess or a beginner stands to lose next, on a board of their own where it is their move. A
    puzzle or a move to find is theirs to see."""
    mine = parsed.mode == "free" and parsed.screen.turn == voice.player
    return facts.in_danger(parsed.screen, voice) if mine and level.current().name in ("new", "beginner") else None


def seat(parsed: BoardState, session_id: str | None) -> BoardState | None:
    """What every tool has to know of the board they sent before it looks at anything: its positions, which side is the
    player's, and what they must not be told yet. Returns the board with their unsolved puzzle, if there is one."""
    remember(session_id, [*parsed.path(), parsed.screen, *(b for b, _ in parsed.wrong)])
    beneath = puzzle_beneath(parsed, session_id)
    unsolved = still_unsolved(beneath)
    asking = beneath if unsolved else parsed
    you = None if _of_others(parsed) else parsed.orientation == "white"  # the app keeps the board on the player's side
    sit(session_id, you, asking.screen if asks_for_a_move(asking) else None, unsolved)
    return beneath if unsolved else None


def _of_others(parsed: BoardState) -> str | None:
    """Who played the game on the board, when the player is in neither seat."""
    return None if _took_part(parsed) or not parsed.game else review.of_others(parsed.game["game_id"])


def describe(parsed: BoardState, session_id: str | None, *, check: bool = True) -> str:
    """The board as the coach reads it at the start of its turn. Runs Stockfish for an answer, a wrong try or a drawn
    move, and without `check` not for what is drawn: it may be a plan for a game they are playing somewhere else."""
    from chess_coach.coach import drawn

    path, beneath = parsed.path(), seat(parsed, session_id)
    of_others = _of_others(parsed)
    mine, theirs = ("White", "Black") if parsed.orientation == "white" else ("Black", "White")
    voice = facts.Voice(None if of_others else parsed.orientation == "white", by_number=level.reads_numbers())
    puzzle = parsed.puzzle if parsed.mode == "puzzle" else None
    lines = [
        "[The Practice board, as the app sent it with this message. "
        "All of it was worked out by the app, so it is true.",
        f'This is a game of others, by the names in it "{of_others}", and the player is in neither seat: no move of it '
        'is theirs. Say White and Black or the names, and never "you" or "your opponent" about its moves.'
        if of_others
        else f'The player has {mine}: "you" and "your" mean {mine}, "they" and "their" mean {theirs}, the opponent.',
    ]
    if _took_part(parsed):
        lines += _played_on(parsed, voice)
    elif parsed.mode == "free":
        lines.append(_game_line(parsed.game) or "Mode: the player's own board, for free play.")
    elif puzzle:
        lines += _puzzle_block(puzzle, parsed)
    elif parsed.mode == "lesson" and parsed.lesson:
        lines += _lesson_block(parsed.lesson, parsed.screen, session_id)
    elif not on_a_step(parsed):
        lines.append(_event_line(parsed))
    if beneath and beneath is not parsed:
        lines.append("Beneath it waits the puzzle that the player is still solving.")
        lines += _puzzle_text(stored_puzzle(beneath.puzzle), beneath)
    if parsed.walk:
        from chess_coach.coach import walks

        lines += walks.described(parsed.walk)
    if parsed.wrong:
        tries = ", ".join(numbered(b.fen(), [m.uci()]) for b, m in parsed.wrong)
        if parsed.mode == "lesson":
            lines.append(f"The player's wrong moves in the drill, each followed by the lesson's move: {tries}.")
        else:
            lines.append(f"The player's wrong tries, which never stayed on the board: {tries}.")
        if about := _wrong_try(parsed):
            lines.append(about)
    if parsed.moves and not _took_part(parsed):
        lines.append(f"Played since you last saw the board, from {parsed.start.fen()}: "
                     f"{_moves_text(parsed.start, parsed.moves)}.")  # fmt: skip
    on_screen = f"On screen: {parsed.screen.fen()}, {voice.turn(parsed.screen)}. {facts.count(parsed.screen, voice)}"
    if parsed.moves and key(parsed.screen) != key(path[-1]):
        back = next((i for i in range(len(path) - 2, -1, -1) if key(path[i]) == key(parsed.screen)), None)
        if back == 0:
            on_screen += f"; the player stepped back to {parsed.start.fen()}, before the moves above"
        elif back is not None:
            move = numbered(path[back - 1].fen(), [parsed.moves[back - 1][0].uci()])
            on_screen += f"; the player stepped back to the position after {move}"
    lines.append(on_screen + ".")
    if better := _who_is_better(parsed.screen, voice):
        lines.append(f"Stockfish on that position: {better}.")
    if danger := _in_danger(parsed, voice):
        lines.append(f"In danger now: {danger}. Only when the question is about this position, warn the player, who "
                     "may have overlooked it.")  # fmt: skip
    lines += drawn.describe(parsed, voice, session_id, check=check)
    if parsed.answer is not None and parsed.answer_event is not None:
        event = parsed.answer_event
        at = chess.Board(event["fen"])
        san = numbered(at.fen(), [parsed.answer.uci()])
        ucis = [a["uci"] for a in event["answers"]]
        if parsed.answer.uci() not in ucis:
            verdict = "That is not one of the accepted moves."
        elif len(ucis) == 1:
            verdict = "That is the answer."
        elif parsed.answer.uci() == ucis[0]:
            verdict = "That is the best of the accepted moves."
        else:
            verdict = "That is one of the accepted moves, though not the best."
        lines.append(
            f"The player answered your set_find_move ({event['id']}) on the board, without typing: {san}. {verdict}"
        )
        with contextlib.suppress(Exception):
            lines.append(_after_move(at, parsed.answer))
    return "\n".join(lines) + "]"


# ---------- the coach's board tools ----------


FROM_THE_START = (
    "Never write a FEN yourself: for moves from the start of a game, leave the position out and give all of them in "
    '`moves`, such as ["e4", "c6", "d4"].'
)


class Unnamed(Refused):
    """The coach named no position at all."""


def _playable(board: chess.Board, texts: list[str]) -> bool:
    board = board.copy(stack=False)
    try:
        for text in texts:
            board.push(parse_move(board, text))
    except ValueError:
        return False
    return True


def given_position(fen: str, session_id: str | None, instead: str) -> chess.Board:
    """The position of a FEN that the coach names, which has to be one it was given. `instead` is the sentence that
    says what it can do when it was not."""
    try:
        board = _legal_fen(str(fen))
    except BoardError as err:
        raise Refused(str(err)) from err
    if not is_known(session_id, board):
        raise Refused(
            "That position did not come from the player's games, a puzzle, the board they sent, or a Stockfish "
            f"line in this conversation. {instead}"
        )
    return board


def _source(args: dict, session_id: str | None) -> tuple[chess.Board, str, dict | None]:
    """The position the coach names, by FEN, by game and ply, or by puzzle, after any `moves`.

    Returns the board, the default orientation and the puzzle it came from (None when moves were played after it).
    """
    given = [k for k in ("fen", "game_id", "puzzle_id") if args.get(k)]
    from_the_start = not given and args.get("moves")
    if len(given) != 1 and not from_the_start:
        problem = f"Name the position in exactly one way: fen, game_id with ply, or puzzle_id. {FROM_THE_START}"
        raise Refused(problem) if given else Unnamed(problem)
    puzzle = None
    if from_the_start:
        board, orientation = chess.Board(), "white"
    elif args.get("fen"):
        instead = f"Use game_id with ply, puzzle_id, or a FEN a tool gave you. {FROM_THE_START}"
        board = given_position(args["fen"], session_id, instead)
        orientation = "white" if board.turn else "black"
    elif args.get("game_id"):
        board, orientation = game_position(str(args["game_id"]), args.get("ply"))
    else:
        name = str(args["puzzle_id"])
        name = name if ":" in name else f"lichess:{name}"  # the id as Lichess writes it
        found = queries.get_puzzles([name]).get(name)
        if found is None:
            raise Refused(f"There is no puzzle {args['puzzle_id']}. Use ids from the search tools.")
        board, orientation, puzzle = chess.Board(found["fen"]), found["orientation"], found
    for text in args.get("moves") or []:
        try:
            board.push(parse_move(board, str(text)))
        except ValueError as err:
            raise Refused(f"Move {text} is not legal in {board.fen()}.") from err
        puzzle = None
    return board, orientation, puzzle


def game_position(game_id: str, ply) -> tuple[chess.Board, str]:
    if not isinstance(ply, int) or ply < 1:
        raise Refused("With game_id, give ply: 1 is White's first move, and the position is the one before it.")
    if played := aigame.find(game_id):
        if ply > len(played["moves"]) + 1:
            raise Refused(f"Game {game_id} ends after ply {len(played['moves'])}.")
        return aigame.board_of(played, ply - 1), "white"
    with db.connect() as con:
        rows = con.execute(
            "SELECT m.ply, m.fen_before, m.uci, g.my_color FROM moves m JOIN games g USING (game_id) "
            "WHERE m.game_id = ? AND m.ply IN (?, ?) ORDER BY m.ply",
            [game_id, ply - 1, ply],
        ).fetchall()
    by_ply = {r[0]: r for r in rows}
    if ply in by_ply:
        board = chess.Board(by_ply[ply][1])
        color = by_ply[ply][3]
    elif ply - 1 in by_ply:  # the position after the game's last move
        board = chess.Board(by_ply[ply - 1][1])
        board.push_uci(by_ply[ply - 1][2])
        color = by_ply[ply - 1][3]
    else:
        return _unanalysed_position(game_id, ply)
    return board, "black" if color in ("b", "black") else "white"


def played_move(game_id: str, ply: int) -> tuple[str, str] | None:
    """The FEN before a move of an analysed game, and the move as it was played."""
    with db.connect() as con:
        return con.execute("SELECT fen_before, san FROM moves WHERE game_id = ? AND ply = ?", [game_id, ply]).fetchone()


def _unanalysed_position(game_id: str, ply: int) -> tuple[chess.Board, str]:
    """From the game as it was played, for a game whose analysis is not stored yet."""
    with db.connect() as con:
        row = con.execute("SELECT pgn, my_color FROM games WHERE game_id = ?", [game_id]).fetchone()
    if row is None:
        raise Refused(f"There is no game {game_id} among the player's games.")
    nodes, boards = read_positions({"pgn": row[0]})
    if ply > len(boards):
        raise Refused(f"Game {game_id} ends after ply {len(nodes)}.")
    return boards[ply - 1], "black" if row[1] in ("b", "black") else "white"


def _squares(values, what: str) -> list[str]:
    out = []
    for v in values or []:
        try:
            out.append(chess.square_name(chess.parse_square(str(v).strip().lower())))
        except ValueError as err:
            raise Refused(f"{v} is not a square ({what}).") from err
    return out


def _decorations(args: dict) -> tuple[str, list[dict], list[str]]:
    caption = " ".join(str(args.get("caption") or "").split())
    if not caption:
        raise Refused("Give a caption: one line saying what the player is looking at.")
    if len(caption) > MAX_CAPTION:
        raise Refused(f"The caption is {len(caption)} characters; keep it to {MAX_CAPTION}.")
    arrows = []
    for a in args.get("arrows") or []:
        if not isinstance(a, dict):
            raise Refused('Each arrow is {"from": "e2", "to": "e4", "tone": "good"}.')
        frm, to = _squares([a.get("from"), a.get("to")], "arrow")
        if frm == to:
            raise Refused(f"An arrow from {frm} to itself shows nothing.")
        tone = a.get("tone") or "neutral"
        if tone not in TONES:
            raise Refused("An arrow's tone is good, bad or neutral.")
        arrows.append({"from": frm, "to": to, "tone": tone})
    if len(arrows) > MAX_ARROWS:
        raise Refused(f"At most {MAX_ARROWS} arrows.")
    highlights = list(dict.fromkeys(_squares(args.get("highlights"), "highlight")))
    if len(highlights) > MAX_HIGHLIGHTS:
        raise Refused(f"At most {MAX_HIGHLIGHTS} highlighted squares.")
    return caption, arrows, highlights


def _orientation(args: dict, default: str) -> str:
    value = args.get("orientation") or default
    if value not in ("white", "black"):
        raise Refused("orientation is white or black.")
    return value


def _event(kind: str, board: chess.Board, orientation: str, caption: str, arrows: list, highlights: list, **rest):
    return {
        "id": rest.get("id") or state.new_id("board"),
        "kind": kind,
        "fen": board.fen(),
        "orientation": orientation,
        "caption": caption,
        "arrows": arrows,
        "highlights": highlights,
        "moves": rest.get("moves", []),
        "prompt": rest.get("prompt"),
        "answers": rest.get("answers", []),
        "answer_kind": rest.get("answer_kind"),
        "point": rest.get("point"),
        "place": rest.get("place") or "over",
        "lead": rest.get("lead"),
        "walk": rest.get("walk"),
    }


_PIECE_ON = re.compile(
    r"\b(?:(your|their|his|her|white's|black's|white|black) )?(king|queen|rook|bishop|knight|pawn) on ([a-h][1-8])\b",
    re.IGNORECASE,
)


def _check_words(event: dict, boards: list[chess.Board]) -> None:
    """Refuses text that names a piece on a square where the boards it goes with never have one.

    The coach writes these words, and they stay on the player's board, so the ones that can be checked are."""
    you = chess.WHITE if event["orientation"] == "white" else chess.BLACK
    owners = {"your": you, "white": chess.WHITE, "white's": chess.WHITE, "black": chess.BLACK, "black's": chess.BLACK}
    texts = [event["caption"], event["prompt"], *(m.get("note") for m in event["moves"])]
    for whose, piece, square in _PIECE_ON.findall(" ".join(t for t in texts if t)):
        color = owners.get(whose.lower(), (not you) if whose else None)
        kind = chess.PIECE_NAMES.index(piece.lower())
        at = chess.parse_square(square.lower())
        found = [p for b in boards if (p := b.piece_at(at))]
        if not any(p.piece_type == kind and color in (None, p.color) for p in found):
            there = sorted({f"{'White' if p.color else 'Black'}'s {chess.piece_name(p.piece_type)}" for p in found})
            raise Refused(
                f'The text says "{" ".join(w for w in (whose, piece, "on", square) if w)}", but {square.lower()} has '
                f"{' or '.join(there) if there else 'no piece'} there. The player is {'White' if you else 'Black'}. "
                "Correct the words."
            )


def _store(event: dict, session_id: str | None, boards) -> None:
    boards = list(boards)
    _check_words(event, boards)
    state.save_board_event(event, session_id)
    remember(session_id, boards)


def _engine_view(board: chess.Board, depth: int) -> dict:
    if board.is_game_over():
        return {"result": board.result()}
    info = engine.analyse(board, chess.engine.Limit(depth=depth))
    cp = info["score"].white().score(mate_score=MATE_CP)
    pv = [m.uci() for m in info.get("pv", [])[:6]]
    return {"eval": chance_text(told_from(board, cp)), "best_line": numbered(board.fen(), pv) if pv else None}


def show_position(args: dict, session_id: str | None) -> dict:
    board, default, _ = _source(args, session_id)
    caption, arrows, highlights = _decorations(args)
    event = _event("position", board, _orientation(args, default), caption, arrows, highlights,
                   place=args.get("place"))  # fmt: skip
    _store(event, session_id, [board])
    return {"board": event, "stockfish": _engine_view(board, SHOW_DEPTH), "summary": "Put the position on the board"}


def show_line(args: dict, session_id: str | None) -> dict:
    texts = [str(m) for m in args.get("line") or []]
    if not 1 <= len(texts) <= MAX_LINE:
        raise Refused(f"A line has 1 to {MAX_LINE} moves.")
    notes = list(args.get("notes") or [])
    if len(notes) > len(texts):
        raise Refused("Give at most one note per move.")
    notes += [None] * (len(texts) - len(notes))
    clean_notes = []
    for n in notes:
        text = " ".join(str(n).split()) if n else ""
        if len(text) > MAX_NOTE:
            raise Refused(f"A note is at most {MAX_NOTE} characters.")
        clean_notes.append(text or None)
    try:
        start, default, _ = _source(args, session_id)
    except Unnamed:  # "show me the moves" of an opening: they are the line itself
        start, default = chess.Board(), "white"
        if not _playable(start, texts):
            raise
    caption, arrows, highlights = _decorations(args)
    board = start.copy(stack=False)
    boards = [board.copy(stack=False)]
    moves = []
    for text, note in zip(texts, clean_notes, strict=True):
        try:
            move = parse_move(board, text)
        except ValueError as err:
            raise Refused(f"Move {text} is not legal in {board.fen()}.") from err
        moves.append({"uci": move.uci(), "san": board.san(move), "note": note})
        board.push(move)
        boards.append(board.copy(stack=False))
    event = _event("line", start, _orientation(args, default), caption, arrows, highlights, moves=moves,
                   place=args.get("place"))  # fmt: skip
    _store(event, session_id, boards)
    return {"board": event, "moves": _label_line(boards, moves), "summary": "Played a line on the board"}


def told_line(fen: str, ucis: list[str], orientation: str, caption: str, session_id: str | None) -> dict:
    """A line for the board in which each move says what it does."""
    from chess_coach.coach import ideas

    board = chess.Board(fen)
    boards, moves = [board.copy(stack=False)], []
    for uci, idea in zip(ucis, ideas.line(fen, ucis, orientation == "white"), strict=True):
        moves.append({"uci": uci, "san": board.san_and_push(chess.Move.from_uci(uci)), "note": idea.says})
        boards.append(board.copy(stack=False))
    event = _event("line", boards[0], orientation, caption, [], [], moves=moves)
    state.save_board_event(event, session_id)
    remember(session_id, boards)
    return event


def labelled(fen: str, ucis: list[str]) -> list[dict]:
    """What `show_line` tells the coach about each move, for a line that goes on the board in another way."""
    board = chess.Board(fen)
    boards = [board.copy(stack=False)]
    for uci in ucis:
        board.push_uci(uci)
        boards.append(board.copy(stack=False))
    return _label_line(boards, [{"uci": uci} for uci in ucis])


def _label_line(boards: list[chess.Board], moves: list[dict]) -> list[dict]:
    """Each move of a line with Chess.com's label and the score after it, so the coach describes it truly. A line that
    was worked out from a drawing (`planned.py`) keeps the labels that the coach was told with it."""
    from chess_coach.coach import explain

    limit = chess.engine.Limit(depth=LINE_DEPTH)
    infos = [None if b.is_game_over() else explain.extended(b) or engine.analyse(b, limit) for b in boards]
    out = []
    for i, m in enumerate(moves):
        before, after, mover = infos[i], infos[i + 1], boards[i].turn
        text = numbered(boards[i].fen(), [m["uci"]])
        if before is None:
            out.append({"move": text})
            continue
        win_before = win_pct(before["score"].pov(mover).score(mate_score=MATE_CP))
        if after is None:
            result = boards[i + 1].result()
            won = (result == "1-0") == (mover == chess.WHITE) and result != "1/2-1/2"
            win_after = 100.0 if won else 50.0 if result == "1/2-1/2" else 0.0
            cp_after = None
        else:
            cp_after = after["score"].white().score(mate_score=MATE_CP)
            win_after = win_pct(after["score"].pov(mover).score(mate_score=MATE_CP))
        best = before.get("pv", [None])[0]
        loss = max(0.0, (win_before - win_after) / 100)
        label = classify(loss, boards[i + 1].is_checkmate() or (best is not None and best.uci() == m["uci"]))
        out.append({"move": text, "label": label} | ({"eval_after": chance_text(cp_after)} if cp_after is not None
                                                     else {"result": boards[i + 1].result()}))  # fmt: skip
    return out


def set_find_move(args: dict, session_id: str | None) -> dict:
    board, default, puzzle = _source(args, session_id)
    caption, arrows, highlights = _decorations(args)
    prompt = " ".join(str(args.get("prompt") or "").split())
    if not prompt:
        raise Refused("Give a prompt: one line saying what to look for, without the answer.")
    if len(prompt) > MAX_PROMPT:
        raise Refused(f"The prompt is {len(prompt)} characters; keep it to {MAX_PROMPT}.")
    if board.is_game_over():
        raise Refused("The game is over in that position, so there is no move to find.")
    if board.legal_moves.count() < 2:
        raise Refused("There is only one legal move in that position.")
    answers, kind = find_answers(board, puzzle)
    event = _event(
        "find_move", board, _orientation(args, default), caption, arrows, highlights,
        prompt=prompt, answers=answers, answer_kind=kind,
    )  # fmt: skip
    _store(event, session_id, [board])
    return {
        "board": event,
        "answers": [a["san"] for a in answers],
        "answer_kind": kind,
        "summary": "Set you a move to find",
    }


def _mates_in_one(board: chess.Board) -> list[chess.Move]:
    out = []
    for move in board.legal_moves:
        board.push(move)
        if board.is_checkmate():
            out.append(move)
        board.pop()
    return out


def _find_limit() -> chess.engine.Limit:
    return chess.engine.Limit(depth=REFINE_DEPTH, time=FIND_SECONDS)


def _scored(board: chess.Board, moves: list[chess.Move], limit: chess.engine.Limit | None = None) -> list[dict]:
    """Moves with the mover's win chance after each, at the answer depth unless `limit` says otherwise."""
    infos = engine.analyse(board, limit or _find_limit(), multipv=len(moves), root_moves=moves)
    win = {i["pv"][0]: win_pct(i["score"].pov(board.turn).score(mate_score=MATE_CP)) for i in infos if i.get("pv")}
    return [{"uci": m.uci(), "san": board.san(m), "win": round(win.get(m, 0.0), 1)} for m in moves]


def find_answers(board: chess.Board, puzzle: dict | None = None) -> tuple[list[dict], str]:
    """The accepted answers to a find-the-move and their kind, `best` or `safe`, by the puzzle rules."""
    mates = _mates_in_one(board)
    if mates:
        return [{"uci": m.uci(), "san": board.san(m), "win": 100.0} for m in mates], "best"
    if puzzle is not None:
        if puzzle["kind"] == "tactic":
            # The pipeline already proved the move clearly best; the score is only for showing.
            first = chess.Move.from_uci(puzzle["solution"][0]["uci"])
            return _scored(board, [first], chess.engine.Limit(depth=LINE_DEPTH)), "best"
        return [dict(a) for a in puzzle["acceptable"]], "safe"
    mover = board.turn
    infos = engine.analyse(board, _find_limit(), multipv=2)
    ok, _ = clearly_best(infos, mover, board)
    if ok:
        best = infos[0]["pv"][0]
        cp = infos[0]["score"].pov(mover).score(mate_score=MATE_CP)
        return [{"uci": best.uci(), "san": board.san(best), "win": round(win_pct(cp), 1)}], "best"
    n = board.legal_moves.count()
    scan = engine.analyse(board, chess.engine.Limit(depth=REFINE_SCAN_DEPTH), multipv=n)
    ranked = sorted(
        ((win_pct(i["score"].pov(mover).score(mate_score=MATE_CP)), i["pv"][0]) for i in scan if i.get("pv")),
        key=lambda t: (-t[0], t[1].uci()),
    )
    picks = [m for w, m in ranked if w >= ranked[0][0] - REFINE_SCAN_WITHIN][:REFINE_MAX_MOVES]
    scored = sorted(_scored(board, picks), key=lambda a: (-a["win"], a["uci"]))
    accepted = [a for a in scored if a["win"] >= scored[0]["win"] - SAFE_WITHIN]
    if len(accepted) > MAX_SAFE_SHARE * n:
        raise Refused(
            f"{len(accepted)} of the {n} legal moves are about as good as the best, so there is no move to find "
            "here. Pick a position where one move, or a few, stand out."
        )
    return accepted, "safe"

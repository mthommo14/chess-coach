"""The coach's tools. Each returns compact JSON with a short `summary` line that the chat stream shows.

The plain functions (`get_profile`, `search_my_puzzles`, ...) do the work and are tested directly; `build_server`
wraps them as in-process MCP tools for the Claude Agent SDK.
"""

import asyncio
import json
import logging
import re
import time
from typing import Any

import chess
import chess.engine
from claude_agent_sdk import ToolAnnotations, create_sdk_mcp_server, tool

from chess_coach import db, lessons, openings, queries, state, validate
from chess_coach.coach import board, engine
from chess_coach.stockfish import MATE_CP, win_pct

log = logging.getLogger("chess_coach.tools")

SERVER = "coach"
MAX_SET = 30
MAX_LIMIT = 50

LABELS = {
    "get_profile": "Reading your profile",
    "search_my_puzzles": "Searching your games",
    "search_library_puzzles": "Searching the Lichess library",
    "list_openings": "Looking up openings",
    "create_puzzle_set": "Creating a puzzle set",
    "get_training_history": "Checking your training history",
    "analyse_position": "Asking Stockfish",
    "query_data": "Querying your data",
    "show_position": "Setting up the board",
    "show_line": "Playing a line on the board",
    "set_find_move": "Setting you a position",
    "find_openings": "Looking up the opening",
    "draft_opening_lesson": "Drafting the lesson",
    "create_opening_lesson": "Creating the lesson",
}
BOARD_TOOLS = ("show_position", "show_line", "set_find_move")


class ToolError(Exception):
    """A problem the coach should read and can fix (bad arguments, unknown ids)."""


# ---------- implementations ----------


def get_profile() -> dict:
    profile = queries.profile()
    clusters = [
        {k: c[k] for k in ("id", "title", "summary", "advice", "events", "games", "share_of_loss", "puzzle_count")}
        | {"top_features": c["top_features"]}
        for c in profile["clusters"]
    ]
    return {
        "player": profile["player"],
        "kpis": queries.kpi_summary(),
        "clusters": clusters,
        "most_played_openings": queries.top_openings(5),
        "summary": "Read your profile",
    }


def _compact_mine(found: dict) -> dict:
    p = found["puzzle"]
    return {
        "id": p["id"],
        "flavour": p["flavour"],
        "themes": p["themes"],
        "phase": p["phase"],
        "opening": p["opening"],
        "cluster": p["cluster"]["id"] if p["cluster"] else None,
        "solution_moves": (len(p["solution"]) + 1) // 2 if p["solution"] else 0,
        "his_loss": p["played"]["loss"] if p["played"] else None,
        "played_on": p["game"]["ended_at"][:10] if p["game"] else None,
    } | (
        {"safe_moves": found["safe_moves"], "legal_moves": found["legal_moves"]} if p["flavour"] == "safe_move" else {}
    )


def search_my_puzzles(args: dict) -> dict:
    limit = max(1, min(int(args.get("limit", 10)), MAX_LIMIT))
    found = queries.search_my_puzzles(
        cluster=args.get("cluster"),
        themes=args.get("themes") or None,
        opening=args.get("opening") or None,
        phase=args.get("phase") or None,
        flavour=args.get("flavour") or None,
        exclude_solved=args.get("exclude_solved", True),
        limit=limit,
        order=args.get("order") or "recent",
    )
    return {"puzzles": [_compact_mine(p) for p in found], "summary": f"Found {len(found)} of your puzzles"}


def search_library_puzzles(args: dict) -> dict:
    limit = max(1, min(int(args.get("limit", 10)), MAX_LIMIT))
    found, total = queries.search_library(
        themes=args.get("themes") or None,
        opening=args.get("opening") or None,
        rating_min=args.get("rating_min"),
        rating_max=args.get("rating_max"),
        min_popularity=args.get("min_popularity"),
        exclude_attempted=args.get("exclude_attempted", True),
        limit=limit,
    )
    compact = [
        {"id": p["id"], "rating": p["rating"], "themes": p["themes"], "opening": p["opening"],
         "solution_moves": (len(p["solution"]) + 1) // 2}
        for p in found
    ]  # fmt: skip
    return {"puzzles": compact, "matches": total, "summary": f"Picked {len(found)} of {total:,} library puzzles"}


def list_openings(args: dict) -> dict:
    query = (args.get("query") or "").strip()
    if len(query) < 2:
        raise ToolError("Give at least two characters to search for.")
    found = queries.list_openings(query)
    n = len(found["my_games"]) + len(found["library"])
    return found | {"summary": f"Found {n} matching openings"}


def create_puzzle_set(args: dict, session_id: str | None) -> dict:
    title = (args.get("title") or "").strip()
    rationale = (args.get("rationale") or "").strip()
    ids = [str(i) for i in args.get("puzzle_ids") or []]
    if not title or not rationale:
        raise ToolError("A set needs a title and a rationale.")
    if not 1 <= len(ids) <= MAX_SET:
        raise ToolError(f"A set needs between 1 and {MAX_SET} puzzles.")
    if len(set(ids)) != len(ids):
        raise ToolError("The puzzle ids must be distinct.")
    found = queries.get_puzzles(ids)
    missing = [i for i in ids if i not in found]
    if missing:
        raise ToolError(f"These puzzle ids do not exist: {', '.join(missing)}. Use ids returned by the search tools.")
    invalid = [i for i in ids if validate.problems(found[i])]
    if invalid:
        raise ToolError(f"These puzzles failed validation and cannot be used: {', '.join(invalid)}.")
    summary = state.create_set(title[:80], rationale[:400], [found[i] for i in ids], session_id)
    mine = sum(i.startswith("mine:") for i in ids)
    return {"set": summary, "summary": f'Created "{summary["title"]}" with {len(ids)} puzzles ({mine} from your games)'}


def _record_text(record: dict | None) -> dict | None:
    if record is None:
        return None
    return {k: record[k] for k in ("games", "wins", "draws", "losses")} | {"last_played": record["last_played"][:10]}


def _san_moves(text) -> tuple[str, ...]:
    """'1.e4 e5' or ['e4', 'e5'] from the start position -> UCI moves; raises ToolError when illegal."""
    tokens = text.split() if isinstance(text, str) else [str(t) for t in text or []]
    pos = chess.Board()
    out = []
    for token in tokens:
        token = re.sub(r"^\d+\.+", "", token)
        if not token:
            continue
        try:
            move = board.parse_move(pos, token)
        except ValueError as err:
            raise ToolError(f"{token} is not a legal move after {pos.fen()}.") from err
        out.append(move.uci())
        pos.push(move)
    return tuple(out)


def find_openings(args: dict) -> dict:
    query = (args.get("query") or "").strip()
    if len(query) < 2:
        raise ToolError("Give at least two characters of the opening's name.")
    after = _san_moves(args.get("after") or [])
    try:
        found, exact = openings.book().search(query, after, limit=max(1, min(int(args.get("limit", 8)), 20)))
    except openings.BookMissingError as err:
        raise ToolError(str(err)) from err
    white, black = openings.game_index("white"), openings.game_index("black")
    out = []
    for o in found:
        position = openings.key(lessons.board_after(o.uci))
        out.append({
            "name": o.name, "eco": o.eco, "moves": o.numbered(), "last_move_by": o.mover,
            "your_record_as_white": _record_text(white.record(position)) if white else None,
            "your_record_as_black": _record_text(black.record(position)) if black else None,
        })  # fmt: skip
    if exact:
        summary = f"Found {len(out)} matching openings"
    else:
        summary = "No opening by that name" + (", only near matches" if out else "")
    return {"exact": exact, "openings": out, "summary": summary}


def _line_text(line: dict) -> dict:
    moves = []
    for i, m in enumerate(line["moves"]):
        seen = f"{round(m['popularity'] * m['games'])} of {m['games']} of your games" if m["games"] else "no games"
        moves.append(f"ply {i + 1}: {openings.move_number(i, m['san'])} ({m['by']}, {m['source']}, {seen}, "
                     f"win {m['win']:.0f})")  # fmt: skip
    return {"id": line["id"], "name": line["name"], "moves": moves}


def _leave_text(leave: dict) -> str:
    """'At move 3 (Black to move): your opponents played 3...exf4 instead of 3...d5, in 4 games.'"""
    pos = chess.Board(leave["fen"])
    number = f"{pos.fullmove_number}{'.' if pos.turn else '...'}"
    who = "you" if leave["by"] == "you" else "your opponents"
    lesson = " or ".join(number + m["san"] for m in leave["lesson_moves"])
    return f"{who} played {number}{leave['move']['san']} instead of {lesson}, in {leave['games']} games"


def _remember_lines(session_id: str | None, lines: list[dict]) -> None:
    """The positions of a lesson's lines may go on the board later in this conversation."""
    seen = []
    for line in lines:
        pos = chess.Board()
        seen.append(pos.copy(stack=False))
        for m in line["moves"]:
            pos.push_uci(m["uci"])
            seen.append(pos.copy(stack=False))
    board.remember(session_id, seen)


def draft_opening_lesson(args: dict, session_id: str | None = None) -> dict:
    name = (args.get("opening") or "").strip()
    side = args.get("side")
    if side not in ("white", "black"):
        raise ToolError("side is white or black: the side the player plays.")
    try:
        found = lessons.draft(name, side, int(args.get("max_lines") or lessons.DEFAULT_LINES))
    except (lessons.LessonError, openings.BookMissingError) as err:
        raise ToolError(str(err)) from err
    draft_id = lessons.keep_draft(found)
    _remember_lines(session_id, found["lines"])
    record = found["your_record"]
    return {
        "draft_id": draft_id,
        "opening": found["opening"],
        "side": side,
        "lines": [_line_text(line) for line in found["lines"]],
        "your_record": (_record_text(record) | {"leaves": [_leave_text(lv) for lv in record["leaves"]]})
        if record
        else None,
        "summary": f"Drafted {len(found['lines'])} lines of the {found['opening']['name'].split(':')[-1].strip()}",
    }


def create_opening_lesson(args: dict, session_id: str | None) -> dict:
    found = lessons.get_draft(str(args.get("draft_id") or ""))
    if found is None:
        raise ToolError("That draft is not known (drafts are kept until the server restarts). Draft it again.")
    try:
        summary = lessons.create(found, args.get("title") or "", args.get("intro") or "", args.get("notes") or [],
                                 args.get("line_names") or {}, session_id)  # fmt: skip
    except lessons.LessonError as err:
        raise ToolError(str(err)) from err
    puzzles = state.get_set_summary(summary["puzzle_set_id"])["count"] if summary["puzzle_set_id"] else 0
    return {
        "lesson": summary,
        "summary": f'Created "{summary["title"]}" with {summary["line_count"]} lines and {puzzles} puzzles',
    }


def get_training_history(args: dict) -> dict:
    return queries.training_history(days=int(args.get("days", 30)))


def _score_text(cp: int) -> str:
    if abs(cp) >= MATE_CP - 1000:
        n = MATE_CP - abs(cp)
        return f"White mates in {n}" if cp > 0 else f"Black mates in {n}"
    return f"{cp / 100:+.2f} (White's view)"


def analyse_position(args: dict, session_id: str | None = None) -> dict:
    try:
        pos = chess.Board(args["fen"])
    except (KeyError, ValueError) as err:
        raise ToolError(f"Not a valid FEN: {err}") from err
    if not pos.is_valid():
        raise ToolError("That position is not legal.")
    seen = [pos.copy(stack=False)]
    for san in args.get("moves") or []:
        try:
            pos.push(board.parse_move(pos, str(san)))
        except ValueError as err:
            raise ToolError(f"Move {san} is not legal in {pos.fen()}.") from err
        seen.append(pos.copy(stack=False))
    board.remember(session_id, seen)
    if pos.is_game_over():
        return {"fen": pos.fen(), "result": pos.result(), "summary": f"Game over: {pos.result()}"}
    lines = max(1, min(int(args.get("lines", 3)), 5))
    depth = max(10, min(int(args.get("depth", 18)), 22))
    infos = engine.analyse(pos, chess.engine.Limit(depth=depth), multipv=lines)
    out = []
    for info in infos:
        cp = info["score"].white().score(mate_score=MATE_CP)
        pv = info.get("pv", [])[:8]
        # Positions along Stockfish's lines may go on the board later in this conversation.
        line_board = pos.copy(stack=False)
        for move in pv:
            line_board.push(move)
            seen.append(line_board.copy(stack=False))
        out.append(
            {
                "line": pos.variation_san(pv),
                "eval": _score_text(cp),
                "white_win_chance": round(win_pct(cp), 1),
            }
        )
    board.remember(session_id, seen)
    return {
        "fen": pos.fen(),
        "side_to_move": "white" if pos.turn else "black",
        "depth": depth,
        "lines": out,
        "summary": f"Stockfish prefers {pos.san(infos[0]['pv'][0])}" if infos[0].get("pv") else "Stockfish has no line",
    }


def query_data(args: dict) -> dict:
    sql = (args.get("sql") or "").strip()
    if not sql:
        raise ToolError("Send one SQL SELECT statement in `sql`.")
    try:
        res = db.run_readonly_query(sql, max_rows=max(1, min(int(args.get("max_rows", 50)), 200)), timeout_s=10)
    except db.QueryRejectedError as err:
        raise ToolError(str(err)) from err
    except Exception as err:  # DuckDB errors are useful to the coach as they are
        raise ToolError(f"The query failed: {err}") from err
    return res | {"summary": query_summary(sql)}


def query_summary(sql: str) -> str:
    """What a query looked at, in his words, for the row the app shows ("2 rows" meant nothing to him)."""
    text = sql.lower()
    if "attempts" in text or "puzzle_set" in text:
        return "Checked your puzzle history"
    if "library." in text:
        return "Checked the puzzle library"
    if re.search(r"\bpuzzles\b", text):
        return "Checked your puzzles"
    if re.search(r"\b(events|clusters|cluster_features)\b", text):
        return "Checked your mistakes"
    return "Checked your games"


# ---------- SDK wrapping ----------


def _result(payload: dict) -> dict[str, Any]:
    return {"content": [{"type": "text", "text": json.dumps(payload, default=str, separators=(",", ":"))}]}


def _error(message: str) -> dict[str, Any]:
    return {"content": [{"type": "text", "text": json.dumps({"error": message, "summary": message})}], "is_error": True}


async def _call(fn, *args) -> dict[str, Any]:
    started = time.monotonic()
    try:
        return _result(await asyncio.to_thread(fn, *args))
    except (ToolError, board.Refused) as err:
        log.info("%s refused: %s", fn.__name__, err)
        return _error(str(err))
    except db.DatabaseMissingError:
        return _error("The data is not ready yet: the pipeline has not been run.")
    finally:
        log.info("%s took %.1f s", fn.__name__, time.monotonic() - started)


READ_ONLY = ToolAnnotations(readOnlyHint=True, destructiveHint=False, openWorldHint=False)
WRITES = ToolAnnotations(readOnlyHint=False, destructiveHint=False, openWorldHint=False)

_STR_LIST = {"type": "array", "items": {"type": "string"}}


def build_server(session_id: str | None):
    """An in-process MCP server with the coach's tools; `session_id` is recorded on sets it creates."""

    @tool("get_profile", "The player's rating, KPI summary, coaching focus, analysed span, error clusters and most "
          "played openings.", {"type": "object", "properties": {}}, annotations=READ_ONLY)  # fmt: skip
    async def t_profile(args):
        return await _call(get_profile)

    @tool(
        "search_my_puzzles",
        "Search verified puzzles from the player's own games. All filters are optional and combine with AND; "
        "themes must all be present.",
        {
            "type": "object",
            "properties": {
                "cluster": {"type": "integer", "description": "error cluster id from get_profile"},
                "themes": _STR_LIST | {"description": "Lichess theme names, all required"},
                "opening": {"type": "string", "description": "opening name or part of it"},
                "phase": {"type": "string", "enum": ["opening", "middlegame", "endgame"]},
                "flavour": {"type": "string", "enum": ["missed_chance", "refute_mine", "safe_move"]},
                "exclude_solved": {"type": "boolean", "description": "default true"},
                "limit": {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT, "description": "default 10"},
                "order": {
                    "type": "string",
                    "enum": ["recent", "fewest_safe_moves"],
                    "description": "recent (default) or fewest_safe_moves: hardest safe-move puzzles first",
                },
            },
        },
        annotations=READ_ONLY,
    )
    async def t_search_mine(args):
        return await _call(search_my_puzzles, args)

    @tool(
        "search_library_puzzles",
        "Random Lichess library puzzles within the filters (a new random pick on every call). Themes must all be "
        "present. Returns how many puzzles match in total.",
        {
            "type": "object",
            "properties": {
                "themes": _STR_LIST | {"description": "Lichess theme names, all required"},
                "opening": {"type": "string", "description": "Lichess opening tag or part of it"},
                "rating_min": {"type": "integer"},
                "rating_max": {"type": "integer"},
                "min_popularity": {"type": "integer", "description": "-100 to 100; 80 or more is well liked"},
                "exclude_attempted": {"type": "boolean", "description": "default true"},
                "limit": {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT, "description": "default 10"},
            },
        },
        annotations=READ_ONLY,
    )
    async def t_search_library(args):
        return await _call(search_library_puzzles, args)

    @tool("list_openings", "Find opening names in the player's games and in the library from a search string.",
          {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]},
          annotations=READ_ONLY)  # fmt: skip
    async def t_openings(args):
        return await _call(list_openings, args)

    @tool(
        "create_puzzle_set",
        "Store a puzzle set for the player to play. Ids must come from the search tools. Returns the set summary.",
        {
            "type": "object",
            "properties": {
                "title": {"type": "string", "description": "a few words"},
                "rationale": {"type": "string", "description": "one or two sentences: why these puzzles"},
                "puzzle_ids": _STR_LIST | {"description": "ordered, easier first", "minItems": 1, "maxItems": MAX_SET},
            },
            "required": ["title", "rationale", "puzzle_ids"],
        },
        annotations=WRITES,
    )
    async def t_create(args):
        return await _call(create_puzzle_set, args, session_id)

    @tool("get_training_history", "The player's puzzle attempts and first-try success rate by theme, cluster and day.",
          {"type": "object", "properties": {"days": {"type": "integer", "description": "default 30"}}},
          annotations=READ_ONLY)  # fmt: skip
    async def t_history(args):
        return await _call(get_training_history, args)

    @tool(
        "analyse_position",
        "Stockfish evaluation and best lines for a FEN, optionally after some moves (SAN or UCI). Read this instead "
        "of calculating.",
        {
            "type": "object",
            "properties": {
                "fen": {"type": "string"},
                "moves": _STR_LIST | {"description": "moves to play from the FEN first"},
                "lines": {"type": "integer", "minimum": 1, "maximum": 5, "description": "default 3"},
                "depth": {"type": "integer", "minimum": 10, "maximum": 22, "description": "default 18"},
            },
            "required": ["fen"],
        },
        annotations=READ_ONLY,
    )
    async def t_analyse(args):
        return await _call(analyse_position, args, session_id)

    @tool(
        "query_data",
        "Run one read-only SQL SELECT (DuckDB) over the analytics, library and state databases described in the "
        "system prompt. Row limit 200, timeout 10 seconds.",
        {
            "type": "object",
            "properties": {"sql": {"type": "string"}, "max_rows": {"type": "integer", "minimum": 1, "maximum": 200}},
            "required": ["sql"],
        },
        annotations=READ_ONLY,
    )
    async def t_query(args):
        return await _call(query_data, args)

    position_source = {
        "fen": {"type": "string", "description": "a FEN a tool gave you, or the one on his board"},
        "game_id": {"type": "string", "description": "one of his games; give ply with it"},
        "ply": {"type": "integer", "minimum": 1, "description": "as in the moves and events tables; the position "
                "is the one before that move (1 is White's first move)"},
        "puzzle_id": {"type": "string", "description": "a puzzle from the search tools or a set"},
        "moves": _STR_LIST | {"description": "moves (SAN or UCI) to play from that position first"},
        "orientation": {"type": "string", "enum": ["white", "black"],
                        "description": "the side at the bottom; default his colour, or the side to move"},
        "caption": {"type": "string", "description": "one line, at most 120 characters"},
        "arrows": {
            "type": "array",
            "maxItems": board.MAX_ARROWS,
            "items": {
                "type": "object",
                "properties": {"from": {"type": "string"}, "to": {"type": "string"},
                               "tone": {"type": "string", "enum": list(board.TONES)}},
                "required": ["from", "to"],
            },
            "description": "arrows on the starting position",
        },
        "highlights": _STR_LIST | {"description": "squares to tint on the starting position", "maxItems": 8},
    }  # fmt: skip

    @tool(
        "show_position",
        "Put a position on his Practice board, with optional arrows and highlighted squares and a one-line caption. "
        "Name the position in exactly one way: fen, game_id with ply, or puzzle_id.",
        {"type": "object", "properties": position_source, "required": ["caption"]},
        annotations=WRITES,
    )
    async def t_show_position(args):
        return await _call(board.show_position, args, session_id)

    @tool(
        "show_line",
        "Play a line on his Practice board move by move from a position, with an optional short note per move. "
        "The line must come from Stockfish (analyse_position) or one of his games. Returns each move's label.",
        {
            "type": "object",
            "properties": position_source
            | {
                "line": _STR_LIST | {"description": "1 to 16 moves, SAN or UCI", "minItems": 1, "maxItems": 16},
                "notes": {
                    "type": "array",
                    "items": {"type": ["string", "null"]},
                    "description": "one per move, at most 80 characters, null for none",
                },
            },
            "required": ["line", "caption"],
        },
        annotations=WRITES,
    )
    async def t_show_line(args):
        return await _call(board.show_line, args, session_id)

    @tool(
        "set_find_move",
        "Set him a move to find on his Practice board. Stockfish picks the accepted answers by the puzzle rules "
        "(one clearly best move, or the few moves close to the best); a position from a puzzle keeps its answers. "
        "His answer comes back to you by itself.",
        {
            "type": "object",
            "properties": position_source
            | {
                "prompt": {
                    "type": "string",
                    "description": "what to look for, at most 100 characters, without the "
                    "answer or the side to move, which the app shows before it",
                }
            },
            "required": ["prompt", "caption"],
        },
        annotations=WRITES,
    )
    async def t_set_find_move(args):
        return await _call(board.set_find_move, args, session_id)

    @tool(
        "find_openings",
        "Search the Lichess opening dataset by name. Returns each match's exact name, ECO, moves and the player's "
        "record in it as White and as Black. exact is false when nothing has that name and the list holds the "
        "closest names instead.",
        {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "words of the opening's name, e.g. 'Vienna Gambit'"},
                "after": _STR_LIST | {"description": "only openings that start with these moves, e.g. ['e4', 'e5']"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 20, "description": "default 8"},
            },
            "required": ["query"],
        },
        annotations=READ_ONLY,
    )
    async def t_find_openings(args):
        return await _call(find_openings, args)

    @tool(
        "draft_opening_lesson",
        "Draft an opening lesson: 3 to 6 lines from the opening's own moves, each move from the book, his games or "
        "Stockfish, with his win chance after it, how often his games played it, and his record and where his games "
        "leave the lines. Can take a minute for an opening not drafted before.",
        {
            "type": "object",
            "properties": {
                "opening": {"type": "string", "description": "the exact name from find_openings"},
                "side": {"type": "string", "enum": ["white", "black"], "description": "the side the player plays"},
                "max_lines": {"type": "integer", "minimum": 3, "maximum": 6, "description": "default 5"},
            },
            "required": ["opening", "side"],
        },
        annotations=READ_ONLY,
    )
    async def t_draft_lesson(args):
        return await _call(draft_opening_lesson, args, session_id)

    @tool(
        "create_opening_lesson",
        "Store a lesson from a draft, with its puzzle set, and show it to him as a card. Every move named in the "
        "intro or a note must be in the draft's lines.",
        {
            "type": "object",
            "properties": {
                "draft_id": {"type": "string"},
                "title": {"type": "string", "description": "a few words, at most 60 characters"},
                "intro": {"type": "string", "description": "a few sentences: what the opening is for and the plan"},
                "notes": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "line_id": {"type": "string"},
                            "ply": {"type": "integer", "minimum": 1},
                            "note": {"type": "string"},
                        },
                        "required": ["line_id", "ply", "note"],
                    },
                    "description": "a note on the moves that matter: one or two short sentences on the idea, at most "
                    "160 characters; a note on a move shared by several lines shows in all of them",
                },
                "line_names": {
                    "type": "object",
                    "additionalProperties": {"type": "string"},
                    "description": "optional new names by line id, at most 60 characters",
                },
            },
            "required": ["draft_id", "title", "intro", "notes"],
        },
        annotations=WRITES,
    )
    async def t_create_lesson(args):
        return await _call(create_opening_lesson, args, session_id)

    tools = [t_profile, t_search_mine, t_search_library, t_openings, t_create, t_history, t_analyse, t_query,
             t_show_position, t_show_line, t_set_find_move, t_find_openings, t_draft_lesson,
             t_create_lesson]  # fmt: skip
    return create_sdk_mcp_server(name=SERVER, version="1.0.0", tools=tools)


def tool_names() -> list[str]:
    return list(LABELS)

"""The coach's tools. Each returns compact JSON with a short `summary` line that the chat stream shows.

The plain functions (`get_profile`, `search_my_puzzles`, ...) do the work and are tested directly; `build_server`
wraps them as in-process MCP tools for the Claude Agent SDK.
"""

import asyncio
import contextlib
import functools
import json
import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import chess
import chess.engine
import jsonschema

from chess_coach import (
    accounts,
    aigame,
    brilliant,
    brilliant_games,
    brilliant_why,
    classify,
    commentary,
    config,
    db,
    endpoints,
    exchange,
    jobs,
    knowledge,
    lessons,
    level,
    notesearch,
    openings,
    opponent,
    path,
    play,
    queries,
    review,
    state,
    stockfish,
    training,
    training_plan,
    validate,
)
from chess_coach.coach import (
    board,
    doing,
    engine,
    explain,
    facts,
    jev,
    pgn,
    plan,
    setups,
    streams,
    surprise,
    walks,
)
from chess_coach.lazy import sdk
from chess_coach.stockfish import MATE_CP, whole, win_pct
from chess_coach.words import numbered

log = logging.getLogger("chess_coach.tools")

SERVER = "coach"
MAX_SET = training.MAX_SET
MAX_LIMIT = 50

LABELS = {
    "get_profile": "Reading your profile",
    "search_my_puzzles": "Searching your games",
    "search_library_puzzles": "Searching the Lichess library",
    "list_openings": "Looking up openings",
    "create_puzzle_set": "Creating a puzzle set",
    "open_puzzle_set": "Finding your puzzle set",
    "get_training_history": "Checking your training history",
    "analyse_position": "Asking Stockfish",
    "explain_move": "Checking the move",
    "query_data": "Querying your data",
    "show_position": "Setting up the board",
    "show_line": "Playing a line on the board",
    "set_find_move": "Setting you a position",
    "find_openings": "Looking up the opening",
    "look_at_opponent": "Looking at their public games",
    "draft_opening_lesson": "Drafting the lesson",
    "create_opening_lesson": "Creating the lesson",
    "correct_opening_lesson": "Correcting the lesson",
    "write_pgn": "Writing the PGN",
    "find_surprises": "Looking for a surprise",
    "training_plan": "Looking at your plan",
    "list_games": "Looking at your games",
    "review_game": "Reviewing the game",
    "get_mistakes": "Looking for repeated mistakes",
    "find_thrown_games": "Looking for games that got away",
    "refresh_games": "Fetching your new games",
    "analyse_game": "Analysing the game",
    "job_status": "Checking the analysis",
    "build_training_set": "Building your puzzles",
    "find_brilliant_moves": "Looking for brilliant moves",
    "explain_brilliant_move": "Checking whether it is brilliant",
    "search_knowledge": "Looking it up",
    "read_knowledge": "Reading the notes",
    "get_memory": "Remembering where we were",
    "remember": "Making a note",
    "update_memory": "Updating the notes",
    "start_practice_game": "Setting up a practice game",
    "play_practice_move": "Playing the move",
    "teach": "Setting up the lesson",
    "lesson_step": "Going on with the lesson",
    "offer_choices": "Asking you",
    "watch_solving": "Getting ready to watch",
    "set_level": "Noting how you play",
    "opening_puzzles": "Finding puzzles on it",
    "mistake_puzzles": "Finding puzzles on it",
    "theme_puzzles": "Finding puzzles on it",
    "opening_lines": "Getting its lines",
    "more_like_it": "Finding more like it",
    "puzzle_clue": "Looking for a clue",
    "puzzle_answer": "Playing the answer",
    "keep_looking": "Waiting",
    "show_again": "Putting it on the board",
    "show_better": "Playing what was better",
    "read_ai_game": "Reading the AI game",
    "whats_next": "Looking at your path",
}
SEARCH_SECONDS = 30.0  # for one position, as deep as that goes: the answer says how deep it was
JOB_WAIT_SECONDS = 45  # under a minute, which is as long as some clients wait for one tool
# A player who asked about their last ten games once looked at an empty answer for five minutes.
NOT_WAITED_FOR = (
    "This takes some minutes, so do not wait for it and do not call job_status again in this answer. Answer now from "
    "the games that are analysed, say in one short sentence that the newest ones are being looked at and that they "
    "can ask again in a few minutes."
)
# The fields of a tool's result that the app shows. Each becomes an event of the chat stream (`sse.py`).
SHOWN = {
    **dict.fromkeys(("show_position", "show_line", "set_find_move", "explain_move", "find_thrown_games"), ("board",)),
    "find_surprises": ("board",),
    **dict.fromkeys(("create_puzzle_set", "build_training_set", "open_puzzle_set"), ("set",)),
    **dict.fromkeys(("opening_puzzles", "mistake_puzzles", "theme_puzzles", "more_like_it"), ("set",)),
    **dict.fromkeys(("teach", "lesson_step"), ("board", "choices")),
    **dict.fromkeys(("create_opening_lesson", "opening_lines"), ("lesson",)),
    **dict.fromkeys(("write_pgn", "training_plan"), ("under",)),
    "start_practice_game": ("play",),
    "offer_choices": ("choices",),
    "watch_solving": ("watch",),
    "set_level": ("level",),
    **dict.fromkeys(("puzzle_answer", "show_again", "show_better"), ("board",)),
    "whats_next": ("board", "choices", "set", "play"),
}


class ToolError(Exception):
    """A problem the coach should read and can fix (bad arguments, unknown ids)."""


# ---------- implementations ----------


def get_profile() -> dict:
    profile = queries.profile()
    # Without their numbers: what goes wrong is counted in one way only, the one of the page of progress.
    clusters = [{k: c[k] for k in ("id", "title", "summary", "advice", "puzzle_count")} for c in profile["clusters"]]
    return {
        "player": profile["player"],
        "kpis": queries.kpi_summary(),
        "costs_most": get_mistakes({}).get("answer"),
        "by_time_spent": queries.by_time_spent(),
        "clusters": clusters,
        "most_played_openings": queries.top_openings(5),
        "by_first_moves": queries.by_first_moves(),
        "summary": "Read your profile",
    }


def _on_their_clock(at: datetime | str) -> datetime:
    """A time from the tables, or one as the API writes it, in the player's time zone: a day is the day it was there."""
    return (datetime.fromisoformat(at) if isinstance(at, str) else at).astimezone(config.time_zone())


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
        "points_lost": p["played"]["loss"] if p["played"] else None,
        "played_on": f"{_on_their_clock(p['game']['ended_at']):%Y-%m-%d}" if p["game"] else None,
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
        pattern=args.get("pattern") or None,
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
    last = f"{_on_their_clock(record['last_played']):%Y-%m-%d}"
    return {k: record[k] for k in ("games", "wins", "draws", "losses")} | {"last_played": last}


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
        found, exact = openings.fetched_book().search(query, after, limit=max(1, min(int(args.get("limit", 8)), 20)))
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


def look_at_opponent(args: dict) -> dict:
    after = _san_moves(args.get("after") or [])
    try:
        found = opponent.look_at(args["site"], args["username"], args["they_have"], after)
    except (accounts.AccountError, endpoints.SiteError, openings.BookMissingError) as err:
        raise ToolError(str(err)) from err
    return found | {"summary": f"Looked at {found['games_as_that_side']} games of {found['opponent']}"}


def _line_text(line: dict, voice: facts.Voice, before: list[dict]) -> dict:
    """The moves of a line from where it leaves the lines `before` it: where each is from and what it does, who has
    more when that changes, and who is better when that changes much and at the end."""
    same, other = max(((lessons.shared(line, one), one["id"]) for one in before), default=(0, ""), key=lambda s: s[0])
    moves: list[str] = []
    pos, lead, told = chess.Board(), facts.lead(chess.Board(), voice), 50.0
    for i, (m, (after, win)) in enumerate(zip(line["moves"], lessons.positions(line), strict=True)):
        seen = f"{round(m['popularity'] * m['games'])} of {m['games']} of your games" if m["games"] else "no games"
        about = f"{m['by']}, {m['source']}, {seen}, you have {whole(win)}%"
        said = f"ply {i + 1}: {openings.move_number(i, m['san'])} ({about})"
        if does := commentary.what_it_does(pos, chess.Move.from_uci(m["uci"])):
            said += f" {does}"
        if (now := facts.lead(after, voice)) != lead:
            said, lead = f"{said}; {now}", now
        if abs(win - told) >= lessons.HIS_MAX_LOSS or i == len(line["moves"]) - 1:
            said, told = f"{said}; {facts.standing(win, voice, voice.player)}", win
        moves.append(said)
        pos = after
    starts = {"starts": f"as {other} to ply {same}"} if same else {}
    return {"id": line["id"], "name": line["name"], **starts, "moves": moves[same:]}


def _choice_text(choice: dict, voice: facts.Voice) -> dict:
    """The first place where the player has more than one good move, with the chance after each."""
    tries = []
    for uci, cp in choice["tries"].items():
        stands = facts.standing(win_pct(cp if voice.player == chess.WHITE else -cp), voice, voice.player)
        tries.append(f"{numbered(choice['fen'], [uci])}: {facts.with_number(facts.number(cp, voice), stands)}")
    return {"fen": choice["fen"], "after": numbered(chess.STARTING_FEN, choice["moves"]), "tries": tries}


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
    record, voice = found["your_record"], lessons.voice_for(side)
    choice = {"choice": _choice_text(found["choice"], voice)} if found["choice"] else {}
    return {
        "draft_id": draft_id,
        "opening": found["opening"],
        "side": side,
        **choice,
        "lines": [_line_text(line, voice, found["lines"][:i]) for i, line in enumerate(found["lines"])],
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
    choice = {}
    if found["choice"]:
        shown = _choice_text(found["choice"], lessons.voice_for(found["side"]))
        choice = {"choice": shown, "say": "Name this place, then each of its moves with its chance and what it is for. "
                                          "Say which one you would look at first and why."}  # fmt: skip
    return {
        "lesson": summary,
        **choice,
        "summary": f'Created "{summary["title"]}" with {summary["line_count"]} lines and {puzzles} puzzles',
    }


def correct_opening_lesson(args: dict) -> dict:
    try:
        title = lessons.correct(str(args.get("lesson_id") or ""), args.get("title"), args.get("intro"),
                                args.get("notes") or [])  # fmt: skip
    except lessons.LessonError as err:
        raise ToolError(str(err)) from err
    return {"corrected": title, "summary": f'Corrected "{title}"'}


def get_training_history(args: dict) -> dict:
    return queries.training_history(days=int(args.get("days", 30)))


def analyse_position(args: dict, session_id: str | None = None) -> dict:
    try:
        pos = chess.Board(args.get("fen") or chess.STARTING_FEN)
    except ValueError as err:
        raise ToolError(f"Not a valid FEN: {err}. {board.FROM_THE_START}") from err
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
    voice, strong = facts.Voice(None, by_number=level.reads_numbers()), level.is_strong()
    depth = max(10, min(int(args.get("depth") or explain.deep_enough(pos)), 26))
    if strong:  # they check what they are told, and play the lines on their own board
        depth = max(depth, 22)
    infos = engine.analyse(pos, chess.engine.Limit(depth=depth, time=SEARCH_SECONDS), multipv=lines)
    scores = [info["score"].white().score(mate_score=MATE_CP) for info in infos]
    whole = [info.get("pv", [])[: 8 if info["score"].is_mate() else 6] for info in infos]
    out = []
    for cp, pv in zip(scores, explain.that_hold(pos, list(zip(scores, whole, strict=True))), strict=True):
        # Positions along Stockfish's lines may go on the board later in this conversation.
        line_board = pos.copy(stack=False)
        for move in pv:
            line_board.push(move)
            seen.append(line_board.copy(stack=False))
        out.append(
            {
                "line": pos.variation_san(pv),
                "eval": f"{board.chance_text(cp)}: {facts.standing(win_pct(cp), voice, chess.WHITE)}",
            }
        )
    board.remember(session_id, seen)
    return {
        "fen": pos.fen(),
        "side_to_move": "white" if pos.turn else "black",
        "depth": infos[0].get("depth", depth),
        "lines": out,
        **(
            {
                "next": f"Say once that this is Stockfish at depth {infos[0].get('depth', depth)}. For what comes "
                "after the last move of a line, and for a move that is not here, call this again with `moves`."
            }
            if strong
            else {}
        ),
        "summary": f"Stockfish prefers {pos.san(infos[0]['pv'][0])}" if infos[0].get("pv") else "Stockfish has no line",
    }


def query_data(args: dict) -> dict:
    sql = (args.get("sql") or "").strip()
    if not sql:  # the tables come with it, as this job's notes
        return {"summary": "Looked up what is recorded"}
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


# ---------- games, mistakes and jobs ----------

SYMBOLS = {"Inaccuracy": "?!", "Mistake": "?", "Blunder": "??"}


def list_games(args: dict) -> dict:
    found, total = review.list_games(
        limit=args.get("limit", 10), time_class=args.get("time_class"), analysed=args.get("analysed"),
        outcome=args.get("outcome"),
    )  # fmt: skip
    keep = ("id", "ended_at", "time_class", "color", "outcome", "how", "opponent", "opponent_rating", "opening",
            "analysed", "verdict", "accuracy")  # fmt: skip
    return {"games": [{k: g[k] for k in keep} for g in found], "matches": total, "freshness": review.freshness(),
            "summary": f"Looked at {len(found)} of your games"}  # fmt: skip


def _numbered(m: dict) -> tuple[str, bool]:
    """The number of a review's move, "12." or "12...", and whether it is White's."""
    at = chess.Board(m["fen_before"])
    return f"{at.fullmove_number}{'.' if at.turn else '...'}", at.turn


def _game_text(moves: list[dict]) -> str:
    """The whole game on one line with ?!, ? and ?? where Chess.com would put them."""
    out = []
    for m in moves:
        number, whites = _numbered(m)
        # Black's moves have a number only when the game begins with one.
        out.append(f"{number if whites or not out else ''}{m['san']}{SYMBOLS.get(m['label'], '')}")
    return " ".join(out)


def _clock_text(seconds: float) -> str:
    return f"{int(seconds) // 60}:{int(seconds) % 60:02d}"


def _side(m: dict) -> str:
    return "White" if chess.Board(m["fen"]).turn else "Black"


def _course(moves: list[dict]) -> dict:
    """How the game ran: win chance and clock every ten moves, the longest thinks, and what stood at the end."""
    if not moves:
        return {}
    mine = [m for m in moves if m["by"] == "you"]
    marks = [m for m in mine if chess.Board(m["fen_before"]).fullmove_number % 10 == 0]
    if mine and mine[-1] not in marks:
        marks.append(mine[-1])
    slow = sorted((m for m in mine if m["spent_s"] is not None), key=lambda m: -m["spent_s"])[:3]
    last = chess.Board(moves[-1]["fen_before"])
    last.push_uci(moves[-1]["uci"])

    def name(m: dict) -> str:
        return f"{_numbered(m)[0]}{m['san']}"

    return {
        "after_your_move": [
            {"move": name(m), "your_win_chance": whole(m["win"]),
             "clock": _clock_text(m["clock_s"]) if m["clock_s"] is not None else None} for m in marks
        ],
        "your_longest_thinks": [f"{name(m)}: {round(m['spent_s'])} s, {m['label']}" for m in slow],
        "at_the_end": {"your_win_chance": whole(moves[-1]["win"]), "material": exchange.material(last)},
    }  # fmt: skip


def _compact_review(found: dict) -> dict:
    if found.get("players"):  # a first look can be without
        return _others_review(found)
    kept = {k: v for k, v in found.items() if k != "moves"}
    return kept | {"course": _course(found["moves"]), "game": _game_text(found["moves"])}


def _others_review(found: dict) -> dict:
    """A game that the player had no part in, told of White and Black. The stored review is from one side."""
    white, moves = found["color"] == "white", found["moves"]
    won = {"won": white, "lost": not white}.get(found["outcome"])
    ours, theirs = found["accuracy"], found["opponent_accuracy"]
    curve = [m for m in moves if m["ply"] % 20 == 0]
    if moves and moves[-1] not in curve:
        curve.append(moves[-1])
    last = chess.Board(moves[-1]["fen_before"]) if moves else None
    if last:
        last.push_uci(moves[-1]["uci"])
    return {
        "whose_game": f"A game of others, {found['players']}. The player is in neither seat: say White and Black or "
                      "the names, never you or your opponent.",
        "players": found["players"], "id": found["id"], "url": found["url"], "ended_at": found["ended_at"],
        "result": "a draw" if won is None else f"{'White' if won else 'Black'} won", "how": found["how"],
        "opening": found["opening"], "analysed": found["analysed"], "verdict": found["verdict"],
        "accuracy": {"white": ours if white else theirs, "black": theirs if white else ours},
        "moments": [
            {k: v for k, v in m.items() if k not in ("pattern", "contexts")} | {"by": _side(m)}
            for m in found["moments"]
        ],
        "white_win_chance_after": [
            f"{_numbered(m)[0]}{m['san']}: {whole(m['win'] if white else 100 - m['win'])}%" for m in curve
        ],
        "at_the_end": {"material": exchange.material(last)} if last else None,
        "depth": found["depth"], "game": _game_text(moves),
    }  # fmt: skip


def _so_bad(args: dict, session_id: str | None, opening: str, *, show: bool = False) -> tuple[dict, dict | None]:
    """The move that cost a game, explained with it: `opening`, why it was bad and what was better, and the board."""
    why = explain.explain_move(args, session_id, show=show)
    told = {k: v for k, v in why.items() if k not in ("answer", "board", "summary")}
    said = re.sub(rf"^{re.escape(told['move'])} ", "It ", told["in_short"])
    better = told["better"]["in_short"] if isinstance(told.get("better"), dict) else ""
    text = " ".join(x for x in (opening, said, told.get("what_it_gave_up"), better) if x)
    return {"answer": text, "why_it_was_so_bad": told}, why.get("board")


def _what_turned_it(found: dict, session_id: str | None) -> dict:
    """Why the player's own move that turned the game was bad. Without it the model makes the reason up."""
    ply = (found["report"] or {}).get("turning_ply")
    turn = next((m for m in found["moments"] if m["ply"] == ply), None)
    if not found["yours"] or turn is None or turn["by"] != "you" or turn["label"] not in commentary.BAD:
        return {}
    args = {"game_id": found["id"], "ply": ply, "move": turn["move"].rpartition(".")[2]}
    return _so_bad(args, session_id, found["verdict"])[0]


def review_game(args: dict, session_id: str | None = None) -> dict:
    others: list[str] = []
    try:
        if args.get("game"):
            try:
                game_id = review.game_id_from(args["game"])
            except review.UnknownGameError as err:
                against = review.games_against(args["game"])
                if not against:
                    raise ToolError(
                        f"The player has no game against {args['game']}, and no game has it as its address."
                    ) from (err)
                game_id, *others = against
        else:
            newest, _ = review.list_games(limit=1, time_class=args.get("time_class"))
            if not newest:
                raise ToolError("There are no games yet. Start refresh_games.")
            game_id = newest[0]["id"]
        found = review.review(game_id)
    except review.UnknownGameError as err:
        raise ToolError(str(err)) from err
    if not found["analysed"]:
        return {
            "analysed": False, "game_id": game_id, "ended_at": found["ended_at"],
            **({"players": found["players"]} if found["players"] else {"opponent": found["opponent"]}),
            "next": "Call analyse_game with this game_id. A first look is ready in about a minute.",
            "summary": "That game is not analysed yet",
        }  # fmt: skip
    more = {"older_games_against_them": others[:5]} if others else {}
    return (
        _what_turned_it(found, session_id)
        | _compact_review(found)
        | more
        | {
            "freshness": review.freshness(),
            "summary": f"Reviewed {found['players'] or 'your game against ' + found['opponent']}",
        }
    )


def find_thrown_games(args: dict, session_id: str | None, *, show: bool = False) -> dict:
    """The games that got away, and the worst of them explained on the board, because that is what comes next."""
    found = review.thrown_away(args.get("limit", 3), args.get("time_class"))
    if not found:
        return {"games": [], "summary": "No game was lost from a winning position"}

    def said(r: dict) -> dict:
        spent = f"{r['spent_s']:.0f} seconds" if r["spent_s"] is not None else "an unknown time"
        left = f" with {_clock_text(r['clock_s'])} left" if r["clock_s"] is not None else ""
        return {
            "game_id": r["game_id"], "ply": r["ply"], "against": r["opp_username"],
            "date": f"{_on_their_clock(r['end_time']):%d %B %Y}",
            "result": {"L": "you lost", "D": "you drew"}.get(r["outcome"], r["outcome"]),
            "the_move": f"{openings.move_number(r['ply'] - 1, r['san'])}: your win chance went from "
                        f"{whole(r['mover_win_before'])}% to {whole(r['mover_win_after'])}%, after {spent} of thought"
                        f"{left}",
        }  # fmt: skip

    worst = found[0]
    args = {"game_id": worst["game_id"], "ply": worst["ply"], "move": worst["san"]}
    at = said(worst)
    out, board = _so_bad(args, session_id, f"Against {at['against']} on {at['date']}, {at['the_move']}.", show=show)
    out |= {
        "worst": at, "others": [said(r) for r in found[1:]],
        "summary": f"Found your costliest slip, against {worst['opp_username']}",
    }  # fmt: skip
    return out | ({"board": board} if show else {})


def _pattern_text(p: dict, analysed: int) -> dict:
    """One kind of mistake in a sentence with its numbers in it, so that none of them is mixed up on the way."""
    # "Mostly" is said of more than half, and not of what the title says already.
    often = [
        f"{c['context'].replace('_', ' ')} ({c['count']} of {p['count']})" for c in p["often"]
        if 2 * c["count"] > p["count"] and c["context"] not in p["title"].lower()
    ][:2]  # fmt: skip
    return {
        "pattern": p["pattern"], "title": p["title"], "meaning": p["meaning"], "habit": classify.HABITS[p["pattern"]],
        "in_numbers": f"{p['count']} times, in {p['games']} of your {analysed} analysed games; "
                      f"{100 * p['share_of_loss']:.0f}% of what all your mistakes cost you",
        "mostly_when": often, "examples": p["examples"], "train_themes": p["train_themes"],
    }  # fmt: skip


def _seen_by_looking(patterns: list[dict]) -> dict | None:
    """What the mistakes with a check, a capture or a tactic in them cost together, or None when there is one kind or
    none. One habit stops them all, but each on its own can look smaller than the quiet moves."""
    loud = [p for p in patterns if p["pattern"] not in classify.QUIET]
    if len(loud) < 2:
        return None
    share = sum(p["share_of_loss"] for p in loud)
    return {
        "kinds": [p["title"] for p in loud], "costs_most": share > patterns[0]["share_of_loss"],
        "in_numbers": f"{sum(p['count'] for p in loud)} mistakes; "
                      f"{100 * share:.0f}% of what all your mistakes cost you",
        "habit": "Before you move, look at every check and every capture, yours and theirs.",
    }  # fmt: skip


def _how_often(p: dict, analysed: int, last: bool = False) -> str:
    """The first sentence about a kind of mistake, with the games it was in, as the page of progress counts it."""
    times = {1: "once", 2: "twice"}.get(p["count"], f"{p['count']} times")
    return (f"You {p['title'][0].lower()}{p['title'][1:]} in {p['games']} of your {'last ' if last else ''}{analysed} "
            f"analysed games, {times} in all. That is {100 * p['share_of_loss']:.0f}% of what all your mistakes "
            f"{'in them ' if last else ''}cost you.")  # fmt: skip


def get_mistakes(args: dict) -> dict:
    """The kind of mistake that costs the most goes first, the same one as on the page of progress."""
    last = args.get("last_games")
    found = review.mistakes(args.get("days"), args.get("time_class"), last)
    if args.get("days") and not found["analysed_games"]:
        found = review.mistakes(None, args.get("time_class"), last)
        if found["patterns"]:
            about = f"the last {last} games" if last else "all"
            found["caution"] = f"No game of the last {args['days']} days is analysed. This is about {about}: say so."
    if found["patterns"]:
        together = _seen_by_looking(found["patterns"])
        first, shown = found["patterns"][0], found["patterns"][: args.get("limit", 5)]
        found["patterns"] = [_pattern_text(p, found["analysed_games"]) for p in shown]
        worst = found["patterns"][0]
        often = f" Mostly {worst['mostly_when'][0]}." if worst["mostly_when"] else ""
        few = "" if found["enough_games"] else f" That is from only {found['analysed_games']} games, so a first hint."
        how_often = _how_often(first, found["analysed_games"], last=found["analysed_games"] == last)
        said = f"{how_often}{often}{few} {worst['habit']}"
        if together and together["costs_most"] and worst["title"] not in together["kinds"]:
            said += f" Pieces, mates and tactics given away or missed cost more together: {together['in_numbers']}."
        found = {"answer": said, "work_on": worst["pattern"]} | (
            {"checks_and_captures": together} if together else {}) | found  # fmt: skip
        summary = f"Checked {found['mistakes']} mistakes in {found['analysed_games']} games"
    else:
        summary = "No mistakes on record yet"
    if checks := state.list_memory("check", limit=3):
        found["open_checks"] = [_memory_text(m) for m in checks]
    return found | {"summary": summary}


def _job_text(job: dict) -> dict:
    out = {k: job[k] for k in ("id", "kind", "status", "step", "error")}
    if job["total"]:
        out["progress"] = f"{job['done']} of {job['total']}"
    result = dict(job["result"] or {})
    quick, settled = result.pop("quick_review", None), result.pop("settled", None)
    result.pop("rows", None)
    if quick and settled is not None:  # only the first moves so far
        quick = None
    if quick:
        result["first_look"] = _compact_review(quick) | {
            "caution": "From a fast scan with depth 18 only at the critical moves. The full analysis replaces it."
        }
    if result:
        out["result"] = result
    if job["status"] in ("queued", "running") and result.get("game_id") and result.get("ready"):
        out["next"] = "The full analysis is there: call review_game. Only its puzzles are still being checked."
    elif job["status"] in ("queued", "running") and quick:
        out["next"] = (
            "Answer the player now, from the first look, and say it is one. Do not wait for the full analysis: "
            "`review_game` has it in a few minutes, for when they ask more."
        )
    elif job["status"] in ("queued", "running") and job["kind"] != "game":
        out["next"] = NOT_WAITED_FOR
    elif job["status"] in ("queued", "running"):
        out["next"] = (
            "Still running. If the player is waiting for this, call job_status again with its job_id and wait true. "
            "Otherwise carry on, and check when they ask."
        )
    return out


def refresh_games(args: dict) -> dict:
    try:
        job = jobs.start("refresh", {"days": args.get("days", 7), "time_class": args.get("time_class")})
    except jobs.JobError as err:
        raise ToolError(str(err)) from err
    return {"job": _job_text(job), "summary": "Started fetching your new games"}


def analyse_game(args: dict) -> dict:
    try:
        game_id = review.game_id_from(args["game"])
        with contextlib.suppress(review.UnknownGameError, db.DatabaseMissingError):
            if review.review(game_id)["analysed"]:
                return {"analysed": True, "game_id": game_id, "next": "Call review_game.",
                        "summary": "That game is already analysed"}  # fmt: skip
        job = jobs.start("game", {"game_id": game_id})
    except (review.UnknownGameError, jobs.JobError) as err:
        raise ToolError(str(err)) from err
    return {"job": _job_text(job), "summary": "Started analysing the game"}


def _wait_for_news(job_id: str) -> None:
    """Hold the call until the job ends or its first look arrives, or until the wait is up."""

    def looked(job: dict) -> bool:
        found = job["result"] or {}
        return "ready" in found or ("quick_review" in found and "settled" not in found)

    job = jobs.get(job_id)
    before = looked(job)
    end = time.monotonic() + JOB_WAIT_SECONDS
    while job["status"] in ("queued", "running") and looked(job) == before and time.monotonic() < end:
        time.sleep(1)
        job = jobs.get(job_id)


def job_status(args: dict) -> dict:
    try:
        running = [args["job_id"]] if args.get("job_id") else [j["id"] for j in jobs.active()][:1]
        if args.get("wait") and running and jobs.get(running[0])["kind"] == "game":
            _wait_for_news(running[0])
        found = [jobs.get(args["job_id"])] if args.get("job_id") else jobs.latest(3)
    except jobs.JobError as err:
        raise ToolError(str(err)) from err
    return {"jobs": [_job_text(j) for j in found], "summary": found[0]["step"] if found else "Nothing is running"}


def build_training_set(args: dict, session_id: str | None) -> dict:
    made = training.build(
        count=args.get("count", 10), pattern=args.get("pattern"), themes=args.get("themes"),
        opening=args.get("opening"), source=args.get("source", "mix"), harder=args.get("harder", 0),
        level=args.get("level"), brilliant=args.get("brilliant"), again=args.get("again", False),
        title=args.get("title"), session_id=session_id, go_on=args.get("go_on", False), mixed=args.get("mixed", False),
    )  # fmt: skip
    asked = made.pop("asked_for")
    out = {
        "from_your_games": made.pop("from_your_games"),
        "set": made,
        "summary": f'Built "{made["title"]}" with {made["count"]} puzzles',
    }
    if made["count"] < asked:
        out["caution"] = f"Only {made['count']} puzzles match, not {asked}. Tell the player."
    return out


def _no_harder(args: dict, session_id: str | None) -> dict:
    """For the coach, `level` only makes a set easier. Asked for easy puzzles by somebody new to chess it once chose
    "beginner", which is a step above them. Harder ones are `harder`."""
    steps, wanted = list(level.STEPS), args.get("level")
    above = wanted and steps.index(wanted) >= steps.index(config.level().name)
    return build_training_set(args | {"level": None if above else wanted}, session_id)


def _near_the_player(args: dict) -> dict:
    """A search by hand that names no rating is for the player, and not for anybody at all."""
    named = args.get("rating_min") is not None or args.get("rating_max") is not None
    low, high = training.rating_band()
    return search_library_puzzles(args if named else args | {"rating_min": low, "rating_max": high}) | (
        {} if named else {"ratings": f"{low} to {high}, which suits the player"}
    )


def find_brilliant_moves(args: dict) -> dict:
    played = args.get("which", "played") == "played"
    found, count = brilliant_games.newest(played, args.get("limit", 5)), brilliant_games.count(played)

    def said(m: dict) -> dict:
        gives = f", which gives up the {m['brilliant']['gives']}" if m["brilliant"]["gives"] else ""
        return {
            "game_id": m["game"]["id"], "ply": m["ply"], "fen": m["fen"], "puzzle_id": m["puzzle_id"],
            "in_the_game": f"against {m['game']['opponent']} on {_on_their_clock(m['game']['ended_at']):%Y-%m-%d}",
            "move": f"{numbered(m['fen'], [m['uci']])}{gives}", "kind": m["brilliant"]["title"],
            "your_win_chance": f"{whole(m['win_after'])}% with it, {whole(m['win_otherwise'])}% with the next best",
        } | ({} if played else {"played_instead": m["played"]["san"]})  # fmt: skip

    said_count = "1 brilliant move" if count == 1 else f"{count} brilliant moves"
    out = {
        "moves": [said(m) for m in found], "count": count,
        "summary": f"Found {said_count} that you {'played' if played else 'missed'}",
    }  # fmt: skip
    if not found:
        out["next"] = "They are rare. build_training_set with brilliant `any` has puzzles for finding them."
    elif not played:
        out["next"] = "Let the player look for the move in the position before you name it."
    return out


def explain_brilliant_move(args: dict, session_id: str | None) -> dict:
    """The rule on one move, and what comes of taking what it gives up and of leaving it."""
    start, _, puzzle = board._source({k: args[k] for k in POSITION_NAMES if args.get(k)}, session_id)
    lead_in = before = None  # the last move decides whether this one only takes back
    if start.move_stack:
        earlier = start.copy()
        lead_in, before = earlier.pop().uci(), earlier.fen()
    elif puzzle and puzzle["lead_in"]:
        lead_in, before = puzzle["lead_in"]["uci"], puzzle["fen_before_lead_in"]
    elif args.get("game_id") and (last := board.played_move(args["game_id"], args["ply"] - 1)):
        before, lead_in = last[0], chess.Board(last[0]).parse_san(last[1]).uci()
    try:
        found = brilliant_why.why(start.fen(), str(args["move"]), lead_in, before)
    except brilliant_why.WhyError as err:
        raise ToolError(str(err)) from err

    def said(answer: dict) -> dict:
        return {"comment": answer["comment"], "line": numbered(found["fen"], [m["uci"] for m in answer["line"]])}

    replies = [*found["if_taken"], *filter(None, [found["if_refused"]])]
    return {
        "answer": " ".join([found["comment"], *(r["comment"] for r in replies)]),
        "brilliant": found["brilliant"] is not None,
        "why_it_is_hard_to_see": found["brilliant"]["reasons"] if found["brilliant"] else [],
        "if_taken": [said(r) for r in found["if_taken"]],
        "if_refused": said(found["if_refused"]) if found["if_refused"] else None,
        "summary": f"Checked whether {found['san']} is brilliant",
    }


# ---------- knowledge and memory ----------


def _note_text(note: knowledge.Note, session_id: str | None) -> dict:
    """A note as the coach reads it. Its boards may then go on the player's board."""
    board.remember(session_id, [b for shown in note.boards for b in shown.positions])
    out = {
        "id": note.id, "title": note.title, "for": note.level, "text": note.text,
        "asked": [{"question": q, "answer": a} for q, a in note.asked],
        "practise": note.practise, "game": note.game, "opening": note.opening,
        "boards": [
            {"fen": b.start, "line": numbered(b.start, [m["uci"] for m in b.line]) or None,
             "best_move": b.answer["san"] if b.answer else None, "shows": b.verdict, "text": b.text}
            for b in note.boards
        ],
        "related": [{"id": i, "title": knowledge.notes()[i].title} for i in note.related],
        "train_themes": list(note.themes),
    }  # fmt: skip
    return {k: v for k, v in out.items() if v}


def search_knowledge(args: dict, session_id: str | None) -> dict:
    query, only = args.get("query", ""), (args.get("topic"), args.get("pattern"), args.get("level"))
    if query.strip():
        looking = streams.gather(streams.Asked(query), fits=notesearch.fitting(*only))
        if chosen := asyncio.run(looking):
            chosen.given()
            return chosen.result()
    found = notesearch.search(query, *only[:2], args.get("limit", 5), only[2])
    out = {"notes": [{"id": n.id, "title": n.title, "about": n.about, "for": n.level} for n in found]}
    if found and query.strip():
        out["best"] = _note_text(found[0], session_id)
    if not found:
        out["topics"] = {t: title for t, (title, _) in knowledge.TOPICS.items()}
    return out | {"summary": f"Found {len(found)} notes" if found else "No note on that"}


def read_knowledge(args: dict, session_id: str | None) -> dict:
    note = knowledge.notes().get(args["id"])
    if note is None:
        raise ToolError(f"There is no note {args['id']}. Use an id from search_knowledge.")
    out = _note_text(note, session_id)
    # An opening's own record comes with `find_openings`.
    names_mistakes = bool(note.themes or note.patterns) and note.topic != "openings"
    # One move, and not how many: a count of moves that touch on a note was told as "this cost you 18 games".
    if names_mistakes and (seen := review.examples(note.themes, note.patterns, limit=1)["costliest"]):
        out["in_your_games"] = seen[0] | {"shows": "one move where this mattered, and no habit"}
    return out | {"summary": f"Read the note on {note.title}"}


def _memory_text(m: dict) -> dict:
    return {k: m[k] for k in ("id", "kind", "text", "evidence", "status", "outcome", "created_at") if m[k] is not None}


def get_memory(args: dict) -> dict:
    found = state.list_memory(args.get("kind"), args.get("include_closed", False), args.get("limit", 20))
    return {"memory": [_memory_text(m) for m in found], "summary": f"{len(found)} notes from earlier sessions"}


_ABOUT = re.compile(r"\b(he|she|him|his|her|hers|the player)\b", re.IGNORECASE)


def _to_the_player(text: str | None) -> None:
    """The app shows notes to the player, so they speak to them and not about them."""
    if not text:
        return
    names = {n for n in (config.username(), config.player_name()) if n and n.lower() != "you"}
    found = _ABOUT.search(text) or next(
        (m for n in names if (m := re.search(rf"\b{re.escape(n)}\b", text, re.I))), None
    )
    if found:
        raise ToolError(f'The player reads this note. Write it to them as "you", without "{found[0]}".')


def remember(args: dict) -> dict:
    _to_the_player(args["text"])
    made = state.add_memory(args["kind"], " ".join(args["text"].split()), args.get("evidence"))
    return {"memory": _memory_text(made), "summary": "Noted"}


def set_level(args: dict) -> dict:
    if not {"level", "rating"} & set(args):
        raise ToolError("Give a rating or a level.")
    return doing.set_level(args)


def update_memory(args: dict) -> dict:
    _to_the_player(args.get("text"))
    changed = state.update_memory(args["id"], args.get("text"), args.get("status"), args.get("outcome"))
    if changed is None:
        raise ToolError(f"There is no note {args['id']}.")
    return {"memory": _memory_text(changed), "summary": "Updated the note"}


def the_plan(args: dict) -> dict:
    """The plan for the coming days: kept, told or dropped."""
    if days := args.get("days"):
        _to_the_player(" ".join([args.get("title") or "", *days]))
        kept = training_plan.keep(
            args.get("title") or "Your plan", days, args.get("starts") or "today", args.get("repeats", False)
        )
        return {
            "plan": kept, "summary": "Kept your plan",
            "app": {"under": {"text": training_plan.whole(kept)},
                    "next": "The plan stands under your answer by itself, with the date of every day, and it is kept "
                            "for later. Do not write it out. Say in one or two sentences how it is built."},
            "chat": {"next": "It is kept for later. Write it out with these dates."},
        }  # fmt: skip
    found = training_plan.current()
    if found is None:
        return {"plan": None, "summary": "There is no plan yet"}
    if args.get("drop"):
        state.delete_plan(found["id"])
        return {"says": f'I dropped the plan "{found["title"]}".', "summary": "Dropped the plan"}
    tell = args.get("tell")
    says = training_plan.whole(found) if tell == "all" else training_plan.says(found, 1 if tell == "tomorrow" else 0)
    return {"plan": found, "says": says, "summary": "Looked at your plan"}


# ---------- practice games ----------


def _practice(found: dict) -> dict:
    keep = ("id", "color", "level", "fen", "line", "your_turn", "stockfish_played", "result")
    out = {k: found[k] for k in keep} | {"board_text": training.text_board(found["fen"], found["color"])}
    if found["result"]:
        out["comparison"] = play.compare(found["id"])
    return out


def start_practice_game(args: dict) -> dict:
    """In the app the game is played on the board. In a text chat the coach passes the moves on."""
    found = doing.play_on(args)
    return found | {"chat": _practice(found.pop("game"))}


def play_practice_move(args: dict) -> dict:
    if args.get("take_back"):
        return _practice(play.take_back(args["id"])) | {"summary": "Took the move back"}
    if not args.get("move"):
        return _practice(play.get(args["id"])) | {"summary": "Looked at the practice game"}
    found = play.move(args["id"], args["move"])
    reply = found["stockfish_played"]
    return _practice(found) | {"summary": f"Stockfish played {reply}" if reply else "The practice game is over"}


# ---------- what to learn next ----------


def whats_next(args: dict, session_id: str | None) -> dict:
    """The player's path as the screen shows it, a step skipped or taken up again, or a step begun."""
    if args.get("start"):
        return _begin(args["start"], args.get("task"), session_id)
    for name, skipped in (("skip", True), ("take_up", False)):
        if args.get(name):
            path.skip(args[name], skipped)
    found = path.current()
    steps = [{k: s[k] for k in ("id", "title", "state", "skipped", "why", "progress")} for s in found["steps"]]
    out = {k: found[k] for k in ("level", "kind", "title")} | {"steps": steps, "summary": "Looked at your path"}
    now = next((s for s in found["steps"] if s["id"] == found["now"]), None)
    if now:
        title, learnt = now["title"].rstrip(".?"), now["can"][0].lower() + now["can"][1:]
        says = f"{found['says']} Next: {title}. What you learn: {learnt} {now['why']}"
        out |= {"now": now["id"], "opens": [t["label"] for t in now["do"]]}
        options = [_press("Start this step", start=now["id"]), _press("Skip this one", skip=now["id"])]
    elif found["kind"] == "desk":
        says, options = found["says"], [_press(s["title"], start=s["id"]) for s in found["steps"]]
    else:
        says, options = found["says"], []
    kept = None if args.get("path") else training_plan.current()
    if kept and (today := training_plan.on(kept)):  # what they agreed on goes before what the path would say
        out["plan_for_today"] = today
        says = f'From your plan "{kept["title"]}". {training_plan.says(kept)}'
        first = {"label": "Start today's part", "message": f"Start today's part of my plan: {today}", "do": None}
        options = [first, _press("Show me my path", path=True)]
    if not options:
        return out | {"says": says}
    return out | {"says": says, "app": {"choices": {"prompt": None, "options": options}}}


def _press(label: str, **args) -> dict:
    return {"label": label, "message": f"{label}.", "do": {"tool": "whats_next", "args": args}}


def _begin(step_id: str, task: int | None, session_id: str | None) -> dict:
    """What one press on the step does on the screen."""
    path.step(step_id)
    step = next((s for s in path.current()["steps"] if s["id"] == step_id), None)
    if step is None:
        raise ToolError("That step is not on their path now.")
    at = task if task is not None else step["next"] or 0
    if at >= len(step["do"]):
        raise ToolError(f"That step has {len(step['do'])} things to do, counted from 0.")
    chosen = step["do"][at]
    start = {k: v for k, v in chosen["start"].items() if v is not None}
    if chosen["kind"] == "walk":
        return doing.teach(start, session_id)
    if chosen["kind"] == "puzzles":
        themes = [start.pop("theme")] if "theme" in start else None
        made = build_training_set(start | {"themes": themes}, session_id)
        return made | {"says": f"Here are {made['set']['count']} puzzles for it."}
    if chosen["kind"] == "play":
        return start_practice_game(start)
    return {"says": "Give me the moves of your line.", "asked": start["message"], "summary": "Asked for the line"}


# ---------- games between AIs ----------


def read_ai_game(args: dict) -> dict:
    if not args.get("id"):
        games = [{k: v for k, v in aigame.told(g).items() if k not in ("line", "mistakes")} for g in aigame.every()]
        start = "The player starts a new one, with any two sides, on the page AI games: a button with `open` ai is it."
        return {"games": games[:20], "to_start_one": start, "summary": "Looked at the AI games"}
    game = aigame.find(args["id"])
    if game is None:
        raise ToolError(f"There is no AI game {args['id']}. Call this without an id for the list.")
    out = aigame.told(game, args.get("ply"))
    return out | {"summary": f"Read {out['white']} against {out['black']}"}


# ---------- the board in text ----------


def show_board(args: dict, session_id: str | None) -> dict:
    """What the app's board tools do, for a chat with no board: any position they accept, drawn in letters."""
    event = board.show_position(args | {"caption": args.get("caption") or "Position"}, session_id)
    shown, engine_view = event["board"], event["stockfish"]
    return {
        "board": training.text_board(shown["fen"], shown["orientation"]), "fen": shown["fen"],
        "view_from": shown["orientation"], "stockfish": engine_view,
        "link": "https://lichess.org/analysis/" + shown["fen"].replace(" ", "_"), "summary": "Drew the position",
    }  # fmt: skip


def open_puzzle_set(args: dict) -> dict:
    found = training.find_set(args.get("title"))
    if found is None:
        titles = [s["title"] for s in state.list_sets()[:10]]
        raise ToolError(f"There is no set like that. The player's sets: {'; '.join(titles)}." if titles
                        else "The player has no puzzle sets yet.")  # fmt: skip
    return {"set": found, "summary": f'Found "{found["title"]}"'}


def next_puzzle(args: dict) -> dict:
    found = training.next_puzzle(args["set_id"])
    if found["puzzle"] is None:
        return found | {"summary": f"Set finished: {found['solved_first_try']} of {found['count']} first try"}
    return found | {"summary": f"Puzzle {found['puzzle']['number']} of {found['puzzle']['of']}"}


def answer_puzzle(args: dict) -> dict:
    if args.get("give_up"):
        return training.give_up(args["set_id"], args["puzzle_id"]) | {"summary": "Showed the solution"}
    found = training.answer(args["set_id"], args["puzzle_id"], args.get("moves") or [])
    return found | {"summary": "Right" if found["correct"] else "Not that one"}


def start_session(args: dict) -> dict:
    from chess_coach.coach import prompts

    out: dict[str, Any] = {"how_to_coach": prompts.rules_for_text_chat()}
    memory = state.list_memory(limit=30)
    out["memory"] = {k: [_memory_text(m) for m in memory if m["kind"] == k][:5] for k in state.MEMORY_KINDS}
    try:
        out["player"] = queries.player()
        out["freshness"] = review.freshness()
        found = review.mistakes()
        out["mistakes"] = {k: found[k] for k in ("analysed_games", "enough_games", "note")} | {
            "top": [
                {k: r[k] for k in ("pattern", "title", "count", "games", "share_of_loss")}
                for r in found["patterns"][:3]
            ]
        }
        newest, _ = review.list_games(limit=1)
        if newest:
            out["last_game"] = {
                k: newest[0][k] for k in ("id", "ended_at", "opponent", "outcome", "analysed", "verdict")
            }
    except db.DatabaseMissingError:
        out["player"] = None
        out["next"] = "No games are analysed yet. Call refresh_games, then talk about goals while it runs."
    return out | {"summary": "Ready to coach"}


# What a tool may refuse with a message the model can act on.
REFUSALS = (ToolError, board.Refused, training.TrainingError, play.PlayError, stockfish.EngineFailedError,
            pgn.PgnError, surprise.SurpriseError, plan.PlanError, training_plan.PlanError, walks.WalkError,
            setups.SetupError, path.UnknownStepError, openings.BookMissingError, state.FullError)  # fmt: skip


# ---------- the registry ----------


@dataclass(frozen=True)
class Spec:
    """One tool: what a model reads about it, and the function behind it. The app's chat and the MCP server are both
    built from this list, so a tool is described and implemented once."""

    name: str
    description: str
    schema: dict
    annotations: dict  # MCP's ToolAnnotations, as keyword arguments
    run: Callable[[dict, str | None], dict]  # (arguments, session id)
    where: str = "both"  # both | app (needs the app's board) | mcp (stands in for the board in a text chat)


READ_ONLY = dict(readOnlyHint=True, destructiveHint=False, openWorldHint=False)
WRITES = dict(readOnlyHint=False, destructiveHint=False, openWorldHint=False)
FETCHES = dict(readOnlyHint=False, destructiveHint=False, openWorldHint=True)


def announced(spec: Spec) -> dict:
    """The annotations a tool has now. `search_knowledge` sends the question to a model outside this computer once the
    owner has turned Jev on (`jev.enabled`), and its world is then an open one."""
    asks_outside = spec.name == "search_knowledge" and jev.enabled()
    return spec.annotations | {"openWorldHint": True} if asks_outside else spec.annotations


_STR_LIST = {"type": "array", "items": {"type": "string"}}

POSITION_SOURCE = {
    "fen": {"type": "string", "description": "a FEN a tool gave you, or the one on the player's board"},
    "game_id": {"type": "string", "description": "one of the player's games; give ply with it"},
    "ply": {"type": "integer", "minimum": 1, "description": "as in the moves and events tables; the position "
            "is the one before that move (1 is White's first move)"},
    "puzzle_id": {"type": "string", "description": "a puzzle from the search tools or a set"},
    "moves": _STR_LIST | {"description": "moves (SAN or UCI) to play from that position first; with no position "
                          "named, from the start of a game"},
    "orientation": {"type": "string", "enum": ["white", "black"],
                    "description": "the side at the bottom; default the player's colour, or the side to move"},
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
_LESSON_NOTES = {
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
}
_PLACE = {
    "place": {
        "type": "string",
        "enum": ["here", "second"],
        "description": "here: on their own board, only when they asked you to set it up or play it there; second: on a "
        "second board beside it, when they ask for one. Leave it out to lay it over their board, which comes back.",
    }
}
_SIDE = {"type": "string", "enum": ["white", "black"]}

POSITION_NAMES = ("fen", "game_id", "ply", "puzzle_id", "moves")

EXPLAIN = (
    "Why a move is good or bad. Stockfish's verdict on one move the player asks about, played or only thought of: its "
    "label, their win chance before and after, the line that follows move by move with what each move takes, what "
    "each side has before and after it, how the line ends, and the better move with its line. Name the position in "
    "exactly one way: fen, game_id with ply, or puzzle_id, with `moves` for anything played after it."
)
_EXPLAIN_ARGS = {k: POSITION_SOURCE[k] for k in POSITION_NAMES} | {
    "move": {"type": "string", "description": "the move to explain, SAN or UCI, for the side to move there"},
    "ahead": {"type": "integer", "minimum": 1, "maximum": explain.MAX_AHEAD,
              "description": f"how many moves by each side to look ahead, default {explain.AHEAD}"},
}  # fmt: skip

SPECS: list[Spec] = [
    Spec(
        "get_profile",
        "The player's rating, KPI summary, coaching focus, analysed span, what costs them most, main openings, and how "
        "they score as White and as Black by the first moves.",
        {"type": "object", "properties": {}},
        annotations=READ_ONLY,
        run=lambda args, _: get_profile(),
    ),
    Spec(
        "search_my_puzzles",
        "Search verified puzzles from the player's own games. All filters are optional and combine with AND; "
        "themes must all be present.",
        {
            "type": "object",
            "properties": {
                "pattern": {"type": "string", "enum": list(classify.PATTERNS), "description": "from get_mistakes"},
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
        run=lambda args, _: search_my_puzzles(args),
    ),
    Spec(
        "search_library_puzzles",
        "Random Lichess library puzzles within the filters (a new random pick on every call). Themes must all be "
        "present. Without a rating they suit the player. Returns how many puzzles match in total.",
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
        run=lambda args, _: _near_the_player(args),
    ),
    Spec(
        "list_openings",
        "Find opening names in the player's games and in the library from a search string.",
        {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]},
        annotations=READ_ONLY,
        run=lambda args, _: list_openings(args),
    ),
    Spec(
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
        run=create_puzzle_set,
    ),
    Spec(
        "get_training_history",
        "The player's puzzle attempts and first-try success rate by theme, cluster and day. `good_move` counts those "
        "that ended with a good move which is not the answer: neither right nor wrong.",
        {"type": "object", "properties": {"days": {"type": "integer", "description": "default 30"}}},
        annotations=READ_ONLY,
        run=lambda args, _: get_training_history(args),
    ),
    Spec(
        "analyse_position",
        "Stockfish's best lines for a FEN, or for the position after some moves, each with White's chance to win. Read "
        "this instead of calculating.",
        {
            "type": "object",
            "properties": {
                "fen": {"type": "string"},
                "moves": _STR_LIST
                | {"description": "moves (SAN or UCI) to play first, from the FEN or else from the start of a game"},
                "lines": {"type": "integer", "minimum": 1, "maximum": 5, "description": "default 3"},
                "depth": {
                    "type": "integer",
                    "minimum": 10,
                    "maximum": 26,
                    "description": "leave it out: 18, and deeper in an ending and for a strong player",
                },
            },
        },
        annotations=READ_ONLY,
        run=analyse_position,
    ),
    Spec(
        "explain_move",
        EXPLAIN + " It also plays the line out on the Practice board.",
        {"type": "object", "properties": _EXPLAIN_ARGS, "required": ["move"]},
        annotations=WRITES,
        run=lambda args, session: explain.explain_move(args, session, show=True),
        where="app",
    ),
    Spec(
        "explain_move",
        EXPLAIN,
        {"type": "object", "properties": _EXPLAIN_ARGS, "required": ["move"]},
        annotations=READ_ONLY,
        run=lambda args, session: explain.explain_move(args, session),
        where="mcp",
    ),
    Spec(
        "find_surprises",
        "Three side lines to surprise somebody with in one game: sound by Stockfish, with little theory, each with "
        "White's chance and what the other side has to know. It shows the first one on the board.",
        {
            "type": "object",
            "properties": {
                "side": _SIDE | {"description": "who wants to surprise"},
                "after": _STR_LIST
                | {"maxItems": 12, "description": "the moves it is meant against: d4 for a surprise against 1.d4"},
            },
            "required": ["side"],
        },
        annotations=READ_ONLY,
        run=surprise.told,
    ),
    Spec(
        "write_pgn",
        "Write lines or a game as a PGN, with side lines and comments. Use it whenever they ask for a PGN: never write "
        "one by hand. The first line is the main line, unless a game is. Every line gets White's chance at its end, "
        "and `to_move` carries it on with Stockfish's best moves.",
        {
            "type": "object",
            "properties": {
                "game_id": {"type": "string", "description": "one of the player's games, as the main line"},
                "fen": {"type": "string", "description": "where the lines begin, when not at the start of a game"},
                "title": {"type": "string", "maxLength": 80},
                "to_move": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": pgn.LAST_MOVE,
                    "description": "12 for lines up to and with move 12",
                },
                "lines": {
                    "type": "array",
                    "maxItems": pgn.MOST_LINES,
                    "items": {
                        "type": "object",
                        "properties": {
                            "moves": _STR_LIST
                            | {
                                "minItems": 1,
                                "maxItems": pgn.MOST_MOVES,
                                "description": "the whole line, SAN or UCI, from where the lines begin or else from "
                                "`instead_of`. Only moves a tool returned, or theirs",
                            },
                            "instead_of": {
                                "type": "string",
                                "description": "the move of the main line in whose place this line stands, with its "
                                "number: 38.Rxa5 or 12...Nc6",
                            },
                            "comments": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "move": {"type": "string", "description": "with its number: 4.cxb5"},
                                        "text": {"type": "string", "maxLength": 300},
                                    },
                                    "required": ["move", "text"],
                                },
                            },
                        },
                        "required": ["moves"],
                        "additionalProperties": False,
                    },
                },
            },
        },
        annotations=READ_ONLY,
        run=lambda args, _: pgn.told(args),
    ),
    Spec(
        "query_data",
        "Count or look up anything about the player's games, moves, mistakes, puzzles and training with one read-only "
        "SQL SELECT (DuckDB). Call it without sql first: it returns the tables and their columns. Row limit 200, "
        "timeout 10 seconds.",
        {
            "type": "object",
            "properties": {"sql": {"type": "string"}, "max_rows": {"type": "integer", "minimum": 1, "maximum": 200}},
        },
        annotations=READ_ONLY,
        run=lambda args, _: query_data(args),
    ),
    Spec(
        "show_position",
        "Put a position on the Practice board, with optional arrows and highlighted squares and a one-line caption. "
        "Name the position in exactly one way: fen, game_id with ply, or puzzle_id.",
        {"type": "object", "properties": POSITION_SOURCE | _PLACE, "required": ["caption"]},
        annotations=WRITES,
        run=board.show_position,
        where="app",
    ),
    Spec(
        "show_line",
        "Play a line on the Practice board move by move from a position, with an optional short note per move. "
        "The line must come from Stockfish (analyse_position) or one of the player's games. Returns each move's label.",
        {
            "type": "object",
            "properties": POSITION_SOURCE
            | _PLACE
            | {
                "line": _STR_LIST
                | {
                    "description": "1 to 16 moves, SAN or UCI; from the first move of a game, name no position",
                    "minItems": 1,
                    "maxItems": 16,
                },
                "notes": {
                    "type": "array",
                    "items": {"type": ["string", "null"]},
                    "description": "one per move, at most 80 characters, null for none. Only what a tool said of that "
                    "move: nothing checks an idea of your own, and they will believe it",
                },
            },
            "required": ["line", "caption"],
        },
        annotations=WRITES,
        run=board.show_line,
        where="app",
    ),
    Spec(
        "set_find_move",
        "Set the player a move to find on the Practice board. Stockfish picks the accepted answers by the puzzle rules "
        "(one clearly best move, or the few moves close to the best); a position from a puzzle keeps its answers. "
        "The answer comes back to you by itself.",
        {
            "type": "object",
            "properties": POSITION_SOURCE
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
        run=board.set_find_move,
        where="app",
    ),
    Spec(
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
        run=lambda args, _: find_openings(args),
    ),
    Spec(
        "look_at_opponent",
        "What somebody the player will meet usually plays, from their newest public games on Chess.com or Lichess: "
        "their moves from a position as White or as Black, with how those games ended for them. For one question: "
        "nothing about them is kept, so do not `remember` it.",
        {
            "type": "object",
            "properties": {
                "username": {"type": "string", "description": "the opponent's username, as the player gave it"},
                "site": {"type": "string", "enum": list(accounts.NAMES), "description": "ask if they did not say"},
                "they_have": _SIDE | {"description": "the opponent's side: the one the player does not have"},
                "after": _STR_LIST | {"description": "moves from the start of the game, to see what they play then"},
            },
            "required": ["username", "site", "they_have"],
        },
        annotations=READ_ONLY | {"openWorldHint": True},
        run=lambda args, _: look_at_opponent(args),
    ),
    Spec(
        "draft_opening_lesson",
        "Draft an opening lesson: 3 to 6 lines from the opening's own moves, each move from the book, the player's "
        "games or Stockfish, with the win chance after it, how often their games played it, and their record and where "
        "the games leave the lines. For a strong player it begins where they first have to choose, with a line for "
        "each good move there. Can take a minute for an opening not drafted before.",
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
        run=draft_opening_lesson,
    ),
    Spec(
        "create_opening_lesson",
        "Store a lesson from a draft, with its puzzle set, and show it to the player as a card. Every move named in "
        "the intro or a note must be in the draft's lines.",
        {
            "type": "object",
            "properties": {
                "draft_id": {"type": "string"},
                "title": {"type": "string", "description": "a few words, at most 60 characters"},
                "intro": {"type": "string", "description": "a few sentences: what the opening is for and the plan"},
                "notes": _LESSON_NOTES
                | {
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
        run=create_opening_lesson,
    ),
    Spec(
        "correct_opening_lesson",
        "Put right what a lesson the player keeps says, when a note, its intro or its title turns out to be wrong. "
        "Give only what changes. Its moves stay as they are.",
        {
            "type": "object",
            "properties": {
                "lesson_id": {"type": "string"},
                "title": {"type": "string"},
                "intro": {"type": "string"},
                "notes": _LESSON_NOTES,
            },
            "required": ["lesson_id"],
        },
        annotations=WRITES,
        run=lambda args, _: correct_opening_lesson(args),
    ),
    Spec(
        "list_games",
        "The player's newest games with result, opening and, when analysed, a one-line verdict. Also says how fresh "
        "the data is and whether games are waiting to be analysed.",
        {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "minimum": 1, "maximum": 30, "description": "default 10"},
                "time_class": {"type": "string", "enum": ["rapid", "blitz", "bullet", "daily"]},
                "analysed": {"type": "boolean"},
                "outcome": {"type": "string", "enum": ["won", "lost", "drew"]},
            },
        },
        annotations=READ_ONLY,
        run=lambda args, _: list_games(args),
    ),
    Spec(
        "find_thrown_games",
        "The games the player was winning and did not win, the worst first, with the move that threw each one away. "
        "The worst is explained, and played out on the Practice board.",
        {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "minimum": 1, "maximum": 10, "description": "default 3"},
                "time_class": {"type": "string", "enum": ["rapid", "blitz", "bullet", "daily"]},
            },
        },
        annotations=WRITES,
        run=lambda args, session: find_thrown_games(args, session, show=True),
        where="app",
    ),
    Spec(
        "find_thrown_games",
        "The games the player was winning and did not win, the worst first, with the move that threw each one away. "
        "The worst is explained.",
        {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "minimum": 1, "maximum": 10, "description": "default 3"},
                "time_class": {"type": "string", "enum": ["rapid", "blitz", "bullet", "daily"]},
            },
        },
        annotations=READ_ONLY,
        run=lambda args, session: find_thrown_games(args, session),
        where="mcp",
    ),
    Spec(
        "review_game",
        "One game in full: verdict, the moves with ?!, ? and ??, the key moments with Stockfish's better move and "
        "line, and clock use. Leave game out for the newest one.",
        {
            "type": "object",
            "properties": {
                "game": {
                    "type": "string",
                    "description": "the address of a game on Chess.com or Lichess, a game id, or the opponent's name "
                    "for the newest game against them",
                },
                "time_class": {
                    "type": "string",
                    "enum": ["rapid", "blitz", "bullet", "daily"],
                    "description": "with game left out: the newest game of this kind",
                },
            },
        },
        annotations=READ_ONLY,
        run=review_game,
    ),
    Spec(
        "get_mistakes",
        "The mistakes the player repeats, ranked by points lost, each with a count, how many games, when it happens "
        "and the themes that train it. Read note: it says when the sample is too small.",
        {
            "type": "object",
            "properties": {
                "days": {"type": "integer", "minimum": 1, "maximum": 3650, "description": "default: every game"},
                "last_games": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 1000,
                    "description": "only the newest so many analysed games, when they ask about their last 10 or 20",
                },
                "time_class": {"type": "string", "enum": ["rapid", "blitz", "bullet", "daily"]},
                "limit": {"type": "integer", "minimum": 1, "maximum": 11, "description": "default 5"},
            },
        },
        annotations=READ_ONLY,
        run=lambda args, _: get_mistakes(args),
    ),
    Spec(
        "refresh_games",
        "Fetch the player's newest games and analyse the new ones of the kind they play most with Stockfish, or of "
        "another `time_class`. Starts a background job and returns at once; follow it with job_status.",
        {
            "type": "object",
            "properties": {
                "days": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": jobs.MAX_DAYS,
                    "description": "how far back to analyse, default 7",
                },
                "time_class": {
                    "type": "string",
                    "enum": list(jobs.TIME_CLASSES),
                    "description": "which games to analyse, default the kind they play most",
                },
            },
        },
        annotations=FETCHES,
        run=lambda args, _: refresh_games(args),
    ),
    Spec(
        "analyse_game",
        "Analyse one of the player's own games by its address on Chess.com or Lichess, or its id. Starts a background "
        "job; job_status gives a first look within about a minute and the full analysis later.",
        {"type": "object", "properties": {"game": {"type": "string"}}, "required": ["game"]},
        annotations=FETCHES,
        run=lambda args, _: analyse_game(args),
    ),
    Spec(
        "job_status",
        "How a background job is going, with its result. Leave job_id out for the latest jobs. While one game is "
        f"analysed, wait true holds for up to {JOB_WAIT_SECONDS} seconds until there is something new, so a player who "
        "asked about it can be answered in the same turn. Fetching new games takes minutes: do not wait for that.",
        {"type": "object", "properties": {"job_id": {"type": "string"}, "wait": {"type": "boolean"}}},
        annotations=READ_ONLY,
        run=lambda args, _: job_status(args),
    ),
    Spec(
        "build_training_set",
        "Build and store a puzzle set in one step: the player's own positions first, then library puzzles at the right "
        "level, easier first. Prefer this to searching by hand. Give a pattern from get_mistakes, or themes, or an "
        "opening, or brilliant for finding brilliant moves, or again for puzzles that went wrong and are due.",
        {
            "type": "object",
            "properties": {
                "count": {"type": "integer", "minimum": 1, "maximum": MAX_SET, "description": "default 10"},
                "pattern": {"type": "string", "enum": list(classify.PATTERNS)},
                "themes": _STR_LIST | {"description": "Lichess theme names, all required"},
                "opening": {"type": "string"},
                "source": {"type": "string", "enum": ["mix", "mine", "library"], "description": "default mix"},
                "harder": {
                    "type": "integer",
                    "minimum": -2,
                    "maximum": 4,
                    "description": "steps of 200 points from what suits them; above 0 only when they ask for harder",
                },
                "level": {
                    "type": "string",
                    "enum": list(training.LEVELS),
                    "description": "a step below the player's own, for somebody else or when they name it. Leave it "
                    "out for puzzles that suit them, also when they ask for easy ones",
                },
                "brilliant": {"type": "string", "enum": ["any", *brilliant.KINDS], "description": "kind of sacrifice"},
                "again": {"type": "boolean", "description": "only puzzles that went wrong before and are due"},
                "title": {
                    "type": "string",
                    "description": "a few words, which stand over the puzzles. Never the idea they have to find by "
                    "themselves, such as a quiet move, when it is for calculating",
                },
            },
        },
        annotations=WRITES,
        run=_no_harder,
    ),
    Spec(
        "find_brilliant_moves",
        "The brilliant moves in the player's own analysed games: a real sacrifice that is clearly the best move, works "
        "against the best defence, and was needed. The ones they played, or the ones they missed, newest first.",
        {
            "type": "object",
            "properties": {
                "which": {"type": "string", "enum": ["played", "missed"], "description": "default played"},
                "limit": {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT, "description": "default 5"},
            },
        },
        annotations=READ_ONLY,
        run=lambda args, _: find_brilliant_moves(args),
    ),
    Spec(
        "explain_brilliant_move",
        "Whether a move is brilliant, or which part of the rule it breaks, and why it works: what follows when the "
        "piece is taken, and when it is left alone. It is our own rule, not the one of Chess.com. Name the position in "
        "exactly one way: fen, game_id with ply, or puzzle_id, with `moves` for anything played after it.",
        {
            "type": "object",
            "properties": {k: v for k, v in _EXPLAIN_ARGS.items() if k != "ahead"},
            "required": ["move"],
        },
        annotations=READ_ONLY,
        run=explain_brilliant_move,
    ),
    Spec(
        "search_knowledge",
        "Look up anything about chess in the checked notes: rules, terms, tactics, mates, endgames, plans, openings "
        "and gambits, study, tournaments, famous games and players. Ask in the player's own words; spelling does not "
        "matter. `best` is the closest note in full, with boards you may show; `notes` lists the closest ones, to read "
        "another when `best` is about something else. When it returns `passages`, `about` says what they are.",
        {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "topic": {"type": "string", "enum": list(knowledge.TOPICS)},
                "pattern": {"type": "string", "enum": list(classify.PATTERNS)},
                "level": {"type": "string", "enum": list(knowledge.LEVELS), "description": "only notes for this level"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 20, "description": "default 5"},
            },
        },
        annotations=READ_ONLY,
        run=search_knowledge,
    ),
    Spec(
        "read_knowledge",
        "Read one note in full by its id, with one move of the player's own where it mattered.",
        {"type": "object", "properties": {"id": {"type": "string"}}, "required": ["id"]},
        annotations=READ_ONLY,
        run=read_knowledge,
    ),
    Spec(
        "get_memory",
        "What you noted in earlier sessions: goals, sessions, checks for next time, preferences. Newest first.",
        {
            "type": "object",
            "properties": {
                "kind": {"type": "string", "enum": list(state.MEMORY_KINDS)},
                "include_closed": {"type": "boolean", "description": "default false"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 50, "description": "default 20"},
            },
        },
        annotations=READ_ONLY,
        run=lambda args, _: get_memory(args),
    ),
    Spec(
        "training_plan",
        "The plan you and the player made for the coming days or weeks. Call it with nothing to read it, with what it "
        "says for today and tomorrow. To make one, look at `get_memory` and what they told you first, then give one "
        "text for each day here: it is kept at once, in the place of the old one, and shown with its dates.",
        {
            "type": "object",
            "properties": {
                "title": {"type": "string", "maxLength": 60, "description": "Two weeks before your tournament"},
                "days": _STR_LIST
                | {
                    "minItems": 1,
                    "maxItems": training_plan.MOST_DAYS,
                    "description": "one text for each day in order, a day off too, with what to do and for how long. "
                    "No dates or weekdays in it",
                },
                "starts": {"type": "string", "description": "today (default), tomorrow or a date: 2027-01-31"},
                "repeats": {"type": "boolean", "description": "true: it starts over after the last day"},
                "tell": {"type": "string", "enum": ["today", "tomorrow", "all"], "description": "what `says` tells"},
                "drop": {"type": "boolean", "description": "true: they do not want it any more"},
            },
        },
        annotations=WRITES,
        run=lambda args, _: the_plan(args),
    ),
    Spec(
        "remember",
        "Note something for later sessions, written to the player as you, because the app shows it. goal: only what "
        "the player calls their goal; asking how far off a rating is does not make it one. session: what you worked "
        "on. check: what to look at next time. preference: how the player wants to be spoken to or likes to work, kept "
        "as soon as they say it, without being asked.",
        {
            "type": "object",
            "properties": {
                "kind": {"type": "string", "enum": list(state.MEMORY_KINDS)},
                "text": {"type": "string", "minLength": 3, "maxLength": 400, "description": "one or two sentences"},
                "evidence": {"type": "string", "maxLength": 300, "description": "the numbers or game ids behind it"},
            },
            "required": ["kind", "text"],
        },
        annotations=WRITES,
        run=lambda args, _: remember(args),
    ),
    Spec(
        "update_memory",
        "Correct a note, or close it: done with what came of it, or dropped.",
        {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "text": {"type": "string", "minLength": 3, "maxLength": 400},
                "status": {"type": "string", "enum": ["open", "done", "dropped"]},
                "outcome": {"type": "string", "maxLength": 300},
            },
            "required": ["id"],
        },
        annotations=WRITES,
        run=lambda args, _: update_memory(args),
    ),
    Spec(
        "start_practice_game",
        "Let the player play Stockfish: a whole game when you give no position, or on from one: game_id with ply for "
        "one of their games, a FEN, or an endgame that is set up for them and checked.",
        {
            "type": "object",
            "properties": {
                "game_id": {"type": "string"},
                "ply": {"type": "integer", "minimum": 1, "description": "the position before this move"},
                "fen": {"type": "string", "description": "a FEN from a tool, or the one on the player's board"},
                "endgame": {
                    "type": "string",
                    "enum": list(setups.KINDS),
                    "description": "in place of a position. pawn_game: a mini game with only pawns and kings, for a "
                    "child or a beginner; the first to make a queen wins",
                },
                "goal": {"type": "string", "enum": list(setups.GOALS), "description": "of the endgame, default win"},
                "place": {"type": "string", "enum": ["here", "second"], "description": "second: on a second board"},
                "color": _SIDE | {"description": "default the player's side"},
                "level": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": max(play.LEVELS),
                    "description": "only when they name a step or ask for easier or harder; without it, the step "
                    "nearest the player. 1 is weakest and plays like a beginner. Levels are not ratings.",
                },
                "clock": {
                    "type": "object",
                    "properties": {
                        "minutes": {"type": "integer", "minimum": 1, "maximum": 180},
                        "seconds": {"type": "integer", "minimum": 0, "maximum": 60, "description": "added a move"},
                    },
                    "required": ["minutes"],
                    "description": "the time of each side, only when they ask for a clock",
                },
            },
        },
        annotations=WRITES,
        run=lambda args, session: start_practice_game(doing.from_the_coach(args, session)),
    ),
    Spec(
        "teach",
        "Teach an opening, an endgame, a mate, a famous game or any line on the board, one idea at a time. The steps, "
        "the words and the player's tries are worked out for you. Name it in exactly one way: opening, note or moves.",
        {
            "type": "object",
            "properties": {
                "opening": {"type": "string", "description": "its name"},
                "note": {"type": "string", "description": "the id of a note with boards, from search_knowledge"},
                "moves": _STR_LIST
                | {
                    "description": "a line from a tool, with title, and fen when it does not begin "
                    "at the start of a game"
                },
                "fen": {"type": "string"},
                "title": {"type": "string"},
                "side": _SIDE | {"description": "the player's side; default the side that plays the opening"},
                "how": {
                    "type": "string",
                    "enum": list(walks.HOW),
                    "description": "together: you play it and stop "
                    "where they should find a move; you_play: they play every move of their side; watch: you play "
                    "it all. Leave it out unless they have said, and they get the three to choose from",
                },
            },
        },
        annotations=WRITES,
        run=doing.teach,
    ),
    Spec(
        "lesson_step",
        "Go on with the lesson on the board: another step, another part, another way of taking it, the move the player "
        "answers with, or a clue or the answer when they ask for one.",
        {
            "type": "object",
            "properties": {
                "to": {
                    "type": "string",
                    "enum": [*walks.TO, "clue", "answer"],
                    "description": "again: this step once more, also to come back to the lesson after something else",
                },
                "move": {"type": "string", "description": "the player's own answer, SAN or UCI"},
                "part": {"type": "string", "description": "the id of a part, such as next or trap"},
                "how": {"type": "string", "enum": list(walks.HOW)},
                "walk_id": {"type": "string", "description": "default the lesson this conversation had last"},
            },
        },
        annotations=WRITES,
        run=doing.lesson_step,
    ),
    Spec(
        "offer_choices",
        "Buttons for a question you ask, when there are a few likely answers. Pressing one sends its message. One "
        "alone is for a place of the app: asked where something is or how to do it here, `open` takes them there. "
        "Call it before you write your answer: the buttons stand under your words by themselves.",
        {
            "type": "object",
            "properties": {
                "prompt": {"type": "string", "maxLength": 120, "description": "the question, when your text lacks it"},
                "options": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 5,
                    "items": {
                        "type": "object",
                        "properties": {
                            "label": {"type": "string", "minLength": 1, "maxLength": 40},
                            "message": {"type": "string", "maxLength": 200, "description": "default the label"},
                            "open": {
                                "type": "string",
                                "enum": list(doing.PLACES),
                                "description": "opens this place in the app, and sends nothing. you: account, name, "
                                "level, other players, colours, sounds, engine. "
                                "game_for_two: a game between two people here. ai: a game between two AIs",
                            },
                        },
                        "required": ["label"],
                        "additionalProperties": False,
                    },
                },
            },
            "required": ["options"],
        },
        annotations=READ_ONLY,
        run=lambda args, _: doing.offer_choices(args),
        where="app",
    ),
    Spec(
        "watch_solving",
        "Start or stop watching the player solve puzzles: the app then speaks up for you after a second wrong try, "
        "when they are stuck, and after a hard one. Only when they ask for it.",
        {"type": "object", "properties": {"on": {"type": "boolean"}}, "required": ["on"]},
        annotations=WRITES,
        run=lambda args, _: doing.watch_solving(args),
        where="app",
    ),
    Spec(
        "whats_next",
        "What the player should do or learn next, and where they stand: their path, the same as on the screen, with "
        "the reason from their own numbers. Call it with nothing at all to look. Say its `says`, and choose nothing "
        "else in its place. `start` begins a step it has shown, when they say yes.",
        {
            "type": "object",
            "properties": {
                "start": {"type": "string", "description": "the id of a step to begin now"},
                "task": {
                    "type": "integer",
                    "minimum": 0,
                    "description": "with start: which of what it `opens`, "
                    "from 0; leave it out for the one that is next",
                },
                "skip": {"type": "string", "description": "the id of a step they do not want"},
                "take_up": {"type": "string", "description": "the id of a skipped step they want after all"},
                "path": {"type": "boolean", "description": "their path also on a day their plan has something for"},
            },
        },
        annotations=WRITES,
        run=whats_next,
    ),
    Spec(
        "set_level",
        "Keep how well the player says they play, which everything here goes by. Only when they say so themselves: "
        "a rating they name as `rating`, else a level.",
        {
            "type": "object",
            "properties": {
                "level": {
                    "type": "string",
                    "enum": [*level.STEPS, "by_rating"],
                    "description": "new: never played or learning the moves; beginner: under 1000; club: to 1600; "
                    "strong: to 2200; master: above; by_rating: what their games say",
                },
                "rating": {"type": "integer", "minimum": 100, "maximum": 3000},
                "site": {
                    "type": "string",
                    "enum": [config.CHESS_COM, config.LICHESS],
                    "description": "where the rating is from, when they say it",
                },
            },
            "minProperties": 1,
        },
        annotations=WRITES,
        run=lambda args, _: set_level(args),
    ),
    Spec(
        "play_practice_move",
        "Play the player's move in a practice game and get Stockfish's reply, or take the last move back. With only an "
        "id it shows the game.",
        {
            "type": "object",
            "properties": {
                "id": {"type": "string"},
                "move": {"type": "string", "description": "the player's own move, SAN or UCI"},
                "take_back": {"type": "boolean"},
            },
            "required": ["id"],
        },
        annotations=WRITES,
        run=lambda args, _: play_practice_move(args),
        where="mcp",
    ),
    Spec(
        "read_ai_game",
        "Read a game between two AIs: its moves, result and mistakes, or with ply what each side said about the moves "
        "around it. `said` is that side's own opinion and can be wrong; label, best and comment are Stockfish's. "
        "Without an id it lists the games, and says how one is started. A few games do not show which side is "
        "stronger.",
        {
            "type": "object",
            "properties": {"id": {"type": "string"}, "ply": {"type": "integer", "minimum": 0}},
        },
        annotations=READ_ONLY,
        run=lambda args, _: read_ai_game(args),
    ),
    Spec(
        "start_session",
        "Call this first in every coaching conversation. Returns how to coach this player, what you agreed before, "
        "their biggest mistakes and how fresh the data is.",
        {"type": "object", "properties": {}},
        annotations=READ_ONLY,
        run=lambda args, _: start_session(args),
        where="mcp",
    ),
    Spec(
        "show_board",
        "Draw a position in text, with White's chance, Stockfish's best line and a link to open it on a board. Name "
        "the position in exactly one way: fen, game_id with ply, or puzzle_id.",
        {
            "type": "object",
            "properties": {
                k: POSITION_SOURCE[k] for k in ("fen", "game_id", "ply", "puzzle_id", "moves", "orientation")
            },
        },
        annotations=READ_ONLY,
        run=show_board,
        where="mcp",
    ),
    Spec(
        "open_puzzle_set",
        "Find a puzzle set the player already has, by its title or a part of it; leave the title out for the newest. "
        "In the app the player gets a card that opens it. In a text chat, go on with next_puzzle and its id.",
        {"type": "object", "properties": {"title": {"type": "string"}}},
        annotations=READ_ONLY,
        run=lambda args, _: open_puzzle_set(args),
    ),
    Spec(
        "next_puzzle",
        "The next unsolved puzzle of a set, drawn in text, without its answer. Show the board exactly as given.",
        {"type": "object", "properties": {"set_id": {"type": "string"}}, "required": ["set_id"]},
        annotations=READ_ONLY,
        run=lambda args, _: next_puzzle(args),
        where="mcp",
    ),
    Spec(
        "answer_puzzle",
        "Grade the player's answer and record the result. Send every move the player has made in this puzzle, only "
        "theirs. Never answer for them. give_up shows the solution.",
        {
            "type": "object",
            "properties": {
                "set_id": {"type": "string"},
                "puzzle_id": {"type": "string"},
                "moves": _STR_LIST | {"description": "SAN or UCI", "maxItems": 10},
                "give_up": {"type": "boolean"},
            },
            "required": ["set_id", "puzzle_id"],
        },
        annotations=WRITES,
        run=lambda args, _: answer_puzzle(args),
        where="mcp",
    ),
]


def specs(where: str) -> list[Spec]:
    return [s for s in SPECS if s.where in ("both", where)]


_told: dict[str, set[str]] = {}  # the jobs whose notes each conversation has had
MAX_TOLD = 200


def _how_to(tool_name: str, session_id: str | None, *, board: bool) -> dict:
    """The notes for this tool's job, until the conversation has had them."""
    from chess_coach.coach import prompts

    job = prompts.job_of(tool_name)
    if session_id is None or job is None or job in _told.get(session_id, ()):
        return {}
    return {"how_to": prompts.contract(job, board=board)}


def have_told(tool_name: str, session_id: str | None) -> None:
    """The coach has the notes for this tool's job, which come once in a conversation."""
    from chess_coach.coach import prompts

    if session_id is None or (job := prompts.job_of(tool_name)) is None:
        return
    while len(_told) >= MAX_TOLD and session_id not in _told:
        _told.pop(next(iter(_told)))
    _told.setdefault(session_id, set()).add(job)


def _kept_back(tool_name: str, payload: dict, session_id: str | None) -> dict | None:
    """What the coach gets in place of a result that names the move of a puzzle the player is still solving."""
    kept = board.unsolved_of(session_id)
    return kept.kept_back(tool_name) if kept and kept.tells(tool_name, payload) else None


def call(
    spec: Spec, args: dict, session_id: str | None, *, board: bool = False, ahead: bool = False
) -> tuple[dict, bool]:
    """Run a tool. Returns (payload, ok); whatever goes wrong comes back as a message, never as an exception.

    `board` says whether the player has the app's board, which decides what the job's notes tell the coach. `ahead` is
    a call the app makes before the coach is there: the notes count as read when it says so (`have_told`)."""
    payload, ok = run(spec, args, session_id, board=board)
    if kept := _kept_back(spec.name, payload, session_id):
        payload, ok = kept, True
    notes = _how_to(spec.name, session_id, board=board)
    if not ahead:
        have_told(spec.name, session_id)
    return notes | payload, ok


def run(spec: Spec, args: dict, session_id: str | None, *, board: bool) -> tuple[dict, bool]:
    """`call` for the app itself, which needs no notes. What a result has only for the app (`app`) or only for a chat
    without a board (`chat`) goes to the right one."""
    payload, ok = _run(spec, args, session_id)
    only = {k: payload.pop(k, {}) for k in ("app", "chat")}
    return payload | (only["app"] if board else only["chat"]), ok


def _run(spec: Spec, args: dict, session_id: str | None) -> tuple[dict, bool]:
    started = time.monotonic()
    try:
        # A misspelt argument must be an error the model can fix, not a tool that quietly does something else.
        jsonschema.validate(args, spec.schema | {"additionalProperties": False})
        return spec.run(args, session_id), True
    except jsonschema.ValidationError as err:
        where = ".".join(str(p) for p in err.absolute_path)
        message = f"{where}: {err.message}" if where else err.message
        log.info("%s was given what it does not take: %s", spec.name, message[:200])
    except REFUSALS as err:
        log.info("%s refused: %s", spec.name, err)
        message = str(err)
    except db.DatabaseMissingError:
        message = "There is no analysed data yet. Start a refresh to fetch and analyse the player's games."
    except (Exception, SystemExit):  # a fault of ours costs one answer, not the turn; without Node it is a SystemExit
        log.exception("%s failed", spec.name)
        broke = f"{spec.name} broke. The same call will not work either. Use another tool, or say you could not look."
        return {"error": broke, "summary": "That could not be looked up"}, False  # the player reads the summary
    finally:
        log.info("%s took %.1f s", spec.name, time.monotonic() - started)
    return {"error": message, "summary": message}, False


def as_text(payload: dict) -> str:
    return json.dumps(payload, default=str, ensure_ascii=False, separators=(",", ":"))


# ---------- SDK wrapping ----------


def build_server(session_id: str | None):
    """An in-process MCP server with the coach's tools; `session_id` is recorded on sets it creates."""

    def wrap(spec: Spec):
        async def run(args: dict) -> dict[str, Any]:
            payload, ok = await asyncio.to_thread(functools.partial(call, spec, args, session_id, board=True))
            return {"content": [{"type": "text", "text": as_text(payload)}]} | ({} if ok else {"is_error": True})

        annotations = sdk.ToolAnnotations(**spec.annotations)
        return sdk.tool(spec.name, spec.description, spec.schema, annotations=annotations)(run)

    return sdk.create_sdk_mcp_server(name=SERVER, version="1.0.0", tools=[wrap(s) for s in specs("app")])


def tool_names() -> list[str]:
    return [s.name for s in specs("app")]

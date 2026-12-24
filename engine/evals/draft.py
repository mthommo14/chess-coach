"""A conversation that was really had, as the draft of a file for `evals/threads/`.

    uv run python -m evals.threads from-traces            the last one
    uv run python -m evals.threads from-traces --back 2   the one before the last one

It holds a player's own words, so it goes to `.scratch_evals/drafts/`, which git ignores, and nothing sends it anywhere.
Write the points into it, take out every name and whatever else would tell who it was, and move it to
`evals/threads/tuning/`. Until then `evals.threads check` does not read it.
"""

import json
from collections.abc import Sequence
from pathlib import Path

import chess

from chess_coach import level, state
from chess_coach.coach import trace
from evals import money
from evals.bank import prove

HEAD = """# A draft from a conversation that was really had. Before it goes to evals/threads/tuning/:
# - take out names, games and whatever else would tell who it was, because the repository is public;
# - write what a good answer does, and not what this one did;
# - give every chess fact its proof, and run `python -m evals.threads check`.
"""


def _text(value: str) -> str:
    """A string as TOML writes it, which is as JSON does, on one line."""
    return json.dumps(value, ensure_ascii=False).replace("\x7f", "")


def _board(board: dict) -> str:
    """The board the player had, as a file has it: the moves in words where they fit, or else the position."""
    side = _text(board.get("orientation") or "white")
    start, moves = board.get("start_fen") or chess.STARTING_FEN, board.get("moves") or []
    at, played = chess.Board(start), []
    for move in moves:
        played.append(at.push_san(at.san(chess.Move.from_uci(move["uci"]))))
    names = chess.Board(start).variation_san(played).split() if played else []
    line = " ".join(n for n in names if not n.rstrip(".").isdigit())
    known = f"moves = {_text(line)}" if line else ""
    given = f"fen = {_text(start)}" if start != chess.STARTING_FEN else ""
    return f"{{ {', '.join(x for x in (given, known, f'side = {side}') if x)} }}"


def write(turns: Sequence[dict], plays: str) -> str:
    """`turns` as `state.chat_turns` has them: the message, the board, the events and what the player said of it."""
    out = [HEAD, 'about = ""   # one line for the report', 'kind = ""    # one of KINDS in evals/threads.py',
           f"level = {_text(plays)}"]  # fmt: skip
    before = None
    for turn in turns:
        said = "".join(e["data"]["text"] for e in turn["events"] if e["event"] == "text_delta")
        out += ["", "[[turn]]", *(f"# The coach: {line}".rstrip() for line in said.splitlines())]
        if heard := turn.get("heard"):
            out.append(f"# The player on that: {heard['verdict']} {' '.join((heard['words'] or '').split())}".rstrip())
        out.append(f"says = {_text(turn['message'])}")
        board = turn["board"]
        if board and board.get("mode") == "free" and board != before:
            out.append(f"board = {_board(board)}")
        before = board
        out += ["want = [   # two to six, each with its weight from 1 to 3", "]"]
    return "\n".join([*out, ""])


def last(back: int = 1) -> Path:
    """The conversation answered last, or an earlier one, as a file. The words stay on this machine."""
    sessions = list(dict.fromkeys(row["session_id"] for row in trace.last(500)))
    if len(sessions) < back:
        raise SystemExit(f"There are {len(sessions)} conversations with a trace.")
    session = sessions[back - 1]
    turns = [t for t in state.chat_turns(session) if t["message"]]
    plays = level.current().name
    folder = money.OUT / "drafts"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{turns[0]['created_at'][:10]}-{session[:8]}.toml"
    path.write_text(write(turns, plays if plays in prove.LEVELS else "beginner"), encoding="utf-8", newline="\n")
    return path

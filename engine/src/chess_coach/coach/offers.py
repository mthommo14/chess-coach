"""What can be pressed under an answer that came without buttons of its own.

A coach that has answered often leaves the player with nowhere to go. What fits is nearly always plain from what it
looked up: the lesson on the note it read, or the position before the mistake it explained. So the server puts it
there, for every coach alike, and no rule has to ask for it.
"""

import re

from chess_coach import commentary, knowledge
from chess_coach.coach import board as practice
from chess_coach.coach import first

MOST = 2
LABEL = 40  # characters that go on a button (docs/api.md)
_PIECES = {
    "pawn": 1,
    "rook": 2,
    "castle": 2,
    "bishop": 3,
    "queen": 4,
    "knight": 5,
    "horse": 5,
    "horsey": 5,
    "horsie": 5,
    "king": 6,
}
_HOW_IT_MOVES = re.compile(
    rf"\bhow (?:does|do|can|may|should) (?:a |an |the |my |your )?({'|'.join(_PIECES)})s?"
    r" (?:move|go|jump|walk|take|capture)\b",
    re.I,
)


def after(message: str, parsed: practice.BoardState | None, told: list[tuple[str, dict]]) -> dict | None:
    """The buttons, from the question and what the tools returned for it, or None when nothing fits. A lesson, a puzzle
    or a game that is going on has its own way forward."""
    if first.in_trouble(message) or first.is_live(message) or (parsed and _is_busy(parsed)):
        return None
    options = []
    if piece := _HOW_IT_MOVES.search(message):
        number = _PIECES[piece[1].lower()]
        options.append(_lesson(next(n for i, n in knowledge.notes().items() if i.startswith(f"first-steps/{number}-"))))
    built = any(name == "build_training_set" for name, _ in told)  # its card is the way to practise
    for name, found in reversed(told):
        if name == "read_knowledge" and not options and (note := knowledge.notes().get(found.get("id", ""))):
            options.append(_lesson(note))
        elif name in ("explain_move", "find_thrown_games", "review_game"):
            options += _instead(found.get("why_it_was_so_bad") or found, _on_the_board(told))
        elif name == "get_mistakes" and found.get("work_on") and not built:
            options.append(_button("Practise this", "mistake_puzzles", pattern=found["work_on"]))
    options = [o for o in options if o]
    labels = [o["label"] for o in options]  # two buttons that read the same are one too many
    options = [o for i, o in enumerate(options) if o["label"] not in labels[:i]][:MOST]
    return {"prompt": None, "options": options} if options else None


def _is_busy(parsed: practice.BoardState) -> bool:
    return bool(parsed.walk) or parsed.mode in ("puzzle", "lesson") or practice.asks_for_a_move(parsed)


def _lesson(note: knowledge.Note) -> dict | None:
    if not note.boards:
        return None
    title = note.title.rpartition(": ")[2] if ": the " in note.title else note.title
    if note.opening and not title.lower().startswith("the "):
        title = f"the {title}"
    known = title.lower().startswith("the ")
    label = f"Teach me the {title[4:]}" if known else f"Teach me: {title}"
    if len(label) > LABEL or "?" in label:
        label = "Show me on the board"
    return _button(label, "teach", note=note.id, how="together")


def _on_the_board(told: list[tuple[str, dict]]) -> set[tuple[str, str]]:
    """The first move of each line that this answer has shown, with the position before it."""
    shown = [found["board"] for _, found in told if isinstance(found.get("board"), dict) and found["board"]["moves"]]
    return {(b["fen"], b["moves"][0]["san"]) for b in shown}


def _instead(told: dict, shown: set[tuple[str, str]]) -> list[dict]:
    """After their own mistake, whose line is on the board: what was better, unless that is there already, and the
    position before it to play on from against Stockfish."""
    if told.get("label") not in commentary.BAD or "you" not in told.get("by", "") or not told.get("position"):
        return []
    if not isinstance(told.get("better"), dict):
        return []
    side = "white" if told["position"].split()[1] == "w" else "black"
    move = told["better"]["move"].rpartition(".")[2]
    better = _button("Show me what was better", "show_better", fen=told["position"], move=move)
    play = _button("Let me play it from there", "start_practice_game", fen=told["position"], color=side)
    return [play] if (told["position"], move) in shown else [better, play]


def _button(label: str, tool: str, **args) -> dict:
    return {"label": label, "message": f"{label}.", "do": {"tool": tool, "args": args}}

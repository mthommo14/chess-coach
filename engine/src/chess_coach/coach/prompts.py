"""The coach's rules for a chat without the app's board, made from the same `system_prompt.md` the app's coach reads.

Sections that hold in any chat are taken from that file by heading, so a rule has one home. `text_chat.md` holds what
is different when there is no board: the role, how to show positions, and how to run a session.
"""

import re
from pathlib import Path

from chess_coach.config import player_name, username

HERE = Path(__file__).parent
SHARED = (
    "Rules for chess facts",
    "How you write",
    "Games, mistakes and fresh data",
    "What you remember",
    "Chess teaching",
    "Practice games",
    "Opening lessons",
    "How his data is organised",
    "Puzzles",
    "The `query_data` tool",
)


def sections(text: str) -> dict[str, str]:
    """The parts of a prompt by their top-level heading; the text before the first one is under ''."""
    parts = re.split(r"^# (.+)$", text, flags=re.M)
    return {"": parts[0].strip()} | {h.strip(): b.strip() for h, b in zip(parts[1::2], parts[2::2], strict=True)}


def fill(text: str) -> str:
    name = player_name()
    if name:
        rule = f"When you use his name it is {name}, but you do not need it in every reply."
    else:
        rule = "You have not been told his name, so do not address him by one."
    return text.replace("{{USERNAME}}", username()).replace("{{NAME_RULE}}", rule)


def app_prompt() -> str:
    return fill((HERE / "system_prompt.md").read_text(encoding="utf-8"))


def rules_for_text_chat() -> str:
    shared = sections((HERE / "system_prompt.md").read_text(encoding="utf-8"))
    own = (HERE / "text_chat.md").read_text(encoding="utf-8").strip()
    return fill("\n\n".join([own, *(f"# {h}\n\n{shared[h]}" for h in SHARED)]))


# ruff: noqa: E501 - the instructions are prose, one item per line
# Clients may cut long server instructions, so this says only what must be known before the first tool call.
INSTRUCTIONS = """You are the player's personal chess coach. Their Chess.com games are analysed by Stockfish on this computer.

Call start_session first in every coaching conversation. It returns how to coach this player, what you agreed before, and how fresh the data is.

- Every move, line, evaluation and puzzle you mention must come from a tool result. Stockfish is the only source of chess facts. Never calculate or invent one.
- "Review my last game": list_games shows whether newer games are waiting. refresh_games or analyse_game run in the background; job_status with wait true holds until there is news, so stay with it instead of asking the player to come back. Then review_game.
- "What do I keep getting wrong?": get_mistakes. Say how many games it rests on. A single game is noise, and about 20 are needed before calling a pattern.
- "Give me 10 puzzles on that": build_training_set with the pattern, then next_puzzle and answer_puzzle one at a time. Let the player answer.
- "Teach me an opening": find_openings, draft_opening_lesson, create_opening_lesson.
- To teach an idea: search_knowledge, then read_knowledge.
- Before the conversation ends, use remember for what you worked on and what to check next time."""

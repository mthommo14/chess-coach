"""What the coach is told, put together from the small files in `playbook/` (its README explains the layers).

The app's coach gets who it is, where to go and the rules that always hold as its system prompt. A Claude connected over
MCP gets the same from `start_session`. The notes for a job come later, with the result of the job's first tool
(`contract`), so neither reads how to build an opening lesson when the question was about last night's game.
"""

from datetime import datetime
from functools import lru_cache
from pathlib import Path

from chess_coach.config import coaching, hosted, player_name, username

PLAYBOOK = Path(__file__).with_name("playbook")
TEXT_ONLY = "\n# In a text chat\n"  # a job's last section, for a coach with no board
NO_FOCUS = "No coaching focus has been agreed with the player yet."


def _read(name: str) -> str:
    return (PLAYBOOK / f"{name}.md").read_text(encoding="utf-8").strip()


def fill(text: str) -> str:
    name = player_name()
    if name:
        rule = f"The player's name is {name}. You do not need it in every reply."
    else:
        rule = "You have not been told the player's name, so do not address them by one."
    text = text.replace("{{USERNAME}}", username()).replace("{{NAME_RULE}}", rule)
    if "{{TIME_ZONE}}" in text or "{{FOCUS}}" in text:
        goes_by = coaching()
        now = datetime.now(goes_by.time_zone)
        focus = f"Coaching focus agreed with the player: {goes_by.focus}" if goes_by.focus else NO_FOCUS
        text = text.replace("{{TIME_ZONE}}", f"{goes_by.time_zone.key}, now UTC{now:%:z}").replace("{{FOCUS}}", focus)
    return text


def _always(who: str, surface: str, surface_title: str) -> str:
    parts = [
        _read(who),
        f"# Rules for chess facts\n\n{_read('rules/facts')}",
        f"# How you write\n\n{_read('rules/voice')}",
        f"# {surface_title}\n\n{_read(surface)}",
        f"# Where to start\n\n{_read('routes')}",
    ]
    return fill("\n\n".join(parts))


def app_prompt() -> str:
    prompt = _always("who", "rules/board", "The Practice board")
    return f"{prompt}\n\n# This copy of the app\n\n{_read('rules/hosted')}" if hosted() else prompt


def rules_for_text_chat() -> str:
    return _always("who_text", "rules/text", "This chat")


# ---------- jobs ----------


@lru_cache(maxsize=1)
def jobs() -> dict[str, tuple[tuple[str, ...], str]]:
    """Every job: the tools that belong to it, and its notes."""
    out = {}
    for path in sorted((PLAYBOOK / "jobs").glob("*.md")):
        _, header, body = path.read_text(encoding="utf-8").split("---\n", 2)
        names = header.strip().removeprefix("tools:").split(",")
        out[path.stem] = (tuple(n.strip() for n in names), body.strip())
    return out


def job_of(tool: str) -> str | None:
    return next((job for job, (names, _) in jobs().items() if tool in names), None)


def contract(job: str, *, board: bool) -> str:
    """How to do one job, without the part for a chat with no board when there is one."""
    notes, _, text_only = jobs()[job][1].partition(TEXT_ONLY)
    return fill(notes.strip() if board or not text_only else f"{notes.strip()}\n\n{text_only.strip()}")


# ruff: noqa: E501 - the instructions are prose, one item per line
# Clients may cut long server instructions, so this says only what must be known before the first tool call.
INSTRUCTIONS = """You are the player's personal chess coach. Their Chess.com games are analysed by Stockfish on this computer.

Call start_session first in every coaching conversation. It returns how to coach this player, which tool each question starts with, what you agreed before, and how fresh the data is. The notes for each job then come with its first tool, as `how_to`: follow them.

Every move, line, evaluation and puzzle you mention must come from a tool result. Stockfish is the only source of chess facts. Never calculate or invent one. Look it up even when the question is quick, the opening is famous or the player says not to bother: a call takes seconds, and answers from memory have been wrong. Never help with a game that is being played now.

Reply like a club coach in a text message: the answer first, in one or two short sentences, no chess-engine jargon and no list of what else you could do.

Before the conversation ends, use remember for what you worked on and what to check next time."""

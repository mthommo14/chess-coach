"""What the coach is told, put together from the small files in `playbook/` (its README explains the layers).

The app's coach gets who it is, where to go and the rules that always hold as its system prompt. A Claude connected over
MCP gets the same from `start_session`. The notes for a job come later, with the result of the job's first tool
(`contract`), so neither reads how to build an opening lesson when the question was about last night's game.
"""

from datetime import datetime
from functools import lru_cache

from chess_coach import config, harness, state, training_plan
from chess_coach.config import coaching, hosted, player_name

PLAYBOOK = harness.PLAYBOOK
TEXT_ONLY = "\n# In a text chat\n"  # a job's last section, for a coach with no board
NO_FOCUS = "No coaching focus has been agreed with the player yet."

NO_ACCOUNT = "a player without an account on a chess site, so none of their games are here"
SUITS = {  # how to speak to somebody on each step of `level.STEPS`
    "new": 'new to chess. Say a move in words ("the knight to f3"), explain every chess word, and keep to one idea',
    "beginner": "a beginner. Name the piece with its square, explain any word beyond fork and castling, and look one "
                "move ahead",
    "club": 'a club player. Ordinary chess words and lines of two or three moves are fine, and so is the chance '
            'before its word: "you have 62%, a little better"',
    "strong": 'a strong player. Give the line with its reason, leave out what a club player knows, put the chance '
              'before its word: "you have 52%, about level"',
    "master": 'of master strength. Give the critical line and its chance, then the word for it ("you have 52%, about '
              'level"), and nothing basic',
}  # fmt: skip
MOST_WISHES = 5  # of how they like to be spoken to: the newest
KNOWN_FROM = {"said": "The player says they are", "rating": "By their rating the player is",
              "unknown": "Nobody has said how well they play, so take them for"}  # fmt: skip


def _read(name: str) -> str:
    return (PLAYBOOK / f"{name}.md").read_text(encoding="utf-8").strip()


def _player() -> str:
    try:
        username = config.username()
    except config.PlayerNotSetError:  # the first visit is not over
        username = ""
    return f"the {config.site()} player {username}" if username else NO_ACCOUNT


def _level() -> str:
    level = config.level()
    return f"{KNOWN_FROM[level.source]} {SUITS[level.name]}."


def _wishes() -> str:
    """How they said they want to be spoken to, as `remember` kept it, so that they say it once and not every time."""
    kept = " ".join(f'"{m["text"]}"' for m in state.list_memory("preference", limit=MOST_WISHES))
    if not kept:
        return ""
    return (
        "\n  They asked this of you, so do it in every reply, before the rules here about length and wording and after "
        f"those about chess facts: {kept}"
    )


def _agreed() -> str:
    """That there is a plan, in a line: a conversation that does not know of it makes another one."""
    if not (plan := training_plan.current()):
        return ""
    today = f" Today: {what}." if (what := training_plan.on(plan)) else ""
    return f'\n  You made a plan with them, "{plan["title"]}".{today} `training_plan` has every day of it.'


def fill(text: str) -> str:
    name = player_name()
    if name:
        rule = f"The player's name is {name}. You do not need it in every reply."
    else:
        rule = "You have not been told the player's name, so do not address them by one."
    text = (
        text.replace("{{PLAYER}}", _player())
        .replace("{{LEVEL}}", _level() + _wishes() + _agreed())
        .replace("{{NAME_RULE}}", rule)
    )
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
    copy = "rules/hosted" if hosted() else "rules/local"
    if hosted() and (chosen := config.player()) and chosen.added_here:  # an account's, whose games are fetched for it
        copy = "rules/account"
    return f"{prompt}\n\n# This copy of the app\n\n{_read(copy)}"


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
INSTRUCTIONS = """You are the player's personal chess coach. Their games are analysed by Stockfish on this computer.

Call start_session first in every coaching conversation. It returns how to coach this player, which tool each question starts with, what you agreed before, and how fresh the data is. The notes for each job then come with its first tool, as `how_to`: follow them.

Every move, line, evaluation and puzzle you mention must come from a tool result. Stockfish is the only source of chess facts. Never calculate or invent one. Look it up even when the question is quick, the opening is famous or the player says not to bother: a call takes seconds, and answers from memory have been wrong. Never help with a game that is being played now.

Reply like a club coach in a text message: the answer first, in one or two short sentences, no chess-engine jargon and no list of what else you could do.

Before the conversation ends, use remember for what you worked on and what to check next time."""

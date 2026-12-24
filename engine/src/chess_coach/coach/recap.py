"""What Claude is told of a conversation it has no record of itself.

The app answers some messages without it (`direct.py`), and Claude Code deletes a conversation after 30 days or never
had it, when it was held on another computer. The app keeps every question and answer, so the coach can go on as if it
had been there.
"""

from chess_coach import harness, state
from chess_coach.coach import direct

ANSWER = harness.step("answer")
SHORT = ANSWER.count("told of the last answers")
WHOLE = ANSWER.count("told of a conversation")
LONGEST = ANSWER.count("told of a message")


def missed(session_id: str, remembers: bool) -> str:
    """What to say before the player's message: the turns since the coach last spoke, or all of them when it does not
    remember any. The oldest are left out when there are too many."""
    told, room = [], SHORT if remembers else WHOLE
    for turn in reversed([t for t in state.chat_turns(session_id) if t["status"] != "running"]):
        by_itself = direct.by_itself(turn)
        if remembers and not by_itself:
            break
        text = _told(turn, by_itself)
        if len(text) > room:
            told.append("(What came before is left out.)")
            break
        room -= len(text)
        told.append(text)
    if not told:
        return ""
    opening = "Since you last spoke" if remembers else "You have talked before, and this is what was said"
    return f"[{opening}, oldest first:\n{'\n'.join(reversed(told))}]"


def before(session_id: str) -> tuple[str, str] | None:
    """What they asked last, and what they were told."""
    ended = [t for t in state.chat_turns(session_id) if t["status"] != "running"]
    return (ended[-1]["message"], _said(ended[-1])) if ended else None


def _said(turn: dict) -> str:
    return "".join(e["data"]["text"] for e in turn["events"] if e["event"] == "text_delta")


def _told(turn: dict, by_itself: bool) -> str:
    said = _said(turn)
    asked = f"The player: {_short(turn['message']) or '(played a move on the board)'}"
    return f"{asked}\n{'The app, for you' if by_itself else 'You'}: {_short(said) or '(no answer)'}"


def _short(text: str) -> str:
    text = " ".join(text.split())
    return text if len(text) <= LONGEST else f"{text[: LONGEST - 3].rstrip()}..."

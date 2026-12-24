"""What the player says about an answer of the coach: whether it helped, was wrong, or was not what they asked.

It is kept in the row of `chat_history` that has the question and the answer, and is deleted with the conversation.
`PUT /api/chat/{session_id}/turns/{turn}/heard` in docs/api.md. The coach never reads it: `chess-coach heard` does
(`heard.py`), on the computer of whoever looks after the coach.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Path
from pydantic import BaseModel, ConfigDict, Field

from chess_coach import state
from chess_coach.words import one_name

LONGEST = 300  # characters: one line
Turn = Annotated[int, Path(ge=1, lt=2**63)]


class HeardIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    verdict: Literal["helped", "wrong", "missed"] | None
    words: str | None = Field(None, max_length=LONGEST)


def router() -> APIRouter:
    from chess_coach.api import ApiError

    routes = APIRouter()

    @routes.put("/chat/{session_id}/turns/{turn}/heard")
    def keep(session_id: str, turn: Turn, body: HeardIn) -> dict:
        words = one_name(body.words or "") or None
        if not state.hear_about_turn(session_id, turn, body.verdict, words):
            raise ApiError(404, "not_found", "That answer is not there any more.")
        return {"heard": {"verdict": body.verdict, "words": words} if body.verdict else None}

    return routes

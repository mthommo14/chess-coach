"""POST /api/chat and POST /api/chat/{session_id}/interrupt."""

from typing import Literal

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, StrictBool

from chess_coach.api import ApiError
from chess_coach.coach import board
from chess_coach.coach.chat import ChatManager, TurnTakenError

FEN = Field(min_length=10, max_length=120)
UCI = Field(min_length=4, max_length=5)
SAN = Field(default="", max_length=12)
ID = Field(min_length=1, max_length=120)


class BoardMoveIn(BaseModel):
    uci: str = UCI
    san: str = SAN
    by: Literal["me", "coach", "puzzle", "lesson", "engine"]


class WrongMoveIn(BaseModel):
    fen: str = FEN
    uci: str = UCI
    san: str = SAN


class BoardPuzzleIn(BaseModel):
    set_id: str | None = Field(default=None, max_length=120)
    puzzle_id: str | None = Field(default=None, max_length=200)
    index: int = Field(default=0, ge=0, le=1000)
    status: Literal["solving", "solved", "failed", "skipped", "summary"]
    wrong_moves: list[WrongMoveIn] = Field(default_factory=list, max_length=50)
    hints: int = Field(default=0, ge=0, le=100)
    revealed: StrictBool = False


class BoardLessonIn(BaseModel):
    lesson_id: str = ID
    line_id: str = Field(min_length=1, max_length=20)
    part: Literal["learn", "drill"]
    finished: StrictBool = False
    wrong_moves: list[WrongMoveIn] = Field(default_factory=list, max_length=50)


class BoardAnswerIn(BaseModel):
    event_id: str = ID
    uci: str = UCI
    san: str = SAN


class BoardGameIn(BaseModel):
    game_id: str = ID
    ply: int = Field(ge=0, le=1000)


class BoardIn(BaseModel):
    mode: Literal["free", "position", "line", "find_move", "puzzle", "lesson"]
    event_id: str | None = Field(default=None, max_length=120)
    puzzle: BoardPuzzleIn | None = None
    lesson: BoardLessonIn | None = None
    game: BoardGameIn | None = None
    orientation: Literal["white", "black"] = "white"
    start_fen: str = FEN
    moves: list[BoardMoveIn] = Field(default_factory=list, max_length=600)
    fen: str = FEN
    answer: BoardAnswerIn | None = None


class ChatIn(BaseModel):
    session_id: str | None = Field(default=None, max_length=100)
    message: str = Field(default="", max_length=4000)
    board: BoardIn | None = None


def chat_router(manager: ChatManager) -> APIRouter:
    router = APIRouter()

    @router.post("/chat")
    async def chat(body: ChatIn) -> StreamingResponse:
        message = body.message.strip()
        answering = body.board is not None and body.board.answer is not None
        if not message and not answering:
            raise ApiError(400, "bad_request", "The message is empty.")
        parsed = None
        if body.board is not None:
            try:
                parsed = board.parse_state(body.board.model_dump())
            except board.BoardError as err:
                raise ApiError(400, "bad_request", f"The board is not valid: {err}") from err
        try:
            if body.session_id is not None and not await manager.take_over(body.session_id):
                raise TurnTakenError(body.session_id)
            session_id, resume = await manager.begin(body.session_id)
        except TurnTakenError as err:
            raise ApiError(409, "conflict", "The coach is still answering in this conversation.") from err
        except KeyError as err:
            raise ApiError(404, "not_found", f"Conversation {body.session_id} does not exist.") from err
        return StreamingResponse(
            manager.stream(session_id, resume, message, parsed),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @router.post("/chat/{session_id}/interrupt")
    async def interrupt(session_id: str) -> dict:
        await manager.interrupt(session_id)
        return {"ok": True}

    return router

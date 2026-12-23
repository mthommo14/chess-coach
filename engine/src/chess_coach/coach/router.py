"""POST /api/chat, GET /api/chat/{session_id} and POST /api/chat/{session_id}/interrupt."""

import asyncio
import contextlib
from collections.abc import AsyncIterator, Awaitable, Callable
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


class Answer(StreamingResponse):
    """A stream that is finished whether or not anyone is there to read it. The request stays open until then, because
    a hosted copy may be put to sleep as soon as it has none. `left` is called when the reader goes away."""

    media_type = "text/event-stream"

    def __init__(self, content: AsyncIterator[str], left: Callable[[], Awaitable[None]]):
        super().__init__(content, headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
        self._left = left

    async def __call__(self, scope, receive, send) -> None:
        async def send_if_there(message) -> None:
            with contextlib.suppress(OSError):
                await send(message)

        async def watch() -> None:
            await self.listen_for_disconnect(receive)
            await self._left()

        watching = asyncio.create_task(watch())
        try:
            await self.stream_response(send_if_there)
        finally:
            watching.cancel()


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
            sent = body.board.model_dump(mode="json") if body.board is not None else None
            session_id, resume = await manager.begin(body.session_id, message, sent)
        except TurnTakenError as err:
            raise ApiError(409, "conflict", "The coach is still answering in this conversation.") from err
        except KeyError as err:
            raise ApiError(404, "not_found", f"Conversation {body.session_id} does not exist.") from err
        turn = manager.turns[session_id]
        return Answer(manager.stream(session_id, resume, message, parsed), lambda: manager.leave(turn))

    @router.get("/chat/{session_id}")
    async def read(session_id: str) -> dict:
        found = await manager.read(session_id)
        if found is None:
            raise ApiError(404, "not_found", f"Conversation {session_id} does not exist.")
        return found

    @router.post("/chat/{session_id}/interrupt")
    async def interrupt(session_id: str) -> dict:
        await manager.interrupt(session_id)
        return {"ok": True}

    return router

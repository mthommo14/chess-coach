"""`chess-coach serve`: the API with the coach, on 127.0.0.1:8000."""

import asyncio
import contextlib
import logging

import uvicorn
from fastapi import FastAPI

from chess_coach import api, db
from chess_coach.coach import engine
from chess_coach.coach.chat import ChatManager
from chess_coach.coach.router import chat_router

HOST = "127.0.0.1"
PORT = 8000


def create_app(probe: bool = True) -> FastAPI:
    manager = ChatManager()

    @contextlib.asynccontextmanager
    async def lifespan(_: FastAPI):
        await asyncio.to_thread(db.install_extensions)  # lets the coach's SQL tool read state.sqlite
        task = asyncio.create_task(manager.probe()) if probe else None
        try:
            yield
        finally:
            if task is not None and not task.done():
                task.cancel()
            await asyncio.to_thread(engine.close)

    app = api.create_app(claude_status=lambda: manager.status, chat_router=chat_router(manager), lifespan=lifespan)
    app.state.chat = manager
    return app


def run() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    uvicorn.run(create_app(), host=HOST, port=PORT, log_level="info")

"""`chess-coach serve`: the API with the coach, and the desktop web app when it is built, on 127.0.0.1:8000."""

import asyncio
import contextlib
import logging

import uvicorn
from fastapi import APIRouter, FastAPI

from chess_coach import api, arena, build, cache, chats, config, guard, web
from chess_coach.coach import engine
from chess_coach.coach.chat import ChatManager
from chess_coach.coach.router import chat_router

log = logging.getLogger("chess_coach.server")

HOST = "127.0.0.1"
PORT = 8000


def create_app(probe: bool = True) -> FastAPI:
    cache.use()
    manager = ChatManager()

    @contextlib.asynccontextmanager
    async def lifespan(_: FastAPI):
        tasks = [asyncio.create_task(manager.probe())] if probe else []
        if not config.hosted():
            tasks.append(asyncio.create_task(chats.keep_forgetting()))
        await asyncio.to_thread(arena.recover)
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.to_thread(arena.close)
            await asyncio.to_thread(engine.close)

    talk = APIRouter()
    talk.include_router(chat_router(manager))
    talk.include_router(chats.router(manager))
    app = api.create_app(claude_status=lambda: manager.status, chat_router=talk, lifespan=lifespan)
    app.state.chat = manager
    if not config.hosted():
        app.add_middleware(guard.OnlyThisComputer)
    app.add_middleware(build.Stamp)  # outermost, so that a refusal has it too
    web.add_notices(app)
    if not web.mount(app):
        log.info("The desktop web app is not built, so only the API is served.")
    return app


def run() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    uvicorn.run(create_app(), host=HOST, port=PORT, log_level="info")

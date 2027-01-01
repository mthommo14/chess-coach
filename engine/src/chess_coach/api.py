"""The HTTP API in docs/api.md, served by `chess-coach serve` on 127.0.0.1:8000."""

import contextlib
import logging
import os
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

import duckdb
import httpx
from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, StrictBool
from starlette.exceptions import HTTPException as StarletteHTTPException

from chess_coach import (
    __version__,
    accounts,
    accounts_store,
    build,
    codes,
    config,
    db,
    desktop,
    encyclopedia,
    endpoints,
    errors,
    heard_api,
    lessons,
    notes_api,
    pasted,
    path,
    path_api,
    play,
    players,
    players_api,
    published,
    queries,
    so_far,
    state,
    stockfish,
    supabase,
    threads_api,
    work_queue,
)

log = logging.getLogger("chess_coach.api")

CODES = {400: "bad_request", 401: "unauthorized", 403: "bad_request", 404: "not_found", 405: "bad_request",
         409: "conflict", 413: "full", 422: "bad_request", 503: "unavailable"}  # fmt: skip
SLOW_DOWN_SECONDS = 60  # what Chess.com and Lichess want from whoever asked too often


# What the modules refuse in words for the player, and how the contract tells it. The nearest class of an error counts.
REFUSALS: dict[type[Exception], tuple[int, str]] = {
    accounts.NoAccountError: (404, "not_found"), accounts.AccountError: (400, "bad_request"),
    accounts_store.ClosedError: (403, "closed"), accounts_store.WaitError: (429, "too_many"),
    accounts_store.AccountConflictError: (409, "conflict"),
    codes.AddressError: (400, "bad_request"), codes.WrongCodeError: (400, "bad_request"),
    codes.ExpiredError: (400, "expired"), codes.NotSentError: (503, "unavailable"),
    endpoints.SlowDownError: (429, "too_many"), endpoints.SiteError: (503, "unavailable"),
    errors.NotKeptError: (503, "unavailable"),
    players.PlayerConflictError: (409, "conflict"), players.NotHereError: (503, "unavailable"),
    players.PlayerError: (400, "bad_request"),
    pasted.NoSuchGameError: (404, "not_found"), pasted.NotHereError: (503, "unavailable"),
    pasted.PastedError: (400, "bad_request"),
    path.UnknownStepError: (404, "not_found"),
    play.PlayConflict: (409, "conflict"), play.PlayError: (400, "bad_request"),
    work_queue.QueueFullError: (429, "too_many"), work_queue.JobError: (400, "bad_request"),
    state.FullError: (413, "full"),
}  # fmt: skip


class ApiError(Exception):
    """An error with a status, a contract error code and a message that is safe to show to the user."""

    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def error_body(code: str, message: str, until: datetime | None = None) -> dict:
    """`until` is the time from which it is worth trying again."""
    return {"error": {"code": code, "message": message} | ({"retry_at": state.iso(until)} if until else {})}


def _token_check(token: str | None):
    async def check(request: Request) -> None:
        if not token:
            return
        header = request.headers.get("authorization", "")
        scheme, _, given = header.partition(" ")
        if scheme.lower() != "bearer" or not secrets.compare_digest(given.strip().encode(), token.encode()):
            raise ApiError(401, "unauthorized", "A valid access token is required.")

    return check


WriteId = Annotated[str, Field(min_length=1, max_length=120)]  # a result sent again under the same id is kept once


class AttemptIn(BaseModel):
    id: WriteId | None = None
    set_id: str | None = None
    puzzle_id: str = Field(min_length=1, max_length=200)
    result: Literal["solved", "good", "failed", "skipped"]
    first_try: StrictBool
    mistakes: int = Field(ge=0, le=1000)
    hints: int = Field(ge=0, le=1000)
    ms: int = Field(ge=0, le=86_400_000)


class LessonProgressIn(BaseModel):
    id: WriteId | None = None
    lesson_id: str = Field(min_length=1, max_length=120)
    line_id: str = Field(min_length=1, max_length=20)
    mistakes: int = Field(ge=0, le=1000)
    completed: StrictBool


def create_app(claude_status=None, chat_router: APIRouter | None = None, lifespan=None) -> FastAPI:
    """Build the app. `claude_status` says how the coach is, for `/health`; `chat_router` adds the chat endpoints."""
    token = os.environ.get("CHESS_COACH_TOKEN") or None
    hosted = config.hosted()
    if hosted:
        from chess_coach import signin

        signin.check_settings()
    else:
        config.coaching()  # a wrong setting stops the start and says what is wrong
    app = FastAPI(
        title="Chess Coach", version=__version__, docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan
    )
    state.init()

    @app.exception_handler(ApiError)
    async def api_error(_: Request, err: ApiError) -> JSONResponse:
        return JSONResponse(error_body(err.code, err.message), status_code=err.status)

    def refuse(status: int, code: str):
        async def answer(_: Request, err: Exception) -> JSONResponse:
            until = None
            if isinstance(err, accounts_store.WaitError | work_queue.QueueFullError):
                until = datetime.fromtimestamp(err.retry_at, UTC)
            elif isinstance(err, endpoints.SlowDownError):
                until = datetime.now(UTC) + timedelta(seconds=SLOW_DOWN_SECONDS)
            return JSONResponse(error_body(code, str(err), until), status_code=status)

        return answer

    for refusal, told in REFUSALS.items():
        app.add_exception_handler(refusal, refuse(*told))

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, err: StarletteHTTPException) -> JSONResponse:
        code = CODES.get(err.status_code, "internal" if err.status_code >= 500 else "bad_request")
        message = {404: "There is nothing at this address.", 405: "That method is not allowed here."}.get(
            err.status_code, "The request could not be handled."
        )
        return JSONResponse(error_body(code, message), status_code=err.status_code)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, err: RequestValidationError) -> JSONResponse:
        first = err.errors()[0] if err.errors() else {}
        where = ".".join(str(p) for p in first.get("loc", []) if p != "body") or "request"
        msg = f"The request is not valid: {where}: {first.get('msg', 'invalid value')}."
        return JSONResponse(error_body("bad_request", msg), status_code=400)

    @app.exception_handler(db.DatabaseMissingError)
    async def missing_db(_: Request, err: db.DatabaseMissingError) -> JSONResponse:
        return JSONResponse(error_body("unavailable", "The data is not ready yet. Run the pipeline first."), 503)

    @app.exception_handler(duckdb.IOException)
    async def busy_db(_: Request, err: duckdb.IOException) -> JSONResponse:
        log.warning("database busy: %s", err)
        return JSONResponse(error_body("unavailable", "The data is being refreshed. Try again in a moment."), 503)

    @app.exception_handler(stockfish.EngineFailedError)
    async def no_engine(_: Request, err: stockfish.EngineFailedError) -> JSONResponse:
        return JSONResponse(error_body("unavailable", str(err), getattr(err, "until", None)), 503)

    async def storage_away(_: Request, err: Exception) -> JSONResponse:
        log.warning("the storage did not answer: %s", err or type(err).__name__)
        return JSONResponse(error_body("unavailable", "The games on this site cannot be reached. Try again soon."), 503)

    # Whatever else goes out through httpx sees to its own errors.
    for away in (published.NotPublishedError, supabase.StorageError, httpx.HTTPError):
        app.add_exception_handler(away, storage_away)

    if config.shared_state():
        from chess_coach import postgres

        @app.exception_handler(postgres.UnavailableError)
        async def state_away(_: Request, err: Exception) -> JSONResponse:
            log.warning("the state database did not answer: %s", type(err).__name__)
            return JSONResponse(error_body("unavailable", "Your saved work cannot be reached. Try again soon."), 503)

    @app.exception_handler(Exception)
    async def internal(request: Request, err: Exception) -> JSONResponse:
        log.exception("unhandled error", exc_info=err)
        code = await run_in_threadpool(errors.keep_of, request, err)
        said = errors.with_code("Something went wrong on the server.", code)
        return JSONResponse(error_body("internal", said), status_code=500)

    players.more()  # a list that cannot be read stops the start, not each request
    app.add_middleware(players.Choose)
    if hosted:
        app.add_middleware(signin.Gate)
        app.include_router(signin.router(), prefix="/api")

    @app.get("/api/health")
    def health(request: Request, counts: bool = False) -> dict:
        """A browser waits for this on a first visit, so nothing is counted or fetched here that was not asked for."""
        who = accounts_store.session(request.cookies.get(signin.COOKIE)) if hosted else None
        inside = not hosted or who is not None
        counted, here = None, []
        with accounts_store.acting_as(who) if who else contextlib.nullcontext():
            if not hosted or (who and who.account.owner):  # the usual player is the owner's
                with config.playing_as(None):
                    if hosted:
                        with contextlib.suppress(published.NotPublishedError):  # the counts say there is nothing yet
                            published.ensure() if counts else published.ensure_shared()
                    counted = queries.counts() if counts else None
            if inside:
                here = players.listed()
        return {
            "ok": True,
            "version": __version__,
            "build": build.current(),
            "claude": claude_status() if claude_status else "unavailable",
            "hosted": hosted,
            "signed_in": inside,
            "session_ends": queries.iso_from_seconds(who.ends) if who else None,
            "account": signin.about(who) if who else None,
            "players": here,
            "counts": counted,
        }

    api = APIRouter(prefix="/api", dependencies=[Depends(_token_check(token))])

    @api.get("/profile")
    def profile() -> dict:
        return queries.profile()

    @api.get("/puzzle-sets")
    def puzzle_sets() -> dict:
        return {"sets": state.list_sets()}

    @api.get("/puzzle-sets/{set_id}")
    def puzzle_set(set_id: str) -> dict:
        found = queries.puzzle_set(set_id)
        if found is None:
            raise ApiError(404, "not_found", f"Puzzle set {set_id} does not exist.")
        return found | {"puzzles": so_far.with_games(found["puzzles"])}

    @api.post("/attempts")
    def attempts(body: AttemptIn) -> dict:
        if body.first_try and body.result != "solved":
            raise ApiError(400, "bad_request", "first_try can only be true for a solved puzzle.")
        if body.set_id is not None:
            if state.get_set_summary(body.set_id) is None:
                raise ApiError(404, "not_found", f"Puzzle set {body.set_id} does not exist.")
            if body.puzzle_id not in {p["id"] for p in state.get_set_items(body.set_id)}:
                raise ApiError(400, "bad_request", f"Puzzle {body.puzzle_id} is not in set {body.set_id}.")
        state.record_attempt(
            body.puzzle_id, body.result, body.first_try, body.mistakes, body.hints, body.ms, body.set_id, body.id
        )
        return {"ok": True}

    @api.get("/lessons")
    def lesson_list() -> dict:
        return {"lessons": state.list_lessons()}

    @api.get("/lessons/{lesson_id}")
    def lesson(lesson_id: str) -> dict:
        found = lessons.read(lesson_id)
        if found is None:
            raise ApiError(404, "not_found", f"Lesson {lesson_id} does not exist.")
        return found

    @api.post("/lesson-progress")
    def lesson_progress(body: LessonProgressIn) -> dict:
        found = state.get_lesson(body.lesson_id)
        if found is None:
            raise ApiError(404, "not_found", f"Lesson {body.lesson_id} does not exist.")
        if body.line_id not in {ln["id"] for ln in found["lines"]}:
            raise ApiError(400, "bad_request", f"Line {body.line_id} is not in lesson {body.lesson_id}.")
        state.record_drill(body.lesson_id, body.line_id, body.mistakes, body.completed, body.id)
        return {"ok": True}

    api.include_router(desktop.router())
    api.include_router(players_api.router())
    api.include_router(encyclopedia.router())
    api.include_router(notes_api.router())
    api.include_router(heard_api.router())
    api.include_router(errors.router())
    api.include_router(path_api.router())
    api.include_router(threads_api.router())
    if chat_router is not None:
        api.include_router(chat_router)
    app.include_router(api)
    return app

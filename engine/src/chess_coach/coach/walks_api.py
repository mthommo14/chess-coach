"""The lessons on the board over HTTP: /api/walks in docs/api.md. No model is called."""

from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from chess_coach import knowledge, openings, path
from chess_coach.api import ApiError
from chess_coach.coach import plan, walks

How = Literal["together", "you_play", "watch"]
Move = Annotated[str, Field(min_length=2, max_length=12)]


class LineIn(BaseModel):
    fen: str = Field(min_length=10, max_length=120)
    moves: list[Move] = Field(min_length=1, max_length=plan.MOST_MOVES)
    title: str = Field(min_length=1, max_length=80)


class WalkIn(BaseModel):
    opening: str | None = Field(default=None, max_length=200)
    note: str | None = Field(default=None, max_length=120)
    line: LineIn | None = None
    step: str | None = Field(default=None, max_length=60)
    how: How = "together"
    side: Literal["white", "black"] | None = None
    session_id: str | None = Field(default=None, max_length=100)


class GoIn(BaseModel):
    to: Literal["next", "back", "again", "start", "pause"] | None = None
    part: str | None = Field(default=None, max_length=20)
    how: How | None = None


class TryIn(BaseModel):
    move: Move


class HelpIn(BaseModel):
    show: bool = False


def router() -> APIRouter:
    routes = APIRouter()

    @routes.post("/walks")
    def start(body: WalkIn) -> dict:
        if sum(x is not None for x in (body.opening, body.note, body.line, body.step)) != 1:
            raise ApiError(400, "bad_request", "Send exactly one of opening, note, line and step.")
        return walks.start(_plan(body), body.how, body.session_id)

    @routes.get("/walks")
    def listed() -> dict:
        return {"walks": walks.summaries()}

    @routes.get("/walks/{walk_id}")
    def read(walk_id: str) -> dict:
        return _doing(walks.view, walk_id)

    @routes.post("/walks/{walk_id}/go")
    def go(walk_id: str, body: GoIn) -> dict:
        return _doing(walks.go, walk_id, body.to, body.part, body.how)

    @routes.post("/walks/{walk_id}/try")
    def attempt(walk_id: str, body: TryIn) -> dict:
        return _doing(walks.attempt, walk_id, body.move)

    @routes.post("/walks/{walk_id}/help")
    def clue(walk_id: str, body: HelpIn) -> dict:
        return _doing(walks.help, walk_id, body.show)

    return routes


def _plan(body: WalkIn) -> dict:
    try:
        if body.line:
            return plan.of_line(body.line.fen, body.line.moves, body.line.title, body.side)
        if body.opening is not None:
            return plan.of_opening(plan.find_opening(body.opening), body.side)
        if body.step is not None:
            return plan.of_boards(path.step(body.step))
        note = knowledge.notes().get(body.note or "")
        if note is None:
            raise plan.PlanError(f"There is no note {body.note}.")
        return plan.of_note(note, body.side)
    except plan.PlanError as err:
        raise ApiError(*((400, "bad_request") if body.line else (404, "not_found")), str(err)) from err
    except openings.BookMissingError as err:
        raise ApiError(503, "unavailable", str(err)) from err


def _doing(what, *args) -> dict:
    try:
        return what(*args)
    except walks.UnknownWalkError as err:
        raise ApiError(404, "not_found", str(err)) from err
    except walks.WalkError as err:
        raise ApiError(400, "bad_request", str(err)) from err

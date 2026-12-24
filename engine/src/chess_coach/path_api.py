"""What to learn next, over HTTP: /api/path in docs/api.md, and the games against Stockfish the app played itself."""

from typing import Annotated, Literal

from fastapi import APIRouter, Path
from pydantic import Field, StrictBool

from chess_coach import path, play
from chess_coach.desktop import Body

GameId = Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{1,80}$")]
Uci = Annotated[str, Field(min_length=4, max_length=5)]


class SkipIn(Body):
    skipped: StrictBool


class PlayedIn(Body):
    fen: str = Field(max_length=120)
    color: Literal["white", "black"]
    level: int = Field(ge=1, le=max(play.LEVELS))
    moves: list[Uci] = Field(max_length=1000)
    resigned: StrictBool = False


def router() -> APIRouter:
    routes = APIRouter()

    @routes.get("/path")
    def read() -> dict:
        return path.current()

    @routes.patch("/path/{step_id}")
    def skip(step_id: str, body: SkipIn) -> dict:
        path.skip(step_id, body.skipped)
        return path.current()

    @routes.put("/practice-games/{game_id}")
    def keep(game_id: GameId, body: PlayedIn) -> dict:
        return play.keep(game_id, body.fen, body.color, body.level, body.moves, body.resigned)

    return routes

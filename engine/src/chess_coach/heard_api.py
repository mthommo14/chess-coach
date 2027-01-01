"""What the player says about what they were told: whether an answer of the coach helped, was wrong, or was not what
they asked, and that a puzzle, the label of a move or a pattern is wrong.

The first is kept in the row of `chat_history` that has the question and the answer, and is deleted with the
conversation: `PUT /api/chat/{session_id}/turns/{turn}/heard` in docs/api.md. The second is kept in `said_wrong`, with
the position, the game and what the app said as they are now, because the next look at the games can change them:
`POST /api/said-wrong`. The coach never reads either: `chess-coach heard` does (`heard.py`), on the computer of whoever
looks after the coach.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Path
from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from chess_coach import classify, pictures, queries, review, state
from chess_coach.words import numbered, one_name

LONGEST = 300  # characters: one line
Turn = Annotated[int, Path(ge=1, lt=2**63)]


class HeardIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    verdict: Literal["helped", "wrong", "missed"] | None
    words: str | None = Field(None, max_length=LONGEST)


class _WrongIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    words: Annotated[str, Field(max_length=LONGEST), AfterValidator(one_name), Field(min_length=1)]


class WrongPuzzleIn(_WrongIn):
    kind: Literal["puzzle"]
    set_id: str = Field(max_length=120)
    puzzle_id: str = Field(max_length=200)

    def about(self) -> dict | None:
        """As the player was shown it, which is in the same reading of its set as the app's."""
        shown = queries.puzzle_set(self.set_id) or {"puzzles": []}
        found = next((p for p in shown["puzzles"] if p["id"] == self.puzzle_id), None)
        if found is None:
            return None
        game = found.get("game") or {}
        return {
            "puzzle": self.puzzle_id, "set": self.set_id, "game": game.get("id"), "address": game.get("url"),
            "position": found["fen"], "answer": " ".join(m["san"] for m in found.get("solution") or []) or None,
            "also counts": ", ".join(m["san"] for m in found.get("acceptable") or []) or None,
            "it says": found.get("explanation"),
        }  # fmt: skip


class WrongLabelIn(_WrongIn):
    kind: Literal["label"]
    game_id: str = Field(max_length=120)
    ply: int = Field(ge=1, le=2000)

    def about(self) -> dict | None:
        return _move(self.game_id, self.ply)


class WrongPatternIn(_WrongIn):
    kind: Literal["pattern"]
    pattern: str = Field(max_length=60)

    def about(self) -> dict | None:
        """With the newest move it was found in, which is the one the page shows."""
        found = pictures.of_mistakes().get(self.pattern)
        if found is None:
            return None
        move = _move(found["newest"]["game_id"], found["newest"]["ply"]) or {}
        return {"pattern": classify.PATTERNS[self.pattern][0]} | move


WrongIn = Annotated[WrongPuzzleIn | WrongLabelIn | WrongPatternIn, Field(discriminator="kind")]


def _move(game_id: str, ply: int) -> dict | None:
    """A move of a reviewed game with its label, and the position it was played in."""
    try:
        game = review.review(game_id)
    except review.UnknownGameError:
        return None
    move = next((m for m in game["moves"] if m["ply"] == ply), None)
    return move and {
        "game": game_id, "address": game["url"], "position": move["fen_before"],
        "move": numbered(move["fen_before"], [move["uci"]]), "label": move["label"], "mark": move["mark"],
        "best": move["best"], "it says": move["comment"],
    }  # fmt: skip


def router() -> APIRouter:
    from chess_coach.api import ApiError

    routes = APIRouter()

    @routes.post("/said-wrong")
    def said_wrong(body: WrongIn) -> dict:
        about = body.about()
        if about is None:
            raise ApiError(404, "not_found", "What this is about is not there any more.")
        state.say_wrong(body.kind, body.words, about)
        return {"ok": True}

    @routes.put("/chat/{session_id}/turns/{turn}/heard")
    def keep(session_id: str, turn: Turn, body: HeardIn) -> dict:
        words = one_name(body.words or "") or None
        if not state.hear_about_turn(session_id, turn, body.verdict, words):
            raise ApiError(404, "not_found", "That answer is not there any more.")
        return {"heard": {"verdict": body.verdict, "words": words} if body.verdict else None}

    return routes

"""The threads of the web app with their boards, so that a player finds the same ones on every device: /api/threads in
docs/api.md. The words of a conversation are not in them (`coach/router.py` has those).

A device keeps its threads itself and never waits for this. The server counts the changes of all threads together, and
a device says which change of a thread it knew when it changed it. When somebody else has changed it since, nothing is
kept and the device gets theirs, puts the two together and sends that. What is in a thread only the app knows.
"""

import json
import time
from typing import Annotated, Any

from fastapi import APIRouter, Path, Query, Response
from pydantic import BaseModel, ConfigDict, Field

from chess_coach import state

LARGEST = 256_000  # characters of one thread: a long one has about 20,000, and more with many practice games
MOST = 1000  # threads of one player, as many as the list of conversations shows
PART = 1_000_000  # characters in one answer, unless a single thread has more
_NUMBERS = 2**31  # what the database can count to

Name = Annotated[str, Path(pattern=r"^[A-Za-z0-9_-]{1,80}$")]


class ThreadIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rev: int = Field(ge=0, lt=_NUMBERS)
    age: int = Field(ge=0, lt=2**53)
    thread: dict[str, Any]


def _told(row: dict) -> dict:
    """As the app gets it. How long ago it was changed, because the clocks of two devices are not the same."""
    text = row["thread_json"]
    return {
        "id": row["id"], "rev": row["rev"], "age": max(0, round((time.time() - row["changed_at"]) * 1000)),
        "thread": json.loads(text) if text else None,
    }  # fmt: skip


def _answer(body: dict) -> Response:
    """With everything beyond ASCII written out: a browser can cut a text in the middle of a character, and such a half
    has no place in UTF-8."""
    return Response(json.dumps(body), media_type="application/json")


def router() -> APIRouter:
    from chess_coach.api import ApiError

    routes = APIRouter()

    @routes.get("/threads")
    def changed(since: Annotated[int, Query(ge=0, lt=_NUMBERS)] = 0) -> Response:
        rows, newest = state.changed_threads(since, PART)
        more = bool(rows) and rows[-1]["rev"] < newest
        return _answer({"threads": [_told(r) for r in rows], "rev": newest, "more": more})

    @routes.put("/threads/{name}")
    def keep(name: Name, body: ThreadIn) -> Response:
        try:
            text = json.dumps(body.thread, separators=(",", ":"), allow_nan=False)
        except ValueError as err:
            raise ApiError(400, "bad_request", "This thread has a number that is none.") from err
        if len(text) > LARGEST:
            raise ApiError(400, "bad_request", "This thread is too large to be kept on the server.")
        rev, theirs = state.keep_thread(name, body.rev, text, time.time() - body.age / 1000, MOST)
        if rev is None:
            raise ApiError(400, "bad_request", f"There are {MOST} threads here already. Delete one first.")
        return _answer({"rev": rev, "theirs": theirs and _told(theirs)})

    @routes.delete("/threads/{name}")
    def delete(name: Name) -> dict:
        rev = state.delete_thread(name)
        if rev is None:
            raise ApiError(404, "not_found", "That thread is not on the server.")
        return {"rev": rev}

    return routes

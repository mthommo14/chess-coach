"""The list of the player's conversations, and what they do with one as a whole: name it, give it a colour, delete it
and bring it back (`GET /api/chats` and its neighbours in docs/api.md). `coach/router.py` has what happens inside one.
"""

import asyncio
import logging
from collections.abc import Iterator
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, Field

from chess_coach import aigame, config, players, review, state
from chess_coach.api import ApiError
from chess_coach.coach import typed
from chess_coach.coach.chat import forget_claudes
from chess_coach.pictures import after, picture

log = logging.getLogger("chess_coach.chats")

MOST_LISTED = 100
FIRST_WORDS = 200  # characters of what the player said first
TIDY = 3600.0  # seconds between two times that deleted ones are erased on the player's own computer
FIRST_TIDY = 60.0  # and from the start to the first of them, because a start has enough to do

# The parts of a `BoardState` that name what it is about, and what they are called in the list.
_PARTS = (("walk", "id", "walk"), ("puzzle", "set_id", "puzzles"), ("lesson", "lesson_id", "lesson"),
          ("game", "game_id", "game"))  # fmt: skip


# ---------- what a conversation shows ----------


def _shown(event: str, data: dict) -> dict | None:
    """What an event of the answer put on the board."""
    if event == "play":
        return picture(data["fen"], data["color"])
    if event != "board":
        return None
    if data["kind"] == "line":
        return after(data["fen"], _ucis(data["moves"][: data.get("point")]), data["orientation"])
    lead = data.get("lead")
    last = after(lead["fen"], _ucis(lead["moves"]), data["orientation"])["last_move"] if lead else None
    return picture(data["fen"], data["orientation"], last)


def _ucis(moves: list[dict]) -> list[str]:
    return [m["uci"] for m in moves]


def _sent(board: dict) -> dict:
    """What the player had on the board, which is not the end of its moves when they had stepped back."""
    on_screen = board["fen"].split()[:2]
    for n in range(len(board["moves"]), 0, -1):
        found = after(board["start_fen"], _ucis(board["moves"][:n]), board["orientation"])
        if found["fen"].split()[:2] == on_screen:
            return found | {"fen": board["fen"]}
    return picture(board["fen"], board["orientation"])


def _newest_board(turns: list[dict]) -> dict | None:
    for turn in reversed(turns):
        for event in reversed(turn["events"]):
            if shown := _shown(event["event"], event["data"]):
                return shown
        if turn["board"]:
            return _sent(turn["board"])
    return None


def _subjects(turns: list[dict]) -> Iterator[tuple[str, str]]:
    """What each turn was about, and what its answer opened: (kind, id)."""
    for turn in turns:
        for part, key, kind in _PARTS:
            if found := ((turn["board"] or {}).get(part) or {}).get(key):
                yield kind, found
        for event in turn["events"]:
            name, data = event["event"], event["data"]
            if name == "board" and data.get("walk"):
                yield "walk", data["walk"]["id"]
            elif name == "puzzle_set":
                yield "puzzles", data["set"]["id"]
            elif name == "lesson":
                yield "lesson", data["lesson"]["id"]


def _about(subject: tuple[str, str], titles: dict[tuple[str, str], str]) -> dict:
    kind, found = subject
    title = titles.get(subject)
    if kind == "game" and title is None and (played := aigame.find(found)):
        kind = "ai_game"
        title = f"{aigame.name(played['white']['id'])} against {aigame.name(played['black']['id'])}"
    return {"kind": kind, "id": found, "title": title}


def _summaries(rows: list[dict]) -> list[dict]:
    turns = state.turns_of([r["session_id"] for r in rows])
    first = {session_id: next(_subjects(said), None) for session_id, said in turns.items()}
    games = review.titles([subject[1] for subject in first.values() if subject and subject[0] == "game"])
    titles = state.titles([s for s in first.values() if s]) | {("game", i): title for i, title in games.items()}
    out = []
    for r in rows:
        said, subject = turns[r["session_id"]], first[r["session_id"]]
        out.append({
            "session_id": r["session_id"], "name": r["name"], "color": r["color"],
            "message": typed.in_words(said[0]["message"])[:FIRST_WORDS],
            "about": _about(subject, titles) if subject else None,
            "board": _newest_board(said), "turns": len(said), "status": said[-1]["status"],
            "started_at": r["created_at"], "used_at": said[-1]["created_at"],
        })  # fmt: skip
    return out


# ---------- the API ----------


class ChatChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(None, max_length=80)
    color: str | None = Field(None, pattern=r"^[a-z]{1,20}$")


def _forget() -> None:
    """Erase what the player at hand has deleted and can no longer bring back."""
    forget_claudes(state.forget_chats(state.too_late()))


def _forget_everybodys() -> None:
    for who in players.everyone():
        with config.playing_as(who):
            try:
                if config.state_db().exists():
                    _forget()
            except Exception:
                log.exception("the deleted conversations of %s are not erased yet", who.id if who else players.USUAL)


async def keep_forgetting() -> None:
    """Erase what anybody here has deleted, also when they never look at the list again. For the hosted copy its worker
    does that."""
    await asyncio.sleep(FIRST_TIDY)
    while True:
        try:
            await asyncio.to_thread(_forget_everybodys)
        except Exception:
            log.exception("deleted conversations are not erased yet")
        await asyncio.sleep(TIDY)


def router(manager) -> APIRouter:
    """`manager` is the `ChatManager`, which knows what is being answered."""
    routes = APIRouter()

    async def told(rows: list[dict]) -> list[dict]:
        chats = await asyncio.to_thread(_summaries, rows)
        for chat in chats:
            # The answer may have ended meanwhile, or the program that wrote it has.
            if chat["status"] == "running" and (now := await manager.read(chat["session_id"])):
                chat["status"] = now["turns"][-1]["status"]
        return chats

    def unknown(session_id: str) -> ApiError:
        return ApiError(404, "not_found", f"Conversation {session_id} does not exist.")

    async def one(session_id: str) -> dict:
        chats = await told(await asyncio.to_thread(state.list_chats, 1, session_id=session_id))
        if not chats:
            raise unknown(session_id)
        return chats[0]

    @routes.get("/chats")
    async def listed(
        limit: Annotated[int, Query(ge=1, le=MOST_LISTED)] = 50, before: Annotated[int | None, Query(ge=1)] = None
    ) -> dict:
        await asyncio.to_thread(_forget)
        rows = await asyncio.to_thread(state.list_chats, limit + 1, before)
        older = len(rows) > limit
        return {"chats": await told(rows[:limit]), "next": str(rows[limit - 1]["last_turn"]) if older else None}

    @routes.patch("/chat/{session_id}")
    async def change(session_id: str, body: ChatChange) -> dict:
        changes = body.model_dump(exclude_unset=True)
        if "name" in changes:
            changes["name"] = " ".join((changes["name"] or "").split()) or None
        await asyncio.to_thread(state.change_chat, session_id, **changes)
        return await one(session_id)

    @routes.delete("/chat/{session_id}")
    async def delete(session_id: str) -> dict:
        if not await asyncio.to_thread(state.delete_chat, session_id):
            raise unknown(session_id)
        await manager.interrupt(session_id)
        return {"ok": True}

    @routes.post("/chat/{session_id}/restore")
    async def restore(session_id: str) -> dict:
        await asyncio.to_thread(state.restore_chat, session_id, state.too_late())
        return await one(session_id)

    return routes

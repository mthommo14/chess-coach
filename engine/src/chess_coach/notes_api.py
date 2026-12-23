"""What the coach keeps about the player, for the player to read and to delete: /api/notes in docs/api.md."""

from fastapi import APIRouter

from chess_coach import state, training_plan

SHOWN = ("id", "kind", "text", "created_at")


def router() -> APIRouter:
    from chess_coach.api import ApiError

    routes = APIRouter()

    @routes.get("/notes")
    def read() -> dict:
        return {
            "plan": training_plan.current(),
            "notes": [{k: note[k] for k in SHOWN} for note in state.list_memory(limit=200)],
        }

    @routes.delete("/notes/{note_id}")
    def delete(note_id: str) -> dict:
        if not (state.delete_plan(note_id) or state.delete_memory(note_id)):
            raise ApiError(404, "not_found", "That note is not there any more.")
        return {"ok": True}

    return routes

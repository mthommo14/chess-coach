"""Everything a player can have saved, with a word of theirs in every free text."""

import json
import time

import pytest

from chess_coach import config, pasted, play, state, training_plan
from chess_coach.coach import plan, walks
from tests import world


def fill(key: str, word: str) -> dict:
    """Save it for the player `config.playing_as` names. Returns the ids they got, which never hold the word."""
    puzzle = {"id": "mine:1:7:missed_chance", "fen": world.FEN, "orientation": "white", "source": "mine",
              "themes": ["mateIn1"], "rating": 900}  # fmt: skip
    made = state.create_set(f"{word} set", f"{word} reason", [puzzle])
    state.record_attempt(puzzle["id"], "failed", False, 1, 0, 900, made["id"])
    lesson_id = f"les_{key}"
    state.create_lesson(lesson_id, {
        "title": f"{word} lesson", "opening": {"name": "Italian Game", "eco": "C50"}, "side": "white", "intro": word,
        "lines": [{"id": "l1", "name": f"{word} line", "moves": []}], "links": [],
    }, None, None)  # fmt: skip
    with pytest.MonkeyPatch.context() as then:  # so long ago that it is due again, and progress names it
        then.setattr(state, "now_iso", lambda: "2026-01-05T03:00:00Z")
        state.record_drill(lesson_id, "l1", 1, True)
    state.save_chat_session(f"chat_{key}", None)
    turn = state.add_chat_turn(f"chat_{key}", f"{word} question", None)
    state.end_chat_turn(turn, "done", [])
    note = state.add_memory("goal", f"{word} goal")
    later = time.time() + 3600  # its age is told, and stays 0 while the test runs
    state.keep_thread("thread", 0, json.dumps({"name": f"{word} thread"}), later, 1)
    training_plan.keep(f"{word} plan", [word])
    state.say_wrong("pattern", f"{word} is wrong", {"position": world.FEN})
    job, _ = state.add_job("game", {"game_id": word})
    state.update_job(job["id"], status="done")
    walk = walks.start(plan.of_line(world.START, ["e2e4", "e7e5"], f"{word} walk", "white"), "together", None)
    ids = {"walk": walk["id"], "set": made["id"], "lesson": lesson_id, "game": "1", "job": job["id"],
           "chat": f"chat_{key}", "note": note["id"], "plan": state.current_plan()["id"],
           "sim": play.start(world.START, None, None, "white", 1)["id"]}  # fmt: skip
    if not config.hosted():
        game = f'[White "{word}"]\n[Black "{word}s friend"]\n\n1. e4 e5 1-0'
        ids["pasted"] = pasted.keep(game, "white", True)
    return ids

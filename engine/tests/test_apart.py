"""Nothing of one player shows up at another: every address of the API, for players from the settings and from the app.

`OWN` says how to ask for each address that is about a player. An address that is in neither list fails the first test,
so whoever adds one has to say which it is, and then the second one looks through its answers.
"""

import json
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.openapi.utils import get_openapi

from chess_coach import config, library, openings, pasted, play, players, review, state, training_plan
from chess_coach.coach import plan, walks
from tests import world

# The same for everyone. Who plays on this computer, and who was removed, is nobody's own either.
SHARED = {
    "/api/health", "/api/steps", "/api/ai-players", "/api/ai-games", "/api/ai-games/{game_id}",
    "/api/encyclopedia", "/api/encyclopedia/search", "/api/encyclopedia/{topic}/{name}",
    "/api/players/removed",
}  # fmt: skip
OWN = {
    "/api/profile": {}, "/api/puzzle-sets": {}, "/api/puzzle-sets/{set_id}": {"set_id": "set"}, "/api/lessons": {},
    "/api/lessons/{lesson_id}": {"lesson_id": "lesson"}, "/api/games": {}, "/api/games/{game_id}": {"game_id": "game"},
    "/api/jobs": {}, "/api/jobs/{job_id}": {"job_id": "job"}, "/api/progress": {}, "/api/strength": {},
    "/api/brilliant": {}, "/api/player": {}, "/api/chat/{session_id}": {"session_id": "chat"},
    "/api/chats": {}, "/api/walks": {}, "/api/walks/{walk_id}": {"walk_id": "walk"}, "/api/path": {},
    "/api/training-options": {}, "/api/training-starts": {}, "/api/notes": {}, "/api/threads": {},
}  # fmt: skip
WORDS = {"main": "Quokka", "friend": "Numbat", "added": "Bilby"}


def _fill(who: str) -> dict:
    """Games and saved work whose every free text has this player's word in it, and the ids they got."""
    word = WORDS[who]
    puzzle = {"id": "mine:1:7:missed_chance", "fen": world.FEN, "orientation": "white"}
    made = state.create_set(f"{word} set", f"{word} reason", [puzzle])
    state.record_attempt(puzzle["id"], "failed", False, 1, 0, 900, made["id"])
    lesson_id = f"les_{word}"
    state.create_lesson(lesson_id, {
        "title": f"{word} lesson", "opening": {"name": "Italian Game", "eco": "C50"}, "side": "white", "intro": word,
        "lines": [{"id": "l1", "name": f"{word} line", "moves": []}], "links": [],
    }, None, None)  # fmt: skip
    with pytest.MonkeyPatch.context() as then:  # so long ago that it is due again, and progress names it
        then.setattr(state, "now_iso", lambda: "2026-01-05T03:00:00Z")
        state.record_drill(lesson_id, "l1", 1, True)
    state.save_chat_session(f"chat_{word}", None)
    turn = state.add_chat_turn(f"chat_{word}", f"{word} question", None)
    state.end_chat_turn(turn, "done", [])
    state.add_memory("goal", f"{word} goal")
    later = time.time() + 3600  # its age is told, and stays 0 while the test runs
    state.keep_thread("thread", 0, json.dumps({"name": f"{word} thread"}), later, 1)
    training_plan.keep(f"{word} plan", [word])
    job, _ = state.add_job("game", {"game_id": word})
    game = pasted.keep(f'[White "{word}"]\n[Black "{word}s friend"]\n\n1. e4 e5 1-0', "white", True)
    walk = walks.start(plan.of_line(world.START, ["e2e4", "e7e5"], f"{word} walk", "white"), "together", None)
    return {"walk": walk["id"], "set": made["id"], "lesson": lesson_id, "game": "1", "job": job["id"],
            "chat": f"chat_{word}", "sim": play.start(world.START, None, None, "white", 1)["id"],
            "pasted": game}  # fmt: skip


@pytest.fixture
def three(built, tmp_path_factory, monkeypatch, chat_client):
    """The usual player, one from the settings and one who was added in the app, each with their own opponents."""
    monkeypatch.setenv("CHESS_COACH_PLAYER_NAME", WORDS["main"])
    folder = tmp_path_factory.mktemp("friend")
    one = {"id": "friend", "username": "numbat", "name": WORDS["friend"], "data": str(folder)}
    monkeypatch.setenv("CHESS_COACH_MORE_PLAYERS", json.dumps([one]))
    openings.openings_dir().mkdir()
    for part in openings.PARTS:
        (openings.openings_dir() / f"{part}.tsv").write_text("eco\tname\tpgn\nC20\tKings Pawn Game\t1. e4 e5\n")
    openings.import_book()
    found = {"main": None, "friend": players.find("friend"), "added": players.add(None, WORDS["added"], "club")}
    ids = {}
    for who, player in found.items():
        with config.playing_as(player):
            world.build(config.data_dir(), opponent=f"{WORDS[who]}_", outcome="W" if who == "main" else "L")
            ids[who] = _fill(who)
    return chat_client, {who: (player.id if player else players.USUAL) for who, player in found.items()}, ids


def _addresses(app) -> dict[str, list[str]]:
    return {path: list(ways) for path, ways in get_openapi(title="", version="0", routes=app.routes)["paths"].items()}


def test_every_address_that_answers_is_said_to_be_shared_or_a_players_own(chat_client):
    asked = {path for path, ways in _addresses(chat_client.app).items() if "get" in ways}
    unsaid = asked - SHARED - set(OWN)
    assert not unsaid, f"Say in tests/test_apart.py whether these are about a player: {sorted(unsaid)}"


def _answers(client, player_id: str, ids: dict) -> dict[str, str]:
    here = _addresses(client.app)
    out = {}
    for path, needed in OWN.items():
        if path not in here:
            continue
        address = path.format(**{name: ids[kind] for name, kind in needed.items()})
        reply = client.get(address, headers={players.HEADER: player_id})
        assert reply.status_code in (200, 400), (
            address,
            reply.text,
        )  # 400: a practice game with nothing to compare yet
        out[path] = reply.text
    return out


def _nothing_of_others(who: str, answers: dict[str, str]) -> None:
    for path, text in answers.items():
        for other, word in WORDS.items():
            assert other == who or word.lower() not in text.lower(), (who, path, other)


def test_no_address_tells_one_player_about_another(three):
    client, header, ids = three
    first = {who: _answers(client, header[who], ids[who]) for who in WORDS}
    for who, answers in first.items():
        _nothing_of_others(who, answers)
        about = {path for path, text in answers.items() if WORDS[who].lower() in text.lower()}
        expected = {"/api/puzzle-sets", "/api/lessons", "/api/games", "/api/games/{game_id}", "/api/progress",
                    "/api/player", "/api/jobs/{job_id}", "/api/chat/{session_id}", "/api/chats", "/api/walks",
                    "/api/walks/{walk_id}", "/api/notes", "/api/threads"}  # fmt: skip
        assert expected & set(answers) <= about, "or this would prove nothing"

    review._review.cache_clear()
    openings._index_cache.clear()

    def again(n: int) -> None:
        who = list(WORDS)[n % 3]
        _nothing_of_others(who, _answers(client, header[who], ids[who]))

    with ThreadPoolExecutor(6) as pool:
        list(pool.map(again, range(18)))


def test_an_id_from_another_player_finds_nothing(three):
    client, header, ids = three
    for who in WORDS:
        for other in WORDS:
            if other == who:
                continue
            for path, needed in OWN.items():
                name, kind = next(iter(needed.items()), (None, None))
                if name is None or kind == "game":  # two players can have played the same game
                    continue
                reply = client.get(path.format(**{name: ids[other][kind]}), headers={players.HEADER: header[who]})
                assert reply.status_code == 404 or WORDS[other] not in reply.text, (who, other, path)
            theirs = client.get(f"/api/games/{ids[other]['pasted']}", headers={players.HEADER: header[who]})
            assert theirs.status_code == 404


def test_what_one_player_changes_stays_with_them(three):
    client, header, ids = three
    before = {who: _answers(client, header[who], ids[who]) for who in ("main", "friend")}
    added = {players.HEADER: header["added"]}
    assert client.patch("/api/player", headers=added, json={"name": "Woylie", "level": "master"}).status_code == 200
    drill = {"lesson_id": ids["added"]["lesson"], "line_id": "l1", "mistakes": 0, "completed": True}
    assert client.post("/api/lesson-progress", headers=added, json=drill).status_code == 200
    for who in before:
        other = drill | {"lesson_id": ids[who]["lesson"]}
        assert client.post("/api/lesson-progress", headers=added, json=other).status_code == 404
    assert client.delete("/api/player", headers=added).status_code == 200
    assert {who: _answers(client, header[who], ids[who]) for who in before} == before


def test_what_one_player_has_tried_stays_with_them(three, monkeypatch):
    """A puzzle that one player tried is still fresh for another, and comes back only to the one who missed it."""
    client, header, _ = three
    library.index_brilliant(workers=1)

    def seen(who: str) -> tuple[dict, dict]:
        headers = {players.HEADER: header[who]}
        starts = client.get("/api/training-starts", headers=headers, params={"level": "strong"})
        return starts.json(), client.get("/api/training-options", headers=headers).json()["again"]

    before = {who: seen(who) for who in WORDS}
    assert before["main"][0] == before["friend"][0] == before["added"][0]
    theme, one = next(iter(before["friend"][0]["themes"].items()))
    with config.playing_as(players.find("friend")):
        monkeypatch.setattr(state, "now_iso", lambda: "2026-01-05T03:00:00Z")
        state.record_attempt(one["puzzle_id"], "failed", False, 1, 0, 900, None)
    after = {who: seen(who) for who in WORDS}
    assert after["friend"][0]["themes"].get(theme) != one
    assert after["friend"][1]["due"] == before["friend"][1]["due"] + 1
    assert {who: after[who] for who in ("main", "added")} == {who: before[who] for who in ("main", "added")}

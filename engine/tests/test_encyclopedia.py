"""The chess notes as the app gets them: browse, search, and one note with what goes with it."""

import pytest
from fastapi.testclient import TestClient

from chess_coach import api, knowledge, notesearch, openings, state

BOOK = (
    "eco\tname\tpgn\n"
    "B00\tKing's Pawn Game\t1. e4\n"
    "B10\tCaro-Kann Defense\t1. e4 c6\n"
    "B15\tCaro-Kann Defense: Alien Gambit\t1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Nf6 5. Ng5 h6 6. Nxf7\n"
    "B42\tSicilian Defense: Kan Variation\t1. e4 c5 2. Nf3 e6 3. d4 cxd4 4. Nxd4 a6\n"
    "C50\tItalian Game\t1. e4 e5 2. Nf3 Nc6 3. Bc4\n"
    "C55\tItalian Game: Two Knights Defense\t1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6\n"
)


@pytest.fixture
def client(built, monkeypatch):
    monkeypatch.delenv("CHESS_COACH_TOKEN", raising=False)
    with TestClient(api.create_app()) as c:
        yield c


@pytest.fixture
def book(client):
    openings.openings_dir().mkdir(parents=True, exist_ok=True)
    for volume in "abcde":
        rows = BOOK if volume == "a" else BOOK.splitlines(keepends=True)[0]
        (openings.openings_dir() / f"{volume}.tsv").write_text(rows, encoding="utf-8")
    openings.import_book()
    yield
    openings.book.cache_clear()


def test_every_note_can_be_browsed_and_opened(client):
    out = client.get("/api/encyclopedia").json()
    assert [t["id"] for t in out["topics"]] == list(knowledge.TOPICS)
    listed = [n for t in out["topics"] for n in t["notes"]]
    assert out["count"] == len(listed) == len(knowledge.notes())
    for summary in listed:
        note = client.get(f"/api/encyclopedia/{summary['id']}").json()
        assert summary.items() <= note.items() and note["text"]
        assert "Moves:" not in note["text"] and "## " not in note["text"]
        assert note["has_board"] == bool(note["boards"])
        for board in note["boards"]:
            assert board["verdict"] is None or board["answer"] is None


def test_a_list_shows_each_note_by_one_position(client):
    """What begins as every game does is told apart by where its moves lead."""
    listed = {n["id"]: n for t in client.get("/api/encyclopedia").json()["topics"] for n in t["notes"]}
    assert all(n["has_board"] == (n["board"] is not None) for n in listed.values())
    fork = client.get("/api/encyclopedia/tactics/fork").json()["boards"][0]
    assert listed["tactics/fork"]["board"] == {"fen": fork["start_fen"], "orientation": "white", "last_move": None}
    caro = listed["openings/caro-kann"]["board"]
    assert caro["orientation"] == "black" and caro["last_move"] is not None
    assert "Qxf7" in listed["mates/scholars-mate"]["board"]["last_move"]["san"]
    alike = [i for i, n in listed.items() if n["board"] and n["board"]["fen"].startswith("rnbqkbnr/pppppppp/8/8/8/8/")]
    assert alike == ["rules/taking-turns"]  # its board is about that very position


def test_a_note_comes_with_boards_puzzles_and_related_notes(client):
    note = client.get("/api/encyclopedia/games/opera-game").json()
    assert note["game"]["white"] == "Paul Morphy" and note["game"]["source"].startswith("https://")
    assert note["boards"][0]["moves"][0] == {"uci": "e2e4", "san": "e4"}
    assert note["boards"][-1]["verdict"] == "White mates in 2"
    assert all(set(r) == {"id", "topic", "title", "about", "level", "has_board", "board"} for r in note["related"])
    assert note["puzzles"] == [{"title": "Mate", "theme": "mate", "opening": None, "count": 3}]
    assert note["opening"] is None and note["lessons"] == []


def test_an_openings_note_is_seen_from_its_side_and_has_the_players_lessons(client):
    for lesson_id, name in (("les_1", "Caro-Kann Defense: Classical Variation"), ("les_2", "Italian Game")):
        lesson = {"title": "Mine", "opening": {"name": name, "eco": "B18"}, "side": "black", "intro": "", "lines": [],
                  "links": {}}  # fmt: skip
        state.create_lesson(lesson_id, lesson, None, None)
    note = client.get("/api/encyclopedia/openings/caro-kann").json()
    assert note["opening"]["name"] == "Caro-Kann Defense"
    assert {b["orientation"] for b in note["boards"]} == {"black"}
    assert [ls["id"] for ls in note["lessons"]] == ["les_1"]


def test_an_unknown_note_is_not_found(client):
    for path in ("openings/nothing", "nothing/fork", "tactics/..%2F..%2Fsecret"):
        assert client.get(f"/api/encyclopedia/{path}").status_code == 404


def test_the_search_takes_a_question_and_filters(client):
    def ask(query: str) -> dict:
        return client.get(f"/api/encyclopedia/search?{query}").json()

    out = ask("q=how does the horse move")
    assert out["notes"][0]["id"] == "pieces/knight" and len(out["notes"]) == 8 and out["openings"] == []
    assert ask("q=my horse gets trapped")["notes"][0]["title"] == "Trapped pieces"
    for horse in ("horses", "horsey", "horsie", "horsies"):
        assert ask(f"q=how does the {horse} move")["notes"][0]["id"] == "pieces/knight", horse
    assert {n["topic"] for n in ask("q=king&topic=endgames&limit=3")["notes"]} == {"endgames"}
    for wrong in ("q=", "q=king&limit=21", "q=king&topic=cooking", "q=king&level=genius", f"q={'a' * 301}"):
        assert client.get(f"/api/encyclopedia/search?{wrong}").status_code == 400


def test_openings_are_found_by_name_by_moves_and_misspelt(client, book):
    def names(q: str, more: str = "") -> list[str]:
        found = client.get(f"/api/encyclopedia/search?q={q}{more}").json()["openings"]
        return [o["name"] for o in found]

    assert names("alien gambit") == ["Caro-Kann Defense: Alien Gambit"]
    assert names("how do I beat the caro kan")[0] == "Caro-Kann Defense"
    assert names("what is 1.e4 c6") == ["Caro-Kann Defense"]
    assert names("two nights defence") == ["Italian Game: Two Knights Defense"]
    assert names("how do I win with a rook and king") == []
    assert names("caro kann", "&topic=tactics") == []


def test_a_search_that_names_no_opening_does_not_try_every_reading_of_it(client, book, monkeypatch):
    """ "kan" may be "kann" each time it is said, which made 4,096 readings of this, each looked for in every name."""
    looked = []
    read = notesearch._name_words
    monkeypatch.setattr(notesearch, "_name_words", lambda name: looked.append(name) or read(name))
    found = client.get(f"/api/encyclopedia/search?q={'kan italian ' * 12}")
    assert found.status_code == 200 and found.json()["openings"] == []
    assert len(looked) <= 10 * len(BOOK.splitlines())

    said_twice = client.get("/api/encyclopedia/search?q=kan kan sicilian kan").json()["openings"]
    assert [o["name"] for o in said_twice] == ["Sicilian Defense: Kan Variation"]


def test_a_set_of_puzzles_from_an_opening(client):
    wanted = {"opening": "Kings Pawn Game", "source": "library", "harder": -2}
    made = client.post("/api/training-sets", json=wanted)
    assert made.status_code == 200, made.text
    assert made.json()["title"] == "Kings Pawn Game"


def test_a_new_book_is_searched_by_its_own_words(client, book):
    def names(q: str) -> list[str]:
        return [o["name"] for o in client.get(f"/api/encyclopedia/search?q={q}").json()["openings"]]

    assert names("dragen") == []
    longer = BOOK + "B70\tSicilian Defense: Dragon Variation\t1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6\n"
    (openings.openings_dir() / "a.tsv").write_text(longer, encoding="utf-8")
    openings.import_book()
    assert names("dragen") == ["Sicilian Defense: Dragon Variation"]

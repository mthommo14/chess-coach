import pytest
from fastapi.testclient import TestClient

from chess_coach import api, queries, state, validate
from tests import world

TOKEN = "s3cret-token"


@pytest.fixture
def built(data_dir):
    world.build(data_dir)
    return data_dir


@pytest.fixture
def client(built, monkeypatch):
    monkeypatch.setenv("CHESS_COACH_TOKEN", TOKEN)
    with TestClient(api.create_app(claude_status=lambda: "ready")) as c:
        c.headers["Authorization"] = f"Bearer {TOKEN}"
        yield c


def _error(resp, status, code):
    assert resp.status_code == status, resp.text
    body = resp.json()
    assert set(body) == {"error"} and body["error"]["code"] == code
    assert body["error"]["message"].endswith(".")
    return body


def test_health_needs_no_auth_and_counts_only_when_asked(client, monkeypatch):
    resp = client.get("/api/health?counts=true", headers={"Authorization": ""})
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True and body["claude"] == "ready" and body["version"] == "0.1.0"
    assert body["counts"] == {"games": 2, "analysed_games": 1, "error_events": 1, "clusters": 2, "my_puzzles": 3,
                              "library_puzzles": 3}  # fmt: skip
    monkeypatch.setattr(queries, "counts", lambda: pytest.fail("it was not asked for"))
    plain = client.get("/api/health", headers={"Authorization": ""}).json()
    assert plain == body | {"counts": None} and plain["session_ends"] is None


@pytest.mark.parametrize("path", ["/api/profile", "/api/puzzle-sets", "/api/puzzle-sets/x"])
@pytest.mark.parametrize("header", [None, "Bearer wrong", "Basic s3cret-token", TOKEN])
def test_auth_required(client, path, header):
    headers = {"Authorization": header} if header else {}
    client.headers.pop("Authorization")
    _error(client.get(path, headers=headers), 401, "unauthorized")


def test_attempts_need_auth(client):
    client.headers.pop("Authorization")
    _error(client.post("/api/attempts", json={}), 401, "unauthorized")


def test_no_token_configured_means_no_auth(built, monkeypatch):
    monkeypatch.delenv("CHESS_COACH_TOKEN", raising=False)
    with TestClient(api.create_app()) as c:
        assert c.get("/api/profile").status_code == 200
        assert c.get("/api/health").json()["claude"] == "unavailable"


def test_profile(client):
    body = client.get("/api/profile").json()
    p = body["player"]
    assert p["username"] == "example_player" and p["rapid_rating"] == 1134 and p["analysed_games"] == 1
    assert p["analysed_from"] == "2026-11-02T03:00:00Z" == p["analysed_to"]
    assert [c["id"] for c in body["clusters"]] == [1, 2]  # "other" is not listed; largest share of loss first
    c1 = body["clusters"][0]
    assert c1 == {
        "id": 1, "title": "Missed mates", "summary": "You miss mates.", "advice": "Look for checks.", "events": 20,
        "games": 9, "share_of_loss": 0.7, "top_features": [{"feature": "best_is_mate", "share": 0.9, "lift": 3.2}],
        "puzzle_count": 3,
    }  # fmt: skip
    assert body["clusters"][1]["summary"] == ""
    assert body["suggestions"] == [
        "10 puzzles on my biggest weakness",
        "10 puzzles from my King's Pawn games",
        "Why do I keep losing endgames?",  # cluster 2's top feature is the endgame
        "How have my recent games gone?",
    ]


def test_readable_opening_family():
    from chess_coach.queries import readable_family

    assert readable_family("Kings Pawn Opening") == "King's Pawn"
    assert readable_family("Caro Kann Defense") == "Caro-Kann"
    assert readable_family("Bishops Opening") == "Bishop's Opening"
    assert readable_family("Ponziani Opening") == "Ponziani"
    assert readable_family("Queens Gambit") == "Queen's Gambit"


def _make_set(ids):
    from chess_coach import queries

    found = queries.get_puzzles(ids)
    return state.create_set("Test set", "Because.", [found[i] for i in ids])


def test_puzzle_sets_list_and_get(client):
    assert client.get("/api/puzzle-sets").json() == {"sets": []}
    ids = ["mine:1:7:missed_chance", "lichess:tst01", "mine:1:7:safe_move", "lichess:00sHx", "mine:1:7:refute_mine"]
    first = _make_set(ids[:2])
    second = _make_set(ids)
    sets = client.get("/api/puzzle-sets").json()["sets"]
    assert [s["id"] for s in sets] == [second["id"], first["id"]]  # newest first
    assert set(sets[0]) == {
        "id", "title", "rationale", "created_at", "count", "attempted", "solved_first_try", "first_fen", "orientation",
        "endless", "mine", "good",
    }  # fmt: skip
    assert [s["mine"] for s in sets] == [3, 1]
    got = client.get(f"/api/puzzle-sets/{second['id']}").json()
    assert got["count"] == 5 and [p["id"] for p in got["puzzles"]] == ids
    for p in got["puzzles"]:
        assert validate.problems(p) == [], p["id"]
    mine = got["puzzles"][0]
    assert mine["cluster"] == {"id": 1, "title": "Missed mates"} and mine["game"]["opponent"] == "opp1"
    lib = got["puzzles"][1]
    assert lib["rating"] == 900 and lib["opening"] == "Kings Pawn Game" and lib["game"] is None


def test_puzzle_set_404(client):
    body = _error(client.get("/api/puzzle-sets/set_nope"), 404, "not_found")
    assert "set_nope" in body["error"]["message"]


def test_set_survives_a_puzzle_disappearing(client):
    s = _make_set(["mine:1:7:missed_chance"])
    from chess_coach import config, db

    (config.parquet_dir() / "puzzles.parquet").unlink()
    db.build()
    got = client.get(f"/api/puzzle-sets/{s['id']}").json()
    assert got["puzzles"][0]["id"] == "mine:1:7:missed_chance"  # served from the snapshot


ATTEMPT = {"set_id": None, "puzzle_id": "lichess:tst01", "result": "solved", "first_try": True, "mistakes": 0,
           "hints": 0, "ms": 18450}  # fmt: skip


def test_attempts(client):
    s = _make_set(["lichess:tst01", "mine:1:7:missed_chance"])
    assert client.post("/api/attempts", json=ATTEMPT).json() == {"ok": True}
    assert client.post("/api/attempts", json=ATTEMPT | {"set_id": s["id"]}).json() == {"ok": True}
    failed = ATTEMPT | {"set_id": s["id"], "puzzle_id": "mine:1:7:missed_chance", "result": "failed",
                        "first_try": False, "mistakes": 2}  # fmt: skip
    assert client.post("/api/attempts", json=failed).status_code == 200
    summary = client.get("/api/puzzle-sets").json()["sets"][0]
    assert summary["attempted"] == 2 and summary["solved_first_try"] == 1
    assert len(state.attempts()) == 3


def test_a_good_move_that_is_not_the_answer_is_no_failure(client):
    s = _make_set(["lichess:tst01", "mine:1:7:missed_chance"])
    good = ATTEMPT | {"set_id": s["id"], "result": "good", "first_try": False}
    assert client.post("/api/attempts", json=good).json() == {"ok": True}
    [summary] = client.get("/api/puzzle-sets").json()["sets"]
    assert (summary["attempted"], summary["solved_first_try"], summary["good"]) == (1, 0, 1)


def test_an_attempt_that_is_sent_again_counts_once(client):
    """The app sends it again when the answer to the first try got lost on the way."""
    for body in (ATTEMPT | {"id": "att_1"}, ATTEMPT | {"id": "att_1"}, ATTEMPT | {"id": "att_2"}, ATTEMPT, ATTEMPT):
        assert client.post("/api/attempts", json=body).json() == {"ok": True}
    assert len(state.attempts()) == 4  # an app from before there were ids sends none
    _error(client.post("/api/attempts", json=ATTEMPT | {"id": ""}), 400, "bad_request")


@pytest.mark.parametrize(
    "body",
    [
        ATTEMPT | {"result": "won"},
        ATTEMPT | {"first_try": "yes"},
        ATTEMPT | {"mistakes": -1},
        ATTEMPT | {"ms": "slow"},
        ATTEMPT | {"puzzle_id": ""},
        {k: v for k, v in ATTEMPT.items() if k != "result"},
        ATTEMPT | {"result": "failed", "first_try": True},
        ATTEMPT | {"result": "good", "first_try": True},
    ],
)
def test_attempts_bad_input(client, body):
    _error(client.post("/api/attempts", json=body), 400, "bad_request")


def test_a_drill_that_is_sent_again_counts_once(client):
    lesson = {"title": "T", "opening": {"name": "Italian Game", "eco": "C50"}, "side": "white", "intro": "i",
              "lines": [{"id": "l1", "name": "n", "moves": []}], "links": []}  # fmt: skip
    state.create_lesson("les_1", lesson, None, None)
    drill = {"lesson_id": "les_1", "line_id": "l1", "mistakes": 1, "completed": True}
    for body in (drill | {"id": "att_1"}, drill | {"id": "att_1"}, drill | {"id": "att_2"}, drill):
        assert client.post("/api/lesson-progress", json=body).json() == {"ok": True}
    assert len(state.lesson_drills()) == 3


def test_attempts_not_json(client):
    _error(client.post("/api/attempts", content=b"nope", headers={"Content-Type": "application/json"}), 400,
           "bad_request")  # fmt: skip


def test_attempts_unknown_set_and_foreign_puzzle(client):
    _error(client.post("/api/attempts", json=ATTEMPT | {"set_id": "set_nope"}), 404, "not_found")
    s = _make_set(["lichess:tst01"])
    _error(client.post("/api/attempts", json=ATTEMPT | {"set_id": s["id"], "puzzle_id": "lichess:tst02"}), 400,
           "bad_request")  # fmt: skip


def test_unknown_route_and_method(client):
    _error(client.get("/api/nope"), 404, "not_found")
    _error(client.delete("/api/profile"), 405, "bad_request")


def test_missing_database_is_unavailable(data_dir, monkeypatch):
    monkeypatch.delenv("CHESS_COACH_TOKEN", raising=False)
    with TestClient(api.create_app()) as c:
        _error(c.get("/api/profile"), 503, "unavailable")
        assert c.get("/api/health?counts=true").json()["counts"]["games"] == 0

"""The desktop API: games, reviews, jobs, training sets, practice games and progress."""

import chess
import chess.engine
import duckdb
import polars as pl
import pytest
from fastapi.testclient import TestClient

from chess_coach import (
    api,
    classify,
    config,
    db,
    desktop,
    jobs,
    level,
    openings,
    pictures,
    play,
    retry,
    schemas,
    steps,
    strength,
    verdict,
    web,
)
from tests import games, world


@pytest.fixture
def client(built, monkeypatch):
    """The small world plus one whole analysed game, 900001."""
    g = games.game()
    path = config.games_parquet()
    pl.concat([pl.read_parquet(path), pl.DataFrame([g], schema=schemas.GAMES)]).write_parquet(path)
    path = config.moves_parquet()
    pl.concat([pl.read_parquet(path), pl.DataFrame(games.rows(g), schema=schemas.MOVES)]).write_parquet(path)
    event = world.event(event_id="900001:7", game_id="900001", ply=7, clock_band="over_3m", spent_band="normal")
    events = config.parquet_dir() / "events.parquet"
    pl.concat([pl.read_parquet(events), pl.DataFrame([event], schema=schemas.EVENTS)]).write_parquet(events)
    classify.run()
    monkeypatch.setattr(jobs, "_spawn", lambda job_id: None)
    monkeypatch.setattr(steps, "reply", lambda b, level: min(b.legal_moves, key=lambda m: m.uci()))
    monkeypatch.delenv("CHESS_COACH_TOKEN", raising=False)
    with TestClient(api.create_app()) as c:
        yield c


def _error(resp, status: int, code: str) -> str:
    assert resp.status_code == status, resp.text
    assert resp.json()["error"]["code"] == code
    return resp.json()["error"]["message"]


def test_the_games_list(client):
    out = client.get("/api/games").json()
    assert out["total"] == 3 and out["player"] == "Alex" and out["games"][0]["id"] == "900001"
    first = out["games"][0]
    assert first["analysed"] and first["outcome"] == "lost" and first["verdict"]
    assert [g["id"] for g in client.get("/api/games?outcome=lost").json()["games"]] == ["900001"]
    assert client.get("/api/games?time_class=blitz").json()["total"] == 0
    assert [client.get(f"/api/games?analysed={one}").json()["total"] for one in ("true", "false")] == [2, 1]
    _error(client.get("/api/games?limit=0"), 400, "bad_request")
    _error(client.get("/api/games?outcome=resigned"), 400, "bad_request")


def test_the_list_comes_in_the_order_that_was_asked_for(client):
    with duckdb.connect(str(config.coach_db())) as con:
        found = con.execute("SELECT game_id FROM games WHERE rules = 'chess' ORDER BY end_time").fetchall()
        ids = [game_id for (game_id,) in found]
        known = [("Bilby", "Italian Game", 80), ("numbat", "Undefined", None), ("alpaca", "Caro Kann Defense", 70)]
        for day, (game_id, (opponent, opening, accuracy)) in enumerate(zip(ids, known, strict=True)):
            named = [opponent, opening, day, game_id]
            con.execute("UPDATE games SET opp_username = ?, opening = ?, end_time = end_time + to_days(?) "
                        "WHERE game_id = ?", named)  # fmt: skip
            con.execute("UPDATE game_reports SET accuracy = ? WHERE game_id = ?", [accuracy, game_id])

    def order(sort: str, way: str) -> list[int]:
        found = client.get("/api/games", params={"sort": sort, "order": way}).json()["games"]
        return [ids.index(g["id"]) for g in found]

    assert order("played", "desc") == [2, 1, 0] and order("played", "asc") == [0, 1, 2]
    assert order("opponent", "asc") == [2, 0, 1] and order("opponent", "desc") == [1, 0, 2]
    # What has nothing there is at the end both ways.
    assert order("opening", "asc") == [2, 0, 1] and order("opening", "desc") == [0, 2, 1]
    assert order("accuracy", "asc") == [2, 0, 1] and order("accuracy", "desc") == [0, 2, 1]
    _error(client.get("/api/games?sort=pgn"), 400, "bad_request")


def test_each_analysed_game_of_the_list_has_how_it_went(client):
    listed = {g["id"]: g["graph"] for g in client.get("/api/games").json()["games"]}
    review = client.get("/api/games/900001").json()
    assert listed["900001"]["turned"] == review["report"]["turning_ply"]
    assert listed["900001"]["win"] == [pytest.approx(m["win"], abs=0.6) for m in review["moves"]]
    assert listed["2"] is None


def test_progress_has_the_games_one_by_one_and_where_the_lost_ones_were_decided(client):
    found = client.get("/api/progress").json()
    slip = client.get("/api/games/900001").json()
    one = next(g for g in found["games"] if g["id"] == "900001")
    assert one == {"id": "900001", "ended_at": slip["ended_at"], "accuracy": slip["accuracy"], "outcome": "lost"}
    lost = {"game_id": "900001", "ply": slip["report"]["turning_ply"]}
    assert found["lost_in"] == {"games": 1, "parts": [
        {"phase": "opening", "games": 1, "newest": lost}, {"phase": "middlegame", "games": 0, "newest": None},
        {"phase": "endgame", "games": 0, "newest": None},
    ]}  # fmt: skip


@pytest.mark.parametrize("q, found", [
    ("someone", 1), ("SOME one", 1), ("someone lost", 1), ("someone won", 0), ("philidor defence", 1),
    ("Petrov's", 0), ("2026-12-20", 1), ("2026-12", 1), ("2026-11", 0), ("dec 20", 1), ("20 december 2026", 1),
    ("dec 21", 0), ("los", 1), ("rapid", 1), ("%", 0), ("!!", 0), ("  ", 1),
])  # fmt: skip
def test_games_are_found_by_what_somebody_types(client, q, found):
    with duckdb.connect(str(config.coach_db())) as con:
        con.execute("DELETE FROM games WHERE game_id <> '900001'")
        # 23:30 on the 19th in London is the 20th in Perth.
        con.execute("UPDATE games SET opp_username = 'Some-One', opening = 'Philidor Defense 3.d4', "
                    "end_time = TIMESTAMPTZ '2026-12-19 23:30:00+00'")  # fmt: skip
    out = client.get("/api/games", params={"q": q}).json()
    assert (out["total"], len(out["games"])) == (found, found)


def test_a_search_covers_every_kind_of_game_and_can_be_narrowed(client):
    with duckdb.connect(str(config.coach_db())) as con:
        con.execute("UPDATE games SET opp_username = 'numbat' || game_id, time_class = 'blitz' WHERE game_id = '2'")
        con.execute("UPDATE games SET opp_username = 'numbat' || game_id WHERE game_id <> '2'")
    every = client.get("/api/games", params={"q": "numbat"}).json()
    assert every["total"] == 3 and "2" in [g["id"] for g in every["games"]]
    assert client.get("/api/games", params={"q": "numbat", "time_class": "rapid"}).json()["total"] == 2
    lost = client.get("/api/games", params={"q": "numbat", "outcome": "lost"}).json()
    assert {g["outcome"] for g in lost["games"]} == {"lost"}
    second = client.get("/api/games", params={"q": "numbat", "limit": 1, "offset": 1}).json()
    assert second["total"] == 3 and [g["id"] for g in second["games"]] == [every["games"][1]["id"]]
    _error(client.get("/api/games", params={"q": "x" * 101}), 400, "bad_request")


def test_each_game_of_the_list_has_the_position_where_it_turned(client):
    listed = {g["id"]: g["board"] for g in client.get("/api/games").json()["games"]}
    review = client.get("/api/games/900001").json()
    slip = review["moves"][review["report"]["turning_ply"] - 1]
    after = chess.Board(slip["fen_before"])
    after.push_uci(slip["uci"])
    last_move = {"uci": slip["uci"], "san": slip["san"]}
    assert listed["900001"] == {"fen": after.fen(), "orientation": "white", "last_move": last_move} == review["board"]
    # Not analysed: its last position, played through or as the site wrote it down.
    end = chess.Board()
    end.push_san("e4")
    end.push_san("e5")
    assert listed["2"]["fen"] == end.fen() and listed["2"]["last_move"] == {"uci": "e7e5", "san": "e5"}
    assert client.get("/api/games/2").json()["board"] == listed["2"]


@pytest.mark.parametrize("written, fen", [
    ("8/8/8/8/8/8/8/K6k b - -", "8/8/8/8/8/8/8/K6k b - - 0 1"), ("8/8/8/8/8/8/8/K6k b - - 5 70", None),
    ("what somebody pasted", "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"),
])  # fmt: skip
def test_the_end_of_a_game_is_taken_from_the_site_when_it_says_it(written, fen):
    assert pictures._end(f'[CurrentPosition "{written}"]\n\n1. e4 *', "black")["fen"] == (fen or written)


def test_a_game_without_a_move_that_turned_it_shows_its_end(client):
    with duckdb.connect(str(config.coach_db())) as con:
        con.execute("UPDATE game_reports SET turning_ply = NULL")
    board = next(g["board"] for g in client.get("/api/games").json()["games"] if g["id"] == "900001")
    assert chess.Board(board["fen"]).is_checkmate() and board["last_move"] == {"uci": "d4f3", "san": "Nf3#"}


def test_each_kind_of_mistake_has_its_newest_move(client):
    found = client.get("/api/progress").json()["mistakes"]
    assert found
    for kind in found:
        review = client.get(f"/api/games/{kind['newest']['game_id']}").json()
        with duckdb.connect(str(config.coach_db()), read_only=True) as con:
            [(fen, uci)] = con.execute("SELECT fen_before, uci FROM moves WHERE game_id = ? AND ply = ?",
                                       [review["id"], kind["newest"]["ply"]]).fetchall()  # fmt: skip
        b = chess.Board(fen)
        b.push_uci(uci)
        assert kind["board"]["fen"] == b.fen() and kind["board"]["last_move"]["uci"] == uci
        assert kind["board"]["orientation"] == review["color"]


def test_a_review_has_every_move_and_its_puzzles(client):
    out = client.get("/api/games/900001").json()
    assert len(out["moves"]) == 14 and out["moves"][6]["san"] == "Nxe5"
    assert out["moves"][6]["puzzles"] == [] and out["moments"]
    waiting = client.get("/api/games/2").json()
    assert not waiting["analysed"] and waiting["moves"] == []
    # It can still be played through.
    assert waiting["line"] == [{"uci": "e2e4", "san": "e4"}, {"uci": "e7e5", "san": "e5"}] and out["line"] == []
    _error(client.get("/api/games/77"), 404, "not_found")


def test_a_game_says_which_opening_a_lesson_on_it_starts_with(client, monkeypatch):
    assert client.get("/api/games/2").json()["opening_played"] is None  # no book here
    named = [openings.Opening("C20", "King's Pawn Game", ("e2e4", "e7e5"), ("e4", "e5")),
             openings.Opening("B00", "King's Pawn", ("e2e4",), ("e4",))]  # fmt: skip
    monkeypatch.setattr(openings, "book", lambda: openings.Book(named))
    assert client.get("/api/games/2").json()["opening_played"] == "King's Pawn Game"


def test_another_try_at_a_move_is_judged_like_the_review(client, monkeypatch):
    moves = client.get("/api/games/900001").json()["moves"]
    slip = moves[6]
    url = "/api/games/900001/try"
    same = client.post(url, json={"ply": slip["ply"], "move": slip["uci"]}).json()
    assert same["played"] and same["label"] == slip["label"] and same["eval_cp"] == slip["eval_cp"]
    assert same["comment"] == slip["comment"]

    def search(board, limit):
        return {"score": chess.engine.PovScore(chess.engine.Cp(-85), board.turn), "pv": [chess.Move.from_uci("d4f3")]}

    monkeypatch.setattr(retry.engine, "analyse", search)
    other = client.post(url, json={"ply": slip["ply"], "move": "d2d3"}).json()
    assert (other["label"], other["eval_cp"], other["played"]) == ("Excellent", 85, False)  # 85 for White
    says = "The knight takes your knight on f3, with check."
    assert other["reply_line"] == [{"uci": "d4f3", "san": "Nxf3+", "says": says, "attacks": []}]
    _error(client.post(url, json={"ply": slip["ply"], "move": "a1a8"}), 400, "bad_request")
    _error(client.post(url, json={"ply": 900, "move": "e2e4"}), 400, "bad_request")
    _error(client.post("/api/games/77/try", json={"ply": 1, "move": "e2e4"}), 404, "not_found")


def test_jobs_start_once_and_report(client):
    first = client.post("/api/jobs", json={"kind": "refresh"}).json()
    assert first["status"] == "queued" and "result" not in first
    assert client.post("/api/jobs", json={"kind": "refresh"}).json()["id"] == first["id"]
    one = client.post("/api/jobs", json={"kind": "game", "game": "https://www.chess.com/game/live/900001"}).json()
    assert one["game_id"] == "900001"
    assert {j["id"] for j in client.get("/api/jobs").json()["jobs"]} == {first["id"], one["id"]}
    assert client.get(f"/api/jobs/{one['id']}").json()["kind"] == "game"
    _error(client.get("/api/jobs/job_x"), 404, "not_found")
    _error(client.post("/api/jobs", json={"kind": "game"}), 400, "bad_request")
    _error(client.post("/api/jobs", json={"kind": "refresh", "days": 0}), 400, "bad_request")


def test_training_sets_are_built_without_the_coach(client):
    out = client.post("/api/training-sets", json={"theme": "mateIn1", "count": 2, "harder": -1}).json()
    assert out["count"] == 2 and out["attempted"] == 0
    assert client.get(f"/api/puzzle-sets/{out['id']}").json()["puzzles"]
    seen = {"theme": "mateIn1", "count": 2, "harder": -1, "just_seen": {"game_id": "1", "ply": 7}}
    fresh = client.get(f"/api/puzzle-sets/{client.post('/api/training-sets', json=seen).json()['id']}").json()
    assert not any(p["id"].startswith("mine:1:7:") for p in fresh["puzzles"])
    _error(client.post("/api/training-sets", json={"just_seen": {"game_id": "1"}}), 400, "bad_request")
    _error(client.post("/api/training-sets", json={"pattern": "nonsense"}), 400, "bad_request")
    _error(client.post("/api/training-sets", json={"count": 99}), 400, "bad_request")


def test_practise_this_opens_the_same_set_each_time(client):
    first = client.post("/api/training-sets", json={"game_id": "1", "ply": 7}).json()
    assert first["title"] == "Move 4 against opp1"
    assert client.post("/api/training-sets", json={"game_id": "1", "ply": 7}).json()["id"] == first["id"]
    _error(client.post("/api/training-sets", json={"game_id": "1", "ply": 9}), 404, "not_found")
    _error(client.post("/api/training-sets", json={"ply": 7}), 400, "bad_request")
    whole = client.post("/api/training-sets", json={"game_id": "1"}).json()
    assert whole["title"].startswith("Your game against") and whole["count"] >= first["count"]
    assert client.post("/api/training-sets", json={"game_id": "1"}).json()["id"] == whole["id"]
    _error(client.post("/api/training-sets", json={"game_id": "77"}), 404, "not_found")


def test_a_wrong_move_and_the_lines_of_a_review_come_with_words(client, monkeypatch):
    better = {"best_uci": "c2c3", "best_san": "c3", "best_line": "c3 Nxf3+ Qxf3"}  # in place of 4.Nxe5
    its_row = (pl.col("game_id") == "900001") & (pl.col("ply") == 7)
    moves = pl.read_parquet(config.moves_parquet()).with_columns(
        pl.when(its_row).then(pl.lit(value)).otherwise(pl.col(name)).alias(name) for name, value in better.items()
    )
    moves.write_parquet(config.moves_parquet())
    db.build()
    lines = client.get("/api/games/900001").json()["moves"]
    told = [m["says"] for row in lines for m in row["best_line"] + row["reply_line"]]
    assert told and all(told)
    monkeypatch.setattr(verdict, "evaluate", lambda b, depth=18, game_id=None: (0, None, []))
    out = client.post("/api/wrong-move", json={"fen": chess.STARTING_FEN, "move": "e2e4"}).json()
    told = {"uci": "e2e4", "san": "e4", "says": "You play your pawn to e4.", "attacks": []}
    assert out["san"] == "e4" and out["line"] == [told]
    assert out["why"] is None and not {"best", "best_line", "solution"} & set(out)
    _error(client.post("/api/wrong-move", json={"fen": chess.STARTING_FEN, "move": "e5"}), 400, "bad_request")
    _error(client.post("/api/wrong-move", json={"fen": "x", "move": "e4"}), 400, "bad_request")


def test_a_wrong_move_is_judged_with_the_move_before_it(client, monkeypatch):
    """A knight has just been taken, and the wrong move does not take back."""
    before, lead = "7k/5ppp/5n2/3Np3/8/8/5PPP/6K1 w - - 0 1", "d5f6"
    at = chess.Board(before)
    at.push_uci(lead)
    lines = {at.fen(): (0, ["g7f6", "g1f1", "h8g7", "f1e2", "g7g6", "e2e3", "f6f5"])}

    def evaluate(b, depth=18, game_id=None):
        cp, ucis = lines.get(b.fen(), (700, ["f6e4", "h8g8", "g1f1", "g8f8", "f1e2", "f8e7", "e2e3"]))
        return cp, None, [chess.Move.from_uci(uci) for uci in ucis]

    monkeypatch.setattr(verdict, "evaluate", evaluate)
    asked = {"fen": at.fen(), "move": "h7h6", "lead_in": lead, "fen_before_lead_in": before}
    out = client.post("/api/wrong-move", json=asked).json()
    assert out["why"] == "Does not get your knight back." and out["comment"].startswith(f"{out['why']} Your")
    for half in ("lead_in", "fen_before_lead_in"):
        _error(client.post("/api/wrong-move", json=asked | {half: None}), 400, "bad_request")


def test_a_practice_game_from_a_move_of_a_game(client, monkeypatch):
    with duckdb.connect(str(config.coach_db())) as con:  # a review always knows a best move, and these rows have none
        con.execute("UPDATE moves SET best_uci = uci WHERE best_uci IS NULL")
    sim = play.start(game_id="900001", ply=7)
    assert sim["color"] == "white" and sim["your_turn"]
    # Before a move is played both sides of the comparison are the position the review already scored.
    fresh = play.compare(sim["id"])
    assert fresh["win_at_start"] == fresh["win_now"] == fresh["game"]["win_at_same_move"]
    after = play.move(sim["id"], "Nxd4")
    assert after["moves"][0]["san"] == "Nxd4" and len(after["moves"]) == 2
    with pytest.raises(play.PlayError, match="not a legal move"):
        play.move(sim["id"], "Qh9")
    # So that no move cost anything.
    monkeypatch.setattr(verdict, "evaluate", lambda b, depth=18, game_id=None: (0, None, []))
    compared = play.compare(sim["id"])
    assert compared["win_now"] == 50.0 and compared["game"]["outcome"] == "lost"
    assert compared["color"] == "white" and compared["costliest"] is None
    # From the other side it is another game: what happened in the real one is no measure of it.
    assert play.compare(play.start(game_id="900001", ply=7, color="black")["id"])["game"] is None
    assert play.take_back(sim["id"])["moves"] == []
    with pytest.raises(play.PlayError, match="no move of yours"):
        play.take_back(sim["id"])
    with pytest.raises(play.UnknownPracticeGameError):
        play.get("sim_x")


def test_progress_says_what_the_sample_can_support(client):
    out = client.get("/api/progress").json()
    assert out["analysed_games"] == 2 and out["games_needed"] == 20
    assert out["trend"]["recent"] is None and out["trend"]["previous"] is None
    assert not {"clock", "goals", "checks"} & set(out)  # a goal is one player's, and never everybody's
    assert out["mistakes"][0]["games"] >= 1


def test_a_trend_needs_two_whole_groups(client, monkeypatch):
    monkeypatch.setattr(desktop, "GROUP", 1)
    trend = client.get("/api/progress").json()["trend"]
    assert trend["recent"]["games"] == 1 and trend["previous"]["games"] == 1


def test_the_opponent_near_the_players_level(client, monkeypatch):
    few = client.get("/api/strength").json()
    assert few["confidence"] is None and few["games"] == 2 and few["games_needed"] == 10
    monkeypatch.setattr(strength, "GAMES_NEEDED", 1)
    monkeypatch.setattr(strength, "average", lambda games: (0.05, 0.002))
    monkeypatch.setattr(strength, "given_away", lambda: {1: 0.12, 2: 0.08, 3: 0.052, 4: 0.03})
    assert client.get("/api/strength").json() == {"level": 3, "confidence": "good", "games": 2, "games_needed": 1}


def test_without_enough_games_the_step_comes_from_the_players_level(client, monkeypatch):
    monkeypatch.setattr(strength, "given_away", lambda: {1: 0.12, 2: 0.08, 3: 0.05, 4: 0.02})
    monkeypatch.setattr(strength, "of_people", lambda rating: {400: 0.09, 800: 0.054, 2350: 0.02}[rating])
    found = []
    for name in ("new", "beginner", "master"):
        monkeypatch.setattr(
            config, "level", lambda name=name: level.Level(name, "said", level.STEPS[name].typical, None)
        )
        found.append(client.get("/api/strength").json()["level"])
    assert found == [1, 3, 4]


def test_people_give_away_less_the_higher_their_rating():
    losses = [strength.of_people(rating) for rating in range(100, 2900, 200)]
    assert losses == sorted(losses, reverse=True) and losses[0] > losses[-1]


def test_how_sure_the_level_is_follows_the_players_own_spread():
    steps = {1: 0.12, 2: 0.08, 3: 0.05, 4: 0.03}
    assert strength.nearest(0.2, steps) == 1 and strength.nearest(0.0, steps) == 4
    assert strength.nearest(0.04, {3: 0.05, 4: 0.03}) == 3  # as near to both: the easier one
    assert [strength.confidence(0.05, spread, steps) for spread in (0.002, 0.007, 0.02)] == ["good", "fair", "low"]
    loss, spread = strength.average([(10, 0.5), (10, 0.7), (20, 1.0)])
    assert loss == pytest.approx(0.055, abs=1e-6) and spread == pytest.approx(0.0057, abs=0.0001)


def test_every_step_the_app_can_play_has_been_measured():
    steps = strength.given_away()
    assert set(steps) == set(play.LEVELS)
    assert all(0 < loss < 0.3 for loss in steps.values())


def test_the_built_app_is_served_beside_the_api(built, tmp_path, monkeypatch):
    root = tmp_path / "dist"
    (root / "_expo").mkdir(parents=True)
    (root / "index.html").write_text("<html>app</html>")
    (root / "_expo" / "main-abc.js").write_text("1")
    (root / "engine" / "19.0.1").mkdir(parents=True)
    (root / "engine" / "19.0.1" / "stockfish.wasm").write_bytes(b"\0asm")
    (root / "pieces").mkdir()
    (root / "pieces" / "wK.svg").write_text("<svg/>")
    (tmp_path / "secret.txt").write_text("no")
    monkeypatch.setenv("CHESS_COACH_WEB_DIR", str(root))
    app = api.create_app()
    assert web.mount(app)
    with TestClient(app) as c:
        assert "app" in c.get("/").text and "app" in c.get("/sets").text
        assert "immutable" in c.get("/_expo/main-abc.js").headers["cache-control"]
        program = c.get("/engine/19.0.1/stockfish.wasm")
        assert program.headers["content-type"] == "application/wasm" and "immutable" in program.headers["cache-control"]
        assert c.get("/pieces/wK.svg").headers["cache-control"] == "public, max-age=604800"
        for gone in ("/_expo/gone.js", "/engine/1/stockfish.wasm", "/pieces/gone.svg"):
            assert c.get(gone).status_code == 404
        assert c.get("/..%2Fsecret.txt").text != "no"
        _error(c.get("/api/nothing"), 404, "not_found")
        _error(c.get("/api/training-sets"), 405, "bad_request")
        assert c.get("/%00").status_code == 404
        _error(c.get("/api/games?offset=99999999999999999999999"), 400, "bad_request")
        assert c.get("/api/health").status_code == 200

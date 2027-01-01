"""One game that somebody waits for: read at once, looked at a part at a time, and put among the others by itself."""

import time
from types import SimpleNamespace

import chess
import chess.engine
import pytest
from fastapi.testclient import TestClient

from chess_coach import (  # fmt: skip
    analyse,
    api,
    brilliant_games,
    classify,
    cluster,
    config,
    db,
    events,
    jobs,
    lock,
    one_game,
    openings,
    pasted,
    puzzles,
    quick,
    state,
    stockfish,
    triage,
)
from chess_coach.coach import tools
from chess_coach.lazy import pl, schemas
from tests import games
from tests.sites_fake import pgn
from tests.test_pasted import CLUB, OPERA, keep

# Black is to move at move 30, two pawns against a rook, and is lost.
ENDING = """[White "Alex"]
[Black "Sam"]
[Result "1-0"]
[SetUp "1"]
[FEN "8/8/4k3/3pp3/8/8/4R3/4K3 b - - 0 30"]

30... d4 31. Kd2 Kd5 32. Kd3 e4+ 33. Rxe4 1-0
"""


def evaluate(_engine, board, _depth):
    """No Stockfish: White blunders with every fourth ply, and gets it back."""
    return (-250 if board.ply() % 4 == 1 else 30), None, list(board.legal_moves)[:1]


@pytest.fixture
def client(sites, monkeypatch):
    monkeypatch.setattr(jobs, "_spawn", lambda job_id: None)
    monkeypatch.setattr(analyse, "evaluate", evaluate)
    monkeypatch.setattr(openings, "download", lambda force=False: 0)
    monkeypatch.setattr(openings, "import_book", lambda: 0)
    db.build()
    with TestClient(api.create_app()) as c:
        yield c


@pytest.fixture
def no_later_steps(monkeypatch):
    ran = []
    monkeypatch.setattr(cluster, "run", lambda: ran.append("cluster"))
    monkeypatch.setattr(puzzles, "run", lambda **_: ran.append("puzzles"))
    monkeypatch.setattr(brilliant_games, "run", lambda *_: ran.append("brilliant"))
    return ran


def job_of(client, text: str, **body) -> tuple[str, str]:
    reply = client.post("/api/games", json={"pgn": text, "side": "white", "yours": True} | body)
    assert reply.status_code == 200, reply.text
    return reply.json()["id"], reply.json()["job"]["id"]


# ---------- before anybody has looked ----------


def test_a_kept_game_is_there_at_once_with_its_moves(client):
    game_id = keep(client, CLUB)
    found = client.get(f"/api/games/{game_id}").json()
    assert (found["analysed"], found["verdict"], found["report"], found["moves"]) == (False, None, None, [])
    assert [m["san"] for m in found["line"]] == ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"]
    assert (found["outcome"], found["how"], found["opponent"], found["yours"]) == ("lost", "resigned", "Sam", True)
    assert found["start_fen"] == chess.STARTING_FEN and found["board"]["last_move"]["san"] == "a6"


def test_also_for_somebody_who_has_no_games_yet(client):
    config.coach_db().unlink()
    game_id = keep(client, OPERA, yours=False)
    found = client.get(f"/api/games/{game_id}")
    assert found.status_code == 200 and len(found.json()["line"]) == 33
    assert found.json()["players"] == "Morphy against Duke Karl / Count Isouard"
    assert client.get("/api/games/pgn000000000000").status_code == 404


def test_a_game_against_stockfish_here_is_not_called_somebody_elses(client):
    game_id = keep(client, CLUB.replace('"Alex"', '"You"'), yours=False)
    found = client.get(f"/api/games/{game_id}").json()
    assert (found["yours"], found["players"]) == (False, None)


# ---------- looking ----------


def test_what_is_told_of_a_game_is_settled_and_grows_from_its_start(monkeypatch):
    seen, news, counted = [], [], []

    def look(_engine, board, depth):
        seen.append((depth, board.ply()))
        return games.EVALS[board.ply()], None, []

    monkeypatch.setattr(analyse, "evaluate", look)
    rows = one_game.look(games.game(), 1, lambda rows, settled: news.append((rows, settled)),
                         lambda done, total: counted.append((done, total)))  # fmt: skip
    assert {r["depth"] for r in rows} == {one_game.DEPTH} and len(rows) == 14
    settled = [n for _, n in news]
    assert settled == sorted(set(settled)) and settled[-1] == 14 and len(settled) > 2
    for so_far, n in news:
        doubtful = [i for i in triage.flagged(so_far) if i < n]
        assert all(so_far[i]["depth"] == one_game.DEPTH for i in doubtful)
    assert counted == [(n, 14) for n in range(15)]
    # The scan, then the doubtful ones in the order of the game, then the rest: every position twice and no more.
    assert [ply for _, ply in seen[:15]] == list(range(15)) and sorted(ply for _, ply in seen[15:]) == list(range(15))


# Both sides move their kings with rooks on the board, so that it is an ending from the first move.
KINGS = """[SetUp "1"]
[FEN "8/8/4k3/8/8/4K3/4R3/3r4 w - - 0 60"]

60. Kf3 Kf6 61. Kg3 Kg6 62. Kh3 Kh6 63. Kg3 Kg6 0-1
"""


@pytest.mark.parametrize("alone", [True, False])
def test_in_an_ending_the_mark_stands_at_the_move_that_threw_the_game_away(monkeypatch, alone):
    """Depth 18 saw the loss a move late, and called a move a mistake after which nothing had changed."""
    seen, news = [], []

    def look(_engine, board, depth):
        n = 2 * (board.fullmove_number - 60) + (board.turn == chess.BLACK)
        seen.append((depth, n))
        return (0 if n < (3 if depth == triage.ENDING_DEPTH else 5) else -500), None, []

    monkeypatch.setattr(analyse, "evaluate", look)
    game = games.game(pgn=KINGS)
    if alone:
        rows = one_game.look(game, 1, lambda so_far, n: news.append(so_far[:n]), lambda *_: None)
    else:
        rows = analyse.analyse_game(None, game, one_game.DEPTH)
    assert [r["san"] for r in rows if r["cls"] == "Blunder"] == ["Kg3"] and rows[2]["cls"] == "Blunder"
    assert sorted(n for depth, n in seen if depth == triage.ENDING_DEPTH) == [0, 1, 2, 3, 4, 5]  # and none twice
    assert {r["depth"] for r in rows} == {one_game.DEPTH}  # the least that every game has
    for told in news:
        assert [r["cls"] for r in told] == [r["cls"] for r in rows[: len(told)]]


def test_the_review_somebody_waits_for_ends_with_the_marks_of_the_pipeline(monkeypatch):
    """What the quick scan saw decided which positions of an ending were searched deeper, and three games of 31 got
    another review from the pipeline. Here 62.Kh3 is in doubt after the scan, and next to its deeper numbers the
    scan's own number after 62...Kh6 looks like a loss that is not there at depth 18."""

    def look(_engine, board, depth):
        n = 2 * (board.fullmove_number - 60) + (board.turn == chess.BLACK)
        scan = [0, 0, 0, 0, 0, -90, -60, -60, -60]
        return scan[n] if depth == quick.SCAN_DEPTH else -150 if depth == one_game.DEPTH else -100, None, []

    monkeypatch.setattr(analyse, "evaluate", look)
    game = games.game(pgn=KINGS)
    alone = one_game.look(game, 1, lambda *_: None, lambda *_: None)
    assert alone == analyse.analyse_game(None, game, one_game.DEPTH)


def test_a_game_analysed_before_gets_the_marks_of_a_new_one(data_dir, monkeypatch, capsys):
    def look(_engine, board, depth):
        n = 2 * (board.fullmove_number - 60) + (board.turn == chess.BLACK)
        return (0 if n < (3 if depth == triage.ENDING_DEPTH else 5) else -500), None, [next(iter(board.legal_moves))]

    monkeypatch.setattr(analyse, "evaluate", look)
    game, other = games.game(pgn=KINGS), games.game(game_id="another")
    nodes, positions = analyse.read_positions(game)
    shallow = [look(None, b, 18) for b in positions]
    before = analyse.move_rows(game, nodes, positions, shallow, [18] * len(positions))
    assert [r["ply"] for r in before if r["cls"] == "Blunder"] == [5]
    config.parquet_dir().mkdir(parents=True)
    analyse.write_parquet(pl.DataFrame([game, other], schema=schemas.GAMES), config.games_parquet())
    middlegame = [r | {"game_id": "another", "non_pawn": 40} for r in before]
    analyse.write_parquet(pl.DataFrame(before + middlegame, schema=schemas.MOVES), config.moves_parquet())
    assert analyse.endings(4) == 1 and "1 of 2 analysed games" in capsys.readouterr().out
    after = pl.read_parquet(config.moves_parquet())
    assert after.filter(pl.col("game_id") == "another").to_dicts() == middlegame
    after = after.filter(pl.col("game_id") != "another").to_dicts()
    assert after == analyse.analyse_game(None, game, 18) and after[2]["cls"] == "Blunder"
    assert analyse.endings(4) == 0  # and again changes nothing


def test_the_review_can_be_read_while_it_grows(client, no_later_steps, monkeypatch):
    read, show = [], jobs._show

    def spy(*args):
        show(*args)
        read.append(client.get(f"/api/games/{game_id}").json())

    monkeypatch.setattr(jobs, "_show", spy)
    monkeypatch.setattr(jobs, "workers", lambda: 1)
    game_id, job_id = job_of(client, OPERA, yours=False)
    jobs.run(job_id)
    *growing, whole = read
    assert len(growing) > 2 and all(not r["analysed"] and len(r["line"]) == 33 for r in growing)
    assert [len(r["moments"]) for r in growing] == sorted(len(r["moments"]) for r in growing)
    assert any(r["moments"] for r in growing[:-1])
    for r in growing:
        assert r["verdict"] is None and r["accuracy"] is None and r["report"] is None and r["depth"] is None
        assert all(m["ply"] <= len(r["moves"]) for m in r["moments"])
    assert whole["analysed"] and whole["depth"] == one_game.DEPTH and whole["line"] == []

    stored = client.get(f"/api/games/{game_id}").json()
    assert stored == whole  # nothing changes for somebody who is reading it
    job = client.get(f"/api/jobs/{job_id}").json()
    assert (job["status"], job["ready"], job["error"]) == ("done", 1, None)
    assert no_later_steps == ["brilliant"]


def test_the_coach_reads_a_review_that_the_version_before_has_stored(client, no_later_steps, monkeypatch):
    """A job goes on over an update, and what it had stored by then has no `dated`."""
    told, show = [], jobs._show

    def spy(*args):
        show(*args)
        result = state.get_job(job_id)["result"]
        del result["quick_review"]["dated"]
        state.update_job(job_id, result=result)
        told.append(tools.review_game({"game": game_id}))

    monkeypatch.setattr(jobs, "_show", spy)
    monkeypatch.setattr(jobs, "workers", lambda: 1)
    game_id, job_id = job_of(client, OPERA, yours=False)
    jobs.run(job_id)
    assert {one["analysed"] for one in told} == {False, True}
    assert {one["ended_at"] for one in told} == {"1858-01-01T12:00:00Z"}


def test_a_move_can_be_tried_again_before_the_game_is_among_the_others(client, no_later_steps, monkeypatch):
    tried, show = [], jobs._show

    def spy(job_id, game, rows, settled):
        show(job_id, game, rows, settled)
        body = {"ply": 2, "move": "e5"}
        tried.append((settled, client.post(f"/api/games/{game['game_id']}/try", json=body).status_code))

    monkeypatch.setattr(jobs, "_show", spy)
    monkeypatch.setattr(jobs, "workers", lambda: 1)
    jobs.run(job_of(client, OPERA, yours=False)[1])
    assert all((status == 200) == (settled is None or settled >= 2) for settled, status in tried)


def test_nobody_waits_for_another_job_to_read_a_review(client, no_later_steps, monkeypatch):
    monkeypatch.setattr(jobs, "WAIT_FOR_LOCK", 0.0)
    monkeypatch.setattr(jobs, "_alive", lambda *_: True)
    game_id, job_id = job_of(client, CLUB)
    seen = []
    monkeypatch.setattr(one_game, "add", lambda *_: pytest.fail("the tables belong to the other job"))
    show = jobs._show

    def spy(*args):
        show(*args)
        seen.append(client.get(f"/api/games/{game_id}").json()["analysed"])

    monkeypatch.setattr(jobs, "_show", spy)
    with lock.pipeline(), pytest.raises(lock.PipelineBusyError):
        jobs.run(job_id)
    assert seen[-1] is True
    assert client.get(f"/api/jobs/{job_id}").json()["step"] == "Adding it to the other games"  # what the app goes by


def test_a_game_that_somebody_waits_for_gets_its_share_of_a_busy_machine(data_dir, monkeypatch):
    started = []
    monkeypatch.setattr(jobs, "sys", SimpleNamespace(platform="win32", executable="python"))
    for name, flag in (("CREATE_NEW_PROCESS_GROUP", 1), ("BELOW_NORMAL_PRIORITY_CLASS", 2)):
        monkeypatch.setattr(jobs.subprocess, name, flag, raising=False)
    monkeypatch.setattr(jobs.subprocess, "Popen", lambda *_, **given: started.append(given) or SimpleNamespace(pid=1))
    for kind, args in (("game", {"game_id": "1"}), ("first", {}), ("refresh", {})):
        jobs._spawn(state.add_job(kind, args)[0]["id"])
    assert [given["creationflags"] for given in started] == [1, 1, 1 | 2]


def test_a_game_without_moves_says_so(client, no_later_steps, monkeypatch):
    job = client.post("/api/jobs", json={"kind": "game", "game": "900001"}).json()
    monkeypatch.setattr(jobs, "_find", lambda _: games.game(pgn=""))
    with pytest.raises(jobs.JobError):
        jobs.run(job["id"])
    assert client.get(f"/api/jobs/{job['id']}").json()["error"] == "There are no moves in that game."


# ---------- among the others ----------


def tables() -> dict:
    names = ("games", "moves", "events", "mistakes", "game_reports", "opening_moves")
    return {n: pl.read_parquet(config.parquet_dir() / f"{n}.parquet").drop("cluster_id", strict=False) for n in names}


@pytest.mark.parametrize("yours", [True, False])
def test_one_game_by_itself_gives_the_same_tables_as_all_of_them_again(client, no_later_steps, yours):
    """`one_game.add` leaves out all work on the other games, and must not leave out anything else."""
    jobs.run(job_of(client, CLUB, side="black")[1])
    jobs.run(job_of(client, OPERA, yours=yours)[1])
    alone = tables()
    analyse.run(game_ids=[], workers=1)
    openings.build_opening_moves()
    events.run()
    classify.run()
    again = tables()
    for name, table in alone.items():
        key = [c for c in ("game_id", "ply") if c in table.columns]
        assert table.sort(key).equals(again[name].sort(key)), name
    assert alone["game_reports"].height == 2 and alone["events"]["game_id"].n_unique() == (2 if yours else 1)


def test_the_same_game_from_the_other_side_takes_the_place_of_the_first(client, no_later_steps):
    game_id, job_id = job_of(client, CLUB)
    jobs.run(job_id)
    again, job_id = job_of(client, CLUB, side="black", yours=False)
    jobs.run(job_id)
    found = client.get(f"/api/games/{game_id}").json()
    assert again == game_id and (found["color"], found["yours"], found["moves"][0]["by"]) == (
        "black",
        False,
        "opponent",
    )
    assert pl.read_parquet(config.moves_parquet()).height == 6 and tables()["events"].is_empty()


def test_a_game_that_was_looked_at_is_not_searched_again(client, no_later_steps, monkeypatch):
    game_id, job_id = job_of(client, CLUB)
    jobs.run(job_id)
    monkeypatch.setattr(one_game, "look", lambda *_: pytest.fail("it is analysed already"))
    jobs.run(job_of(client, CLUB, yours=False)[1])
    found = client.get(f"/api/games/{game_id}").json()
    assert found["analysed"] and not found["yours"]


def test_who_played_it_can_be_said_while_it_is_looked_at(client, no_later_steps, monkeypatch):
    ended = []
    monkeypatch.setattr(jobs, "_alive", lambda *_: True)
    monkeypatch.setattr(jobs, "end", ended.append)
    game_id, first = job_of(client, CLUB, yours=False)
    state.update_job(first, pid=7, status="running")
    assert client.post("/api/jobs", json={"kind": "game", "game": game_id}).json()["id"] == first
    assert job_of(client, CLUB, yours=False) == (game_id, first) and not ended

    again, second = job_of(client, CLUB, side="black", yours=True)
    assert again == game_id and second != first and ended == [7]
    assert client.get(f"/api/jobs/{first}").json()["status"] == "failed"
    jobs.run(second)
    found = client.get(f"/api/games/{game_id}").json()
    assert (found["analysed"], found["yours"], found["color"]) == (True, True, "black")


def test_games_of_others_have_a_list_of_their_own(client, no_later_steps):
    pages = ("/api/games?time_class=all", "/api/progress", "/api/profile", "/api/strength", "/api/player", "/api/path")
    jobs.run(job_of(client, CLUB)[1])
    before = {p: client.get(p).json() for p in pages}
    game_id, job_id = job_of(client, OPERA, yours=False)
    jobs.run(job_id)
    assert {p: client.get(p).json() for p in pages} == before
    theirs = client.get("/api/games?yours=false").json()
    assert [(g["id"], g["players"], g["yours"]) for g in theirs["games"]] == [
        (game_id, "Morphy against Duke Karl / Count Isouard", False)
    ]
    assert client.get("/api/games?yours=false&q=duke").json()["total"] == 1
    assert client.get("/api/games?yours=false&q=morphy").json()["total"] == 1
    assert client.get("/api/games?q=duke").json()["total"] == 0
    assert [g["players"] for g in before[pages[0]]["games"]] == [None]


# ---------- from a set-up position ----------


def test_a_game_from_a_set_up_position_is_reviewed(client, no_later_steps, monkeypatch):
    monkeypatch.setattr(analyse, "evaluate", lambda _e, board, _d: (900, None, list(board.legal_moves)[:1]))
    game_id, job_id = job_of(client, ENDING, side="black")
    waiting = client.get(f"/api/games/{game_id}").json()
    assert waiting["start_fen"].startswith("8/8/4k3/3pp3") and waiting["line"][0] == {"uci": "d5d4", "san": "d4"}
    jobs.run(job_id)
    found = client.get(f"/api/games/{game_id}").json()
    assert found["analysed"] and found["start_fen"] == found["moves"][0]["fen_before"] == waiting["start_fen"]
    assert [m["by"] for m in found["moves"][:3]] == ["you", "opponent", "you"]  # Black began
    assert found["opening"] is None and found["opening_played"] is None and not any(m["mark"] for m in found["moves"])
    # It was lost before the first move, so nobody is told that they went wrong.
    assert found["story"] == "lost_from_the_start" and found["verdict"] == "Began in a losing position."
    assert found["report"]["accuracy_opening"] is None and found["report"]["clock_move_20"] is None
    assert found["board"]["last_move"]["san"] == "Rxe4"
    assert tables()["opening_moves"].is_empty()


def test_the_moves_of_an_opening_from_another_position_are_not_that_opening(client, no_later_steps):
    """With the d-pawn away and the same first moves, it is no Italian Game, and moves 1 to 10 are no opening."""
    start = "rnbqkbnr/pppppppp/8/8/8/8/PPP1PPPP/RNBQKBNR w KQkq - 0 1"
    text = pgn("1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5", "Alex", "Sam", "0-1", SetUp="1", FEN=start)
    game_id, job_id = job_of(client, text)
    jobs.run(job_id)
    found = client.get(f"/api/games/{game_id}").json()
    assert found["opening"] is None and found["opening_played"] is None
    assert found["report"]["accuracy_opening"] is None and found["story"] not in ("lost_in_opening", "early_blunder")
    assert "opening" not in {phase for phase in tables()["events"]["phase"]}
    usual = keep(client, pgn("1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5", "Alex", "Sam", "0-1"))
    assert usual != game_id and len(pasted.stored()) == 2


def test_the_same_game_gets_the_same_marks_from_any_number_of_processes(monkeypatch):
    """The review of one game had two moments in one run and four in the next. Each process searched with what it
    remembered of the positions it happened to get before, and a move near a band got another mark."""
    monkeypatch.setattr(one_game, "DEPTH", 12)
    game = games.game(pgn=OPERA)

    def look(workers: int) -> list[dict]:
        return one_game.look(game, workers, lambda *_: None, lambda *_: None)

    alone = look(1)
    assert len(alone) == 33 and look(4) == alone and look(7) == alone


def test_a_search_never_sees_a_board_that_the_rows_are_being_made_from(monkeypatch):
    """To write a move down, python-chess plays it on the board and takes it back. A search that read the board in that
    moment was about the next position, and one game in a hundred had a blunder that was told as an excellent move."""
    move_rows = analyse.move_rows

    def slowly(game, nodes, positions, evals, depths):
        for b, node in zip(positions, nodes, strict=False):
            b.push(node.move)
        time.sleep(0.02)
        for b in positions[:-1]:
            b.pop()
        return move_rows(game, nodes, positions, evals, depths)

    def look(_engine, board, _depth):
        time.sleep(0.005)
        return games.EVALS[board.ply()], None, []

    monkeypatch.setattr(analyse, "move_rows", slowly)
    monkeypatch.setattr(analyse, "evaluate", look)
    rows = one_game.look(games.game(), 3, lambda *_: None, lambda *_: None)
    assert [r["eval_after_cp"] for r in rows] == games.EVALS[1:]


def test_what_stockfish_finds_does_not_depend_on_what_it_was_asked_before():
    _, positions = analyse.read_positions(games.game())
    positions.pop()  # checkmate, which there is nothing to ask about
    limit = chess.engine.Limit(depth=12)

    def ask_all(order: list[int], processes: int) -> dict[int, tuple]:
        with stockfish.side_by_side(processes) as ask:
            asked = {i: ask(lambda engine, b=positions[i]: engine.analyse(b, limit)) for i in order}
            found = {i: search.result() for i, search in asked.items()}
        return {i: (info["score"], info["pv"], info["nodes"]) for i, info in found.items()}

    forwards = list(range(len(positions)))
    first = ask_all(forwards, 3)
    assert ask_all(forwards[::-1], 3) == first and ask_all(forwards, 1) == first


def test_the_processes_of_stockfish_end_with_the_question(monkeypatch):
    ended = []

    class Engine:
        def quit(self):
            ended.append(self)

    monkeypatch.setattr(stockfish, "Engine", Engine)
    with pytest.raises(ZeroDivisionError), stockfish.side_by_side(3) as ask:
        assert ask(lambda engine: type(engine)).result() is Engine
        ask(lambda _: 1 / 0).result()
    assert len(ended) == 3

"""`chess-coach move-labels`: the newest game first, nothing twice, room for whoever waits, no other table touched."""

import os
import sys
import threading
from datetime import UTC, datetime

import chess
import chess.pgn
import duckdb
import pytest
from fastapi.testclient import TestClient

from chess_coach import (
    analyse,
    api,
    cli,
    config,
    db,
    depths,
    jobs,
    labelled_games,
    lock,
    move_labels,
    one_game,
    openings,
    state,
    stockfish,
)
from chess_coach.config import coach_db, moves_parquet
from chess_coach.lazy import pl, schemas
from tests import games, searched

NAMES = ("castling", "en passant", "three moves")  # the newest first
DAYS = {"castling": 20, "en passant": 10, "three moves": 1, "a bishop given away": 25}  # of December
PAGES = ("games", "games/castling", "profile", "progress", "training-options", "brilliant", "path")


@pytest.fixture(scope="module")
def known(tmp_path_factory):
    """What Stockfish says about every position of the test games."""
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("CHESS_COACH_DATA_DIR", str(tmp_path_factory.mktemp("known")))
        searched.copy()
        return {
            (here.fen, lines): search
            for name in searched.NAMES
            for here in searched.game(name)
            for lines, search in ((1, here.one), (2, here.two))
        }


class Stockfish:
    """It knows the positions of the test games, and writes down what it was asked."""

    def __init__(self, full: bool = False):
        self.searched_by = stockfish.FULL_SEARCHED_BY if full else stockfish.SEARCHED_BY

    def every_depth(self, board, depth, lines=1):
        assert depth == 18 and lines == (2 if self.searched_by == stockfish.FULL_SEARCHED_BY else 1)
        self.asked.append(board.fen())
        self.meanwhile(board.fen())
        return dict(self.known[board.fen(), lines])

    def quit(self):
        pass


@pytest.fixture
def asked(data_dir, known, monkeypatch):
    """The positions that Stockfish was asked about, twice each. `Stockfish.meanwhile` is called at every one."""
    asked = []
    monkeypatch.setattr(Stockfish, "asked", asked, raising=False)
    monkeypatch.setattr(Stockfish, "known", known, raising=False)
    monkeypatch.setattr(Stockfish, "meanwhile", lambda self, fen: None, raising=False)
    monkeypatch.setattr(stockfish, "Engine", Stockfish)
    monkeypatch.setattr(labelled_games.fullspeed, "step_back", lambda: None)  # it would last for all other tests
    monkeypatch.setattr(openings, "download", lambda force=False: 0)
    monkeypatch.setattr(openings, "import_book", lambda: 0)
    db.build()
    for name in reversed(NAMES):
        add(name, known)
    return asked


def add(name: str, known: dict) -> None:
    """The game among the others, analysed as the app does it."""
    boards = searched.boards(name)
    pgn = chess.pgn.Game()
    pgn.setup(boards[0][0])
    pgn.add_line([move for _, move in boards[:-1]])
    game = games.game(name, "D", pgn=str(pgn), end_time=datetime(2026, 12, DAYS[name], tzinfo=UTC))
    found = []
    for board, _ in boards:
        search = known[board.fen(), 1]
        if not search:
            found.append(((-10000 if board.turn else 10000) if board.is_checkmate() else 0, None, []))
            continue
        line, side = search[18][0], 1 if board.turn else -1
        mate = line["mate"] and side * line["mate"]
        cp = side * line["cp"] if mate is None else 10000 if mate > 0 else -10000
        found.append((cp, mate, [chess.Move.from_uci(uci) for uci in line["pv"]]))
    nodes, positions = analyse.read_positions(game)
    one_game.add(game, analyse.move_rows(game, nodes, positions, found, [18] * len(positions)))


def tables() -> dict[str, list]:
    with duckdb.connect(str(coach_db()), read_only=True) as con:
        names = [name for (name,) in con.execute("SELECT table_name FROM duckdb_tables()").fetchall()]
        return {name: con.execute(f"SELECT * FROM {name}").fetchall() for name in names}


def labels(name: str) -> list[tuple[str, str, float]]:
    return [
        (label, reason, sure) for game, _, label, reason, sure, _ in sorted(tables()["move_labels"]) if game == name
    ]


# ---------- what it does ----------


def test_every_analysed_game_gets_its_labels_and_nothing_else_changes(asked, capsys):
    with TestClient(api.create_app()) as client:
        shown = {page: client.get(f"/api/{page}").json() for page in PAGES}
        before, files = tables(), {path.name: path.read_bytes() for path in config.parquet_dir().iterdir()}
        labelled_games.run(workers=1)
        after = tables()
        assert {page: client.get(f"/api/{page}").json() for page in PAGES} == shown
    assert before.pop("move_labels") == [] and before["game_reports"] and before["moves"]
    made = after.pop("move_labels")
    assert after == before
    assert {path.name: path.read_bytes() for path in config.parquet_dir().iterdir() if path.name in files} == files
    assert len(made) == len(before["moves"]) and {row[-1] for row in made} == {move_labels.RULES}
    searched.copy()
    for name in NAMES:
        judged = move_labels.judge(searched.game(name))
        assert labels(name) == [(one.label, one.reason, round(one.sure, 3)) for one in judged]
    said = capsys.readouterr().out.splitlines()
    assert said[0].startswith("3 games are to label, the newest first.")
    assert [line.split(":")[0] for line in said[1:4]] == [
        "[1/3] game castling of 2026-12-20",
        "[2/3] game en passant of 2026-12-10",
        "[3/3] game three moves of 2026-12-01",
    ]
    assert said[4:] == ["Every analysed game has its labels."]


def test_nothing_is_done_twice(asked, known, monkeypatch):
    labelled_games.run(workers=2)
    once, made = len(asked), tables()["move_labels"]
    assert once == len(set(asked)) * 2  # the start of a game is searched for one of them only
    monkeypatch.setattr(move_labels, "judge", lambda game: pytest.fail("a game was judged again"))
    labelled_games.run(workers=2)
    db.build()
    assert tables()["move_labels"] == made
    monkeypatch.undo()


def test_a_game_that_comes_later_is_the_only_one_to_do(asked, known, capsys):
    labelled_games.run(workers=1)
    made, once = tables()["move_labels"], len(asked)
    add("a bishop given away", known)
    assert [game["game_id"] for game in labelled_games.unlabelled()] == ["a bishop given away"]
    assert set(tables()["move_labels"]) == set(made)  # still there after the others were made again
    labelled_games.run(workers=1)
    assert labels("a bishop given away")[2][0] == "Blunder"
    assert set(made) < set(tables()["move_labels"])
    assert len(asked) == once + 2 * 4  # the start of a game was known


def test_it_takes_a_number_of_games(asked, capsys):
    cli.main(["move-labels", "--games", "2", "--workers", "1"])
    assert {row[0] for row in tables()["move_labels"]} == {"castling", "en passant"}
    assert capsys.readouterr().out.endswith("1 game is without labels. Run this again to go on.\n")
    with pytest.raises(SystemExit):
        cli.main(["move-labels", "--games", "0"])


def test_it_can_be_stopped_and_goes_on_where_it_was(asked, capsys, monkeypatch):
    second = searched.boards("en passant")[1][0].fen()

    def ctrl_c(self, fen):
        if fen == second:
            raise KeyboardInterrupt

    monkeypatch.setattr(Stockfish, "meanwhile", ctrl_c)
    labelled_games.run(workers=1)
    assert "Stopped. The games that were done keep their labels." in capsys.readouterr().out
    assert {row[0] for row in tables()["move_labels"]} == {"castling"}
    monkeypatch.setattr(Stockfish, "meanwhile", lambda self, fen: None)
    asked.clear()
    labelled_games.run(workers=1)
    assert {row[0] for row in tables()["move_labels"]} == set(NAMES)
    assert not set(asked) & {board.fen() for board, _ in searched.boards("castling")}
    assert searched.boards("en passant")[0][0].fen() not in asked  # nor what was found before it stopped


def test_new_rules_and_another_best_move_make_new_labels(asked, monkeypatch):
    labelled_games.run(workers=1)
    asked.clear()
    monkeypatch.setattr(labelled_games, "RULES", move_labels.RULES + 1)
    assert len(labelled_games.unlabelled()) == 3
    labelled_games.run(workers=1)
    assert {row[-1] for row in tables()["move_labels"]} == {move_labels.RULES + 1}
    moves = pl.read_parquet(moves_parquet())  # as `analyse --endings` can change it
    first = (pl.col("game_id") == "three moves") & (pl.col("ply") == 1)
    moves.with_columns(pl.when(first).then(pl.lit("d2d4")).otherwise("best_uci").alias("best_uci")).write_parquet(
        moves_parquet()
    )
    assert [game["game_id"] for game in labelled_games.unlabelled()] == ["three moves"]
    labelled_games.run(workers=1)
    assert labels("three moves")[0][0] == "Excellent" and labelled_games.unlabelled() == []
    assert asked == []  # all of it from the searches that were kept


# ---------- whoever waits comes first ----------


def test_it_waits_while_a_job_is_under_way(asked, capsys, monkeypatch):
    monkeypatch.setattr(labelled_games, "LOOK", 0.01)
    job, _ = state.add_job("game", {"game_id": "1"})
    state.update_job(job["id"], status="running", pid=os.getpid())
    monkeypatch.setattr(jobs, "_alive", lambda pid, job_id: True)
    over = []

    def finish():
        assert asked == []
        over.append(True)
        state.update_job(job["id"], status="done")

    monkeypatch.setattr(Stockfish, "meanwhile", lambda self, fen: over or pytest.fail("it searched beside a job"))
    timer = threading.Timer(0.5, finish)
    timer.start()
    labelled_games.run(games=1, workers=2)
    timer.join()
    said = capsys.readouterr().out
    assert said.count("The app is fetching or analysing games. This waits until that is done.") == 1
    assert said.count("Going on.") == 1
    assert labels("castling")


def test_it_can_be_stopped_while_it_waits(asked, monkeypatch):
    monkeypatch.setattr(labelled_games, "_a_job_is_under_way", lambda: True)
    room = labelled_games._Room()
    waiting = threading.Thread(target=room.make)
    waiting.start()
    room.close()
    waiting.join(timeout=5)
    assert not waiting.is_alive()


def test_two_do_not_run_at_once(asked):
    with lock.labels(), pytest.raises(SystemExit, match="The labels are being made already"):
        cli.main(["move-labels"])
    assert asked == []


def test_labels_are_not_lost_when_the_database_is_in_use(asked, capsys, monkeypatch):
    monkeypatch.setattr(labelled_games, "WAIT_FOR_LOCK", 0.05)
    with lock.pipeline():
        labelled_games.run(workers=1)
    assert "The labels are kept. They are not in coach.duckdb yet" in capsys.readouterr().out
    assert tables()["move_labels"] == []
    asked.clear()
    labelled_games.run(workers=1)
    assert len(tables()["move_labels"]) == labelled_games.kept().height > 0 and asked == []


def test_a_database_that_was_cut_short_is_still_seen_to_be(asked):
    """A label is not a sign that a game's mistakes were worked out."""
    from chess_coach import newcomer

    os.utime(coach_db(), (1, 1))
    assert newcomer.cut_short()
    labelled_games.run(workers=1)
    assert newcomer.cut_short() and len(tables()["move_labels"]) > 0


# ---------- what can be missing ----------


def test_a_database_from_before_the_table_works(asked):
    with duckdb.connect(str(coach_db())) as con:
        con.execute("DROP TABLE move_labels")
    with TestClient(api.create_app()) as client:
        assert [client.get(f"/api/{page}").status_code for page in PAGES] == [200] * len(PAGES)
        labelled_games.run(workers=1)
        assert len(tables()["move_labels"]) > 0
        assert [client.get(f"/api/{page}").status_code for page in PAGES] == [200] * len(PAGES)


def test_a_search_that_lacks_a_depth_is_made_once_more(asked, known, monkeypatch, caplog):
    here = searched.boards("en passant")[1][0].fen()
    found = {depth: lines for depth, lines in known[here, 2].items() if depth != 16}
    monkeypatch.setattr(Stockfish, "known", known | {(here, 2): found})
    monkeypatch.setattr(Stockfish, "meanwhile", lambda self, fen: None)
    labelled_games.run(workers=1)
    assert asked.count(here) == 4  # both searches twice, and no other position
    assert all(
        asked.count(board.fen()) <= 2 for name in NAMES for board, _ in searched.boards(name) if board.fen() != here
    )
    [said] = caplog.messages
    assert said.startswith("Game en passant gets no labels: The search of position 2 of the game by the full-size")
    assert said.endswith("lacks depth 16.")
    assert {row[0] for row in tables()["move_labels"]} == {"castling", "three moves"}
    monkeypatch.setattr(Stockfish, "known", known)
    labelled_games.run(workers=1)
    assert labels("en passant") and labelled_games.unlabelled() == []


def test_a_game_that_stockfish_failed_on_is_left_for_the_next_run(asked, monkeypatch, caplog, capsys):
    here = searched.boards("castling")[0][0].fen()

    def fails(self, fen):
        if fen == here:
            raise stockfish.EngineFailedError("Stockfish was too slow.")

    monkeypatch.setattr(Stockfish, "meanwhile", fails)
    labelled_games.run(workers=1)
    [said] = caplog.messages
    assert said.startswith("Game castling is left for the next run: Stockfish was too slow.")
    assert "[1/3] game castling of 2026-12-20: left without labels, see above" in capsys.readouterr().out
    assert {row[0] for row in tables()["move_labels"]} == {"en passant", "three moves"}


def test_it_gives_up_when_stockfish_fails_again_and_again(asked, monkeypatch):
    def fails(self, fen):
        raise stockfish.EngineFailedError("Stockfish was too slow.")

    monkeypatch.setattr(Stockfish, "meanwhile", fails)
    with pytest.raises(SystemExit, match="Stockfish was too slow"):
        cli.main(["move-labels", "--workers", "1"])


def test_without_the_full_size_stockfish_it_says_so_at_once(asked, monkeypatch, tmp_path):
    monkeypatch.setattr(stockfish, "FULL_JS", tmp_path / "stockfish-19-single.js")
    with pytest.raises(SystemExit, match=r"The full-size Stockfish .* was not found"):
        cli.main(["move-labels"])
    assert asked == []


def test_with_no_analysed_game_there_is_nothing_to_do(data_dir, capsys):
    labelled_games.run()
    assert capsys.readouterr().out == "No game is analysed yet, so there is nothing to label.\n"


def test_the_table_has_the_columns_that_were_promised():
    assert list(schemas.MOVE_LABELS) == ["game_id", "ply", "label", "reason", "sure", "rules"]
    assert depths.file().name == "depths.sqlite"


@pytest.mark.skipif(sys.platform != "win32", reason="the numbers are those of Windows")
def test_its_process_leaves_the_processor_to_others():
    import subprocess

    code = (
        "import ctypes, sys\nfrom chess_coach import fullspeed\nfullspeed.step_back()\n"
        "import subprocess\n"
        'ask = \'import ctypes; k = ctypes.WinDLL("kernel32"); k.GetCurrentProcess.restype = ctypes.c_void_p; '
        "print(k.GetPriorityClass(ctypes.c_void_p(k.GetCurrentProcess())))'\n"
        "print(subprocess.run([sys.executable, '-c', ask], capture_output=True, text=True).stdout)"
    )
    found = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
    assert found.stdout.split() == [str(subprocess.BELOW_NORMAL_PRIORITY_CLASS)]  # and so has what it starts

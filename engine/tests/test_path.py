"""The path: what its table names is there, and where a player stands follows from what they did."""

import re
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import chess
import duckdb
import polars as pl
import pytest
import zstandard
from fastapi.testclient import TestClient

from chess_coach import classify, config, db, knowledge, level, library, openings, path, play, schemas, state, training
from chess_coach.coach import direct, plan, tools, walks
from evals.world import LIBRARY as REAL_PUZZLES
from tests import world

LEVELS = path.table()
STEPS = [(name, step) for name, p in LEVELS.items() for step in p["steps"]]
BOARDS = [(step["id"], b) for _, step in STEPS for b in step.get("boards", ())]
GAMES = [(step["id"], g) for _, step in STEPS for g in step.get("play", ())]
PUZZLES = [(step["id"], p) for _, step in STEPS for p in step.get("puzzles", ())]
MIDDLE = {"new": 600, "beginner": 1000, "club": 1450, "strong": 1950, "master": 2500}
START = datetime(2026, 6, 1, 4, 0, tzinfo=UTC)


# ---------- what the table names ----------


def test_every_step_has_its_own_id_and_no_level_is_empty():
    ids = [step["id"] for _, step in STEPS]
    assert len(ids) == len(set(ids)) and list(LEVELS) == list(level.STEPS)
    assert all(p["steps"] for p in LEVELS.values())


def test_every_note_is_in_the_encyclopedia_and_every_lesson_can_be_walked():
    for _, step in STEPS:
        for note in (*step["teach"], *step["notes"]):
            assert note in knowledge.notes(), f"{step['id']} names {note}"
        for note in step["teach"]:
            assert plan.of_note(knowledge.notes()[note])["parts"]


def test_every_kind_of_mistake_has_a_step_that_shows_it():
    for name, p in LEVELS.items():
        shown = [s for step in p["steps"] for s in step.get("shows", {}).get("patterns", ())]
        if name in ("beginner", "club", "strong"):
            assert sorted(shown) == sorted(classify.PATTERNS), name
        else:
            assert not shown


def test_every_puzzle_task_can_be_met():
    for step_id, task in PUZZLES:
        assert task["level"] in training.LEVELS, step_id
        assert 1 <= task["count"] <= training.MAX_SET and task.get("right", 1) <= path.OF, step_id


@pytest.mark.parametrize(("step_id", "board"), BOARDS)
def test_a_board_is_a_legal_position_with_the_answer_in_it(step_id, board):
    b = chess.Board(board["fen"])
    assert b.is_valid(), step_id
    move = b.parse_san(board["move"])
    assert b.san(move) == board["move"]
    if board["move"].endswith("#"):  # another mate would be told it is not the move
        after = [(m, b.copy()) for m in b.legal_moves]
        for m, then in after:
            then.push(m)
        assert [m for m, then in after if then.is_checkmate()] == [move]


@pytest.mark.parametrize("board", [b for step_id, b in BOARDS if step_id == "free-or-guarded"])
def test_of_two_pieces_to_take_one_is_free_and_the_words_say_who_guards_the_other(board):
    """A rook on d8 was said to guard a bishop on e7, and it was the bishop that guarded the rook."""
    b = chess.Board(board["fen"])
    to_take = {m.to_square: chess.piece_name(b.piece_type_at(m.to_square)) for m in b.legal_moves if b.is_capture(m)}
    b.push_san(board["move"])  # the words are said after it
    guards = {
        name: {chess.piece_name(b.piece_type_at(s)) for s in b.attackers(b.turn, to)} for to, name in to_take.items()
    }
    free, guard, other = re.fullmatch(r"Nothing guarded the (\w+)\. A (\w+) guards the (\w+)\.", board["says"]).groups()
    assert guards == {free: set(), other: {guard}} and to_take[b.peek().to_square] == free


@pytest.mark.parametrize(("step_id", "game"), GAMES)
def test_a_game_can_be_played_from_its_position(step_id, game):
    assert chess.Board(game["fen"]).is_valid() and game["level"] in {None, *play.LEVELS}
    assert game["goal"] in {None, "win", "draw"} and game["times"] >= 1 and game["color"] in ("white", "black")


def strings(found) -> Iterator[str]:
    """Every name and every text in a part of the table."""
    if isinstance(found, str):
        yield found
    elif isinstance(found, dict):
        for name, value in found.items():
            yield from strings(name)
            yield from strings(value)
    elif isinstance(found, list | tuple):
        for value in found:
            yield from strings(value)


def test_what_is_read_out_is_short_and_plain():
    assert [text for text in strings(LEVELS) if re.search("[\u2013\u2014]", text)] == []
    for _, step in STEPS:
        assert len(step["title"]) <= 40 and step["can"].endswith("."), step["id"]


# Lines of the Lichess opening book, as it names them.
BOOK = {
    "b": [
        ("B10", "Caro-Kann Defense", "1. e4 c6"),
        ("B12", "Caro-Kann Defense", "1. e4 c6 2. d4 d5"),
        ("B12", "Caro-Kann Defense: Advance Variation", "1. e4 c6 2. d4 d5 3. e5"),
    ],
    "c": [
        ("C25", "Vienna Game", "1. e4 e5 2. Nc3"),
        ("C29", "Vienna Game: Vienna Gambit", "1. e4 e5 2. Nc3 Nf6 3. f4"),
        ("C44", "Scotch Game", "1. e4 e5 2. Nf3 Nc6 3. d4"),
        ("C44", "Scotch Game: Scotch Gambit", "1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Bc4"),
        ("C46", "Three Knights Opening", "1. e4 e5 2. Nf3 Nc6 3. Nc3"),
        ("C47", "Four Knights Game", "1. e4 e5 2. Nf3 Nc6 3. Nc3 Nf6"),
        ("C47", "Four Knights Game: Scotch Variation", "1. e4 e5 2. Nf3 Nc6 3. Nc3 Nf6 4. d4"),
        ("C50", "Italian Game", "1. e4 e5 2. Nf3 Nc6 3. Bc4"),
        ("C50", "Italian Game: Giuoco Piano", "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5"),
        ("C51", "Italian Game: Evans Gambit", "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. b4"),
        ("C52", "Italian Game: Evans Gambit", "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. b4 Bxb4 5. c3 Ba5 6. O-O d6"),
        ("C60", "Ruy Lopez", "1. e4 e5 2. Nf3 Nc6 3. Bb5"),
        ("C65", "Ruy Lopez: Berlin Defense", "1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6"),
    ],
    "e": [
        ("E00", "Catalan Opening", "1. d4 Nf6 2. c4 e6 3. g3"),
        ("E00", "Catalan Opening", "1. d4 Nf6 2. c4 e6 3. g3 d5"),
        ("E06", "Catalan Opening: Closed", "1. d4 Nf6 2. c4 e6 3. g3 d5 4. Bg2 Be7 5. Nf3"),
    ],
}


@pytest.fixture
def lichess(data_dir):
    """A library and an opening book in the test's own folder, made as `chess-coach library` and `openings` make them.

    The puzzles are the evals' slice of the real library. It has ratings from 800 to 2200 only, so each puzzle stands
    at every level here, with a rating of that level."""
    head, *rows = zstandard.ZstdDecompressor().decompress(REAL_PUZZLES.read_bytes()).decode().splitlines()
    lines = [head]
    for name, (low, high) in training.LEVELS.items():
        for n, row in enumerate(rows):
            puzzle, fen, moves, _, *rest = row.split(",")
            lines.append(",".join([f"{puzzle}{name}", fen, moves, str(low + n % (high - low + 1)), *rest]))
    library.csv_path().parent.mkdir(parents=True)
    library.csv_path().write_bytes(zstandard.ZstdCompressor().compress("\n".join(lines).encode()))
    library.import_csv()
    openings.openings_dir().mkdir(parents=True)
    for part in openings.PARTS:
        told = ["eco\tname\tpgn", *("\t".join(line) for line in BOOK.get(part, ()))]
        (openings.openings_dir() / f"{part}.tsv").write_text("\n".join(told) + "\n", encoding="utf-8")
    openings.import_book()


def test_every_puzzles_task_names_a_theme_that_exists_and_is_filled_from_its_own_level(lichess):
    """On the made-up library, where every puzzle stands at every level: a theme that no puzzle has fails here, and so
    does a pick that leaves the level or the theme. Whether the real library has enough of each is asked below."""
    for step_id, task in PUZZLES:
        themes = [task["theme"]] if task["theme"] else None
        try:
            found = training.pick(training.Wish(task["count"], themes=themes, level=task["level"], source="library"))
        except training.TrainingError:
            found = []
        low, high = training.LEVELS[task["level"]]
        assert len(found) == task["count"], f"{step_id}: {len(found)} of {task['theme']} for {task['level']}"
        assert all(low <= p["rating"] <= high and set(themes or ()) <= set(p["themes"]) for p in found), step_id


NAMED = [name for _, step in STEPS for name in step.get("openings", {}).get("names", ())]


def test_every_opening_named_makes_a_lesson_from_its_line_in_a_book_that_has_it(lichess):
    """On `BOOK`, the lines typed in above: a name is found as it stands and its lesson has moves. Whether the real
    book has every name is asked below."""
    assert NAMED
    for name in NAMED:
        lesson = plan.of_opening(plan.find_opening(name), None)
        assert lesson["opening"]["name"] == name and lesson["parts"][0]["moves"], name


@pytest.fixture
def of_this_computer(monkeypatch):
    """The library and the opening book in `engine/data`, where a computer that runs the app has them. They are only
    read. A computer without them, such as the one the gate runs on, skips."""
    monkeypatch.setenv("CHESS_COACH_DATA_DIR", str(config.ENGINE_ROOT / "data"))
    openings.book.cache_clear()

    def there(file):
        if not file.exists():
            pytest.skip(f"{file.name} is not on this computer")
        return file

    yield there
    openings.book.cache_clear()


def test_the_library_of_this_computer_has_puzzles_for_every_theme_and_level_named(of_this_computer):
    con = duckdb.connect(str(of_this_computer(config.library_db())), read_only=True)
    try:
        for step_id, task in PUZZLES:
            low, high = training.LEVELS[task["level"]]
            there = con.execute(
                "SELECT count(*) FROM puzzles WHERE rating BETWEEN ? AND ? AND (? IS NULL OR list_contains(themes, ?))",
                [low, high, task["theme"], task["theme"]],
            ).fetchone()[0]
            assert there >= 500, f"{step_id}: {there} of {task['theme']} for {task['level']}"
    finally:
        con.close()


def test_the_book_of_this_computer_has_every_opening_named(of_this_computer):
    of_this_computer(openings.book_parquet())
    for name in NAMED:
        assert plan.of_opening(plan.find_opening(name), None)["opening"]["name"] == name


# ---------- a player ----------


class Life:
    """Somebody who practises, one day after the other."""

    def __init__(self, monkeypatch, name: str):
        self.now, self.puzzles, self.n = START, {}, 0
        monkeypatch.setattr(state, "now_iso", lambda: self.now.strftime("%Y-%m-%dT%H:%M:%SZ"))
        monkeypatch.setattr(path.queries, "puzzles_of", lambda attempts: self.puzzles)
        state.init()
        level.say(name)

    def later(self, days: int = 1) -> "Life":
        self.now += timedelta(days=days)
        return self

    def solve(self, theme: str, tries: str, band: str = "beginner", source: str = "lichess") -> "Life":
        """`tries` is a letter for each puzzle: r for right at the first try, w for wrong, s for skipped, and g for a
        good move that is not the answer."""
        for letter in tries:
            self.n += 1
            self.now += timedelta(seconds=1)
            puzzle = {"themes": [theme], "rating": None if source == "mine" else MIDDLE[band], "source": source}
            self.puzzles[f"p{self.n}"] = puzzle
            result = {"r": "solved", "w": "failed", "s": "skipped", "g": "good"}[letter]
            state.record_attempt(f"p{self.n}", result, letter == "r", int(letter == "w"), 0, 900, None)
        return self

    def lesson(self, slips: int = 0, how: str = "together", **what) -> "Life":
        """A lesson gone through to the end: note=, step= or opening= and how many parts it has."""
        made = {"title": "x", "note": what.get("note"), "opening": None, "parts": [{}] * what.get("parts", 3)}
        if "opening" in what:
            made["opening"] = {"name": what["opening"]}
        if "step" in what:
            made["step"] = what["step"]
        state.add_walk("s", made, {"finished": {"at": state.now_iso(), "how": how, "slips": slips}})
        return self

    def play(self, step_id: str, n: int = 0, result: str | None = "1-0", moves: tuple = (), **over) -> "Life":
        self.n += 1
        g = path.step(step_id)["play"][n] | over
        state.keep_simulation(f"g{self.n}", g["fen"], g["color"], g["level"] or 5, list(moves), result)
        return self

    def path(self) -> dict:
        return path.current(self.now)

    def step(self, step_id: str) -> dict:
        return next(s for s in self.path()["steps"] if s["id"] == step_id)


@pytest.fixture
def life(data_dir, monkeypatch):
    return lambda name="beginner": Life(monkeypatch, name)


def of_games(data_dir, games: list[tuple[datetime, list[tuple[str, list[str]]]]], loss: float = 0.3) -> None:
    """The player's analysed games: when each was, and the pattern and themes of its mistakes."""
    world.build(data_dir)
    reports, events, mistakes = [], [], []
    for n, (end, slips) in enumerate(games):
        game = f"own{n}"
        report = {"game_id": game, "end_time": end, "time_class": "rapid"}
        reports.append({c: None for c in schemas.GAME_REPORTS} | report)
        for k, (pattern, themes) in enumerate(slips):
            made = {"event_id": f"{game}:{k}", "game_id": game, "ply": k * 2 + 1, "end_time": end, "loss": loss}
            events.append(world.event(**made, missed_themes=themes, allowed_themes=[]))
            mistakes.append({c: None for c in schemas.MISTAKES} | made | {"pattern": pattern})
    for rows, name, schema in ((reports, "game_reports", schemas.GAME_REPORTS), (events, "events", schemas.EVENTS),
                               (mistakes, "mistakes", schemas.MISTAKES)):  # fmt: skip
        pl.DataFrame(rows, schema=schema).write_parquet(config.parquet_dir() / f"{name}.parquet")
    db.build()


@pytest.mark.parametrize(
    ("best", "why"),
    [
        ((85.0, 85.0, 100.0), "There are 3 games that you were winning and did not win."),
        ((75.0, 75.0, 100.0), "There is one game that you were winning and did not win."),
    ],
)
def test_every_game_that_was_winning_and_not_won_is_counted(life, data_dir, best, why):
    alex = life("club")
    world.build(data_dir, outcome="L")
    # One move gave games 1 and 2 away. No single move did in game 3, where the time ran out.
    games = pl.read_parquet(config.games_parquet())
    pl.concat([games, games[:1].with_columns(game_id=pl.lit("3"))]).write_parquet(config.games_parquet())
    moves = pl.read_parquet(config.moves_parquet())[:1].with_columns(mover_win_before=75.0, mover_win_after=20.0)
    pl.concat([moves, moves.with_columns(game_id=pl.lit("2"))]).write_parquet(config.moves_parquet())
    reports = [{c: None for c in schemas.GAME_REPORTS}
               | {"game_id": game, "end_time": START, "time_class": "rapid", "best_win": win}
               for game, win in zip(("1", "2", "3"), best, strict=True)]  # fmt: skip
    pl.DataFrame(reports, schema=schemas.GAME_REPORTS).write_parquet(config.parquet_dir() / "game_reports.parquet")
    db.build()
    assert alex.step("win-won-games")["why"] == why


def ids(found: dict) -> list[str]:
    return [s["id"] for s in found["steps"]]


# ---------- where a step stands ----------


def test_somebody_who_has_done_nothing_starts_at_the_first_step(life):
    found = life("new").path()
    assert (found["level"], found["kind"], found["now"]) == ("new", "path", "pawn")
    assert ids(found) == [s["id"] for s in LEVELS["new"]["steps"]]
    first = found["steps"][0]
    assert (first["state"], first["skipped"], first["next"], first["progress"]) == ("open", False, 0, None)
    assert first["do"][0] == {
        "kind": "walk", "label": f"The lesson: {knowledge.notes()['first-steps/1-pawn'].title}", "done": False,
        "start": {"note": "first-steps/1-pawn", "how": "together"},
    }  # fmt: skip
    assert first["why"] == "It is the first step." and first["board"]["fen"]


def test_who_has_played_a_whole_game_is_not_sent_to_the_pawn(life):
    found = life("new").play("whole-game").path()
    step = next(s for s in found["steps"] if s["id"] == "mate")
    assert found["now"] == "mate" and step["why"].startswith("You play whole games already")
    assert life("new").play("whole-game").play("pawn", result=None).path()["now"] == "mate"  # with a child, say
    # Who began with the pieces goes on with them, whatever else they played.
    alex = life("new").lesson(note="first-steps/1-pawn").play("whole-game")
    assert alex.path()["now"] in ("pawn", "rook")


def test_puzzles_are_known_after_enough_right_on_two_days(life):
    alex = life()
    assert alex.solve("fork", "rrggggg").step("fork")["state"] == "open"  # only what was right or wrong counts
    assert alex.solve("fork", "rrrrrrrr").step("fork")["state"] == "going"
    alex.solve("fork", "rrrrrrrrrr", "new")
    step = alex.step("fork")
    assert step["state"] == "going" and "another day" in step["progress"]
    alex.later().solve("fork", "r").solve("fork", "r", "new")
    assert alex.step("fork")["state"] == "known" and alex.step("fork")["next"] is None


def test_what_was_skipped_or_wrong_shows_nothing(life):
    alex = life("club")
    alex.solve("fork", "rrrrr", "club").solve("fork", "sssss", "club").later().solve("fork", "wwwww", "club")
    said = "5 of your last 10 on this idea right at the first try. It takes 6, on two different days."
    assert alex.step("forks")["progress"] == said


def test_puzzles_that_are_too_easy_for_the_step_do_not_count(life):
    alex = life("club")
    alex.solve("fork", "rrrrrrrrrr", "beginner").later().solve("fork", "rrrrrrrrrr", "beginner")
    assert alex.step("forks")["state"] == "open"


def test_two_wrong_in_a_row_bring_a_known_step_back_and_two_right_settle_it(life):
    alex = life("club")
    alex.solve("fork", "rrrrrr", "club").later().solve("fork", "rrrr", "club")
    assert alex.step("forks")["state"] == "known"
    alex.later().solve("fork", "w", "club")
    assert alex.step("forks")["state"] == "known"
    alex.solve("fork", "w", "club")
    found = alex.path()
    assert found["now"] == "forks" and alex.step("forks")["state"] == "shaky"
    assert alex.step("forks")["why"] == "You knew this, and the last two went wrong."
    assert alex.solve("fork", "rr", "club").step("forks")["state"] == "known"


def test_boards_count_on_another_day_than_the_lesson(life):
    alex = life("new")
    alex.lesson(note="first-steps/2-rook").lesson(step="rook", how="you_play")
    assert alex.step("rook")["state"] == "going"
    alex.later().lesson(step="rook", how="you_play", slips=1)
    assert alex.step("rook")["progress"] == "2 of 3 boards right at the first try. It takes 3."
    assert alex.later().lesson(step="rook", how="you_play").step("rook")["state"] == "known"


def test_a_lesson_is_not_called_done_before_both_of_its_step_are(life):
    alex = life("new").lesson(note="first-steps/3-bishop")
    assert alex.step("bishop-queen")["progress"] is None
    assert alex.lesson(note="first-steps/4-queen").step("bishop-queen")["progress"].startswith("The lesson is done.")


def test_every_lesson_that_was_finished_is_named_and_the_boards_of_a_step_are_none(life):
    alex = life("new")
    assert alex.path()["taught"] == []
    alex.lesson(note="first-steps/2-rook").lesson(step="rook", how="you_play")
    for _ in range(40):
        alex.lesson(note="tactics/fork")
    assert alex.path()["taught"] == ["first-steps/2-rook", "tactics/fork"]


def test_when_today_was_enough_the_path_goes_on_with_the_next_step(life):
    alex = life("new")
    alex.lesson(note="first-steps/1-pawn").play("pawn", moves=("e2e4", "e7e8q"), result=None)
    pawn = alex.step("pawn")
    assert (pawn["state"], pawn["next"], alex.path()["now"]) == ("going", None, "rook")
    assert alex.later().path()["now"] == "pawn"


def test_a_game_counts_when_it_was_what_the_step_asked_for(life):
    alex = life("new")
    alex.play("queen-mate", result="1/2-1/2").play("queen-mate", level=5).play("queen-mate")
    assert alex.step("queen-mate")["progress"] == "Won once. It takes 2."
    assert alex.play("queen-mate").step("queen-mate")["state"] == "known"


def test_the_game_with_pawns_is_won_by_the_first_queen_and_no_other_game_is(life):
    goals = {t["start"]["title"]: t["start"]["goal"] for s in life("new").path()["steps"] for t in s["do"]
             if t["kind"] == "play"}  # fmt: skip
    assert [title for title, goal in goals.items() if goal == "queen"] == ["Pawns only: be the first to make a queen"]


def test_a_draw_is_enough_where_the_step_asks_to_hold(life):
    alex = life("club")
    alex.play("pawn-endings", 0, "1/2-1/2").play("pawn-endings", 1, "1/2-1/2")
    assert [t["done"] for t in alex.step("pawn-endings")["do"] if t["kind"] == "play"] == [False, True]


def test_the_first_ten_moves_count_without_the_rest_of_the_game(life):
    alex = life()
    for _ in range(5):
        alex.play("opening-rules", result=None, moves=("e2e4",) * path.OPENING_PLIES).later()
    alex.play("opening-rules", result=None, moves=("e2e4",) * (path.OPENING_PLIES - 1))
    assert alex.step("opening-rules")["progress"] == "Played to the end 5 times. It takes 6."
    alex.play("opening-rules", result=None, moves=("e2e4",) * path.OPENING_PLIES, color="black")
    assert alex.step("opening-rules")["state"] == "known"


def test_openings_are_known_when_played_through_without_a_slip(life):
    alex = life()
    alex.lesson(opening="Italian Game")
    assert alex.later().step("first-openings")["do"][0]["start"] == {"opening": "Italian Game", "how": "you_play"}
    for _ in range(2):
        for name in ("Italian Game", "Four Knights Game"):
            alex.lesson(opening=name, how="you_play")
        alex.later()
    assert alex.step("first-openings")["state"] == "known"


def test_any_opening_of_their_own_will_do_at_a_club(life):
    alex = life("club")
    for _ in range(3):
        alex.lesson(opening="French Defense", how="you_play").later()
    step = alex.step("your-opening")
    assert step["state"] == "known" and step["do"][0]["label"] == "Play: French Defense"


# ---------- what the player's games say ----------


def _days(n: int) -> datetime:
    return START - timedelta(days=n)


def test_the_reason_counts_every_game_that_had_what_it_names(life, data_dir):
    # A mate missed in a rook ending is handed to the step about rook endings, and was still a mate that was not seen.
    check, mate = ("missed_check", []), ("missed_mate", ["rookEndgame"])
    of_games(data_dir, [(_days(n), [check] if n < 3 else [mate] * 4 if n == 3 else []) for n in range(1, 31)])
    alex = life("club")
    said = "3 of your last 30 analysed games had a checkmate or a strong check you did not see."
    assert alex.step("finish")["why"] == said
    assert alex.step("rook-endings")["why"] == "1 of your last 30 analysed games had a costly slip in the endgame."


def test_a_club_player_who_loses_pieces_to_forks_gets_forks_first(life, data_dir):
    forks, quiet = ("allowed_tactic", ["fork"]), ("quiet_mistake", [])
    of_games(data_dir, [(_days(n), [forks] * 2 + [quiet] * (n % 3 == 0)) for n in range(1, 31)])
    found = life("club").path()
    assert found["now"] == "forks" and ids(found)[:2] == ["forks", "a-plan"]
    assert found["steps"][0]["why"] == "30 of your last 30 analysed games had a fork you missed or allowed."
    shown = found["steps"][0]["board"]  # the position before the mistake: it is the player who has a move to find
    assert (chess.Board(shown["fen"]).turn == chess.WHITE) == (shown["orientation"] == "white")


def test_one_game_is_not_called_the_last_one_game(life, data_dir):
    of_games(data_dir, [(_days(1), [("allowed_tactic", ["fork"])])])
    alex = life("club")
    said = [s["why"] for s in alex.path()["steps"] if "analysed game" in s["why"]]
    assert said and all(why.startswith("Your one analysed game so far had ") for why in said)


def test_a_few_games_are_a_hint_and_change_no_order(life, data_dir):
    of_games(data_dir, [(_days(n), [("allowed_tactic", ["fork"])]) for n in range(1, 6)])
    found = life("club").path()
    assert ids(found)[0] == "loose-pieces"
    why = next(s for s in found["steps"] if s["id"] == "forks")["why"]
    assert why.startswith("5 of your last 5 analysed games") and why.endswith("not a pattern yet.")


def test_a_mistake_that_is_back_in_their_games_brings_the_step_back(life, data_dir):
    fork = [("allowed_tactic", ["fork"])]
    before = [(_days(n), []) for n in range(1, 25)]
    since = [(START + timedelta(days=3 + n), fork if n % 2 else []) for n in range(24)]
    of_games(data_dir, before + since)
    alex = life("club")
    alex.solve("fork", "rrrrrr", "club").later().solve("fork", "rrrr", "club")
    assert alex.path()["steps"]  # the games since are in the data already, whatever day it is
    step = alex.later(3).step("forks")
    assert step["state"] == "shaky"
    assert step["why"] == "It is back in your games: 10 of the last 20 had a fork you missed or allowed, and 0 of " \
                          "the 20 before you practised it."  # fmt: skip


# ---------- going on ----------


def through(level_name: str, but: str | None = None) -> None:
    for one in LEVELS[level_name]["steps"]:
        if one["id"] != but:
            path.skip(one["id"], True)


def test_a_skipped_step_is_not_offered_and_can_be_taken_up(life):
    alex = life("new")
    path.skip("pawn", True)
    found = alex.path()
    assert found["now"] == "rook" and found["steps"][0]["skipped"]
    path.skip("pawn", False)
    assert alex.path()["now"] == "pawn"
    with pytest.raises(path.UnknownStepError):
        path.skip("nothing", True)


def test_who_is_through_a_level_goes_on_with_the_next(life):
    alex = life("new")
    through("new")
    found = alex.path()
    assert (found["level"], found["now"]) == ("beginner", "free-pieces")
    assert "through the steps before" in found["says"]


def test_a_step_that_slips_comes_back_from_the_level_before(life):
    alex = life("beginner")
    through("beginner", but="pin-skewer")
    for theme in ("pin", "skewer"):
        alex.solve(theme, "rrrrr")
    alex.later()
    for theme in ("pin", "skewer"):
        alex.solve(theme, "rrrrr")
    assert alex.path()["level"] == "club"
    found = alex.later().solve("pin", "ww").path()  # on a day of its own: five pins are enough for one
    assert (found["level"], found["now"], ids(found)[0]) == ("club", "pin-skewer", "pin-skewer")


def test_who_comes_back_after_three_weeks_starts_with_what_they_knew(life):
    alex = life("club")
    alex.solve("fork", "rrrrrr", "club").later().solve("fork", "rrrr", "club").later(21)
    found = alex.path()
    step = alex.step("forks")
    assert found["now"] == "forks" and found["says"].startswith("It has been 21 days.")
    assert step["next"] is not None and step["why"].startswith("You knew this 21 days ago.")
    assert alex.solve("fork", "rr", "club").path()["now"] == "loose-pieces"


def test_who_comes_back_and_knew_nothing_yet_goes_on(life):
    found = life("new").lesson(note="first-steps/1-pawn").later(21).path()
    assert found["now"] == "pawn" and found["says"] == "It has been 21 days. You can go on where you were."


def test_a_grandmaster_gets_a_desk_and_no_course(life):
    found = life("master").path()
    assert (found["kind"], found["now"]) == ("desk", None)
    assert "no course" in found["says"] and "thin-lines" in ids(found)
    assert {s["state"] for s in found["steps"]} == {"open"}


# ---------- over HTTP ----------


@pytest.fixture
def client(built, monkeypatch):
    monkeypatch.delenv("CHESS_COACH_TOKEN", raising=False)
    from chess_coach import server

    with TestClient(server.create_app(probe=False), base_url="http://localhost") as c:
        yield c


def test_the_path_is_read_and_a_step_skipped(client):
    level.say("new")
    found = client.get("/api/path").json()
    assert set(found) == {"level", "kind", "title", "says", "now", "taught", "steps"}
    assert set(found["steps"][0]) == {
        "id", "title", "can", "minutes", "state", "skipped", "why", "progress", "next", "do", "notes", "board",
    }  # fmt: skip
    assert client.patch("/api/path/pawn", json={"skipped": True}).json()["now"] == "rook"
    assert client.patch("/api/path/pawn", json={"skipped": False}).json()["now"] == "pawn"
    assert client.patch("/api/path/nothing", json={"skipped": True}).status_code == 404
    assert client.patch("/api/path/pawn", json={"skipped": "yes"}).status_code == 400


def test_a_game_the_app_played_is_kept_once(client):
    game = path.step("queen-mate")["play"][0]
    body = {"fen": game["fen"], "color": "white", "level": 10, "moves": ["b1b5"]}
    where = "/api/practice-games/abc-1"
    assert client.put(where, json=body).json() == {"id": "abc-1", "result": None}
    assert client.put(where, json=body | {"resigned": True}).json()["result"] == "0-1"
    assert len(state.list_simulations()) == 1
    assert client.put(where, json=body | {"color": "black"}).status_code == 409
    for wrong in ({"moves": ["b1b9"]}, {"moves": ["a1a8"]}, {"fen": "nonsense"}, {"level": 11}):
        assert client.put("/api/practice-games/abc-2", json=body | wrong).status_code == 400
    assert len(state.list_simulations()) == 1


def test_the_boards_of_a_step_are_a_lesson_that_remembers_the_slips(client):
    walk = client.post("/api/walks", json={"step": "rook", "how": "you_play"}).json()
    for n, board in enumerate(path.step("rook")["boards"]):
        assert walk["board"]["kind"] == "find_move" and walk["board"]["prompt"]
        b = chess.Board(board["fen"])
        if n == 1:
            other = next(m for m in b.legal_moves if m != b.parse_san(board["move"]))
            walks.attempt(walk["id"], other.uci())
        assert walks.attempt(walk["id"], b.parse_san(board["move"]).uci())["result"] == "right"
        walk = walks.go(walk["id"], "next")
        if walk["status"] != "done" and walk["board"]["kind"] != "find_move":
            walk = walks.go(walk["id"], "next")
    assert walk["status"] == "done"
    assert state.get_walk(walk["id"])["place"]["finished"]["slips"] == 1
    assert walk["choices"]["options"][-1]["do"] == {"tool": "whats_next", "args": {}}
    assert client.post("/api/walks", json={"step": "nothing"}).status_code == 404
    assert client.post("/api/walks", json={"step": "fork"}).status_code == 404  # it has no boards of its own


# ---------- the coach ----------


@pytest.mark.parametrize("name", list(LEVELS))
def test_the_coach_says_what_the_screen_shows(built, name):
    level.say(name)
    found, said = path.current(), tools.whats_next({}, "s1")
    assert [(s["id"], s["state"], s["why"]) for s in said["steps"]] == [
        (s["id"], s["state"], s["why"]) for s in found["steps"]
    ]
    assert said.get("now") == found["now"] and found["says"] in said["says"]
    assert all(len(o["label"]) <= 40 for o in said["app"]["choices"]["options"])


@pytest.mark.parametrize(
    "text",
    [
        "What should I do next?",
        "what should i learn",
        "Where am I on the path?",
        "Where do I stand?",
        "What's my next step?",
        "What should I practise today?",
    ],
)
def test_the_question_is_answered_without_a_model(built, text):
    assert direct.find(text, None, "s1") == direct.Do("whats_next", {})


def test_puzzles_to_calculate_do_not_say_what_to_find(client, monkeypatch):
    """ "Quiet move, 8 puzzles" stood over them, and a strong player then looks for quiet moves only."""
    level.say("strong")
    step = next(s for s in path.current()["steps"] if s["id"] == "calculate")
    first, second = (t for t in step["do"] if t["kind"] == "puzzles")
    assert (first["label"], second["label"]) == ("8 mixed puzzles", "8 more mixed puzzles")
    assert first["start"]["title"] == second["start"]["title"] == "Calculate to the end"
    defend = next(s["do"] for s in path.current()["steps"] if s["id"] == "defend")
    assert "8 mixed puzzles" in [t["label"] for t in defend]  # and nowhere else either
    asked = []
    monkeypatch.setattr(tools, "build_training_set", lambda args, _: asked.append(args) or {"set": {"count": 8}})
    assert tools.whats_next({"start": "calculate", "task": 0}, "s1")["says"] == "Here are 8 puzzles for it."
    assert asked[0]["title"] == "Calculate to the end"


@pytest.mark.parametrize("name", LEVELS)
def test_the_puzzles_of_the_own_level_are_mixed_and_do_not_name_their_theme(built, name):
    """Eight in a row under "Hanging piece" left nothing to find out. Who is new to chess learns one idea at a time,
    easier ones teach the idea itself, and an ending is there to be seen."""
    level.say(name)
    asked = [t for s in path.current()["steps"] for t in s["do"] if t["kind"] == "puzzles" and t["start"].get("theme")]
    for label, start in ((t["label"], t["start"]) for t in asked):
        mixed = start["level"] == name != "new" and not start["theme"].endswith("Endgame")
        assert (start.get("mixed", False), "mixed puzzles" in label) == (mixed, mixed), label
        assert (training.theme_name(start["theme"]) in label) == ("title" not in start), label
    assert asked


def test_a_mixed_set_is_enough_for_a_day_although_half_of_it_counts(life):
    alex = life("club").solve("fork", "rwr", "club").solve("pin", "rrrr", "club")
    assert alex.step("forks")["next"] is not None
    assert alex.solve("fork", "r", "club").step("forks")["next"] is None
    assert alex.later().step("forks")["next"] is not None


def test_puzzles_easier_than_the_library_has_are_not_offered(built, life, monkeypatch):
    """That of a hosted copy begins a little under its players, and they were refused at every press."""
    alex, levels = life(), lambda s: [t["start"]["level"] for t in s["do"] if t["kind"] == "puzzles"]
    steps = ids(alex.path())
    assert levels(alex.step("free-pieces")) == ["new", "beginner"] and levels(alex.step("mate-in-one")) == ["new"] * 2
    assert path.queries.library_from() == 650
    monkeypatch.setattr(path.queries, "library_from", lambda: 800)
    assert levels(alex.step("free-pieces")) == ["beginner"] and ids(alex.path()) == steps  # none goes away with them
    assert levels(alex.step("mate-in-one")) == ["beginner"] * 2


def test_a_press_begins_what_the_step_opens(client):
    level.say("new")
    begun = tools.whats_next({"start": "pawn"}, "s1")
    assert begun["app"]["board"]["kind"] == "find_move"
    game = tools.whats_next({"start": "pawn", "task": 2}, "s1")
    assert game["app"]["play"]["fen"] == path.step("pawn")["play"][0]["fen"]
    puzzles = tools.whats_next({"start": "mate", "task": 2}, "s1")
    assert puzzles["set"]["count"] >= 1
    with pytest.raises(tools.ToolError):
        tools.whats_next({"start": "fork"}, "s1")
    assert tools.whats_next({"skip": "pawn"}, "s1")["now"] == "rook"
    assert tools.whats_next({"take_up": "pawn"}, "s1")["now"] == "pawn"

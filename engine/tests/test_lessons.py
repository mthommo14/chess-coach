"""The opening book, the player's opening moves and the lessons built from them, with a tiny book and a fake engine."""

import chess
import chess.engine
import pytest

from chess_coach import config, lessons, openings, pictures, state, stockfish, training
from chess_coach.coach import direct, tools
from chess_coach.openings import Book, GameIndex, Opening, game_rows, key, parse_pgn_moves

LINES = [
    ("C25", "Vienna Game", "1. e4 e5 2. Nc3"),
    ("C29", "Vienna Game: Vienna Gambit", "1. e4 e5 2. Nc3 Nf6 3. f4"),
    ("C29", "Vienna Game: Vienna Gambit, Main Line", "1. e4 e5 2. Nc3 Nf6 3. f4 d5 4. fxe5 Nxe4 5. Nf3"),
    ("C29", "Vienna Game: Vienna Gambit, Accepted", "1. e4 e5 2. Nc3 Nf6 3. f4 exf4"),
    ("C42", "Petrov's Defense", "1. e4 e5 2. Nf3 Nf6"),
]


def opening(eco: str, name: str, pgn: str) -> Opening:
    ucis, sans = parse_pgn_moves(pgn)
    return Opening(eco, name, tuple(ucis), tuple(sans))


@pytest.fixture
def book() -> Book:
    return Book([opening(*line) for line in LINES])


class FakeEngine:
    """Every position is worth 30 centipawns to White, except those listed; the best move is the first by name."""

    def __init__(self, scores: dict[str, int] | None = None):
        self.scores = scores or {}
        self.calls = 0

    def __call__(self, board, limit, multipv=None):
        self.calls += 1
        moves = sorted(board.legal_moves, key=lambda m: m.uci())
        score = chess.engine.PovScore(chess.engine.Cp(self.scores.get(key(board), 30)), chess.WHITE)
        infos = [{"score": score, "pv": [m]} for m in moves[: multipv or 1]]
        return infos if multipv else infos[0]


def draft(book: Book, index: GameIndex | None = None, engine: FakeEngine | None = None, side: str = "white") -> dict:
    evaluator = lessons.Evaluator(engine or FakeEngine())
    return lessons.Drafter(book, index, evaluator, book.by_name("Vienna Game: Vienna Gambit"), side).draft()


def index_of(*games: tuple[str, str]) -> GameIndex:
    """An index of games given as (id, PGN moves), all as White and lost."""
    from datetime import UTC, datetime

    end = datetime(2026, 11, 2, tzinfo=UTC)
    index = GameIndex("white", {g: {"outcome": "L", "end_time": end, "time_class": "rapid"} for g, _ in games},
                      {openings.START_KEY: {g for g, _ in games}}, {}, {})  # fmt: skip
    for game_id, pgn in games:
        for row in game_rows(game_id, pgn, "white"):
            index.reached.setdefault(row["key_after"], set()).add(game_id)
            index.played.setdefault(row["key_before"], {}).setdefault(row["uci"], set()).add(game_id)
            index.sequences.setdefault(game_id, []).append((row["key_before"], row["uci"], row["mine"]))
    return index


# ---------- the book ----------


def test_search_matches_words_then_aliases_then_close_names(book):
    found, exact = book.search("vienna gambit")
    assert exact and found[0].name == "Vienna Game: Vienna Gambit"
    found, exact = book.search("Petroff")
    assert exact and [o.name for o in found] == ["Petrov's Defense"]
    found, exact = book.search("Viena Game")
    assert not exact and found[0].name == "Vienna Game"


def test_deepest_name_follows_the_moves_played(book):
    moves, _ = parse_pgn_moves("1. e4 e5 2. Nc3 Nf6 3. f4 d6")
    assert book.deepest_name(moves).name == "Vienna Game: Vienna Gambit"
    assert book.deepest_name(["a2a3"]) is None


def test_library_tags_use_the_first_variation():
    variations, families = openings.library_tags("Vienna Game: Vienna Gambit, Main Line")
    assert (variations, families) == (["Vienna_Game_Vienna_Gambit"], ["Vienna_Game"])


def test_game_rows_skip_comments_variations_and_set_positions():
    rows = game_rows("g1", "1. e4 {[%clk 0:09:58]} (1. d4 d5) 1... e5 $1 2. Nf3 1-0", "black")
    assert [(r["san"], r["mine"]) for r in rows] == [("e4", False), ("e5", True), ("Nf3", False)]
    assert game_rows("g2", '[SetUp "1"]\n\n1. e4', "white") == []


# ---------- the draft ----------


def test_draft_is_valid_and_the_same_every_time(book, data_dir):
    found = draft(book)
    assert lessons.problems(found, book) == []
    assert found == draft(book)
    main = found["lines"][0]
    assert [m["san"] for m in main["moves"][:9]] == ["e4", "e5", "Nc3", "Nf6", "f4", "d5", "fxe5", "Nxe4", "Nf3"]
    assert {m["source"] for m in main["moves"][:9]} == {"book"}
    assert main["moves"][9]["source"] == "engine"
    assert "If they take with 3...exf4, Accepted" in [line["name"] for line in found["lines"]]
    assert found["choice"] is None


# ---------- what a lesson says is so ----------

NORWEGIAN = "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 b5 5. Bb3 Na5 6. Bxf7+ Kxf7 7. Nxe5+"


@pytest.fixture
def gave_a_bishop(data_dir) -> dict:
    """A draft of one line in which White gives a bishop for two pawns, rated a little better for Black at the end."""
    spanish = opening("C70", "Ruy Lopez: Morphy Defense, Norwegian Variation", "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6")
    moves, _ = parse_pgn_moves(NORWEGIAN)
    engine = FakeEngine({key(lessons.board_after(moves)): -120})
    drafter = lessons.Drafter(Book([spanish]), None, lessons.Evaluator(engine), spanish, "white")
    return drafter.render([(tuple(moves), ["engine"] * len(moves), "Main line")])


def said(found: dict, note: str, ply: int = 13, intro: str = "White takes on f7.") -> dict:
    return lessons.apply_text(found, "The Norwegian", intro, [{"line_id": "l1", "ply": ply, "note": note}], {})


@pytest.mark.parametrize("note", [
    "Material is level, and their king is in the open.",
    "You are a pawn up.",
    "You're 2 points behind.",
    "They are a pawn down.",
    "You're a little better here.",
    "The position is about level.",
    "Black is winning.",
])  # fmt: skip
def test_a_note_says_who_has_more_and_who_is_better_as_it_is(gave_a_bishop, note):
    """The Ruy Lopez lesson said "Material is level" here, and the Scotch "you're a little better" of a level line."""
    with pytest.raises(lessons.LessonError, match="you are 1 point behind, they are a little better"):
        said(gave_a_bishop, note)


@pytest.mark.parametrize("note", [
    "You are a pawn down, and they are a little better.",
    "You are 1 point behind. Their king has to walk.",
    "Black is a pawn up.",
    "The king is in the open.",
    "A bishop is worth 3 points, and you have two pawns for it.",
])  # fmt: skip
def test_a_note_that_is_so_stays(gave_a_bishop, note):
    assert said(gave_a_bishop, note)["lines"][0]["moves"][12]["note"] == note


def test_a_note_in_the_middle_of_a_trade_may_say_how_it_ends(gave_a_bishop):
    assert said(gave_a_bishop, "You give the bishop and end a pawn down.", ply=11)
    with pytest.raises(lessons.LessonError, match="is not so"):
        said(gave_a_bishop, "You take back and material is level.", ply=11)


def test_the_intro_is_held_to_the_lines(gave_a_bishop):
    with pytest.raises(lessons.LessonError, match='the intro says "you are winning"'):
        said(gave_a_bishop, "The king is in the open.", intro="In this line you are winning.")


def test_a_word_for_a_chance_is_the_same_for_a_strong_player(gave_a_bishop, monkeypatch):
    monkeypatch.setattr(lessons.level, "reads_numbers", lambda: True)
    assert said(gave_a_bishop, "They are a little better.")
    with pytest.raises(lessons.LessonError, match="they are a little better"):
        said(gave_a_bishop, "They are clearly better.")


def test_the_coach_puts_a_stored_lesson_right(gave_a_bishop, data_dir):
    lesson = said(gave_a_bishop, "The king is in the open.")
    lesson["lines"][0]["moves"][12]["note"] = "Material is level."  # as it was stored before notes were checked
    state.create_lesson("lesson_1", lesson | {"links": []}, None, None)
    state.record_drill("lesson_1", "l1", 0, True)
    note = {"line_id": "l1", "ply": 13, "note": "You have two pawns for the bishop."}
    out = tools.correct_opening_lesson({"lesson_id": "lesson_1", "notes": [note]})
    assert out["corrected"] == "The Norwegian"
    now = state.get_lesson("lesson_1")
    assert now["lines"][0]["moves"][12]["note"] == note["note"] and now["intro"] == "White takes on f7."
    assert now["lines"][0]["drills"] == 1
    with pytest.raises(tools.ToolError, match="is not so"):
        tools.correct_opening_lesson({"lesson_id": "lesson_1", "intro": "You are winning."})
    with pytest.raises(tools.ToolError, match="no lesson"):
        tools.correct_opening_lesson({"lesson_id": "lesson_2", "intro": "Nothing."})


# ---------- where a strong player has to choose ----------


def test_a_lesson_for_a_strong_player_begins_where_they_have_to_choose(book, data_dir, monkeypatch):
    """A 2100 got one passive setup, eight moves deep, with a line for each small move of the opponent's in it."""
    at = lessons.board_after(parse_pgn_moves("1. e4 e5 2. Nc3 Nf6")[0])
    scores = {key(lessons.Drafter._then(at, m.uci())): -300 for m in at.legal_moves}
    for uci, cp in {"f2f4": 20, "g1f3": 35, "f1c4": 10, "g2g3": -5}.items():
        scores[key(lessons.Drafter._then(at, uci))] = cp
    monkeypatch.setattr(lessons.Drafter, "_engine_top", lambda self, board: ["g1f3", "f1c4", "g2g3"])
    vienna = book.by_name("Vienna Game")
    drafter = lessons.Drafter(book, None, lessons.Evaluator(FakeEngine(scores)), vienna, "white")
    found = drafter.draft(by_choice=True)
    assert lessons.problems(found, book) == []
    assert found["choice"]["moves"] == [m["uci"] for m in found["lines"][0]["moves"][:4]]
    assert found["choice"]["tries"] == {"g1f3": 35, "f2f4": 20, "f1c4": 10}
    names = [line["name"] for line in found["lines"][:3]]
    assert names == ["You play 3.Nf3", "You play 3.f4, Vienna Gambit", "You play 3.Bc4"]


def test_the_picture_of_a_lesson_is_the_end_of_the_openings_own_moves(book, data_dir, monkeypatch):
    name, lines = "Vienna Game: Vienna Gambit", draft(book)["lines"]
    own = chess.Board()
    for uci in book.by_name(name).uci:
        own.push_uci(uci)
    monkeypatch.setattr(openings, "book", lambda: book)
    for some in (lines, lines[:1]):
        found = pictures.of_lesson(name, "white", some)
        assert found["fen"] == own.fen() and found["last_move"]["uci"] == own.peek().uci()

    def missing():
        raise openings.BookMissingError

    monkeypatch.setattr(openings, "book", missing)
    shared = chess.Board(pictures.of_lesson(name, "black", lines)["fen"])
    assert shared.ply() >= own.ply()


def test_evaluations_are_kept_on_disk(book, data_dir):
    draft(book)
    again = FakeEngine()
    lessons.Evaluator(again).eval(chess.Board())
    first = again.calls
    lessons.Evaluator(again).eval(chess.Board())
    assert again.calls == first


def test_a_losing_book_move_is_not_taught(book, data_dir):
    board = chess.Board()
    for uci in parse_pgn_moves("1. e4 e5 2. Nc3 Nf6 3. f4 d5 4. fxe5")[0]:
        board.push_uci(uci)
    found = draft(book, engine=FakeEngine({key(board): -300}))
    fourth = found["lines"][0]["moves"][6]
    assert fourth["san"] != "fxe5" and fourth["source"] == "engine"


def test_replies_the_player_meets_get_a_line_and_leaving_is_counted(book, data_dir):
    met = "1. e4 e5 2. Nc3 Nf6 3. f4 d6 4. Nf3 Nc6"
    index = index_of(("g1", met), ("g2", met), ("g3", "1. d4 d5"))
    found = draft(book, index)
    assert lessons.problems(found, book) == []
    line = next(line for line in found["lines"] if line["name"].startswith("If they play 3...d6"))
    assert line["moves"][5]["source"] == "games" and line["moves"][5]["popularity"] == 1.0
    record = found["your_record"]
    assert (record["games"], record["losses"]) == (2, 2)


def replies(found: dict) -> list[str]:
    """What the opponent plays where each line after the first leaves the ones before it."""
    lines = found["lines"]
    return [
        line["moves"][max(lessons.shared(line, one) for one in lines[:i])]["san"] for i, line in enumerate(lines) if i
    ]


def test_the_reply_with_the_most_named_lines_comes_before_an_earlier_one(data_dir):
    caro = [("B10", "Caro-Kann Defense", "1. e4 c6"), ("B10", "Caro-Kann Defense: A", "1. e4 c6 2. d3"),
            ("B12", "Caro-Kann Defense: B", "1. e4 c6 2. d4 d5"),
            ("B12", "Caro-Kann Defense: C", "1. e4 c6 2. d4 d5 3. Nc3"),
            ("B12", "Caro-Kann Defense: D", "1. e4 c6 2. d4 d5 3. Nc3 dxe4"),
            ("B12", "Caro-Kann Defense: E", "1. e4 c6 2. d4 d5 3. Nc3 g6"),
            ("B12", "Caro-Kann Defense: Advance", "1. e4 c6 2. d4 d5 3. e5"),
            ("B12", "Caro-Kann Defense: Advance, F", "1. e4 c6 2. d4 d5 3. e5 Bf5")]  # fmt: skip
    book = Book([opening(*line) for line in caro])
    drafter = lessons.Drafter(book, None, lessons.Evaluator(FakeEngine()), book.by_name("Caro-Kann Defense"), "black")
    assert replies(drafter.draft())[:2] == ["e5", "d3"]


def test_a_reply_that_gives_the_game_away_is_nothing_to_learn_by_heart(data_dir):
    """A lesson with few lines in the book was filled up with blunders nobody plays."""
    gambit = opening("C29", "Vienna Game: Vienna Gambit", "1. e4 e5 2. Nc3 Nf6 3. f4")
    at = lessons.board_after(gambit.uci)
    first = [m.uci() for m in sorted(at.legal_moves, key=lambda m: m.uci())][:3]
    lost = {key(lessons.Drafter._then(at, uci)): 900 for uci in first[1:]}
    drafter = lessons.Drafter(Book([gambit]), None, lessons.Evaluator(FakeEngine(lost)), gambit, "white")
    found = drafter.draft()
    assert len(found["lines"]) >= lessons.MIN_LINES
    assert {line["moves"][5]["uci"] for line in found["lines"]} == {first[0]}


def test_a_lesson_that_takes_long_to_make_ends_with_three_lines(book, data_dir):
    gambit = book.by_name("Vienna Game: Vienna Gambit")
    drafter = lessons.Drafter(book, None, lessons.Evaluator(FakeEngine()), gambit, "white")
    assert len(drafter.draft(seconds=1e-9)["lines"]) == lessons.MIN_LINES < len(draft(book)["lines"])


def test_no_two_lines_end_in_the_same_position(book, data_dir):
    ends = [key(lessons.positions(line)[-1][0]) for line in draft(book)["lines"]]
    assert len(set(ends)) == len(ends)


def test_past_the_book_the_moves_of_the_main_line_are_played_again_when_they_are_as_good(data_dir):
    main = opening("D02", "London", "1. d4 d5 2. Bf4")
    deep = opening("D02", "London: Main", "1. d4 d5 2. Bf4 Nf6 3. e3 e6 4. Nf3 c5 5. c3 Nc6 6. Nbd2 Bd6")
    usual = opening("D02", "London: Usual", "1. d4 d5 2. Bf4 Nf6 3. e3")
    other = opening("D02", "London: Other", "1. d4 d5 2. Bf4 c5")

    def second(scores, depth):  # another depth, because what was worked out at one is kept on disk
        evaluator = lessons.Evaluator(FakeEngine(scores), depth)
        drafter = lessons.Drafter(Book([main, usual, deep, other]), None, evaluator, main, "white")
        return [m["san"] for m in drafter.draft()["lines"][1]["moves"]]

    assert second({}, 18)[2:9:2] == ["Bf4", "e3", "Nf3", "c3"]
    worse = key(lessons.board_after((*other.uci, "e2e3")))
    assert second({worse: -30}, 17)[4] != "e3"


def test_an_opening_too_deep_or_unknown_is_refused(book, data_dir, monkeypatch):
    monkeypatch.setattr(openings, "book", lambda: book)
    with pytest.raises(lessons.LessonError, match="Closest: Vienna Game"):
        lessons.find_opening("Viena Game")
    deep = Opening("A00", "Deep", ("e2e4",) * lessons.MAX_PLIES, ("e4",) * lessons.MAX_PLIES)
    with pytest.raises(lessons.LessonError, match="too deep"):
        lessons.Drafter(book, None, lessons.Evaluator(FakeEngine()), deep, "white")


# ---------- the coach's words ----------


def test_a_note_may_only_name_moves_in_the_lines(book, data_dir):
    lines = draft(book)["lines"]
    assert lessons.unknown_mentions("After 3...d5 take with 4.fxe5, and Nxe4 is met by Nf3.", lines) == []
    assert lessons.unknown_mentions("Black can try 3...Qh4+ or 4.d5.", lines) == ["3...Qh4", "4.d5"]
    assert lessons.unknown_mentions("The pawn on e5 is strong.", lines) == []


def test_apply_text_shares_a_note_between_lines_and_refuses_bad_ones(book, data_dir):
    found = draft(book)
    note = {"line_id": "l1", "ply": 5, "note": "This pawn hits the centre."}
    lesson = lessons.apply_text(found, "Vienna Gambit", "White attacks early.", [note], {"l1": "The main line"})
    assert all(line["moves"][4]["note"] == note["note"] for line in lesson["lines"])
    assert lesson["lines"][0]["name"] == "The main line"
    assert found["lines"][0]["moves"][4]["note"] is None
    for bad in ({"line_id": "l9"}, {"ply": 99}, {"note": "One. Two. Three. Four."}, {"note": "x" * 200}):
        with pytest.raises(lessons.LessonError):
            lessons.apply_text(found, "Vienna Gambit", "White attacks early.", [note | bad], {})


def test_a_book_move_met_by_another_order_of_moves_is_not_called_book(book, data_dir):
    """The Caro-Kann's draft was refused by its own check: two lines met, and only one of them is named."""
    evaluator = lessons.Evaluator(FakeEngine())
    d = lessons.Drafter(book, None, evaluator, book.by_name("Vienna Game: Vienna Gambit"), "white")
    named = ("e2e4", "e7e5", "b1c3", "g8f6")
    other = ("b1c3", "g8f6", "e2e4", "e7e5")
    assert d.his_move(named, lessons.board_after(named)) == lessons.Choice("f2f4", "book")
    assert d.his_move(other, lessons.board_after(other)) == lessons.Choice("f2f4", "engine")


@pytest.mark.parametrize("rating", [700, 1130, 1900, None])
def test_the_puzzles_of_a_lesson_are_at_the_players_level(book, data_dir, monkeypatch, rating):
    """The same level as a training set, which follows how well the player plays."""
    asked = set()

    def library(tags, side, low, high, *_):
        asked.add((low, high))
        return []

    monkeypatch.setattr(lessons.openings, "book", lambda: book)
    monkeypatch.setattr(lessons.openings, "game_index", lambda side: None)
    monkeypatch.setattr(lessons.queries, "library_by_tags", library)
    monkeypatch.setattr(lessons.queries, "rating_of", lambda kind: rating)
    lessons.puzzles_for(draft(book), "salt")
    assert asked == {training.rating_band()}
    [(low, high)] = asked
    assert low <= config.level().rating < high


def test_of_two_places_for_another_line_the_one_in_the_earlier_line_is_taken(book):
    gambit = book.by_name("Vienna Game: Vienna Gambit")
    d = lessons.Drafter(book, None, lessons.Evaluator(FakeEngine()), gambit, "white")
    asked = []
    d._engine_top = lambda board: asked.append(board.fen()) or []
    replies = ["d7d5", "e5f4", "d7d6", "b8c6", "f8c5", "f8b4", "a7a6"]
    assert d.engine_alternative([(*d.root, reply, "g1f3", "h7h6") for reply in replies]) is None

    def after(reply):
        return lessons.board_after((*d.root, reply, "g1f3")).fen()

    assert asked == [lessons.board_after(d.root).fen(), *map(after, replies)]


# ---------- the button "Practise its lines from memory", which asks no model ----------

NAME = "Vienna Game: Vienna Gambit"
QUEEN_OUT = "King's Pawn Game: Wayward Queen Attack"


@pytest.fixture
def press(data_dir, monkeypatch):
    """Press it for an opening, with a small book and an engine that is not there."""
    state.init()
    deep = "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3"
    book = Book([
        opening("C25", "Vienna Game", "1. e4 e5 2. Nc3"),
        opening("C29", NAME, "1. e4 e5 2. Nc3 Nf6 3. f4"),
        opening("C29", f"{NAME}, Main Line", "1. e4 e5 2. Nc3 Nf6 3. f4 d5 4. fxe5 Nxe4 5. Nf3"),
        opening("C29", f"{NAME}, Accepted", "1. e4 e5 2. Nc3 Nf6 3. f4 exf4"),
        opening("A00", "Barnes Opening: Fool's Mate", "1. f3 e5 2. g4 Qh4#"),
        opening("C92", "Ruy Lopez: Closed", deep),
        opening("A00", "Clemenz Opening", "1. h3"),
        opening("C20", QUEEN_OUT, "1. e4 e5 2. Qh5"),
        opening("C20", f"{QUEEN_OUT}, A", "1. e4 e5 2. Qh5 Nc6 3. Bc4 g6"),
        opening("C20", f"{QUEEN_OUT}, B", "1. e4 e5 2. Qh5 Nc6 3. Bc4 g6 4. Qf3"),
        *(opening("C20", f"{QUEEN_OUT}, {mated}", f"1. e4 e5 2. Qh5 Nc6 3. Bc4 {mated} 4. Qxf7#")
          for mated in ("Nf6", "d6", "Nd4")),
    ])  # fmt: skip
    engine, evaluator = FakeEngine(), lessons.Evaluator
    monkeypatch.setattr(openings, "book", lambda: book)
    monkeypatch.setattr(openings, "fetched_book", lambda: book)
    monkeypatch.setattr(openings, "game_index", lambda side: None)
    monkeypatch.setattr(lessons, "Evaluator", lambda: evaluator(engine))

    def pressed(name=NAME, side="white"):
        do = direct.Do("make_opening_lines", {"opening": name, "side": side})
        done, ok = direct.run(do, None, "s1")
        assert ok
        return done

    pressed.engine = engine
    return pressed


def test_it_makes_a_lesson_with_different_answers_and_a_word_on_every_move(press):
    made = press()
    lesson = state.get_lesson(made["lesson"]["id"])
    assert lessons.MIN_LINES <= len(lesson["lines"]) <= lessons.MAX_LINES
    assert lessons.problems(lesson, openings.book()) == []
    assert lesson["title"] == "The Vienna Gambit" and "You have White" in lesson["intro"]
    assert len({tuple(m["uci"] for m in line["moves"]) for line in lesson["lines"]}) == len(lesson["lines"])
    assert all(m["note"] for line in lesson["lines"] for m in line["moves"])
    assert lesson["lines"][0]["moves"][-1]["note"].endswith("It is about level.")


def test_pressed_again_it_opens_the_same_lines(press):
    first = press()["lesson"]["id"]
    asked = press.engine.calls
    assert press()["lesson"]["id"] == first and press.engine.calls == asked
    assert len(state.list_lessons()) == 1


def test_when_stockfish_rests_the_button_says_so_and_asks_no_model(press, monkeypatch):
    def rests(*_, **__):
        raise stockfish.EngineFailedError("Stockfish has thought long enough today.", "It is back at 8:00.")

    monkeypatch.setattr(lessons, "draft", rests)
    made = press()
    assert made["says"].endswith("Stockfish has thought long enough today. It is back at 8:00.")
    assert "lesson" not in made


@pytest.mark.parametrize(
    ("name", "side", "says"),
    [
        ("Barnes Opening: Fool's Mate", "black", "I found no line of"),
        ("Ruy Lopez: Closed", "white", "The Closed is a long line by itself"),
    ],
)
def test_an_opening_with_too_few_lines_gets_a_sentence_and_no_lesson(press, name, side, says):
    made = press(name, side)
    assert made["says"].startswith(says) and "lesson" not in made
    assert state.list_lessons() == []


def one_sound_answer(moves: tuple[str, ...]) -> dict[str, int]:
    """Scores with which Black loses after `moves` with every answer but the one that the engine plays."""
    at, scores = lessons.board_after(moves), {}
    while at.ply() < lessons.MAX_PLIES:
        plays, *others = sorted(at.legal_moves, key=lambda m: m.uci())
        if at.turn == chess.BLACK:
            scores |= {key(lessons.Drafter._then(at, m.uci())): 900 for m in others}
        at.push(plays)
    return scores


def test_the_coach_gets_no_draft_that_is_too_short_to_keep(press):
    """It wrote the words for a draft of one line, and only then heard that a lesson has three."""
    press.engine.scores = one_sound_answer(openings.book().by_name("Clemenz Opening").uci)
    with pytest.raises(tools.ToolError, match="has only 1 line worth knowing by heart, and a lesson has at least 3"):
        tools.draft_opening_lesson({"opening": "Clemenz Opening", "side": "white"})
    made = press("Clemenz Opening")
    assert made["says"].startswith("I found only 1 line of the Clemenz Opening") and "lesson" not in made


def test_lines_that_are_soon_mate_take_no_place_of_others(press):
    """Three answers that lose at once filled the lesson, and the button said that there was only one line."""
    lesson = state.get_lesson(press(QUEEN_OUT)["lesson"]["id"])
    assert lessons.problems(lesson, openings.book()) == []
    assert [line["id"] for line in lesson["lines"]] == ["l1", "l2", "l3", "l4"]

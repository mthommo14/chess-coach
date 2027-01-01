"""The shelf: what the notes are cut into, and the one search over them and the books."""

import dataclasses
import random

import chess
import httpx
import pytest

from chess_coach import knowledge, notesearch, openings, shelf
from chess_coach.shelf import build, finding, passages, stems, store, vectors
from evals import finding as benchmark

A_BOOK = passages.Passage(
    "book:example-primer/1#0", "example-primer", "book", "Rooks belong behind passed pawns",
    "An Example Primer > Endings > Rooks", "A rook does its best work behind a passed pawn. " * 6, "club",
    credit="A. Writer, An Example Primer (1900), public domain",
)  # fmt: skip


def _after(*sans: str) -> str:
    board = chess.Board()
    for san in sans:
        board.push_san(san)
    return openings.key(board)


def test_every_note_and_every_answer_is_a_passage():
    found = passages.of_notes()
    for note in knowledge.notes().values():
        assert found[f"note:{note.id}#0"].note == note.id
        for i, (question, answer) in enumerate(note.asked):
            one = found[f"answer:{note.id}#{i}"]
            assert (one.title, one.text, one.level) == (question, answer, note.level)
    assert all(p.text.strip() and len(p.text.split()) <= passages.MOST_WORDS for p in found.values())
    assert all(p.path and p.checked == "notes" and p.credit == "" for p in found.values())


def test_a_note_too_long_for_one_passage_is_cut_between_its_paragraphs():
    parts = [p for p in passages.of_notes().values() if p.note == "computers/find-your-way" and p.kind == "note"]
    assert len(parts) == 2 and parts[1].text.startswith("Without a mouse")


def test_an_opening_is_about_the_position_after_its_moves():
    found = passages.of_notes()
    assert found["note:openings/caro-kann#0"].key == _after("e4", "c6")
    assert all(p.key != openings.START_KEY for p in found.values())


def test_a_book_is_read_back_as_it_was_written(data_dir):
    path = passages.folder() / "example-primer.jsonl"
    passages.write(path, [A_BOOK])
    assert list(passages.of_files()) == [A_BOOK]


@pytest.mark.parametrize(
    ("change", "said"),
    [
        ({"credit": ""}, "needs"),
        ({"kind": "rumour"}, "unknown kind"),
        ({"checked": "notes"}, "only the coach's own"),
        ({"text": "word " * 221}, "221 words"),
    ],
)
def test_a_passage_that_cannot_be_used_stops_the_reading_and_says_where(data_dir, change, said):
    path = passages.folder() / "example-primer.jsonl"
    passages.write(path, [A_BOOK, dataclasses.replace(A_BOOK, **change)])
    with pytest.raises(ValueError, match=f"example-primer.jsonl, line 2: .*{said}"):
        list(passages.of_files())


def test_the_words_of_a_question_find_the_note_and_its_answers():
    found = shelf.find("why cant i castle when the rook is attacked")
    assert len(found) == 40
    assert {f.passage.note for f in found[:3]} == {"rules/castling"}
    assert found[0].ranks == {"words": 1, "meaning": None, "position": None}


def test_an_answer_is_found_by_its_own_question_wherever_in_the_note_it_stands():
    asked = knowledge.notes()["rules/castling"].asked
    assert asked
    for i, (question, _) in enumerate(asked):
        assert f"answer:rules/castling#{i}" in {f.passage.id for f in shelf.find(question, limit=5)}, question


def test_one_word_of_many_brings_no_answer_forward():
    note = passages.by_note()["rules/castling"]
    chance, asked = (stems.of_question(q) for q in ("the rook, a draw, my rating and the clock", note[-1].title))
    assert finding._best_of(note, finding._fitting(chance)) == note[: finding.PER_NOTE]
    assert finding._best_of(note, finding._fitting(asked))[:2] == [note[0], note[-1]]


def test_the_position_on_the_board_finds_what_is_about_it():
    found = shelf.find("what is this", key=_after("e4", "c6"))
    assert [f.passage.id for f in found if f.ranks["position"]] == ["note:openings/caro-kann#0"]


def test_only_the_kinds_that_were_asked_for():
    assert {f.passage.kind for f in shelf.find("how do i castle", kinds=("answer",), limit=10)} == {"answer"}


# ---------- the store ----------

SPACE = ("rook", "king", "pawn", "queen", "clock", "bishop")  # what a made-up vector tells apart


def _vector(text: str) -> tuple[float, ...]:
    """With a little of its own for every text, as no two real ones are equally near to a question either."""
    chance = random.Random(text)
    said = [text.lower().count(word) + 0.01 for word in SPACE] + [chance.gauss(0, 0.05) for _ in range(40)]
    length = sum(x * x for x in said) ** 0.5
    return tuple(x / length for x in said) + (0.0,) * (vectors.DIMENSIONS - len(said))


@pytest.fixture
def made_up_vectors(monkeypatch):
    """Stand-ins for the model that makes vectors. The list has every text it was asked for."""
    asked: list[str] = []

    def make(texts, patience):
        asked.extend(texts)
        return [_vector(text.partition("Query: ")[2] or text) for text in texts], 0.001

    monkeypatch.setattr(vectors, "enabled", lambda: True)
    monkeypatch.setattr(vectors, "_ask", make)
    vectors._of_questions.cache_clear()
    yield asked
    vectors._of_questions.cache_clear()


@pytest.fixture
def with_a_book(data_dir):
    passages.write(passages.folder() / "example-primer.jsonl", [A_BOOK])
    return data_dir


def test_a_book_is_found_by_its_words_without_any_vector(with_a_book, capsys):
    build.run()
    assert f"{len(passages.of_notes()) + 1} passages from 2 sources" in capsys.readouterr().out
    found = shelf.find("where does the rook go, behind the passed pawn?", kinds=("book",))
    assert [f.passage for f in found] == [A_BOOK]
    assert found[0].ranks == {"words": 1, "meaning": None, "position": None}


def test_the_meaning_finds_too_and_a_passage_that_both_find_comes_first(with_a_book, made_up_vectors):
    build.run()
    found = shelf.find("rook rook rook pawn", limit=40)
    assert any(f.ranks["meaning"] for f in found) and any(f.ranks["words"] for f in found)
    assert found[0].ranks["meaning"] and found[0].ranks["words"]
    assert [f.score for f in found] == sorted((f.score for f in found), reverse=True)


def test_what_the_meaning_puts_first_counts_for_more_than_what_the_words_put_first():
    ways = {"words": ["a", "b"], "meaning": ["c", "b"], "position": []}
    assert finding.order(finding.weigh(ways)) == ["b", "c", "a"]
    assert finding.order(finding.weigh(ways | {"position": ["a"]})) == ["a", "b", "c"]


def test_no_vector_is_paid_for_twice(with_a_book, made_up_vectors, capsys):
    build.run()
    first = len(made_up_vectors)
    assert first == len(passages.of_notes()) + 1
    build.run()
    assert len(made_up_vectors) == first
    passages.write(passages.folder() / "example-primer.jsonl", [dataclasses.replace(A_BOOK, title="Rooks at work")])
    build.run()
    assert len(made_up_vectors) == first + 1


def test_a_question_that_goes_on_is_also_looked_for_with_the_last_one_in_front(with_a_book, made_up_vectors):
    build.run()
    made_up_vectors.clear()
    before = ("what is the idea of the sicilian", "Black fights for d4 with a side pawn.")
    found = shelf.find("and what do i play as white", before=before)
    asked = [text.partition("Query: ")[2] for text in made_up_vectors]
    assert asked == ["and what do i play as white", f"{before[0]}\nand what do i play as white"]
    assert next(f for f in found if f.ranks["words"] == 1).passage.note == "openings/sicilian"


def test_when_the_vectors_do_not_come_the_words_go_on_alone(with_a_book, made_up_vectors, monkeypatch):
    build.run()

    def too_slow(texts, patience):
        raise httpx.ReadTimeout("no answer")

    monkeypatch.setattr(vectors, "_ask", too_slow)
    found = shelf.find("why cant i castle when the rook is attacked")
    assert found[0].passage.note == "rules/castling" and all(f.ranks["meaning"] is None for f in found)


@pytest.mark.parametrize("told", [
    [], {"data": None}, {"data": [{"index": 0}]}, {"data": [], "usage": "none"}, {"error": {"message": "busy"}},
])  # fmt: skip
def test_a_reply_of_another_shape_is_no_vector_and_the_words_go_on_alone(with_a_book, monkeypatch, caplog, told):
    monkeypatch.setenv("CHESS_COACH_MEANING", "1")
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    replies = httpx.MockTransport(lambda request: httpx.Response(200, json=told))
    monkeypatch.setattr(vectors, "_client", lambda: httpx.Client(transport=replies))
    vectors._of_questions.cache_clear()
    assert vectors.of_questions(["why cant i castle"]) is None
    assert "searched by words alone" in caplog.text


def test_vectors_of_another_model_are_not_compared_with(with_a_book, made_up_vectors, monkeypatch):
    build.run()
    monkeypatch.setattr(vectors, "NAME", "another model")
    assert all(f.ranks["meaning"] is None for f in shelf.find("rook and pawn"))


def test_a_changed_note_is_read_as_it_is_now(with_a_book, monkeypatch):
    build.run()
    now = {i: dataclasses.replace(p, text="Changed.") for i, p in passages.of_notes().items()}
    monkeypatch.setattr(passages, "of_notes", lambda: now)
    assert {f.passage.text for f in shelf.find("how do i castle", limit=3)} == {"Changed."}


@pytest.fixture
def hosted(shared, with_a_book, made_up_vectors, monkeypatch):
    """The shelf of this computer, sent to the Postgres of a hosted copy. Which of the two is used, `use` says."""
    from chess_coach import postgres
    from chess_coach.shelf import store_postgres

    monkeypatch.setattr(store_postgres, "_hosted", store_postgres.Hosted())
    with postgres.inside("public") as con:
        if not con.execute("SELECT 1 FROM pg_available_extensions WHERE name = 'vector'").fetchone():
            pytest.skip("this Postgres has no pgvector")
        con.execute(store_postgres.UNDO.replace("SCHEMA", "SCHEMA IF EXISTS"))
    assert store.store() is None  # nothing makes it but a push
    build.run()
    build.push()
    yield lambda which: monkeypatch.setenv("CHESS_COACH_STATE", which)
    with postgres.inside("public") as con:
        con.execute(store_postgres.UNDO)


def test_both_stores_give_the_same_answers(hosted):
    asked = [
        {"query": "why cant i castle when the rook is attacked"},
        {"query": "rook pawn endings", "kinds": ("book",)},
        {"query": "what is this", "key": _after("e4", "c6")},
        {"query": "and what do i play as white", "before": ("what is the sicilian", "Black fights for d4.")},
        {"query": "100% of my pawns?"},
    ]
    here, there = [], []
    for which, found in (("sqlite", here), ("postgres", there)):
        hosted(which)
        found += [store.store().about(), *(shelf.find(limit=100, **one) for one in asked)]
    assert here == there and all(here)
    assert {type(f.ranks["meaning"]) for f in here[1]} == {int, type(None)}


def test_the_hosted_shelf_is_closed_to_the_public_api(hosted):
    from chess_coach import postgres
    from chess_coach.shelf import store_postgres

    with postgres.inside("public") as con:
        tables = con.execute(
            "SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = ?", (store_postgres.SCHEMA,)
        ).fetchall()
        assert len(tables) == 4 and all(closed for _, closed in tables)
        assert not con.execute("SELECT 1 FROM pg_policies WHERE schemaname = ?", (store_postgres.SCHEMA,)).fetchone()


def test_a_shelf_without_its_vectors_is_not_sent(with_a_book):
    build.run()
    with pytest.raises(SystemExit, match="passages have no vector yet"):
        build.push()


def test_two_passages_with_one_id_are_an_error(with_a_book):
    passages.write(passages.folder() / "example-other.jsonl", [A_BOOK])
    with pytest.raises(ValueError, match="two passages are called book:example-primer/1#0"):
        build.run()


def test_a_word_that_the_notes_lack_is_looked_for_as_it_is_and_as_what_it_may_mean():
    assert "zugzwang" in notesearch.meant("zugzwnag") and "zugzwnag" in notesearch.meant("zugzwnag")
    assert stems.of_question("horses losing") == ["knight", "lose"]


def test_a_vector_is_cut_short_and_has_the_length_one():
    short = vectors._short([3.0, 4.0] + [0.0] * vectors.DIMENSIONS)
    assert len(short) == vectors.DIMENSIONS and short[:2] == (0.6, 0.8)
    with pytest.raises(ValueError):
        vectors._short([1.0, 2.0])


def test_nothing_is_sent_unless_it_was_turned_on(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "not a key")
    monkeypatch.delenv("CHESS_COACH_MEANING", raising=False)
    monkeypatch.setattr(vectors, "_ask", lambda *a: pytest.fail("it asked"))
    assert vectors.of_questions(["how do i castle"]) is None


def test_every_question_of_the_benchmark_has_a_passage_that_answers_it():
    asked = benchmark.questions()
    assert len({(one.text, one.before) for one in asked}) == len(asked) == 440
    assert all(benchmark.right(one) for one in asked)

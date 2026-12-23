"""What an opening is called, in whatever order its moves were played, and a book that is not there yet."""

import urllib.error

import pytest

from chess_coach import commentary, openings, pasted
from tests.test_lessons import opening
from tests.walk_fakes import ucis

BOOK = openings.Book([opening(*line) for line in (
    ("A40", "Queen's Pawn Game", "1. d4"),
    ("A45", "Indian Defense", "1. d4 Nf6"),
    ("E00", "Indian Defense: Anti-Nimzo-Indian", "1. d4 Nf6 2. c4 e6 3. Nf3"),
    ("D06", "Queen's Gambit", "1. d4 d5 2. c4"),
    ("D30", "Queen's Gambit Declined", "1. d4 d5 2. c4 e6"),
    ("E01", "Catalan Opening: Closed", "1. d4 d5 2. c4 e6 3. Nf3 Nf6 4. g3 Be7 5. Bg2"),
    ("C33", "King's Gambit Accepted: Mason-Keres Gambit", "1. e4 e5 2. f4 exf4 3. Nc3"),
    ("A00", "Van Geet Opening: Nowokunski Gambit", "1. Nc3 e5 2. f4 exf4 3. e4"),
)])  # fmt: skip


def name(pgn: str) -> str | None:
    found = BOOK.deepest_name(ucis(pgn))
    return found.name if found else None


def test_an_opening_is_named_by_its_position():
    assert name("1. d4 Nf6 2. c4 e6 3. Nf3") == "Indian Defense: Anti-Nimzo-Indian"
    assert name("1. d4 Nf6 2. c4 e6 3. Nf3 d5 4. g3 Be7 5. Bg2 O-O 6. O-O h6") == "Catalan Opening: Closed"
    assert name("1. c4 e6 2. d4 d5 3. a3") == "Queen's Gambit Declined"
    assert name("1. a3") is None and BOOK.deepest_name([]) is None and openings.Book([]).deepest_name(["e2e4"]) is None


def test_when_two_openings_meet_the_moves_say_which_it_was():
    assert name("1. e4 e5 2. f4 exf4 3. Nc3") == "King's Gambit Accepted: Mason-Keres Gambit"
    assert name("1. Nc3 e5 2. f4 exf4 3. e4") == "Van Geet Opening: Nowokunski Gambit"


def test_a_review_calls_a_move_a_book_move_by_where_it_leads(monkeypatch):
    monkeypatch.setattr(openings, "book", lambda: BOOK)
    names = commentary.book_names(ucis("1. d4 Nf6 2. c4 e6 3. Nf3 d5 4. g3 Be7 5. Bg2 a6 6. O-O"))
    assert names[4] == "Indian Defense: Anti-Nimzo-Indian" and names[8] == "Catalan Opening: Closed"
    assert None not in names[:9] and names[9:] == [None, None]


def test_a_game_kept_before_is_named_again(monkeypatch):
    monkeypatch.setattr(openings, "book", lambda: BOOK)
    moves = "1. d4 Nf6 2. c4 e6 3. Nf3 d5 4. g3 Be7 5. Bg2 O-O 1-0"
    kept = {"pgn": f'[White "Alex"]\n[Black "Sam"]\n\n{moves}', "eco": "/Indian-Defense"}
    assert pasted.named_again(kept)["eco"] == "/Catalan-Opening-Closed"
    said = kept | {"pgn": f'[Opening "Our own system"]\n\n{moves}'}  # whoever wrote the PGN knows it by another name
    assert pasted.named_again(said) == said and pasted.named_again(kept | {"pgn": "1. a3 *"})["eco"] == kept["eco"]


@pytest.fixture
def no_book(data_dir, monkeypatch):
    openings.book.cache_clear()
    monkeypatch.delenv("CHESS_COACH_OFFLINE", raising=False)
    yield
    openings.book.cache_clear()


def test_the_book_is_fetched_when_something_needs_it(no_book, monkeypatch):
    fetched = []

    def download():
        openings.openings_dir().mkdir(parents=True)
        for part in openings.PARTS:
            line = "C20\tKing's Pawn Game\t1. e4 e5\n" if part == "c" else ""
            (openings.openings_dir() / f"{part}.tsv").write_text(f"eco\tname\tpgn\n{line}", encoding="utf-8")
        fetched.append(True)

    monkeypatch.setattr(openings, "download", download)
    with pytest.raises(openings.BookMissingError):
        openings.book()  # what can do without it does not wait
    assert openings.fetched_book().by_name("King's Pawn Game") and openings.fetched_book() and fetched == [True]


def test_without_the_internet_a_lesson_on_an_opening_says_what_is_missing(no_book, built, chat_client, monkeypatch):
    def download():
        raise urllib.error.URLError("no route")

    monkeypatch.setattr(openings, "download", download)
    answer = chat_client.post("/api/walks", json={"opening": "Italian Game"})
    assert answer.status_code == 503 and "opening book" in answer.json()["error"]["message"]
    monkeypatch.setenv("CHESS_COACH_OFFLINE", "1")
    with pytest.raises(openings.BookMissingError):
        openings.fetched_book()

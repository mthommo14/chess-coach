"""The free books: old moves read by playing them, and passages found again in the originals and checked."""

import hashlib
import io
import json

import chess
import pytest

from chess_coach.knowledge import LEVELS
from chess_coach.shelf import cut, fetch, moves
from chess_coach.shelf.cut import Choice, WrongError
from chess_coach.shelf.fetch import File, Source

ROOK_ENDING = chess.Board("7k/8/8/8/8/8/8/R6K w - - 0 1")


def told(text: str, board: chess.Board | None = None) -> str:
    return moves.words(moves.retell(text, board or chess.Board())).text


@pytest.mark.parametrize(
    ("old", "new"),
    [
        ("1. P - K 4 P - K 4\n2. Kt - K B 3 Kt - Q B 3\n3. B - Kt 5", "1.e4 e5 2.Nf3 Nc6 3.Bb5"),
        ("1 P-K4, P-Q4; 2 P x P, Q x P; 3 Kt-QB3", "1.e4 d5 2.exd5 Qxd5 3.Nc3"),
        ("1. P - K 4 P - K 4 2. Q - R 5 K - K 2 3. Q x K P mate.", "1.e4 e5 2.Qh5 Ke7 3.Qxe5#."),
        ("1 P - K 4, P - K 4 (if 1...P - Q B 4; 2 Kt - K B 3); 2 P - Q 4", "1.e4 e5 (if 1...c5 2.Nf3); 2.d4"),
    ],
)
def test_the_moves_of_old_books_become_todays(old, new):
    assert told(old) == new


def test_a_move_in_a_sentence_is_read_from_the_position_it_is_about():
    text = "1 P - K 4, P - K 4. Not P - Q 4, which is sharper. 2 Kt - K B 3, and White threatens Kt x P."
    assert told(text) == "1.e4 e5. Not d5, which is sharper. 2.Nf3, and White threatens Nxe5."


def test_a_line_goes_on_where_it_was_after_a_variation():
    board = chess.Board("8/6p1/3k4/8/3K1PP1/8/8/8 w - - 0 1")
    text = "1 K - K 4, K - K 3. (If 1...P - Kt 3; 2 K - Q 4, K - K 3.) 2 P - B 5 ch, K - B 3."
    assert told(text, board) == "1.Ke4 Ke6. (If 1...g6 2.Kd4 Ke6.) 2.f5+ Kf6."


@pytest.mark.parametrize(
    "text",
    [
        "1. Kt - K 4",  # no knight gets there
        "1. P - K 4 P - K 4 2. Kt - B 3",  # to c3 or to f3
        "1. P - K 4, and the square Q 5 is weak",  # whose Q 5
    ],
)
def test_what_can_not_be_played_or_told_apart_is_never_guessed(text):
    with pytest.raises(moves.Unplayable):
        told(text)


def test_a_square_is_seen_from_the_side_that_is_spoken_of():
    assert told("1. P - K 4. The White pawn at K 4 looks at Q 5.") == "1.e4. The White pawn at e4 looks at d5."
    assert told("1. P - K 4. A Black knight wants to go to K 4.") == "1.e4. A Black knight wants to go to e5."


def test_the_letters_for_pieces_become_words():
    assert moves.names("He gives the Kt and the Q B P for a R.") == "He gives the knight and the c-pawn for a rook."


# ---------- fetching ----------

PAGE = b"""<html><head><meta charset="utf-8"><title>A book</title></head><body>
<h2>THE ROOK AND THE KING</h2>
<p>The rook cuts the king off. <span class="pagenum">{4}</span>It takes a whole row away from him, and he can not
come back over it. Your own king has to help, because a rook alone can never give mate on an open board.</p>
<p><img src="images/Fig1.jpg" alt=""></p>
<p>White keeps the Black king on the last row and brings his own king nearer, one step at a time, and that is all
there is to it. The play goes like this: 1 R - R 7, K - Kt 1; 2 K - Kt 2, K - B 1; 3 K - B 3.</p>
</body></html>"""


@pytest.fixture
def source(data_dir, monkeypatch):
    """A small book, as it would be after `fetch`."""
    file = File("book.htm", "https://books.example/book.htm", hashlib.sha256(PAGE).hexdigest())
    made = Source("rooks", "book", "gutenberg", "Rooks", "A. Writer", 1900, "public domain", "", "", "", "",
                  "A. Writer, Rooks (1900), public domain", (file,))  # fmt: skip
    monkeypatch.setattr(fetch, "sources", lambda: {made.id: made})
    monkeypatch.setattr(fetch, "PAUSE", 0)
    monkeypatch.setattr(cut, "diagrams", lambda: {"rooks": {"Fig1": "7k/8/8/8/8/8/8/R6K"}})
    cut.original.cache_clear()
    yield made
    cut.original.cache_clear()


def _answering(monkeypatch, body: bytes) -> list:
    asked = []
    monkeypatch.setattr(fetch.urllib.request, "urlopen", lambda req, timeout: asked.append(req) or io.BytesIO(body))
    return asked


def test_a_text_is_downloaded_once(source, monkeypatch):
    asked = _answering(monkeypatch, PAGE)
    fetch.run()
    fetch.run()
    assert [r.full_url for r in asked] == ["https://books.example/book.htm"]
    assert (fetch.folder(source) / "book.htm").read_bytes() == PAGE


def test_a_text_that_has_changed_is_not_kept(source, monkeypatch):
    _answering(monkeypatch, b"something else")
    with pytest.raises(SystemExit, match="not the text it was"):
        fetch.run()
    assert not (fetch.folder(source) / "book.htm").exists()


# ---------- cutting ----------

WORDS = Choice("The rook cuts", "on an open board.", "Why a rook needs its king", "beginner")
LINE = Choice("White keeps", "3 K - B 3.", "The king comes nearer", "beginner", "Fig1 w", verdict="white")


@pytest.fixture
def book(source, monkeypatch):
    _answering(monkeypatch, PAGE)
    fetch.run()
    return source


def test_a_passage_without_moves(book):
    found = cut.cut(book, WORDS, "0", None)
    assert (found.id, found.path, found.checked, found.key) == ("book:rooks/1#0", "Rooks > The Rook and the King",
                                                                "words", None)  # fmt: skip
    assert "cuts the king off. It takes" in found.text


def test_a_passage_with_moves_has_its_position_and_todays_moves(book):
    found = cut.cut(book, LINE, "1", lambda board, depth: 100.0)
    assert found.key == "7k/8/8/8/8/8/8/R6K w" and found.checked == "lines"
    assert found.text.startswith("Position: 7k/8/8/8/8/8/8/R6K w - - 0 1\nWhite keeps")
    assert found.text.endswith("1.Ra7 Kg8 2.Kg2 Kf8 3.Kf3.")


def test_a_move_that_stockfish_refuses_keeps_the_passage_out(book):
    with pytest.raises(WrongError, match=r"1\.Ra7 loses 60 of 100"):
        cut.cut(book, LINE, "0", lambda board, depth: 100.0 if board.ply() == 0 else 40.0)


def test_the_end_must_be_what_the_book_says(book):
    with pytest.raises(WrongError, match="the book says white, and White has 50"):
        cut.cut(book, LINE, "0", lambda board, depth: 50.0)


def test_a_move_called_bad_must_be_bad(book):
    choice = Choice("White keeps", "3 K - B 3.", "x", "beginner", "Fig1 w", bad=("Kg2",))
    with pytest.raises(WrongError, match="Kg2 is called bad"):
        cut.cut(book, choice, "0", lambda board, depth: 100.0)


@pytest.mark.parametrize("bad", [(), ("Kg2",)])
def test_a_doubtful_move_passes_whatever_the_book_calls_it(book, bad):
    choice = Choice("White keeps", "3 K - B 3.", "x", "beginner", "Fig1 w", bad=bad)
    assert cut.cut(book, choice, "0", lambda board, depth: 59.0 if board.turn else 50.0).checked == "lines"


def test_moves_without_a_board_are_never_passed_on(book):
    with pytest.raises(WrongError, match="moves and no board"):
        cut.cut(book, Choice("White keeps", "3 K - B 3.", "x", "beginner"), "0", None)
    todays = Choice("The rook cuts", "on an open board.", "x", "beginner", say=(("a rook alone", "1.Ra7 alone"),))
    with pytest.raises(WrongError, match="moves and no board"):
        cut.cut(book, todays, "0", None)


SCAN = """THE  ART  OF  CHESS

The  first  thing  that  a  player  has  to  learn  is  pa-
tience ;  and  he  will  learn  it  only  by  being

37

beaten  often.

1.  P— K4  Kt—KB3

ENDINGS  WITH  PAWNS

A  king  in  the  middle  is  worth  a  pawn.
"""


def test_a_scan_is_put_together_again():
    text = cut.READERS["scan"]([SCAN.encode()])
    assert "learn is patience; and he will learn it only by being beaten often.\n" in text.text
    assert "1. P-K4 Kt-KB3" in text.text
    assert not text.heads


def test_a_scan_loses_the_marks_of_the_printer():
    page = 'The \N{LEFT DOUBLE QUOTATION MARK} ex\N{NOT SIGN}\nchange" is a Eook for a Knight.'
    assert 'The "exchange" is a Rook for a Knight.' in cut.READERS["scan"]([page.encode()]).text


def test_a_typed_text_has_its_headings_in_capitals():
    text = cut.READERS["typed"]([SCAN.encode()])
    assert text.head_of(text.text.index("A king in")) == (2, "Endings with Pawns")


WIKI = """{{Infobox person|name=A. Player|born={{birth date|1850|1|2}}}}
[[File:Player.jpg|thumb|A picture of [[A. Player]]]]
'''A. Player''' ({{IPA|x}}; born {{circa|1850}}) was a [[Chess master|master]].<ref name="a">A book.</ref>
{| class="wikitable"
| 1 || 2
|}
== A trip to {{lang|fr|Paris}} ==
He kept the {{chessgloss|bishop pair}}<ref name="a" /> and said: "I am tired."<!-- when? -->
"""


def test_a_wiki_page_is_read_without_its_notes_boxes_and_tables():
    text = cut.READERS["wiki"]([WIKI.encode()])
    assert text.text == (
        'A. Player (; born about 1850) was a master.\nHe kept the bishop pair and said: "I am tired."\n'
    )
    assert text.head_of(len(text.text)) == (1, "A trip to Paris")


# ---------- what is in the repository ----------


def test_every_chosen_passage_names_a_source_a_title_and_a_level():
    assert cut.chosen()
    for source, choices in cut.chosen().items():
        assert source in fetch.sources()
        titles = [c.title for c in choices]
        assert len(titles) == len(set(titles)), source
        for choice in choices:
            assert choice.title and choice.level in LEVELS, choice
            if choice.board and choice.board != "start":
                picture, side = choice.board.split()
                assert chess.Board(f"{cut.diagrams()[source][picture]} {side} - - 0 1").is_valid(), choice


def test_every_source_says_why_it_is_free_and_what_not_to_believe():
    assert fetch.sources()
    for source in fetch.sources().values():
        assert source.reader in cut.READERS and source.kind in ("book", "wiki")
        assert source.free and source.beware and source.good_for and source.credit
        assert "Australia" in source.free or "Creative Commons" in source.licence


def test_the_lists_are_written_the_way_the_programs_write_them():
    for path in (fetch.SOURCES, cut.CHOSEN, cut.DIAGRAMS):
        text = path.read_text(encoding="utf-8")
        assert json.dumps(json.loads(text), ensure_ascii=False, indent=1) == text.rstrip("\n"), path.name

"""The shelf: what the notes are cut into, and the one search over them and the books."""

import dataclasses

import chess
import pytest

from chess_coach import knowledge, openings, shelf
from chess_coach.shelf import passages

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


def test_the_position_on_the_board_finds_what_is_about_it():
    found = shelf.find("what is this", key=_after("e4", "c6"))
    assert [f.passage.id for f in found if f.ranks["position"]] == ["note:openings/caro-kann#0"]


def test_only_the_kinds_that_were_asked_for():
    assert {f.passage.kind for f in shelf.find("how do i castle", kinds=("answer",), limit=10)} == {"answer"}

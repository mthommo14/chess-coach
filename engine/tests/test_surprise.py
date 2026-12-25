"""Ideas for a surprise in the opening: more than the one everybody knows, each with its score and an answer to know."""

import chess
import chess.engine
import pytest

from chess_coach import openings
from chess_coach.coach import surprise, tools

BOOK = """eco\tname\tpgn
A40\tEnglund Gambit\t1. d4 e5
A45\tIndian Defense\t1. d4 Nf6
A51\tBudapest Gambit\t1. d4 Nf6 2. c4 e5
A50\tMexican Defense\t1. d4 Nf6 2. c4 Nc6
A56\tBenoni Defense: Vulture Defense\t1. d4 Nf6 2. c4 c5 3. d5 Ne4
A40\tPolish Defense\t1. d4 b5
"""


@pytest.fixture
def book(data_dir, monkeypatch):
    openings.openings_dir().mkdir()
    for part in openings.PARTS:
        (openings.openings_dir() / f"{part}.tsv").write_text(BOOK if part == "a" else BOOK.splitlines()[0] + "\n")
    openings.import_book()
    monkeypatch.setattr(surprise, "RARE", 1)  # this book is small, so nothing in it is rare


@pytest.fixture
def scores(monkeypatch):
    """What Stockfish says of each position, from White's side in centipawns: the best answer and the next."""
    known: dict[str, tuple[int, int]] = {}

    def analyse(board, limit, multipv=None):
        line = " ".join(m.uci() for m in board.move_stack)
        moves = sorted(board.legal_moves, key=lambda m: m.uci())
        found = [
            {"score": chess.engine.PovScore(chess.engine.Cp(cp), chess.WHITE), "pv": [move], "depth": 20}
            for cp, move in zip(known.get(line, (300, 300)), moves, strict=False)
        ]
        return found if multipv else found[0]

    monkeypatch.setattr(surprise.engine, "analyse", analyse)
    return known


def test_a_grandmaster_gets_ideas_with_what_white_has_to_know(book, scores):
    scores |= {
        "d2d4 g8f6 c2c4 b8c6": (55, 20),
        "d2d4 g8f6 c2c4 e7e5": (60, 58),
        "d2d4 g8f6 c2c4 c7c5 d4d5 f6e4": (70, 10),
    }
    spec = next(s for s in tools.specs("app") if s.name == "find_surprises")
    found, ok = tools.run(spec, {"side": "black", "after": ["d4"]}, "s1", board=True)
    assert ok, found
    assert [i["name"] for i in found["ideas"]] == [
        "Benoni Defense: Vulture Defense", "Mexican Defense", "Budapest Gambit",
    ]  # fmt: skip
    assert found["board"]["caption"] == "Benoni Defense: Vulture Defense" and found["board"]["orientation"] == "black"
    first, last = found["ideas"][0], found["ideas"][-1]
    assert first["line"] == "1.d4 Nf6 2.c4 c5 3.d5 Ne4" and first["chance"] == "56% for White"
    assert first["what_they_have_to_know"].startswith("White has to find 4.") and "gives 51% for White." in str(first)
    assert last["what_they_have_to_know"].startswith("The best for White is 3.")
    assert "Englund" not in str(found) and "Polish" not in str(found)  # not sound


def test_moves_that_cannot_be_played_are_told(book, scores):
    with pytest.raises(surprise.SurpriseError, match="e5 is not legal"):
        surprise.told({"side": "black", "after": ["e5"]}, "s1")
    with pytest.raises(surprise.SurpriseError, match="no sound side line"):
        surprise.told({"side": "white", "after": ["h4", "h5"]}, "s1")

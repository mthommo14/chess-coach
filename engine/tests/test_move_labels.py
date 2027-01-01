"""The label and the reason of every move, on a game between AIs and on games made up for one odd thing each.

What Stockfish said about them is kept in the test data (`tests/searched.py`), so nothing is searched here."""

import hashlib
import re
from dataclasses import replace

import chess
import pytest

from chess_coach import move_labels
from chess_coach.move_labels import FINE, LABELS, Position, RefusedError, judge
from tests import searched


@pytest.fixture(autouse=True)
def kept(data_dir):
    searched.copy()


def said(name: str) -> list[tuple[str, str]]:
    return [(move.label, move.reason) for move in judge(searched.game(name))]


def changed(position: Position, change) -> Position:
    """The position with `change` made to both of its searches."""
    return replace(position, one=change(position.one), two=change(position.two))


# ---------- the labels ----------


def test_a_whole_game():
    moves = judge(searched.game("played"))
    assert [move.ply for move in moves] == list(range(1, 88))
    assert [(move.ply, move.label, move.reason) for move in moves if move.label not in FINE] == [
        (13, "Great", "the only good move: the next best one is 38 points of win chance behind"),
        (46, "Great", "the only good move: the next best one is 30 points of win chance behind"),
        (48, "Inaccuracy", "lost 8 points of win chance"),
        (49, "Mistake", "lost 13 points of win chance"),
        (
            50,
            "Miss",
            "the other side had just given away 13 points of win chance, and this gave it all back and more",
        ),
        (51, "Blunder", "lost 54 points of win chance and about a pawn's worth of material"),
        (58, "Great", "the only good move: the next best one is 37 points of win chance behind"),
        (60, "Mistake", "lost 11 points of win chance"),
        (62, "Blunder", "lost 52 points of win chance"),
        (69, "Blunder", "lost 34 points of win chance"),
        (
            70,
            "Miss",
            "the other side had just given away 34 points of win chance, and this gave it all back and more",
        ),
    ]
    sure = {move.ply: round(move.sure, 3) for move in moves}
    assert (sure[13], sure[50], sure[51]) == (0.641, 0.431, 0.933)


ODD = {
    "three moves": [
        ("Best", "the engine's first choice"),
        ("Best", "the engine's first choice"),
        ("Good", "lost 4 points of win chance"),
        ("Blunder", "lost 51 points of win chance and allowed a forced mate"),
        ("Great", "checkmate, and the next best move is 19 points of win chance behind"),
    ],
    "a mate in one is missed": [("Miss", "there was a mate in one")],
    "stalemate from a won game": [("Blunder", "lost 49 points of win chance: it is stalemate, a draw")],
    "a knight made, a dead draw": [
        ("Blunder", "lost 49 points of win chance: nobody can give mate any more, a draw"),
        ("Best", "the game is a draw already, whatever is played"),
    ],
    "castling": [("Mistake", "lost 14 points of win chance"), ("Mistake", "lost 13 points of win chance")],
    "en passant": [
        ("Good", "lost 5 points of win chance"),
        ("Inaccuracy", "lost 8 points of win chance"),
        ("Inaccuracy", "lost 8 points of win chance"),
    ],
    "Black first, then one legal move": [
        ("Excellent", "lost no win chance"),
        ("Best", "the only legal move"),
        ("Good", "lost 3 points of win chance"),
    ],
    "the only legal move is mate": [("Best", "checkmate")],
    "the fiftieth move": [
        ("Excellent", "lost no win chance: fifty moves without a capture or a pawn move, a draw"),
    ],
    "a bishop given away": [
        ("Excellent", "lost 1 point of win chance"),
        ("Excellent", "lost less than a point of win chance"),
        ("Blunder", "lost 49 points of win chance and a bishop"),
        ("Best", "the engine's first choice"),
    ],
    "no move at all": [],
}


@pytest.mark.parametrize("name", ODD)
def test_odd_games(name):
    assert said(name) == ODD[name]


def test_a_bad_move_in_a_lost_position_is_measured_in_pawns():
    label, reason = said("a rook given away in a lost game")[0]
    assert label == "Mistake"
    assert reason == (
        "the game was already lost (win chance 4), and this made it at least 4 pawns worse by the engine's score"
    )


def test_letting_a_draw_by_repetition_happen_a_queen_up():
    moves = said("a queen up and repeating")
    assert [label for label, _ in moves] == ["Excellent"] * 6 + ["Blunder", "Excellent"]
    assert moves[6][1].endswith("the other side can now repeat the position for a draw")
    assert moves[7][1].endswith("the position is there for the third time, a draw")


def test_how_sure_it_is():
    for name in searched.NAMES:
        for move in judge(searched.game(name)):
            assert move.label in LABELS and 0 < move.sure <= 1
    [forced] = [move for move in judge(searched.game("Black first, then one legal move")) if move.ply == 2]
    assert forced.sure == 1


def test_a_reason_is_half_a_sentence():
    for name in searched.NAMES:
        for _, reason in said(name):
            assert reason and reason.isascii() and not reason.endswith(".") and len(reason) < 125
            assert "  " not in reason and "nan" not in reason


# ---------- which good move is Best ----------


def test_best_is_the_move_that_the_app_shows():
    """The app knows its best move from a search of its own, which may have found another one."""
    game = searched.game("played")
    before = judge(game)
    for ply, move in enumerate(before, 1):
        first = game[ply - 1].one[18][0]["pv"][0] == game[ply - 1].move
        if move.label in FINE and ply < len(before):
            assert (move.label == "Best") == first
    ply = next(move.ply for move in before if move.label == "Best")
    other = next(m.uci() for m in chess.Board(game[ply - 1].fen).legal_moves if m.uci() != game[ply - 1].move)
    game[ply - 1] = replace(game[ply - 1], best=other)
    now = judge(game)
    assert now[ply - 1].label in ("Excellent", "Good")
    assert [replace(move, label="", reason="") for move in now] == [
        replace(move, label="", reason="") for move in before
    ]
    game[ply - 1] = replace(game[ply - 1], best=game[ply - 1].move)
    assert judge(game) == before


# ---------- what is missing, and what does not fit ----------


@pytest.mark.parametrize(
    ("change", "words"),
    [
        (lambda search: {}, "The search of position 1 of the game by the small Stockfish lacks depth 1, 2, 3"),
        (lambda search: {18: search[18]}, "by the small Stockfish lacks depth 1, 2, 3, 4, 5, 6, 7, 8, 10, 11"),
        (lambda search: {d: v for d, v in search.items() if d != 16}, "by the small Stockfish lacks depth 16."),
    ],
    ids=["no search", "only the last depth", "one depth"],
)
def test_a_game_with_a_search_missing_is_refused(change, words):
    first, *rest = searched.game("castling")
    with pytest.raises(RefusedError, match=re.escape(words)):
        judge([changed(first, change), *rest])
    with pytest.raises(RefusedError, match="by the full-size Stockfish lacks depth"):
        judge([replace(first, two=change(first.two)), *rest])


def test_moves_that_do_not_fit_are_refused():
    first, second, last = searched.game("castling")
    with pytest.raises(RefusedError, match="e1e4 cannot be played in position 1 of the game"):
        judge([replace(first, move="e1e4"), second, last])
    with pytest.raises(RefusedError, match="No move cannot be played in position 2 of the game"):
        judge([first, replace(second, move=None), last])
    with pytest.raises(RefusedError, match="The move before position 2 of the game does not lead to it"):
        judge([first, last])


# ---------- what must make no difference ----------


def test_both_colours_are_treated_alike():
    def flip(uci: str) -> str:
        return re.sub(r"\d", lambda n: str(9 - int(n[0])), uci)

    def flipped(search):
        return {d: [{**line, "pv": [flip(uci) for uci in line["pv"]]} for line in lines] for d, lines in search.items()}

    for name in searched.NAMES:
        game = searched.game(name)
        turned = [
            Position(
                chess.Board(here.fen).mirror().fen(),
                here.move and flip(here.move),
                one=flipped(here.one),
                two=flipped(here.two),
            )
            for here in game
        ]
        ours, theirs = judge(game), judge(turned)
        assert [(m.label, m.reason) for m in ours] == [(m.label, m.reason) for m in theirs]
        assert [m.sure for m in ours] == pytest.approx([m.sure for m in theirs], abs=1e-9)


# ---------- the numbers ----------


def test_a_change_of_a_number_is_a_new_version():
    """A label that is kept says by which rules it was made. Raise RULES with every change, and then mend this."""
    known = hashlib.sha256(repr(sorted(move_labels.numbers().items())).encode()).hexdigest()[:12]
    assert (move_labels.RULES, known) == (1, "3af652010f37")


def test_every_number_is_used(monkeypatch):
    asked = set()

    class Noted(dict):
        def __getitem__(self, name):
            asked.add(name)
            return super().__getitem__(name)

    numbers = Noted(move_labels.numbers())
    monkeypatch.setattr(move_labels, "numbers", lambda: numbers)
    for name in searched.NAMES:
        judge(searched.game(name))
    assert asked == set(numbers)

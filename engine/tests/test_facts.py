"""What happened on a board, said from the player's side, without Stockfish: every word here can be checked by hand."""

import chess
import pytest

from chess_coach.coach import facts

YOU_WHITE, YOU_BLACK, NOBODY = facts.Voice(chess.WHITE), facts.Voice(chess.BLACK), facts.Voice(None)


@pytest.mark.parametrize(
    "fen, uci, white, black, nobody",
    [
        ("4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1", "d1d5",
         "your queen takes their knight on d5", "their queen takes your knight on d5",
         "White's queen takes Black's knight on d5"),
        ("4k3/8/8/8/8/8/8/4K2R w K - 0 1", "e1g1", "you castle", "they castle", "White castles"),
        ("8/P6k/8/8/8/8/8/4K3 w - - 0 1", "a7a8q",
         "your pawn goes to a8 and becomes a queen", "their pawn goes to a8 and becomes a queen",
         "White's pawn goes to a8 and becomes a queen"),
        ("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2", "e5d6",
         "your pawn takes their pawn on d6", "their pawn takes your pawn on d6",
         "White's pawn takes Black's pawn on d6"),
        ("6k1/5ppp/8/8/8/8/8/3RK3 w - - 0 1", "d1d8",
         "your rook goes to d8, checkmate", "their rook goes to d8, checkmate", "White's rook goes to d8, checkmate"),
    ],
)  # fmt: skip
def test_a_move_is_told_from_the_players_side(fen, uci, white, black, nobody):
    b, m = chess.Board(fen), chess.Move.from_uci(uci)
    assert [facts.move(b, m, v) for v in (YOU_WHITE, YOU_BLACK, NOBODY)] == [white, black, nobody]


def test_an_attack_names_whose_piece_is_attacked():
    b = chess.Board("6k1/5pp1/8/4N1B1/8/8/8/6K1 b - - 0 1")
    said = facts.move(b, chess.Move.from_uci("f7f6"), YOU_WHITE)
    assert said == "their pawn goes to f6 and attacks your knight on e5 and your bishop on g5"


def test_a_line_carries_the_move_numbers():
    b = chess.Board("4k3/8/8/3n4/8/8/8/3QK3 b - - 0 12")
    assert facts.line(b, ["d5c3", "d1d3"], YOU_BLACK)[0].startswith(
        "12...Nc3: your knight goes to c3 and attacks their"
    )


def test_a_count_says_who_is_ahead():
    b = chess.Board("4k3/8/8/8/8/8/P7/R3K3 w - - 0 1")
    assert facts.count(b, YOU_WHITE) == "You have 1 rook, 1 pawn; they have only the king; you are 6 points ahead"
    assert facts.count(b, YOU_BLACK).endswith("you are 6 points behind")
    assert facts.count(b, NOBODY).endswith("White is 6 points ahead")


def test_what_came_off_and_what_it_did_to_the_count():
    before = chess.Board("3qk3/8/8/8/8/8/P7/R3K3 w - - 0 1")
    after = chess.Board("4k3/8/8/8/8/8/P7/4K3 w - - 0 1")
    said = facts.change(before, after, YOU_WHITE)
    assert (
        said
        == "You lose a rook, they lose a queen. Before it, you are 3 points behind; at the end, you are 1 point ahead."
    )
    level = facts.change(before, before, YOU_WHITE)
    assert level == "You lose nothing, they lose nothing. The count does not change: you are 3 points behind."


@pytest.mark.parametrize(
    "win, said",
    [(50, "it is about level"), (54, "it is about level"), (60, "you are a little better"),
     (80, "you are clearly better"), (95, "you are winning"), (8, "they are winning"), (28, "they are clearly better")],
)  # fmt: skip
def test_a_win_chance_in_words(win, said):
    assert facts.standing(win, YOU_WHITE, chess.WHITE) == said


def test_a_whole_answer_to_why_a_move_is_bad():
    said = facts.answer(
        "22.Qf3", False, "you are clearly better", "it is about level", "Gives your advantage away.",
        "22...f6: their pawn goes to f6 and attacks your knight on e5", (1, 1),
        ("22.Qh5", "Attacks their pawn on f7."), YOU_WHITE,
    )  # fmt: skip
    assert said == (
        "It gives your advantage away. Next comes 22...f6: their pawn attacks your knight on e5. "
        "Before it, you were clearly better; after it, it is about level. "
        "22.Qh5 was better: it attacks their pawn on f7."
    )


def test_a_whole_answer_leaves_out_what_says_nothing():
    said = facts.answer(
        "26...Nc3", False, "you are clearly better", "you are clearly better",
        "There was a quiet move that was better.",
        "27.Ne3: their knight goes to e3", (2, 2), ("26...Kd7", "You keep the advantage."), YOU_BLACK,
    )  # fmt: skip
    assert said == "You are still clearly better. 26...Kd7 was better: you stay clearly better."


def test_a_whole_answer_to_a_move_that_is_fine():
    said = facts.answer("3.Nf3", True, "it is about level", "it is about level", "Develops the knight.", None, (0, 0),
                        None, YOU_WHITE)  # fmt: skip
    assert said == "3.Nf3 is fine. It develops the knight. It is still about level."


@pytest.mark.parametrize(
    "said, told",
    [("Lets them win a queen for a knight.", "Lets you win a queen for a knight."),
     ("You keep the advantage.", "They keep the advantage."),
     ("Your knight guarded f6, and they take it.", "Their knight guarded f6, and you take it."),
     ("Threatens your opponent's queen.", "Threatens your queen.")],
)  # fmt: skip
def test_the_reviews_sentence_about_a_move_the_player_did_not_make(said, told):
    # The review speaks to whoever moved. Here White moved and the player has Black.
    assert facts._other_side(said, YOU_BLACK, chess.WHITE) == told


@pytest.mark.parametrize(
    "stands, lead, more, said",
    [
        ("they are clearly better", -1, {}, "They are clearly better, and you are 1 point behind."),
        ("it is about level", 0, {}, "It is about level, and the points are level."),
        ("you are winning", 0, {"mate": True}, "You are winning: there is a mate coming."),
        ("you are a little better", 0, {}, "You are a little better, though the points are level: it is about where "
         "the pieces stand, not about what has been won."),
        ("they are clearly better", 2, {}, "They are clearly better, though you are 2 points ahead: it is about where "
         "the pieces stand, not about what has been won."),
        ("they are clearly better", 5, {"settled": False}, "They are clearly better. The line stops in the middle of a "
         "trade, so the points there are not final."),
    ],
)  # fmt: skip
def test_who_is_better_says_whether_the_count_is_the_reason(stands, lead, more, said):
    assert facts.who_is_better(stands, lead, YOU_WHITE, **more) == said


def test_who_is_better_without_a_known_player():
    said = facts.who_is_better("Black is winning", -3, facts.Voice(None))
    assert said == "Black is winning, and Black is 3 points ahead."

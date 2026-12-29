"""What happened on a board, said from the player's side, without Stockfish: every word here can be checked by hand."""

from dataclasses import replace

import chess
import pytest

from chess_coach.coach import facts
from chess_coach.stockfish import win_pct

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
    said = facts.change(before, ["a1d1", "d8d1", "e1d1"], YOU_WHITE)
    assert (
        said
        == "In all, you win a queen for a rook. Before it, you are 3 points behind; at the end, you are 1 point ahead."
    )
    level = facts.change(before, [], YOU_WHITE)
    assert level == "Nothing is taken. The count does not change: you are 3 points behind."
    promotes = chess.Board("1n5k/P7/8/8/8/8/8/K7 w - - 0 1")
    assert facts.change(promotes, ["a7b8q"], YOU_WHITE).startswith("In all, you win a knight and a new queen. Before")


@pytest.mark.parametrize(
    "win, said",
    [(50, "it is about level"), (54, "it is about level"), (60, "you are a little better"),
     (80, "you are clearly better"), (95, "you are winning"), (8, "they are winning"), (28, "they are clearly better")],
)  # fmt: skip
def test_a_win_chance_in_words(win, said):
    assert facts.standing(win, YOU_WHITE, chess.WHITE) == said


def test_a_strong_player_gets_the_number_first_and_the_word_that_follows_from_it():
    white, black, nobody = (facts.Voice(side, by_number=True) for side in (chess.WHITE, chess.BLACK, None))

    def said(cp: int, voice: facts.Voice) -> str:
        return facts.with_number(facts.number(cp, voice), facts.standing(win_pct(cp), voice, chess.WHITE))

    assert said(300, YOU_WHITE) == "you are clearly better"
    assert [said(cp, white) for cp in (15, 120, -300, 9997, -9999)] == [
        "you have 51%, about level", "you have 61% and are a little better",
        "you have 25%, and they are clearly better", "you have mate in 3 and are winning",
        "they have mate in 1 and are winning"]  # fmt: skip
    assert [said(cp, black) for cp in (15, -300)] == [
        "you have 49%, about level", "you have 75% and are clearly better"]  # fmt: skip
    assert [said(cp, nobody) for cp in (15, -300, -9998)] == [
        "it is 51% for White, about level", "it is 25% for White, and Black is clearly better",
        "it is mate in 2 for Black, and Black is winning"]  # fmt: skip
    assert facts.number(120, white, about=True) == "you have about 61%"
    assert facts.number(120, nobody, about=True) == "it is about 61% for White"


def test_the_number_goes_with_the_word_before_the_move_and_after_it():
    reads, nobody = facts.Voice(chess.WHITE, by_number=True), facts.Voice(None, by_number=True)
    fell = told(numbers=("you have 72%", "you have 49%"))
    assert "You had 72% and were clearly better before it; now you have 49%, about level." in facts.answer(fell, reads)
    assert facts.now(fell, reads) == "You have 49%, about level."
    same = told(numbers=("you have 72%", "you have 72%"), after="you are clearly better")
    assert "You still have 72% and are clearly better." in facts.answer(same, reads)
    of_others = told(numbers=("it is 72% for White", "it is 49% for White"), before="White is clearly better")
    assert (
        "It was 72% for White, and White was clearly better before it; now it is 49% for White, about level."
        in facts.answer(of_others, nobody)
    )


def told(**changes) -> facts.Told:
    """22.Qf3 by White, which lets 22...f6 attack two pieces."""
    return replace(
        facts.Told(
            move="22.Qf3", label="Mistake", mover=chess.WHITE, fine=False, why="Gives your advantage away.",
            before="you are clearly better", after="it is about level", lead=(1, 1),
            follows=["22.Qf3: your queen goes to f3", "22...f6: their pawn goes to f6 and attacks your knight on e5"],
            better="22.Qh5", better_why="Attacks their pawn on f7.",
        ), **changes,
    )  # fmt: skip


def test_a_whole_answer_to_why_a_move_is_bad():
    assert facts.answer(told(), YOU_WHITE) == (
        "22.Qf3 gives your advantage away. Next comes 22...f6: their pawn attacks your knight on e5. You were clearly "
        "better before it; now it is about level. 22.Qh5 was better: it attacks their pawn on f7."
    )


@pytest.mark.parametrize(
    "changes, said",
    [
        # The review's sentence says nothing, and nothing else is known.
        ({"why": "There was a quiet move that was better.", "follows": [], "better": None}, "22.Qf3 is a mistake."),
        # It says what is won and how it starts, so what comes next is not said twice.
        ({"why": "Lets them win a knight, starting with 22...f6."}, "22.Qf3 lets them win a knight, starting with "
         "22...f6, which attacks your knight on e5."),
        ({"why": "Leaves you a knight down.", "follows": []}, "22.Qf3 leaves you a knight down."),
        # The first move of it only prepares, so the capture it leads to is named as well.
        ({"why": "Lets them win a rook, starting with 22...Nb4.", "follows": [
            "22.Qf3: a", "22...Nb4: their knight goes to b4", "23.h3: b", "23...Nxc2+: their knight takes your pawn on "
            "c2, check", "24.Kf1: c", "24...Nxa1: their knight takes your rook on a1"]},
         "22.Qf3 lets them win a rook, starting with 22...Nb4, and then 24...Nxa1 takes your rook on a1."),
        ({"why": "Lets them win a queen and a pawn: their knight on b8 guarded d7.", "follows": [
            "22.Qxd7: a", "22...Nxd7: their knight takes your queen on d7"]},
         "22.Qf3 lets them win a queen and a pawn: their knight on b8 guarded d7."),  # the pawn falls later
        ({"fine": True, "label": "Best", "why": "An even trade.", "lead": (0, 3)}, "22.Qf3 is the best move."),
        ({"fine": True, "label": "Best", "why": "An even trade."}, "22.Qf3 is the best move. An even trade."),
        # What guarded the square does not say which move takes there.
        ({"why": "Lets them win a queen for a rook: their knight on b8 guarded d7.", "follows": [
            "22.Qxd7: a", "22...Nxd7: their knight takes your queen on d7"]},
         "22.Qf3 lets them win a queen for a rook with 22...Nxd7: their knight on b8 guarded d7."),
        ({"why": "Lets them win a rook, starting with 22...Bxh1: your knight on f3 was in its way."},
         "22.Qf3 lets them win a rook, starting with 22...Bxh1: your knight on f3 was in its way."),
        # It gives the advantage away by giving a piece away.
        ({"won": "a knight for a pawn"}, "22.Qf3 lets them win a knight for a pawn, starting with 22...f6, which "
         "attacks your knight on e5."),
        ({"follows": ["22.d4: a", "22...Qxf5: b", "23.dxc5: c"]}, "22.Qf3 gives your advantage away. Next come "
         "22...Qxf5 and 23.dxc5, an even trade."),
        ({"follows": ["22.d4: a", "22...h6: their pawn goes to h6"]}, "22.Qf3 gives your advantage away. The best "
         "reply is 22...h6."),
        ({"follows": ["22.d4: a", "22...f5: their pawn goes to f5 and protects their bishop on e6"]}, "22.Qf3 gives "
         "your advantage away. Next comes 22...f5: their pawn protects their bishop on e6."),
        ({"fine": True, "label": "Good", "why": "Develops the queen."}, "22.Qf3 is fine. It develops the queen."),
        ({"fine": True, "label": "Best", "why": None}, "22.Qf3 is the best move."),
        # A move can give something up and still be no worse than the rest.
        ({"fine": True, "label": "Good", "why": "Fine, though Stockfish prefers 22.Qh5.", "won": "a queen for a rook"},
         "22.Qf3 lets them win a queen for a rook, but nothing else was much better."),
        ({"fine": True, "label": "Best", "why": None, "won": "a knight"}, "22.Qf3 lets them win a knight, and it is "
         "still the best move."),
    ],
)  # fmt: skip
def test_what_is_wrong_or_right_with_a_move(changes, said):
    assert facts.reason(told(**changes), YOU_WHITE) == said


def test_a_good_move_by_the_other_side():
    theirs = told(fine=True, label="Good", why="Wins a pawn.", before="you are winning", after="you are winning",
                  lead=(6, 5))  # fmt: skip
    assert facts.answer(theirs, YOU_BLACK) == (
        "22.Qf3 is a good move for them. It wins a pawn. You are still winning, and at the end of the line you are 5 "
        "points ahead."
    )
    losing = replace(theirs, why=None, won="a queen for a knight")
    assert facts.reason(losing, YOU_BLACK) == (
        "22.Qf3 lets you win a queen for a knight, but nothing else was much better for them."
    )


@pytest.mark.parametrize(
    "changes, said",
    [
        ({"refutes": "22...f6 then runs into 23.Ng6, mate"}, "22...f6 then runs into 23.Ng6, mate."),
        ({"better_why": None}, "you stay clearly better."),
        ({"better_why": None, "better_wins": "if 22...h6, 23.Bxh6 wins a pawn"}, "if 22...h6, 23.Bxh6 wins a pawn."),
        ({"better_why": "You keep the advantage."}, "you stay clearly better."),
    ],
)
def test_why_the_better_move_was_better(changes, said):
    assert facts.better(told(**changes)) == f"22.Qh5 was better: {said}"


@pytest.mark.parametrize(
    "said, turned",
    [("Lets them win a queen for a knight.", "Lets you win a queen for a knight."),
     ("Leaves you a knight down.", "Leaves them a knight down."),
     ("You keep the advantage.", "They keep the advantage."),
     ("Your knight guarded f6, and they take it.", "Their knight guarded f6, and you take it."),
     ("Threatens your opponent's queen.", "Threatens your queen.")],
)  # fmt: skip
def test_the_reviews_sentence_about_a_move_the_player_did_not_make(said, turned):
    # The review speaks to whoever moved. Here White moved and the player has Black.
    assert facts._other_side(said, YOU_BLACK, chess.WHITE) == turned


@pytest.mark.parametrize(
    "changes, said",
    [
        # The reply is the reason.
        ({}, "It is about level: 22...f6 comes, and their pawn attacks your knight on e5."),
        # What is won is the reason, and the count holds only once the line is played.
        ({"why": "Lets them win a knight for a pawn, starting with 22...f6.", "after": "they are clearly better",
          "lead": (1, -1)}, "They are clearly better: they win a knight for a pawn, starting with 22...f6, and at the "
         "end of the line you are 1 point behind."),
        ({"won": "a knight", "after": "they are winning", "lead": (1, -2)}, "They are winning: they win a knight, and "
         "at the end of the line you are 2 points behind."),
        ({"mate": True, "after": "they are winning"}, "They are winning: there is a mate coming."),
        # Nothing to point at, so only what Stockfish and the count say.
        ({"follows": []}, "It is about level, though you are 1 point ahead."),
        ({"follows": [], "lead": (0, 0)}, "It is about level, and the points are level."),
        ({"follows": [], "after": "you are winning", "lead": (1, 3)}, "You are winning, and you are 3 points ahead at "
         "the end of the line."),
    ],
)  # fmt: skip
def test_who_is_better_comes_with_its_reason(changes, said):
    assert facts.who_is_better(told(**changes), YOU_WHITE) == said


def test_who_is_better_without_a_known_player():
    said = facts.who_is_better(told(follows=[], after="Black is winning", lead=(-3, -3)), NOBODY)
    assert said == "Black is winning, and Black is 3 points ahead."


def test_a_piece_that_has_to_move_again():
    said = facts.reason(told(why="Allows 22...f6, which attacks your bishop on g5.", again=True), YOU_WHITE)
    assert said == "22.Qf3 allows 22...f6, which attacks your bishop on g5, so it has to move again."


def test_what_a_piece_was_in_danger_from():
    board = chess.Board("r1b1k2r/pppp1ppp/5q2/2b1pN2/8/8/PPPPPPPP/RNBQKB1R w KQkq - 0 11")
    said = facts.out_of_danger("Moves the knight out of danger.", board, chess.Move.from_uci("f5g3"), YOU_WHITE)
    assert said == "Moves your knight away from their queen on f6, which could take it for free."
    board.set_piece_at(chess.G4, chess.Piece(chess.QUEEN, chess.WHITE))
    said = facts.out_of_danger("Moves the knight out of danger.", board, chess.Move.from_uci("f5g3"), YOU_WHITE)
    assert said == "Moves your knight away from their queen on f6."
    assert facts.out_of_danger("Wins a pawn.", board, chess.Move.from_uci("f5g3"), YOU_WHITE) == "Wins a pawn."


@pytest.mark.parametrize(
    "fen, uci, said",
    [
        ("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", "a1a8", "There is a mate here."),
        ("6k1/5pp1/7p/8/8/8/5PPP/R2Q2K1 w - - 0 1", "a1a8", "Look at every check you have."),
        ("6k1/5ppp/8/8/8/n7/5PPP/R1B3K1 w - - 0 1", "a1a3", "Look at everything you can take."),
        ("6k1/5ppp/8/8/8/n7/5PPP/R5K1 w - - 0 1", "a1a3", "There is one thing you can take."),
        ("6k1/5ppp/8/8/8/8/4rPPP/R5K1 b - - 0 1", "e2e1", "You have a check."),
        ("r5k1/5ppp/8/8/8/2n5/1B3PPP/R5K1 b - - 0 1", "a8d8", "The move to find is not a check or a capture. "),
        ("4r1k1/5ppp/8/8/8/8/5PPP/4K3 w - - 0 1", "e1d1", "You are in check."),
    ],
)  # fmt: skip
def test_a_clue_names_the_kind_of_move(fen, uci, said):
    board, best = chess.Board(fen), chess.Move.from_uci(uci)
    clue = facts.clue(board, best)
    assert clue.startswith(said)
    assert "The piece to move" not in clue and board.san(best).rstrip("+#") not in clue
    piece = chess.piece_name(board.piece_type_at(best.from_square))
    assert facts.clue(board, best, more=True) == f"The piece to move is your {piece}."


@pytest.mark.parametrize(
    "said, won, agreed",
    [
        ("Lets them win a rook and a pawn: their king on c1 guarded b2.", "a rook",
         "Lets them win a rook: their king on c1 guarded b2."),
        ("Misses mate in 5, and lets you win a queen with a skewer, starting with 43.Bg2+.", "a queen for a pawn",
         "Misses mate in 5, and lets you win a queen for a pawn with a skewer, starting with 43.Bg2+."),
        ("Lets White win a pawn.", None, "Lets White win a pawn."),
        ("Lets them win two pawns.", "material", "Lets them win two pawns."),
        ("Gives your advantage away.", "a pawn", "Gives your advantage away."),
        (None, "a pawn", None),
    ],
)  # fmt: skip
def test_what_is_won_agrees_with_the_count(said, won, agreed):
    assert facts.by_the_count(said, won) == agreed


def test_the_better_move_wins_what_the_other_one_missed():
    missed = "Misses a way to win a bishop for a pawn. Your king was under attack."
    assert facts.wins_what_was_missed("Wins a pawn.", missed) == "Wins a bishop for a pawn."
    assert facts.wins_what_was_missed("Attacks their pawn on f7.", missed) == "Attacks their pawn on f7."
    assert facts.wins_what_was_missed("Wins a pawn.", "Lets them win a knight.") == "Wins a pawn."


@pytest.mark.parametrize(
    ("better", "said"),
    [({"move": "13.Rf6"}, "When no check or capture works at once, look for a quiet move that gets one ready."),
     ({"move": "13.Nxe5"}, "Before you move, look at every check and capture you have."),
     ("Kept back: they are still solving this.", "Before you move, look at every check and capture you have.")],
)  # fmt: skip
def test_the_advice_fits_what_was_missed(better, said):
    assert facts.look_for({"why": "Misses a way to win a bishop.", "what_follows": [], "better": better}) == said


@pytest.mark.parametrize(
    ("why", "said"),
    [("Lets them take your bishop on c4 for nothing with 22...dxc4.", "they take your bishop on c4 for nothing with "
      "22...dxc4"),
     ("Takes their bishop, but 22...Qxe7 takes your rook.", "you are 2 points behind")],
)  # fmt: skip
def test_a_loss_that_is_seen_is_a_loss_everywhere(why, said):
    voice = facts.Voice(chess.WHITE)
    t = facts.Told(
        move="22.Qf3", label="Blunder", mover=chess.WHITE, fine=False, why=why, before="it is about level",
        after="they are winning", lead=(0, -2), won="a rook for a knight", better="22.Bb3", better_why=None,
        follows=["22.Qf3: a", "22...dxc4: b"],
    )  # fmt: skip
    assert facts.wins_or_loses(why) and facts.lets_win(why, t.won)
    assert facts.answer(t, voice).startswith(f"22.Qf3 {why[0].lower()}{why[1:]} 22.Bb3 was better")
    assert said in facts.who_is_better(t, voice)

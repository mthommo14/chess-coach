"""The check on an answer before the player reads it."""

import json

import chess
import pytest

from chess_coach.coach import proof

HANGS = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
TOLD = json.dumps(
    {
        "why": "Lets them win a queen for a pawn: the knight on c6 guarded e5.",
        "move": "3.Qxe5+",
        "what_follows": [
            "3.Qxe5+: your queen takes their pawn on e5, check",
            "3...Nxe5: their knight takes your queen on e5",
        ],
        "position": HANGS,
        "win_chance_before": 47,
        "win_chance_after": 5,
        "loss": 0.42,
    }
)


@pytest.fixture
def seen() -> proof.Seen:
    s = proof.Seen(side=chess.WHITE)
    s.add(TOLD)
    return s


@pytest.mark.parametrize(
    "text",
    [
        "Their knight on c6 takes your queen on e5.",
        "3.Qxe5+ drops you from 47% to 5%.",
        "Nxe5 wins the queen. Your queen on h5 was fine where it was.",
        "You give away 42% of your chances.",
        "Their knight on e5 is the problem now.",
    ],
)
def test_what_the_tools_said_may_be_said(seen, text):
    assert proof.wrong(text, seen) == []


@pytest.mark.parametrize(
    "text, words",
    [
        ("Better was Nf3.", "Nf3"),
        ("Then 4.Bxe5 follows.", "Bxe5"),
        ("You drop to 12%.", "12"),
        ("Your knight on c6 is loose.", "Your knight on c6"),
        ("Their queen takes their pawn.", "Their queen takes their pawn"),
        ("The centipawns say so.", "centipawns"),
    ],
)
def test_what_they_did_not_say_is_caught(seen, text, words):
    assert words in [w for w, _ in proof.wrong(text, seen)]


@pytest.mark.parametrize(
    "said, wrong",
    [
        ("Taking the queen back with 3...Nxe5 is easy.", []),
        ("Taking the knight back with 3...Nxe5 is easy.", ["Taking the knight back with 3...Nxe5"]),
        ("Your win chance went from 47% to 5% with 3.Qxe5+.", []),
        ("3.Qxe5+ was the slip. It took your win chance from 47% to 5%.", []),
        ("You played Qxe5 instead of Nf3. Your knight comes out, and your chance goes from 47% to 5%.",
         ["from 47% to 5%"]),
        ("Your chance goes from 47% to 5%.", ["from 47% to 5%"]),
    ],
)  # fmt: skip
def test_a_true_number_or_piece_has_to_belong_to_its_move(said, wrong):
    s = proof.Seen(side=chess.WHITE)
    s.add(TOLD)
    s.add("3.Nf3 was better.")
    assert [w for w, _ in proof.wrong(said, s)] == wrong


FOR_BLACK = "Stockfish on that position: you have 62% and are a little better."


@pytest.mark.parametrize(
    "said, wrong",
    [
        ("You have 62% here.", []),
        ("It is 62% for Black, and White has 38%.", []),
        ("They have about 38%.", []),
        ("Your win chance is 62%, their chances are 38%.", []),
        ("It is 62% for White.", ["62% for White"]),
        ("You have a 38% chance.", ["You have a 38%"]),
        ("Your chances are only 38%.", ["Your chances are only 38%"]),
        ("You had 38% of the clock left.", []),  # no chance at all
    ],
)
def test_a_chance_is_told_as_the_side_whose_it_is(said, wrong):
    s = proof.Seen(side=chess.BLACK)
    s.add(FOR_BLACK)
    assert [w for w, _ in proof.wrong(said, s)] == wrong


def test_a_score_in_pawns_is_only_repeated():
    """The tools speak in percent. A player may have read +1.5 on another site, and asks what it means."""
    s = proof.Seen(side=chess.WHITE)
    s.add("what does +1.5 mean")
    assert proof.wrong("+1.5 means White is better by a pawn and a half.", s) == []
    assert [w for w, _ in proof.wrong("It is +1.3 now, and was \u22120.4.", s)] == ["+1.3", "\u22120.4"]


def test_a_piece_that_is_pointed_at_a_square_need_not_stand_there(seen):
    assert proof.wrong("Point your bishop at f7, which only the king guards.", seen) == []
    assert [w for w, _ in proof.wrong("Your bishop at f7 is safe.", seen)] == ["Your bishop at f7"]


def test_a_sentence_with_something_wrong_is_cut_and_the_rest_stays(seen):
    text = "Their knight takes your queen. Better was Nf3. Look at what guards a pawn before you take it."
    kept = proof.cut(text, proof.wrong(text, seen))
    assert kept == "Their knight takes your queen. Look at what guards a pawn before you take it."
    assert proof.cut("Better was Nf3.", [("Nf3", "")]) == ""


def test_move_numbers_do_not_end_a_sentence():
    text = "After 3.Qxe5+ comes 3...Nxe5. That is a queen for a pawn, about 8.5 points! Try again."
    assert [s.strip() for s in proof.sentences(text)] == [
        "After 3.Qxe5+ comes 3...Nxe5.", "That is a queen for a pawn, about 8.5 points!", "Try again."
    ]  # fmt: skip


@pytest.mark.parametrize(
    "text, parts",
    [("Play 3. Qxe5 now. Then stop.", 2), ("One idea.\n\nAnother one.", 2), ('He said "no." Then left.', 2),
     ("**Take it.** It is free.", 2), ("You won 3. Then you lost.", 2), ("No end", 1), ("", 0)],
)  # fmt: skip
def test_sentences_join_up_again(text, parts):
    assert len(proof.sentences(text)) == parts and "".join(proof.sentences(text)) == text


def test_an_offer_at_the_end_goes():
    assert proof.without_offer("Take the pawn. Want me to show you?") == "Take the pawn."
    assert proof.without_offer("Want me to show you?") == "Want me to show you?"


def test_when_nothing_of_the_answer_stands_the_tools_words_do():
    messages = [{"role": "tool", "content": TOLD}, {"role": "assistant", "content": "Better was Nf3."}]
    assert proof.plainly(messages) == "3.Qxe5+: Lets them win a queen for a pawn: the knight on c6 guarded e5."
    assert proof.plainly([{"role": "tool", "content": "not json"}]) == ""


def test_the_note_says_what_is_wrong_and_that_it_is_too_long():
    said = proof.note([("Nf3", "Nf3 is not in anything a tool returned, so do not name it.")], 90, 60)
    assert "Nf3 is not in anything" in said and "90 words long" in said and "30 words or fewer" in said


STANDS = "Before it, you were a little better; after it, they are clearly better, and you are 1 point behind."


@pytest.mark.parametrize(
    "said, wrong",
    [
        ("They're clearly better now, a point ahead.", []),
        ("You were slightly better before it.", []),
        ("You are clearly better.", ["You are clearly better"]),
        ("They are winning, two points ahead.", ["They are winning", "two points"]),
    ],
)
def test_who_is_better_and_by_how_much_has_to_be_what_a_tool_said(said, wrong):
    seen = proof.Seen()
    seen.add(STANDS)
    assert [words for words, _ in proof.wrong(said, seen)] == wrong


@pytest.mark.parametrize(
    "said, wrong",
    [
        ("You are winning.", []),
        ("They are winning.", ["They are winning"]),
        ("Black is winning.", ["Black is winning"]),
        ("You are clearly better.", ["You are clearly better"]),
    ],
)
def test_who_has_white_may_be_told_that_they_are_winning_when_a_tool_said_it_of_white(said, wrong):
    seen = proof.Seen(side=chess.WHITE)
    seen.add("88% for White: White is winning.")
    assert [words for words, _ in proof.wrong(said, seen)] == wrong


@pytest.mark.parametrize(
    "said", ["you are winning a pawn", "you're winning the knight", "you are winning back 3 pawns"]
)
def test_what_is_won_says_nothing_of_who_is_better(said):
    seen = proof.Seen(side=chess.WHITE)
    seen.add("You are a little better, and it wins 3 pawns.")
    assert proof.wrong(f"After that {said}.", seen) == []
    assert proof.wrong("After that you are winning the game.", seen) != []


def test_who_is_better_is_not_checked_when_no_tool_said_it():
    seen = proof.Seen()
    seen.add("Your next lesson is the Alien Gambit.")
    assert proof.wrong("You are winning, two points ahead.", seen) == []


# White is a knight and a pawn up here, 4 points.
UP_FOUR = "It is about 4k3/8/8/8/8/8/4PN2/4K3 w - - 0 1. You are 4 points ahead."


@pytest.mark.parametrize(
    "said, wrong",
    [
        ("You are a knight and a pawn up, 4 points ahead.", []),
        ("A bishop is worth 3 points, the same as a knight.", []),
        ("A rook is worth 3 points.", ["3 points"]),
        ("You gave up a rook for it.", []),
        ("You are a rook up.", ["a rook up"]),
        ("Bring a piece up before you attack.", []),
        ("They are down two pawns.", ["down two pawns"]),
        ("Neither side has more material.", ["Neither side has more"]),
        ("It slipped by about 3 points.", ["3 points"]),
    ],
)
def test_who_has_more_has_to_be_the_count_at_the_end_of_a_line(said, wrong):
    seen = proof.Seen(side=chess.WHITE)
    seen.add(UP_FOUR)
    assert [words for words, _ in proof.wrong(said, seen)] == wrong


@pytest.mark.parametrize(
    "said, shown",
    [
        ("They take your knight. The line is on the board now.", "They take your knight."),
        ("That line is now playing on the board.\n\nLook at their captures first.", "Look at their captures first."),
        ("The board shows how Rf3 went wrong. Try again.", "Try again."),
        ("Try move 39 again on the board.", "Try move 39 again on the board."),
        ("The line stops, with a rook on an open board.", "The line stops, with a rook on an open board."),
        ("The line is on the board.", "The line is on the board."),
    ],
)  # fmt: skip
def test_talk_about_the_board_they_are_looking_at_goes(said, shown):
    assert proof.without_offer(said) == shown


def test_a_line_on_the_board_may_be_told_like_any_other():
    """The model does not get the board, so it is known from what `show_line` was asked."""
    seen = proof.Seen(side=chess.WHITE)
    seen.add(json.dumps({"fen": HANGS, "line": ["Qxe5+", "Nxe5", "d4"]}))
    assert proof.wrong("Your queen on e5 goes to their knight on c6, and you are 8 points behind.", seen) == []
    assert proof.wrong("Then their knight on e5 looks at your pawn on d4.", seen) == []
    assert [words for words, _ in proof.wrong("Your bishop on g5 is attacked.", seen)] == ["Your bishop on g5"]
    assert [words for words, _ in proof.wrong("You are a rook down.", seen)] == ["a rook down"]


def test_the_end_of_a_line_of_stockfish_may_be_told():
    seen = proof.Seen(side=chess.WHITE)
    told = {
        "fen": chess.STARTING_FEN,
        "lines": [
            {"line": "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6", "eval": "54%"},
            {"line": "1. e4 d5 2. exd5", "eval": "54%"},
        ],
    }
    seen.add(json.dumps(told))
    assert proof.wrong("Then your bishop on b5 attacks their knight on c6.", seen) == []
    assert proof.wrong("After 2.exd5 you are a pawn up.", seen) == []
    assert [words for words, _ in proof.wrong("Your bishop on c4 looks at f7.", seen)] == ["Your bishop on c4"]
    assert [words for words, _ in proof.wrong("You are a rook up.", seen)] == ["a rook up"]


def test_a_misspelt_call_for_a_pgn_does_not_break_the_check():
    """What the model asks a tool for is read as well, and it can put a list of moves where text belongs."""
    seen = proof.Seen(side=chess.WHITE)
    lines = [{"line": ["e4", "e5"]}, {"line": None}, {"line": "1. e4 d5 2. exd5"}]
    seen.add(json.dumps({"fen": chess.STARTING_FEN, "lines": lines}))
    assert proof.wrong("After 2.exd5 you are a pawn up.", seen) == []
    assert [words for words, _ in proof.wrong("You are a rook up.", seen)] == ["a rook up"]


def test_a_piece_may_be_told_where_a_move_that_was_told_brings_it():
    seen = proof.Seen(side=chess.WHITE)
    seen.add(f"On screen: {HANGS}. The best move that goes there is 3.Qf3.")
    assert proof.wrong("Put your queen on f3, and it looks at f7.", seen) == []
    assert [words for words, _ in proof.wrong("Your queen on g4 looks at d7.", seen)] == ["Your queen on g4"]
    assert [words for words, _ in proof.wrong("Your knight on f3 looks at e5.", seen)] == ["Your knight on f3"]


def test_a_trade_has_to_be_the_one_a_tool_told_of():
    seen = proof.Seen()
    seen.add("Lets them win a rook for a bishop, starting with 19.Bxh8.")
    assert proof.wrong("They get a rook for just one bishop.", seen) == []
    assert [words for words, _ in proof.wrong("They get a rook and a pawn for a bishop.", seen)] == [
        "a rook and a pawn for a bishop"
    ]


def test_habits_of_writing_are_taken_out():
    assert proof.tidy("Keep the Najdorf\u2014it is sound.") == "Keep the Najdorf - it is sound."
    assert proof.tidy("Rephrase: a lower number is better.") == "a lower number is better."
    assert proof.tidy("Rephrase it to yourself: what do they want?") == "Rephrase it to yourself: what do they want?"


@pytest.mark.parametrize(
    "text, move, found",
    [
        ("Now 5.Nf3 is right.", "Nf3", "Nf3"),
        ("Bring the knight to f3.", "Nf3", "to f3"),
        ("Your knight on f3 stands well.", "Nf3", None),
        ("Push to e5 now.", "e5", "to e5"),
        ("Now e5 is right.", "e5", "e5"),
        ("Bxe5 wins a pawn.", "e5", None),
        ("Anything.", "", None),
    ],
)
def test_whether_an_answer_gives_a_move_away(text, move, found):
    assert proof.names(text, move) == found

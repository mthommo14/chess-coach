"""A position or a game pasted into a message: what the coach is told of it, and what is looked at first."""

import chess
import pytest

from chess_coach.coach import board, engine, first, typed

# White's queen can take a pawn that a knight guards.
HANGS = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
MOVES = "1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5 4. d4 Ng6 5. Nf3 Nf6 6. Bd3 d5 7. e5 Ne4 8. O-O Be7"
GAME = f"""[Event "Casual"]
[Date "2021-01-05"]
[White "example_friend"]
[Black "somebody_else"]
[Result "0-1"]

{MOVES} 0-1"""


@pytest.fixture(autouse=True)
def fresh_memory():
    board.forget_all()
    yield
    board.forget_all()


@pytest.fixture(scope="module", autouse=True)
def stop_engine():
    yield
    engine.close()


def test_a_position_comes_with_what_is_on_it_and_who_is_better(built):
    text = typed.describe(f"Analyse this position: {HANGS}", "s1", check=True)
    assert HANGS in text and "White to move" in text and "Stockfish: " in text
    assert board.is_known("s1", chess.Board(HANGS))


def test_a_game_comes_with_its_moves_and_what_cost_each_side_the_most(built):
    text = typed.describe(f"Where did this go wrong?\n\n{GAME}", "s1", check=True)
    assert "a game: example_friend against somebody_else, 0-1. They are all legal: 1.e4 e5 2.Qh5 Nc6 3.Qxe5+" in text
    assert "White's move that cost the most is 3.Qxe5+, blunder" in text and HANGS in text
    assert board.is_known("s1", chess.Board(HANGS))


def test_only_the_players_own_moves_are_looked_at_in_their_own_game(built):
    text = typed.describe(GAME.replace("example_friend", "Example_Player"), "s1", check=True)
    assert "The player had White." in text and "White's move that cost" in text and "Black's move that" not in text


def test_a_game_that_cannot_be_played_is_told_as_that(built):
    broken = MOVES.replace("4. d4", "4. Qd4")
    assert "cannot be played there" in typed.describe(broken, "s1", check=True)
    assert first.calls(broken, None) == []


def test_a_game_that_may_be_going_on_is_not_judged(built):
    text = typed.describe(f"{HANGS} it's a live game", "s1", check=False)
    assert "White to move" in text and "Stockfish" not in text
    assert "cost the most" not in typed.describe(GAME, "s1", check=False)


@pytest.mark.parametrize(
    "message",
    ["", "What is a fork?", "Two things: 1. explain the plan 2. give me a puzzle", "I lost 1-0 on 2021-01-05",
     "why is 14.Rhe1 bad?", "why was 1.Qh5 bad", "is 1.e4 e5 good for me?", "1.5 hours a week"],
)  # fmt: skip
def test_ordinary_words_are_no_game(message):
    assert typed.game(message) is None and typed.describe(message, "s1", check=True) == ""


def test_a_score_of_another_site_comes_with_the_chance_that_it_is():
    text = typed.describe("Another site says +0.6 here, and \u22121.3 after Rd1. Is +0.6 a lot?", "s1", check=True)
    assert text.endswith("as a chance to win: +0.6 is 56% for White, \u22121.3 is 38% for White.]")
    both = typed.describe(f"why is this -2.0? {HANGS}", "s1", check=False)
    assert "pasted a position" in both and "-2.0 is 32% for White" in both


def test_a_line_starts_where_the_moves_do():
    found = typed.game("What is the idea of 1.e4 c5 2.Nf3 d6 3.d4")
    assert found and found.asked == "What is the idea of" and len(found.board.move_stack) == 5
    assert found.title == "" and typed.costliest(found) == {}


@pytest.mark.parametrize(
    ("message", "moves", "asked"),
    [
        ("1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 what is the idea of a6?", 6, "what is the idea of a6?"),
        ("1.e4 e5 2.Nf3 Nc6 should I play d4 next?", 4, "should I play d4 next?"),
        ("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6\n\nIs b5 a threat now, or can I castle?", 6,
         "Is b5 a threat now, or can I castle?"),
        ("1.e4 e5 2.Nf3 Nc6, what should I play? Last time I lost 1-0 with d4", 4,
         ", what should I play? Last time I lost 1-0 with d4"),
        ("I played 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 {the Italian} 4.c3 $1 (4.d3 Nf6) 4...Nf6 1/2-1/2 was c3 right?", 8,
         "I played was c3 right?"),
        ('[White "Alex"]\n[Black "Sam"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 why a6 and not d6?', 6, "why a6 and not d6?"),
        ("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 = 6. Re1 b5 7. Bb3 d6 1/2-1/2", 14, ""),
        ("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 +- 7. Bb3 d6 -/+ who is better?", 14,
         "who is better?"),
        ("1. e4 e5 2. Nf3 Nc6 3. Bb5 ; the Ruy Lopez\n3... a6 4. Ba4 Nf6 5. O-O Be7 += what now?", 10, "what now?"),
        ("1. e4 e5 2. Nf3 Nc6 3. Bb5 ; the Ruy Lopez\n; as in 1561\n3... a6 what now?", 6, "what now?"),
        ("1.e4 e5 2.Nf3 Nc6 ; main\n(2...Nf6 3.Nxe5) 3.Bb5 a6 what now?", 6, "what now?"),
        ("1.e4 e5 2.Nf3 Nc6 ; main\n( {Petrov} 2...Nf6 3.Nxe5) 3.Bb5 a6", 6, ""),
        ("1.e4 e5 2.Nf3 Nc6 (2...Nf6 ; Petrov\n) 3.Bb5 a6", 6, ""),
        ("1.e4 e5 2.Nf3 Nc6 ; main\n{the Ruy Lopez} 3.Bb5 a6", 6, ""),
        ("1.e4 e5 2.Nf3 Nc6 ; main\n$1 3.Bb5 a6", 6, ""),
        ("1.e4 e5 2.Nf3 Nc6; why?\n(I was Black)", 4, "; why? (I was Black)"),
        ("1.e4 e5 2.Nf3 Nc6; why?\n$ signs mean what?", 4, "; why? $ signs mean what?"),
        ("1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.Ng5 d5 5.exd5 Nxd5 6.Nxf7; why is Nxf7 good here?", 11,
         "; why is Nxf7 good here?"),
        ("Here is my game: 1. e4 e5 2. Nf3 Nc6 3. Bb5 a6; I had White.\nWas 3.Bb5 right?", 6,
         "Here is my game: ; I had White. Was 3.Bb5 right?"),
    ],
)  # fmt: skip
def test_a_line_ends_where_the_moves_do(message, moves, asked):
    found = typed.game(message)
    assert found and len(found.board.move_stack) == moves and " ".join(found.asked.split()) == asked
    assert "cannot be read" not in typed.describe(message, "s1", check=False)


def test_the_move_they_ask_about_after_their_moves_is_not_played_for_them():
    said = "1.e4 e5 2.Nf3 Nc6 should I play d4 next?"
    after_nc6 = typed.game(said).board.fen()
    assert "They are all legal: 1.e4 e5 2.Nf3 Nc6. It ends in" in typed.describe(said, "s1", check=False)
    assert first.calls(said, None) == [first.First("explain_move", {"fen": after_nc6, "move": "d4"})]


def test_a_game_may_come_with_its_clocks_and_no_header():
    found = typed.game("1. e4 {[%clk 0:10:00]} 1... e5 {[%clk 0:09:58]} 2. Nf3 {[%clk 0:09:51]} *")
    assert found and [m.uci() for m in found.board.move_stack] == ["e2e4", "e7e5", "g1f3"]


def test_the_first_look_is_at_the_move_they_name_or_the_one_that_cost_the_most(built):
    worst = first.First("explain_move", {"fen": HANGS, "move": "Qxe5+"})
    assert first.calls(f"Analyse this game\n{GAME}", None) == [worst]
    assert first.calls(f"Why is Qxe5 bad?\n{GAME}", None) == [worst]
    [asked] = first.calls(f"{GAME}\nWhat about 3.Nf3?", None)
    assert asked.args == {"fen": HANGS, "move": "Nf3"}


def test_a_question_after_a_semicolon_is_no_comment_of_the_game():
    moves = "1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.Ng5 d5 5.exd5 Nxd5 6.Nxf7"
    [asked] = first.calls(f"{moves}; why is Nxf7 good here?", None)
    before = typed.game(moves).positions()[-2].fen()
    assert asked == first.First("explain_move", {"fen": before, "move": "Nxf7"})


@pytest.mark.parametrize(
    ("message", "words", "fen"),
    [
        (f"{HANGS} candidate moves with lines, no hand-holding", "candidate moves with lines, no hand-holding", HANGS),
        (f"Who is better? {HANGS}", "Who is better?", HANGS),
        (HANGS, "A position, White to move", HANGS),
        ("Is 4k3/8/8/8/8/8/4P3/4K3 b won?", "Is won?", "4k3/8/8/8/8/8/4P3/4K3 b - - 0 1"),
        ("4k3/8/8/8/8/8/4P3/4K3 b", "A position, Black to move", "4k3/8/8/8/8/8/4P3/4K3 b - - 0 1"),
        ("How do I win?", "How do I win?", None),
        ("1/2/3/4/5/6/7/8 is a date", "1/2/3/4/5/6/7/8 is a date", None),
    ],
)
def test_a_position_among_words_is_read_and_no_name_for_the_conversation(message, words, fen):
    """The list of conversations had one that was called "r1bq1rk1/1p1nbppp/p3pn2/2p5/P1pP4/2N2..."."""
    assert typed.in_words(message) == words
    assert [b.fen() for b in typed.positions(message)] == ([fen] if fen else [])

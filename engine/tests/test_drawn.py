"""Arrows, squares and crosses the player draws, and the questions they ask with them."""

import re

import chess
import pytest

from chess_coach import level, state
from chess_coach.coach import board, chat, drawn, engine, explain, facts, first, marked, plan, planned, ready, walks
from chess_coach.coach.unsolved import TRY_IT
from tests import world
from tests.chat_fakes import FakeClient, parse_stream, result, text_block_events

# White's queen can take a pawn that a knight guards.
HANGS = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
PINNED = "4k3/8/8/8/4r3/8/4N3/4K3 w - - 0 1"
ITALIAN = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"
# Every reply is forced: two checks, a queen given up, and mate by the knight.
SMOTHERED = "r4rk1/5Npp/8/8/2Q5/8/5PPP/6K1 w - - 0 1"
BACK_RANK = "6k1/3r1ppp/8/8/8/8/5PPP/R5K1 w - - 0 1"
# No pawn of Black's can come to guard d5, and none of White's d4.
HOLES = "r1bq1rk1/pp3ppp/2np1n2/2p1p3/2P1P3/2NP1N2/PP3PPP/R1BQ1RK1 w - - 0 9"
ALONE = "r2q1rk1/pp2bppp/2n1bn2/3p4/3N4/2N1B3/PPP1BPPP/R2Q1RK1 w - - 0 11"


@pytest.fixture(autouse=True)
def fresh_memory():
    board.forget_all()
    yield
    board.forget_all()


@pytest.fixture(scope="module", autouse=True)
def stop_engine():
    yield
    engine.close()


def sent(*arrows: str, squares=(), crosses=(), fen: str = HANGS, **changes) -> dict:
    return {
        "mode": "free", "event_id": None, "puzzle": None, "lesson": None, "game": None, "orientation": "white",
        "start_fen": fen, "moves": [], "fen": fen, "answer": None,
        "drawn": {"arrows": [{"from": a[:2], "to": a[2:]} for a in arrows], "squares": list(squares),
                  "crosses": list(crosses)},
    } | changes  # fmt: skip


def told(*arrows: str, **rest) -> str:
    return board.describe(board.parse_state(sent(*arrows, **rest)), "s1")


SOLVING = {"set_id": "s", "puzzle_id": "p", "index": 0, "status": "solving", "wrong_moves": []}


def test_an_arrow_is_told_as_the_move_it_would_be_with_what_stockfish_says(built):
    text = told("h5e5")
    assert "from h5 to e5, which would be the legal move 3.Qxe5+" in text
    [checked] = [line for line in text.splitlines() if line.startswith("Stockfish on 3.Qxe5+: ")]
    assert "lets them win a queen for a pawn with 3...Nxe5" in checked


@pytest.mark.parametrize(
    "arrow, fen, said",
    [("e4e6", HANGS, "is not a legal move for your pawn on e4"),
     ("d5d6", HANGS, "is not a legal move, as d5 is empty"),
     ("g8f6", HANGS, "is not a legal move now, as it is White's turn; it would be Nf6 if Black were to move"),
     ("d1f3", world.START, "is not a legal move for your queen on d1"),
     ("d1d2", world.START, "is not a legal move: your queen on d1 guards your pawn on d2"),
     ("e2c3", PINNED, "is not a legal move for your knight on e2")],
)  # fmt: skip
def test_an_arrow_that_is_no_move_is_told_as_that(built, arrow, fen, said):
    text = told(arrow, fen=fen)
    assert said in text and "\nStockfish on 3." not in text


def test_a_move_of_the_other_side_is_told_as_what_it_threatens(built):
    text = told("c6e5", fen="r1bqkbnr/pppp1ppp/2n5/4N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 3")
    assert "If they could move now: Stockfish on 3...Nxe5: " in text and "It wins a knight" in text
    assert "If they could" not in told("e4e6")


def test_a_pawn_drawn_to_the_last_rank_becomes_a_queen():
    at = board.parse_state(sent("a7a8", fen="4k3/P7/8/8/8/8/8/4K3 w - - 0 1"))
    assert drawn.moves(at) == [chess.Move.from_uci("a7a8q")]


# ---------- several arrows: a plan ----------


def shown(*arrows: str, message: str = "What do you think of this?", **rest) -> list[first.First]:
    return first.calls(message, board.parse_state(sent(*arrows, **rest)))


def test_several_arrows_are_a_plan_in_the_order_they_were_drawn(built):
    text = told("f7h6", "c4g8", "h6f7", fen=SMOTHERED)
    assert ("They are one plan, in the order they were drawn: 1. from f7 to h6 (Nh6); 2. from c4 to g8; 3. from h6 to "
            "f7 (Nf7).") in text  # fmt: skip
    assert "with the best reply to every move: 1.Nh6+ Kh8 2.Qg8+ Rxg8 3.Nf7#." in text
    assert "The plan ends in checkmate. Your knight on f7 gives the check" in text and "goes wrong" not in text


def test_a_plan_is_played_out_on_the_board_with_its_arrows(built):
    [call] = shown("f7h6", "c4g8", "h6f7", fen=SMOTHERED)
    assert call.tool == "show_line" and call.args["line"] == ["Nh6+", "Kh8", "Qg8+", "Rxg8", "Nf7#"]
    assert call.args["notes"][3] == "Their rook takes your queen on g8."
    assert call.args["arrows"][1] == {"from": "c4", "to": "g8", "tone": "good"}
    board.seat(board.parse_state(sent(fen=SMOTHERED)), "s1")
    event = board.show_line(call.args, "s1")["board"]
    assert event["caption"] == "Your plan ends in checkmate." and event["orientation"] == "white"


def test_a_plan_has_the_same_labels_on_the_board_as_in_words(built):
    at = board.parse_state(sent("e1g1", "f1e1", fen=ITALIAN))
    steps = planned.read(at.screen, at.arrows).steps
    board.seat(at, "s1")
    [call] = first.calls("What do you think of this plan?", at)
    labels = [one["label"] for one in board.show_line(call.args, "s1")["moves"]]
    said = {i: step.label for i, step in enumerate(steps) if step.label}
    assert said and said == {i: labels[i] for i in said}


def test_a_plan_ends_where_it_goes_wrong(built):
    text = told("h5e5", "e5c7")
    assert ("The plan goes wrong with 3.Qxe5+, and that is what the answer is about. It lets them win a queen for a "
            "pawn with 3...Nxe5: their knight on c6 guarded e5.") in text  # fmt: skip
    assert "What was drawn after that was not looked at." in text
    [call] = shown("h5e5", "e5c7")
    assert call.args["line"][:2] == ["Qxe5+", "Nxe5"] and call.args["caption"] == "Your plan goes wrong with 3.Qxe5+."
    assert call.args["arrows"] == [{"from": "h5", "to": "e5", "tone": "bad"}]


def test_a_plan_ends_where_a_reply_makes_its_next_move_impossible(built):
    text = told("a1a8", "a8e8", "e8e1", fen=BACK_RANK)
    assert ("After 1...Rd8 the next move of the plan, Re8, cannot be played any more: their rook goes to d8. "
            "The best move is then 2.Rxd8#.") in text  # fmt: skip
    [call] = shown("a1a8", "a8e8", "e8e1", fen=BACK_RANK)
    assert call.args["line"] == ["Ra8+", "Rd8"] and call.args["caption"] == "After 1...Rd8 there is no Re8 any more."


def test_a_plan_drawn_while_they_are_to_move_starts_with_their_move(built):
    text = told("d1d8", fen="3r2k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1")
    assert "They move first here, and the best move is 1...Rxd1#." in text
    assert "1.Rxd8" not in text and "If you could move now" not in text


def test_only_so_many_moves_of_a_plan_are_played_out(built, monkeypatch):
    monkeypatch.setattr("chess_coach.coach.planned.MOST", 2)
    text = told("f7h6", "c4g8", "h6f7", fen=SMOTHERED)
    assert "1.Nh6+ Kh8 2.Qg8+." in text and "What was drawn after that was not looked at." in text


def test_two_arrows_from_one_piece_ask_which_move_is_better(built):
    text = told("h5e5", "h5f3")
    assert "All of them are moves of the same piece, so they ask which one is best." in text
    assert text.index("Stockfish on 3.Qf3: ") < text.index("Stockfish on 3.Qxe5+: ")
    calls = shown("h5e5", "h5f3", message="Which of these is better?")
    assert [c.args["move"] for c in calls] == ["Qxe5+", "Qf3"]
    board.seat(board.parse_state(sent("h5e5", "h5f3")), "s1")
    said = ready.answer("Which of these is better?", [explain.explain_move(c.args, "s1") for c in calls])
    assert said and said.startswith("3.Qf3 is better.")


def test_an_arrow_that_only_points_is_no_part_of_the_plan(built):
    """The bishop looks at the king, and the queen gives mate."""
    text = told("h5f7", "c4e8", fen=world.FEN)
    assert "from c4 to e8, which is not a legal move for your bishop on c4" in text
    assert "Stockfish on 4.Qxf7#: " in text and "one plan" not in text


# ---------- marks and crosses ----------


@pytest.mark.parametrize(
    "square, fen, said",
    [("e5", ITALIAN, "Your knight on f3 attacks their pawn on e5, and their knight on c6 guards it."),
     ("d5", HOLES, "Your pawns on c4 and e4 and knight on c3 look at d5, and so does their knight on f6. Your knight "
                   "on c3 can go to d5 now. No pawn of theirs can guard d5 any more, so none can chase a piece away "
                   "from there."),
     ("a8", "4k3/8/8/8/8/8/8/4K3 w - - 0 1", "Nothing looks at a8."),
     ("e4", chess.STARTING_FEN, "Nothing looks at e4. Your pawn on e2 can go to e4 now."),
     ("d5", ALONE, "No pawn of theirs is on the c or e file, so only pieces can guard d5."),
     ("d6", HOLES, "Their pawns on the files beside it have gone past d6, so only pieces can guard it."),
     ("e2", PINNED, "Their rook on e4 attacks your knight on e2, and your king on e1 guards it. Your knight on e2 is "
                    "pinned to your king."),
     ("e5", "4k3/8/8/4n3/8/8/4R3/4K3 w - - 0 1", "Your rook on e2 attacks their knight on e5, and nothing guards it. "
      "By the count of takers and guards you can win it. Their knight on e5 is pinned to their king."),
     ("a5", "4k3/8/8/P7/8/8/8/4K3 w - - 0 1", "Nothing of theirs attacks your pawn on a5, and nothing guards it. The "
                                              "pawn on a5 is a passed pawn."),
     ("g8", HOLES, "You look at no square beside their king on g8.")],
)  # fmt: skip
def test_a_marked_square_is_told_with_who_looks_at_it_and_what_is_weak(square, fen, said):
    assert said in marked.about(chess.Board(fen), chess.parse_square(square), facts.Voice(chess.WHITE))


@pytest.mark.parametrize(
    "squares, said",
    [(["f7", "g7", "h7"], "All of them are beside their king."),
     (["d4", "d6"], "Both are on the d file, which is closed: both sides have a pawn on it."),
     (["d5", "e4", "c4"], "All of them are light squares, and you have no bishop on that colour."),
     (["a1", "h7"], "")],
)  # fmt: skip
def test_several_marked_squares_are_told_with_what_they_have_in_common(squares, said):
    found = [chess.parse_square(s) for s in squares]
    assert marked.together(chess.Board(HOLES), found, facts.Voice(chess.WHITE)) == said


def test_marks_are_looked_at_for_the_coach(built):
    text = told(squares=["d5", "d6"], crosses=["f6"], fen=HOLES)
    assert "d5 (empty), d6 (their pawn)." in text and "look at d5" in text and "their pawn on d6, and" in text
    assert (
        "attacks their knight on f6" in text and "Both are on the d file" in text and "The best move that" not in text
    )  # for one square alone


def test_what_looks_at_a_marked_square_is_shown_on_the_board(built):
    [call] = shown(squares=["e5"], fen=ITALIAN, message="What about this square?")
    assert call == first.First("show_position", {
        "fen": ITALIAN, "caption": "What looks at e5: yours in green, theirs in red.", "highlights": ["e5"],
        "arrows": [{"from": "f3", "to": "e5", "tone": "good"}, {"from": "c6", "to": "e5", "tone": "bad"}],
        "orientation": "white",
    })  # fmt: skip
    board.seat(board.parse_state(sent(fen=ITALIAN)), "s1")
    assert board.show_position(call.args, "s1")["board"]["highlights"] == ["e5"]
    [many] = shown(squares=["d5", "d4", "e5"], fen=HOLES, message="And these squares?")
    assert len(many.args["arrows"]) == board.MAX_ARROWS and many.args["caption"].startswith("Some of what looks at ")
    [none] = shown(squares=["a8"], fen="4k3/8/8/8/8/8/8/4K3 w - - 0 1", message="And here?")
    assert none.args["caption"] == "Nothing looks at a8."


def test_a_red_cross_asks_what_happens_when_that_piece_goes(built):
    text = told(crosses=["c6"], fen=ITALIAN)
    assert "The player has crossed out in red c6 (their knight)." in text
    assert "A red cross asks: what about getting rid of this?" in text
    assert "Without it you could win their pawn on e5." in text
    assert "The best move that takes it or attacks it is 4." in text and "Stockfish on 4." in text
    [call] = shown(crosses=["c6"], fen=ITALIAN, message="What about getting rid of this knight?")
    assert call.tool == "explain_move" and call.args["fen"] == ITALIAN
    after = chess.Board(ITALIAN)
    move = after.push_san(call.args["move"])
    assert chess.C6 in after.attacks(move.to_square)


def test_a_cross_on_a_piece_of_their_own_asks_for_a_trade(built):
    offers = "4k3/1p6/8/p7/1b6/8/PP1B4/4K3 w - - 0 1"
    assert "The best move that trades it or offers a trade is 1.Bxb4." in told(crosses=["d2"], fen=offers)
    assert "No move trades it or offers a trade now." in told(crosses=["a2"], fen="4k3/8/8/8/8/8/P7/4K3 w - - 0 1")


# ---------- the answer in ready words ----------


def answered(*arrows: str, message: str = "What do you think of this?", **rest) -> str:
    at = board.parse_state(sent(*arrows, **rest))
    board.seat(at, "s1")
    return drawn.answer(message, at, "s1")


@pytest.mark.parametrize(
    "arrows, fen, said",
    [(("h5e5", "e5c7"), HANGS, "The plan goes wrong with 3.Qxe5+. It lets them win a queen for a pawn with 3...Nxe5"),
     (("f3g5", "g5f7"), ITALIAN, "The plan goes wrong with 5.Nxf7, after 4.Ng5 d5. It takes their pawn, but 5...Kxf7 "
                                 "takes your knight. "),
     (("a1a8", "a8e8"), BACK_RANK, "After 1...Rd8 the next move of the plan, Re8, cannot be played any more: their "
                                   "rook goes to d8. The best move is then 2.Rxd8#."),
     (("f7h6", "c4g8", "h6f7"), SMOTHERED, "That works: 1.Nh6+ Kh8 2.Qg8+ Rxg8 3.Nf7#. Your knight on f7 gives the "
                                           "check"),
     (("e1g1", "f1e1"), ITALIAN, "No move of that plan is a mistake. With the best replies it goes 4.O-O ")],
)  # fmt: skip
def test_a_plan_has_its_answer_in_ready_words(built, arrows, fen, said):
    assert answered(*arrows, fen=fen, message="What do you think of this plan?").startswith(said)


@pytest.mark.parametrize(
    "arrows, fen, said",
    [(("a1d1", "d1d8"), "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", "1.Rd1 wins, but 1.Ra8# is mate. "),
     (("e8e7", "a8a1"), "r2qk3/8/8/8/8/8/5PPP/6K1 b q - 0 1", "1...Ke7 wins, but 1...Ra1# is mate. "),
     (("g1f1", "b7b1"), "7k/1R6/8/8/8/8/R7/6K1 w - - 0 1", "1.Kf1 wins, but 1.Ra8# is mate. "),
     (("h2h3", "g1h2"), "6k1/3r1ppp/8/8/7Q/8/5PPP/R5K1 w - - 0 1", "1.h3 wins, but 1.Ra8+ is mate in 2. ")],
)  # fmt: skip
def test_a_mate_that_a_won_plan_passes_by_is_named(built, arrows, fen, said):
    """Hardly any chance is lost by it, so by its label "no move of that plan is a mistake"."""
    side = "white" if chess.Board(fen).turn else "black"
    answer = answered(*arrows, fen=fen, orientation=side, message="What do you think of this plan?")
    assert answer.startswith(said + "With the best replies the plan goes 1.")
    assert "No move of that plan is a mistake" not in answer
    assert said.strip() in told(*arrows, fen=fen, orientation=side)


def test_a_drawn_threat_has_its_answer_in_ready_words(built):
    said = answered(
        "c6e5", fen="r1bqkbnr/pppp1ppp/2n5/4N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 3", message="What about this?"
    )
    assert said.startswith("It is your move, and 3.Nxc6 is the best one. If they could move now: 3...Nxe5 ")


@pytest.mark.parametrize(
    "plays, stands",
    [("club", r" It wins a pawn\. Then you would have 4\d%, and they would be a little better, and at the end of the "
              r"line you would be 1 point behind\."),
     ("beginner", r" It wins a pawn\. Then they would be a little better, and at the end of the line you would be 1 "
                  r"point behind\.")],
)  # fmt: skip
def test_how_it_stands_after_a_threat_is_told_as_what_would_be(built, plays, stands):
    """The board says 52%, so "you still have 40%" read as a wrong number of it."""
    level.say(plays)
    said = answered("f6e4", fen=ITALIAN, message="What about this?")
    assert re.search(rf"If they could move now: 4\.\.\.Nxe4 is their best move\.{stands}$", said), said
    assert re.search(stands, told("f6e4", fen=ITALIAN))


@pytest.mark.parametrize(
    "answer, now, said",
    [("3...h6 is fine. It is still about level.", "It is about level.",
      "3...h6 is fine. Then it would be about level."),
     ("3...h6 loses. They had 60% and were a little better before it; now you have 62% and are a little better. 3...a6 "
      "was better: they stay a little better.", "You have 62% and are a little better.",
      "3...h6 loses. Then you would have 62% and would be a little better. 3...a6 is better: they stay a little "
      "better."),
     ("3...Qh4 is checkmate.", "They have mate, and they are winning.", "3...Qh4 is checkmate.")],
)  # fmt: skip
def test_a_supposed_move_is_told_as_what_would_be(answer, now, said):
    assert facts.supposed(answer, now) == said


@pytest.mark.parametrize(
    "marks, fen, said",
    [({"squares": ["d5"]}, HOLES, "so none can chase a piece away from there. The best move that goes there is 9.Nd5."),
     ({"squares": ["f7"]}, ITALIAN, "4...Kxf7: their king on e8 guarded f7. "),
     ({"squares": ["d5", "e5"]}, ITALIAN, "Your knight on f3 attacks their pawn on e5, and their knight on c6 guards "
                                          "it."),
     ({"squares": ["f7", "g7", "h7"]}, HOLES, "Of these squares, you look at none, and they look at all. All of them "
                                              "are beside their king."),
     ({"crosses": ["c6"]}, ITALIAN, "Without it you could win their pawn on e5. The best move that takes it or attacks "
                                    "it is 4."),
     ({"crosses": ["a2"]}, "4k3/8/8/8/8/8/P7/4K3 w - - 0 1", "No move trades it or offers a trade now.")],
)  # fmt: skip
def test_marks_and_a_cross_have_their_answer_in_ready_words(built, marks, fen, said):
    assert said in answered(**marks, fen=fen, message="What about this?")


@pytest.mark.parametrize(
    "played, answers, told, said",
    [("Nd5", ["Nxd5", "cxd5"], "", ["Their knight on f6 can take there with 9...Nxd5, and your pawn on c4 takes back "
                                    "with 10.cxd5."]),
     ("Nd5", ["Nxd5", "h3"], "", ["Their knight on f6 can take there with 9...Nxd5."]),
     ("Bg5", ["h6", "Be3"], "", ["The best answer to it is 9...h6: their pawn goes to h6 and attacks your bishop on "
                                 "g5."]),
     ("Bg5", ["h6", "Be3"], "9.Bg5 is met by 9...h6.", []),
     ("b3", ["Ne8", "h3"], "", [])],
)  # fmt: skip
def test_what_does_something_about_a_square_is_told_with_its_best_answer(monkeypatch, played, answers, told, said):
    screen = chess.Board(HOLES)
    b, line = screen.copy(), []
    move = b.push_san(played)
    for san in answers:
        line.append(b.push_san(san))
    monkeypatch.setattr(explain, "_search", lambda *_: {"pv": line})
    assert drawn._then(screen, move, told, facts.Voice(chess.WHITE)) == said


@pytest.mark.parametrize(
    "message",
    ["What do you think of this?", "What do you think of this plan?", "What about this?", "What about this square?",
     "What about these squares?", "What about getting rid of this knight?", "What about getting rid of these?",
     "Is this any good?", "does it work?", "ok, and this?", "Good plan?"],
)  # fmt: skip
def test_a_plain_question_about_a_drawing_is_answered_in_ready_words(message):
    """The first ones are what the app itself asks (`aboutDrawing.ts`)."""
    assert answered(squares=["f7", "g7", "h7"], fen=HOLES, message=message).startswith("Of these squares, ")


@pytest.mark.parametrize(
    "message",
    ["Why does this plan fail?", "How do I use this square?", "What about this square for my knight?", "Who are you?",
     "What should I play here?", "Is this better than castling?"],
)  # fmt: skip
def test_a_question_in_the_players_own_words_is_left_to_the_coach(message):
    assert answered(squares=["d5"], fen=HOLES, message=message) == ""


def test_a_single_move_and_an_empty_board_have_no_answer_of_their_own():
    """`ready.py` answers what is asked of one move, or of two of one piece."""
    assert answered() == answered("h5e5") == answered("h5e5", "h5f3") == ""


# ---------- a move to find ----------


def test_marked_squares_are_told_with_what_stands_on_them(built):
    assert "The player has marked e5 (their pawn), d5 (empty)." in told(squares=["e5", "d5"])
    assert "drawn" not in told() and "marked" not in told()


def test_nothing_is_checked_while_there_is_a_move_to_find(built):
    asked = board.set_find_move(
        {"puzzle_id": "mine:1:7:missed_chance", "prompt": "Finish it.", "caption": "Move 4."}, "s1"
    )["board"]
    for changes in ({"mode": "puzzle", "puzzle": SOLVING}, {"mode": "find_move", "event_id": asked["id"]}):
        changes |= {"fen": asked["fen"]}
        text = told("h5f7", **changes)
        assert "Ask the player to try it on the board" in text and "Stockfish on 4.Qxf7#" not in text
        assert first.calls("why not this?", board.parse_state(sent("h5f7", **changes))) == []
        assert "#" not in text.partition("The player has drawn")[2]  # that the move is mate says that it is right
        for drawing in ({"squares": ["f7"]}, {"crosses": ["f7"]}):
            text = told(**drawing, **changes)
            assert "f7 (their pawn)" in text and "Ask the player to try it on the board" in text
            assert "attacks it" not in text and "guards it" not in text and "Stockfish on 4." not in text
            assert shown(**drawing, **changes, message="What about this?") == []
            assert answered(**drawing, **changes) == drawn._TRY_MARKS
        assert answered("h5f7", **changes) == answered("h5e5", "e5c7", **changes) == TRY_IT
        assert answered("h5f7", **changes, message="Does this win something, or is there a better one?") == TRY_IT
        assert answered("h5f7", **changes, message="Give me a clue") == ""
        text = told("h5e5", "e5c7", **changes)
        assert "one plan" in text and "Stockfish has played" not in text
        assert shown("h5e5", "e5c7", **changes) == []
    # Once it is found the board has moved on, and an arrow is a question again.
    after = {"mode": "find_move", "event_id": asked["id"], "fen": world.AFTER_E4}
    assert "Stockfish on 1...c5: " in told("c7c5", **after)


def test_nobody_is_sent_to_play_where_the_puzzle_takes_no_move(built):
    """At a move before the question, and while the app asks how to go on after a good move."""
    good, lead = {"fen": world.FEN, "uci": "d2d3"}, {"uci": "g8f6", "by": "puzzle"}
    puzzle = SOLVING | {"puzzle_id": "mine:1:7:missed_chance"}
    asks = {"mode": "puzzle", "puzzle": puzzle, "start_fen": world.BEFORE, "moves": [lead], "fen": world.FEN}
    after = chess.Board(world.FEN)
    after.push_san("d3")
    chooses = {"puzzle": puzzle | {"good_move": good}, "moves": [lead, {"uci": "d2d3", "by": "me"}]}
    earlier = "This is an earlier move. Go back to the puzzle to play."
    choose = "Choose first how to go on."
    for changes, first_do in (
        (asks | {"fen": world.BEFORE}, earlier),
        (asks | chooses | {"fen": after.fen()}, choose),
        (asks | chooses, earlier),  # they have stepped back from the good move
    ):
        assert answered("f8c5", **changes) == f"{first_do} While you are solving I say of no move whether it is right."
        for drawing in ({"squares": ["f7"]}, {"crosses": ["f7"]}):
            assert answered(**drawing, **changes) == (
                f"{first_do} While you are solving I say nothing about what goes on there."
            )
        text = told("f8c5", **changes).partition("The player has drawn")[2]
        assert f'so say this: "{first_do}" Do not say whether it is right' in text
        assert "try it on the board" not in text and "Stockfish on " not in text
    # The board takes a move again at the question, and when they look for the better one.
    for changes in (asks, asks | {"puzzle": chooses["puzzle"]}):
        assert answered("h5f7", **changes) == TRY_IT and answered(squares=["f7"], **changes) == drawn._TRY_MARKS
        assert "Ask the player to try it on the board." in told("h5f7", **changes)


def test_a_drawing_on_the_coachs_line_over_an_unsolved_puzzle_is_not_checked(built):
    state.save_chat_session("s1", None)
    puzzle = sent(mode="puzzle", puzzle=SOLVING | {"puzzle_id": "mine:1:7:missed_chance"}, fen=world.FEN)
    state.end_chat_turn(state.add_chat_turn("s1", "Why is Qf3 wrong?", puzzle), "done", [])
    over = {"mode": "line", "event_id": "board_01", "fen": world.FEN}
    state.add_chat_turn("s1", "And this?", sent("h5f7", **over))
    for drawing in ({"squares": ["f7"]}, {"crosses": ["f7"]}):
        text = told(**drawing, **over)
        assert "Ask the player to try it on the board" in text and "Qxf7" not in text and "guards it" not in text
        assert "Qxf7" not in answered(**drawing, **over)
    assert "Stockfish on 4.Qxf7" not in told("h5f7", **over)


def test_nothing_is_checked_where_a_lesson_asks_for_a_move(stockfish):
    lesson = plan.of_opening(plan.find_opening("Caro-Kann Defense: Test Variation"), None)
    walk = walks.start(lesson, "you_play", "s1")
    while walk["board"]["kind"] != "find_move":
        walk = walks.go(walk["id"], "next")
    asked = walk["board"]
    answer = next(iter(chess.Board(asked["fen"]).legal_moves)).uci()[:4]
    text = told(answer, fen=asked["fen"], mode="find_move", event_id=asked["id"], walk={"id": walk["id"]})
    assert "Ask the player to try it on the board" in text and "Stockfish on 1" not in text


@pytest.mark.parametrize(
    "message",
    ["what about this?", "why not?", "why not this instead", "is it any good?", "and here?", "does it work?"],
)
def test_a_question_with_an_arrow_is_about_its_move(message):
    at = board.parse_state(sent("h5e5", "e4e6"))
    assert first.calls(message, at) == [first.First("explain_move", {"fen": HANGS, "move": "Qxe5+"})]


@pytest.mark.parametrize("message", ["Who invented chess?", "what is this opening called", "thanks"])
def test_an_arrow_left_on_the_board_does_not_answer_other_questions(message):
    assert all(call.tool != "explain_move" for call in first.calls(message, board.parse_state(sent("h5e5"))))


@pytest.mark.parametrize(
    "message",
    ["What about this square?", "What about these squares?", "What about getting rid of this knight?",
     "What about getting rid of these?", "What about this?", "What do you think of this?", "and here?", "Is this weak?",
     "How do I use this square?", "What have I marked?", "Why is this pawn weak?"],
)  # fmt: skip
def test_a_question_with_marks_is_about_them(message):
    """The first ones are what the app itself asks (`aboutDrawing.ts`)."""
    marks = board.parse_state(sent(squares=["d5", "e5"]))
    assert drawn.meant(message, marks) and drawn.meant(message, board.parse_state(sent(crosses=["c6"])))
    assert not drawn.meant(message, board.parse_state(sent()))


@pytest.mark.parametrize(
    "message",
    ["What should I play here?", "Who is better here?", "What about this opening?", "thanks for that", "Who are you?",
     "Is this position good for me?", "what is this opening called"],
)  # fmt: skip
def test_marks_left_on_the_board_do_not_answer_other_questions(message):
    assert not drawn.meant(message, board.parse_state(sent(squares=["d5"], crosses=["c6"])))


def test_a_move_in_the_message_comes_before_the_arrow():
    calls = first.calls("what about Nf3 here?", board.parse_state(sent("h5e5")))
    assert [c.args["move"] for c in calls] == ["Nf3"]


def test_the_drawing_goes_with_the_message_and_is_kept_with_it(chat_client):
    FakeClient.script = [*text_block_events("It loses your queen."), result()]
    body = {"session_id": None, "message": "what about this?", "board": sent("h5e5", squares=["e5"])}
    assert chat_client.post("/api/chat", json=body).status_code == 200
    asked = FakeClient.instances[0].prompt
    assert "from h5 to e5" in asked and asked.endswith(f"what about this?\n\n{chat.SHORT}")
    [session] = [c["session_id"] for c in chat_client.get("/api/chats").json()["chats"]]
    [turn] = chat_client.get(f"/api/chat/{session}").json()["turns"]
    assert turn["board"]["drawn"] == body["board"]["drawn"]


def test_nothing_is_checked_for_a_game_they_are_playing_somewhere_else(chat_client):
    FakeClient.script = [*text_block_events("Play your game first."), result()]
    session = None
    for message in ("I'm playing right now, what about this?", "And this?"):
        body = {"session_id": session, "message": message, "board": sent("h5e5", squares=["e5"])}
        session = parse_stream(chat_client.post("/api/chat", json=body).text)[0][1]["session_id"]
        asked = FakeClient.instances[-1].prompt
        assert "from h5 to e5" in asked and "Nxe5" not in asked and "guards it" not in asked


@pytest.mark.parametrize(
    "bad",
    [{"arrows": [{"from": "z9", "to": "e4"}]}, {"arrows": [{"from": "e4", "to": "e4"}]}, {"arrows": [{"from": "e4"}]},
     {"squares": ["e9"]}, {"squares": ["e4"] * 21}, {"arrows": [{"from": "e2", "to": "e4"}] * 21}],
)  # fmt: skip
def test_a_drawing_that_cannot_be_is_refused(chat_client, bad):
    answer = chat_client.post("/api/chat", json={"message": "this?", "board": sent() | {"drawn": bad}})
    assert answer.status_code == 400 and answer.json()["error"]["code"] == "bad_request"

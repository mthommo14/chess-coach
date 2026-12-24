"""Which tool runs before the coach speaks. A question no rule knows runs none, and the coach chooses."""

import chess
import pytest

from chess_coach.coach import board, first
from tests import world

HANGS = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"


def shown(**changes) -> board.BoardState:
    state = {
        "mode": "free", "event_id": None, "puzzle": None, "lesson": None, "game": None, "orientation": "white",
        "start_fen": HANGS, "moves": [], "fen": HANGS, "answer": None,
    }  # fmt: skip
    return board.parse_state(state | changes)


@pytest.fixture(autouse=True)
def fresh_memory():
    board.forget_all()
    yield
    board.forget_all()


@pytest.mark.parametrize(
    "message, move",
    [("why is Qxe5+ bad?", "Qxe5+"), ("what about 3.Nf3 here", "Nf3"), ("what if I play d4", "d4"),
     ("why not 3. Bc4", "Bc4")],
)  # fmt: skip
def test_a_named_move_is_explained_where_it_was_played(message, move):
    assert first.calls(message, shown()) == [first.First("explain_move", {"fen": HANGS, "move": move})]


@pytest.mark.parametrize(
    "message",
    ["what is my knight on e5 doing", "thanks!", "why is Ng5 bad?", "why is 3...Qxe5 bad?"],
)
def test_a_square_or_a_move_that_is_not_there_runs_nothing(message):
    assert first.calls(message, shown()) == []


def after(*moves: str, orientation: str = "white") -> board.BoardState:
    b, sent = chess.Board(), []
    for san in moves:
        move = b.parse_san(san)
        sent.append({"uci": move.uci(), "san": san, "by": "me"})
        b.push(move)
    return shown(start_fen=chess.STARTING_FEN, moves=sent, fen=b.fen(), orientation=orientation)


@pytest.mark.parametrize(
    "message, at, move",
    [("Why not take the pawn?", after("e4", "e5", "f4", orientation="black"), "exf4"),
     ("why can't I just take the pawn", after("e4", "d5"), "exd5"),
     ("what if he takes it?", after("e4", "d5", "Nc3"), "dxe4"),
     ("what if she takes the pawn?", after("e4", "d5"), None),  # it is White's move, and Black had nothing to take
     ("What about taking on e5 with the queen?", shown(), "Qxe5+"),
     ("could I take the pawn on f7", shown(), "Qxf7+"),
     ("why not take that pawn?", after("e4", "e5", "Nf3", "Nc6", "d4", "Nf6", "d5", orientation="white"), None),
     ("why not take the pawn?", shown(), None),  # there are three
     ("can you take a king?", after("e4", "d5"), None),
     ("why not take that idea further", after("e4", "d5"), None),
     ("why not take the queen?", after("e4", "d5"), None)],
)  # fmt: skip
def test_a_capture_in_words_is_the_move_it_means(message, at, move):
    found = first._taking(message, at)
    assert (found and found.args["move"]) == move
    if move:
        assert first.calls(message, at) == [found]


@pytest.mark.parametrize("dots", ["...", "\u2026", " \u2026 "])  # a phone turns three dots into one character
def test_a_move_of_black_is_blacks_however_its_dots_were_typed(dots):
    at = after("e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "d3", "Nf6", "O-O")
    castled = first.calls(f"was 5{dots}O-O ok", at)
    assert [(chess.Board(c.args["fen"]).turn, c.args["move"]) for c in castled] == [(chess.BLACK, "O-O")]
    developed = first.calls(f"why is 2{dots}Nc6 good", at)
    assert [(chess.Board(c.args["fen"]).fullmove_number, c.args["move"]) for c in developed] == [(2, "Nc6")]


def test_of_two_moves_the_board_ends_with_the_first_one_named():
    got = first.calls("why is Qxe5+ worse than Nf3?", shown())
    assert [c.args["move"] for c in got] == ["Nf3", "Qxe5+"]


def test_why_after_a_wrong_try_is_about_that_try():
    puzzle = {"set_id": "s", "puzzle_id": "p", "index": 0, "status": "solving",
              "wrong_moves": [{"fen": HANGS, "uci": "h5e5", "san": "Qxe5+"}]}  # fmt: skip
    at = shown(mode="puzzle", puzzle=puzzle)
    assert first.calls("why is that wrong?", at) == [first.First("explain_move", {"fen": HANGS, "move": "Qxe5+"})]
    assert first.calls("give me a hint", at) == []


def test_a_game_played_on_starts_from_its_costliest_move(monkeypatch):
    monkeypatch.setattr(board, "costliest_move", lambda parsed: {"fen": HANGS, "san": "Qxe5+"})
    b = chess.Board(HANGS)
    for uci in ("h5e5", "c6e5"):
        b.push_uci(uci)
    moves = [{"uci": "h5e5", "san": "Qxe5+", "by": "me"}, {"uci": "c6e5", "san": "Nxe5", "by": "engine"}]
    at = shown(moves=moves, fen=b.fen())
    assert first.calls("how did I do?", at) == [first.First("explain_move", {"fen": HANGS, "move": "Qxe5+"})]


@pytest.mark.parametrize(
    "message, tool",
    [("show me one where i was winning and threw it", "find_thrown_games"),
     ("which game did I throw away from a winning position", "find_thrown_games"),
     ("What should I work on this week?", "get_mistakes"), ("why do I keep losing", "get_mistakes"),
     ("whats my biggest weakness", "get_mistakes"), ("What am I doing wrong?", "get_mistakes")],
)  # fmt: skip
def test_questions_about_all_the_games_need_no_board(message, tool):
    assert [c.tool for c in first.calls(message, None)] == [tool]


@pytest.mark.parametrize(
    "message",
    ["I threw a winning game and I can't sleep", "my hands shake when im winning and then i throw it",
     "why do I keep losing, I'm devastated"],
)  # fmt: skip
def test_somebody_who_tells_how_they_feel_is_not_sent_the_numbers_of_a_game(message):
    assert [c.tool for c in first.calls(message, None)] == ["search_knowledge"]


def test_who_is_stuck_asks_about_all_the_games_even_after_a_puzzle():
    b = chess.Board(HANGS)
    b.push_uci("h5e5")
    at = shown(moves=[{"uci": "h5e5", "san": "Qxe5+", "by": "me"}], fen=b.fen())
    stuck = "stuck at 700 rapid for a year lol. what am i doing wrong"
    assert first.calls(stuck, at) == first.calls(stuck, None) == [first.First("get_mistakes", {})]
    assert first.calls("what am i doing wrong", at) != [first.First("get_mistakes", {})]  # that is about the board


def test_a_move_of_the_reviewed_game_is_named_by_the_game(built):
    # The board stands after the first move; the question names the move that was just played.
    at = shown(game={"game_id": "1", "ply": 1}, start_fen=world.AFTER_E4, fen=world.AFTER_E4)
    got = first.calls("why was 1.e4 bad", at)
    assert got == [first.First("explain_move", {"game_id": "1", "ply": 1, "move": "e4"})]


@pytest.mark.parametrize("message", [
    "whats a fianchetto", "who was the first world champion", "what does fork mean, keeps saying i missed a fork",
    "does threefold repetition have to be 3 times in a row?", "when should i trade queens?", "how do I castle",
])  # fmt: skip
def test_a_question_about_chess_in_general_starts_with_the_note_on_it(message):
    note = [first.First("search_knowledge", {"query": message, "limit": 3})]
    assert first.calls(message, None) == note
    assert first.calls(message, shown(moves=[], start_fen=HANGS, fen=HANGS)) == note


@pytest.mark.parametrize("message", [
    "how was my last game", "ok, carry on", "make me some puzzles on the fork", "who is better?",
    "tell me a chess joke", "what is the best move", "do you know the opposition", "thanks", "teach me the london",
])  # fmt: skip
def test_what_no_note_answers_is_left_to_the_model(message):
    assert first.calls(message, None) == []


def test_a_move_in_a_pasted_position_is_explained_there():
    asked = f"Quick one, is Qxe5 good for White here? {HANGS}"
    assert first.calls(asked, None) == [first.First("explain_move", {"fen": HANGS, "move": "Qxe5+"})]
    assert first.calls(f"what do you think of this? {HANGS}", None) == []
    for live in ("he's mid game online with 3 mins left, ", "I'm playing right now, ", "it's a live game, "):
        assert first.calls(live + asked, None) == []


def on_the_board(moves: str) -> board.BoardState:
    b = chess.Board()
    ucis = [b.push_san(san).uci() for san in moves.split()]
    return board.parse_state({
        "mode": "free", "event_id": None, "puzzle": None, "lesson": None, "game": None, "orientation": "white",
        "start_fen": chess.STARTING_FEN, "moves": [{"uci": u, "by": "me"} for u in ucis], "fen": b.fen(),
        "answer": None,
    })  # fmt: skip


def test_a_question_about_giving_something_up_is_about_what_it_gives_up():
    legal = on_the_board("e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6")
    asked = [f.tool for f in first.calls("why does Nxe5 work? he can just take my queen", legal)]
    assert asked == ["explain_brilliant_move", "explain_move"]
    assert [f.tool for f in first.calls("is h3 a brilliant move?", legal)] == ["explain_move"]  # it gives nothing up
    assert [f.tool for f in first.calls("why is Nxe5 good?", legal)] == ["explain_move"]


def test_how_many_games_it_takes_is_not_a_question_about_their_mistakes():
    asked = first.calls("how many games do u need before u can tell me my weaknesses", None)
    assert [f.tool for f in asked] != ["get_mistakes"]


def test_a_question_that_goes_on_from_the_last_answer_is_not_looked_up_by_itself():
    assert first.calls("what is the trick to win the lucena position", None)
    assert not first.calls("and what's the trick to win the lucena position?", None)


def test_a_lesson_is_answered_from_its_own_line():
    at = board.BoardState(
        mode="lesson", event_id=None, puzzle=None, orientation="white", start=chess.Board(), moves=[],
        screen=chess.Board(), wrong=[], lesson={"lesson_id": "x"}, game=None,
    )  # fmt: skip
    assert first.calls("why e4?", at) == []


def test_a_clue_goes_by_the_answer_of_the_puzzle(monkeypatch):
    puzzle = {"set_id": None, "puzzle_id": "lichess:x", "status": "solving"}
    stored = {"fen": HANGS, "solution": [{"uci": "h5f7"}, {"uci": "e8f7"}, {"uci": "g1f3"}], "acceptable": []}
    monkeypatch.setattr(board, "stored_puzzle", lambda p: stored)
    at = shown(mode="puzzle", puzzle=puzzle)
    said = first.opening("give me a clue then, not the answer", at)
    assert said == "Look at every check you have. One of them works."
    assert first.opening("another hint please", at) == "The piece to move is your queen."
    later = chess.Board(HANGS)
    for uci in ("h5f7", "e8f7"):
        later.push_uci(uci)
    then = shown(mode="puzzle", puzzle=puzzle, fen=later.fen())
    assert first.opening("a hint?", then).startswith("The move to find is not a check or a capture.")
    # Somewhere the answer never goes there is nothing to go by, and once it is solved there is no secret.
    away = shown(mode="puzzle", puzzle=puzzle, fen=chess.STARTING_FEN)
    assert first.opening("a hint?", away) == ""
    assert first.opening("a hint?", shown(mode="puzzle", puzzle=puzzle | {"status": "solved"})) == ""


@pytest.mark.parametrize("message", [
    "i dont want to be alive anymore", "I don\u2019t want to live", "why do i keep losing, i want to die",
    "i'm feeling suicidal", "I might hurt myself",
])  # fmt: skip
def test_a_player_in_trouble_is_not_asking_about_chess(message):
    assert first.in_trouble(message) and first.calls(message, None) == []


@pytest.mark.parametrize("message", [
    "is Nxf7 suicidal?", "why do my pieces die", "i don't want to be here in this endgame", "that was a suicide move",
    "how do i kill the king", "do i cut the king off",
])  # fmt: skip
def test_chess_words_are_not_trouble(message):
    assert not first.in_trouble(message)

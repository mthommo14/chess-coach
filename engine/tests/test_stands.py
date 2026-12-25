"""How the position on the board stands, for who asks that after another position was talked about, with the real
Stockfish and a stand-in for the model that must not be asked."""

import re

import chess
import pytest

from chess_coach import level
from chess_coach.coach import board, drawn, engine, first, ready, stands
from tests.test_board import board_json
from tests.test_openrouter import server, stream  # noqa: F401 - `server` is a fixture
from tests.test_ready import TAKEN, TOLD
from tests.test_shown import after, chat, on_show, solving, the

KNIGHTS = "e4 e5 Nf3 Nc6 Bc4 Nf6"  # 4.Nxe5 loses a knight
STALEMATE = "7k/5Q2/5K2/8/8/8/8/8 b - - 0 1"
MODEL = "(the model)"


@pytest.fixture(autouse=True)
def fresh_memory():
    board.forget_all()
    yield
    board.forget_all()


@pytest.fixture(scope="module", autouse=True)
def stop_engine():
    yield
    engine.close()


@pytest.fixture
def ask(server, built):  # noqa: F811
    """Ask with a board and get what was said, after "Why is Nxe5 bad?" in the same talk."""
    client, replies, _ = server
    level.say("club")
    talk = chat(client, "Why is Nxe5 bad?", after(KNIGHTS))

    def said(message: str, sent: dict) -> str:
        replies[:] = [stream({"content": MODEL})]
        events = chat(client, message, sent, talk[0][1]["session_id"])
        return "".join(data["text"] for name, data in events if name == "text_delta")

    said.line = the(talk, "board")
    return said


ELSEWHERE = {
    "the start of a game": (board_json, "You have about 50%, about level."),
    "mate": (lambda: after("f3 e5 g4 Qh4#"), "That is checkmate: they have won."),
    "mate by the player": (lambda: after("f3 e5 g4 Qh4#", "black"), "That is checkmate: you have won."),
    "stalemate": (lambda: board_json(start_fen=STALEMATE, fen=STALEMATE), "The game is over, and it is a draw."),
    "an unsolved puzzle": (lambda: solving("h5e5"), MODEL),
}


@pytest.mark.parametrize("message", ["What are my chances?", "Who is better?", "who\u2019s winning here"])
@pytest.mark.parametrize("where", ELSEWHERE)
def test_another_position_does_not_get_the_number_of_the_move_before(ask, where, message):
    shows, said = ELSEWHERE[where]
    assert ask(message, shows()) == said


def test_the_chances_where_a_bad_move_was_talked_about_are_those_of_the_board(ask):
    """The bar beside it says 51% there, and 18% was the number after the move."""
    assert re.fullmatch(r"You have about 5\d%, about level\.", ask("What are my chances?", after(KNIGHTS)))


def test_on_the_line_of_that_move_its_number_is_the_right_one(ask):
    said = r"After 4\.Nxe5, you have 1\d%, and they are clearly better: "
    assert re.match(said, ask("What are my chances?", on_show(ask.line)))
    assert re.match(said, ask("and what are my chances after that?", board_json()))


def test_an_arrow_does_not_make_here_the_position_after_it(ask):
    sent = after(KNIGHTS) | {"drawn": {"arrows": [{"from": "f3", "to": "e5"}], "squares": [], "crosses": []}}
    for message in ("What are my chances here?", "who is better here?"):
        assert re.match(r"You have (?:about )?5\d%, about level", ask(message, sent))
    assert re.match(r"After 4\.Nxe5, you have 1\d%", ask("What are my chances after this?", sent))


def test_an_arrow_in_an_unsolved_puzzle_leaves_the_chances_to_the_model(ask):
    sent = solving("h5e5") | {"drawn": {"arrows": [{"from": "h5", "to": "f7"}], "squares": [], "crosses": []}}
    assert ask("What are my chances here?", sent) == MODEL


@pytest.mark.parametrize("moves, tells", [("", False), ("Bg5", True), ("Bg5 f6 Bh4", True), ("c3", False)])
def test_a_move_tells_how_its_own_line_stands_and_no_other_position(moves, tells):
    screen = chess.Board(TOLD["position"])
    for san in moves.split():
        screen.push_san(san)
    here = stands.Here(screen, "You have about 50%, about level.")
    said = "After 9.Bg5, they are a little better, though the points are level." if tells else here.stands
    assert ready.answer("What are my chances?", [], [TOLD], here=here) == said
    assert ready.answer("What are my chances?", [], [TOLD], here=stands.Here(screen)) == (said if tells else None)
    # Where the move was played from they go on about it: "so who is better?"
    after_it = tells or not moves
    assert (ready.answer("so who is better?", [], [TOLD], here=here) != here.stands) == after_it
    assert ready.answer("why was that bad?", [], [TAKEN, TOLD], here=here) == ready.answer(
        "why was that bad?", [], [TAKEN, TOLD]
    )


@pytest.mark.parametrize(
    "message, alone",
    [("What are my chances?", True), ("am i winning here?", True), ("who is better, white or black", True),
     ("What are my chances after that?", False), ("who is better, Carlsen or Kasparov?", False),
     ("what are my chances of reaching 2000", False), ("is this good", False), ("what is a fork", False),
     ("its a rated game and my clock is running, who is better?", False)],
)  # fmt: skip
def test_no_note_is_asked_how_the_board_stands(built, message, alone):
    at = board.parse_state(board_json())
    found = first.ready_for(message, at)
    assert first.only_stands(message, at, found["first"]) == alone
    assert not (alone and (found["general"] or found["look_up"] or found["first"]))
    assert not first.only_stands(message, None, [])


def test_what_is_drawn_is_not_meant_by_a_question_about_the_position():
    sent = after(KNIGHTS) | {"drawn": {"arrows": [{"from": "f3", "to": "e5"}], "squares": [], "crosses": []}}
    at = board.parse_state(sent)
    assert not drawn.meant("What are my chances here?", at) and drawn.meant("What are my chances after this?", at)
    assert drawn.meant("is this winning?", at)

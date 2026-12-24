"""Arrows and squares the player draws, and the questions they ask with them."""

import chess
import pytest

from chess_coach.coach import board, chat, drawn, engine, first, plan, walks
from tests import world
from tests.chat_fakes import FakeClient, result, text_block_events

# White's queen can take a pawn that a knight guards.
HANGS = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
PINNED = "4k3/8/8/8/4r3/8/4N3/4K3 w - - 0 1"


@pytest.fixture(autouse=True)
def fresh_memory():
    board.forget_all()
    yield
    board.forget_all()


@pytest.fixture(scope="module", autouse=True)
def stop_engine():
    yield
    engine.close()


def sent(*arrows: str, squares=(), fen: str = HANGS, **changes) -> dict:
    return {
        "mode": "free", "event_id": None, "puzzle": None, "lesson": None, "game": None, "orientation": "white",
        "start_fen": fen, "moves": [], "fen": fen, "answer": None,
        "drawn": {"arrows": [{"from": a[:2], "to": a[2:]} for a in arrows], "squares": list(squares)},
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
    assert said in text and "Stockfish on 3." not in text


def test_the_newest_arrow_comes_first_and_only_two_are_checked(built, monkeypatch):
    monkeypatch.setattr(drawn, "_checked", lambda b, move, session_id: f"checked {move}")
    text = told("d2d4", "g1f3", "f1c4", "g1f3")
    assert text.index("3.Nf3") < text.index("3.Bc4") < text.index("3.d4")
    assert text.index("checked g1f3") < text.index("checked f1c4") and "checked d2d4" not in text


def test_a_pawn_drawn_to_the_last_rank_becomes_a_queen():
    at = board.parse_state(sent("a7a8", fen="4k3/P7/8/8/8/8/8/4K3 w - - 0 1"))
    assert drawn.moves(at) == [chess.Move.from_uci("a7a8q")]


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
    # Once it is found the board has moved on, and an arrow is a question again.
    after = {"mode": "find_move", "event_id": asked["id"], "fen": world.AFTER_E4}
    assert "Stockfish on 1...c5: " in told("c7c5", **after)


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
    at = board.parse_state(sent("g1f3", "h5e5", "e4e6"))
    assert first.calls(message, at) == [first.First("explain_move", {"fen": HANGS, "move": "Qxe5+"})]


@pytest.mark.parametrize("message", ["Who invented chess?", "what is this opening called", "thanks"])
def test_an_arrow_left_on_the_board_does_not_answer_other_questions(message):
    assert all(call.tool != "explain_move" for call in first.calls(message, board.parse_state(sent("h5e5"))))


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


@pytest.mark.parametrize(
    "bad",
    [{"arrows": [{"from": "z9", "to": "e4"}]}, {"arrows": [{"from": "e4", "to": "e4"}]}, {"arrows": [{"from": "e4"}]},
     {"squares": ["e9"]}, {"squares": ["e4"] * 21}, {"arrows": [{"from": "e2", "to": "e4"}] * 21}],
)  # fmt: skip
def test_a_drawing_that_cannot_be_is_refused(chat_client, bad):
    answer = chat_client.post("/api/chat", json={"message": "this?", "board": sent() | {"drawn": bad}})
    assert answer.status_code == 400 and answer.json()["error"]["code"] == "bad_request"

"""The buttons under an answer that came without any."""

import pytest

from chess_coach import state
from chess_coach.coach import board, offers
from tests.test_openrouter import ask, server, stream  # noqa: F401 - `server` is a fixture

FEN = "r1bqkbnr/pppppppp/2n5/8/3P4/5N2/PPP1PPPP/RNBQKB1R w KQkq - 0 9"
BAD = {"label": "Mistake", "by": "White, you", "position": FEN, "better": {"move": "9.c3"}}


def labels(found: dict | None) -> list[str]:
    return [o["label"] for o in found["options"]] if found else []


@pytest.mark.parametrize(
    "asked, label, note",
    [
        ("How does the pawn move?", "Teach me the pawn", "first-steps/1-pawn"),
        ("how do horses move", "Teach me the knight", "first-steps/5-knight"),
        ("can you tell me how the king moves. how does a king move", "Teach me the king", "first-steps/6-king"),
    ],
)
def test_how_a_piece_moves_offers_the_lesson_about_it(asked, label, note):
    (option,) = offers.after(asked, None, [])["options"]
    assert option == {
        "label": label, "message": f"{label}.", "do": {"tool": "teach", "args": {"note": note, "how": "together"}},
    }  # fmt: skip


def test_a_note_that_was_read_offers_its_lesson():
    found = offers.after("what is the lucena", None, [("read_knowledge", {"id": "endgames/lucena"})])
    assert labels(found) == ["Teach me the Lucena position"]
    assert offers.after("what is it", None, [("read_knowledge", {"id": "gone"})]) is None
    assert offers.after("hello", None, []) is None


def test_a_mistake_that_was_explained_offers_what_was_better_and_the_position_before_it():
    better, option = offers.after("why was that bad", None, [("explain_move", BAD)])["options"]
    assert better["do"] == {"tool": "show_better", "args": {"fen": FEN, "move": "c3"}}
    assert option["do"] == {"tool": "start_practice_game", "args": {"fen": FEN, "color": "white"}}
    turned = {"why_it_was_so_bad": BAD}
    assert labels(offers.after("why did i lose", None, [("review_game", turned)])) == [better["label"], option["label"]]
    missed = offers.after("why was that bad", None, [("explain_move", BAD | {"label": "Miss"})])
    assert missed["options"] == [better, option]
    for other in (
        {"label": "Best"},
        {"label": "Great"},
        {"by": "White, the opponent"},
        {"better": "Kept back."},
        {"position": None},
    ):
        assert offers.after("why was that bad", None, [("explain_move", BAD | other)]) is None


def test_what_is_on_the_board_already_is_not_offered():
    better = {"label": "Best", "position": FEN, "board": {"fen": FEN, "moves": [{"san": "c3"}]}}
    told = [("explain_move", BAD), ("explain_move", better)]
    assert labels(offers.after("what should i have played", None, told)) == ["Let me play it from there"]


def test_there_is_one_button_to_practise_and_none_beside_a_set():
    told = [("get_mistakes", {"work_on": "hung_material"}), ("get_mistakes", {"work_on": "missed_capture"})]
    (option,) = offers.after("what should i work on", None, told)["options"]
    assert option["label"] == "Practise this" and option["do"]["args"] == {"pattern": "missed_capture"}
    assert offers.after("make me five puzzles", None, [*told, ("build_training_set", {"set": {}})]) is None


def test_nothing_is_offered_where_something_goes_on():
    lesson = board.parse_state({"mode": "free", "start_fen": FEN, "fen": FEN, "walk": {"id": "walk_1"}})
    assert offers.after("How does the pawn move?", lesson, []) is None
    assert offers.after("i want to die. how does the pawn move", None, []) is None


def test_the_button_is_there_and_begins_the_lesson(server, stockfish):  # noqa: F811
    client, replies, _ = server
    replies.append(stream({"content": "Straight ahead."}))
    events = ask(client, "How does the pawn move?")
    assert [name for name, _ in events][-2:] == ["choices", "done"]
    session = events[0][1]["session_id"]
    pressed = ask(client, "Teach me the pawn.", session)
    assert dict(pressed)["board"]["walk"]["title"] == "The pawn"
    assert state.chat_turns(session)[0]["events"][-1]["event"] == "choices"

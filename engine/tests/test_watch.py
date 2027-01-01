"""What the coach says by itself while the player solves, and above all when it says nothing."""

import pytest

from chess_coach import state
from chess_coach.coach import board, tools, watch
from tests import world
from tests.test_board import state_puzzles
from tests.world import board_json

MISSED, OTHER, SAFE = "mine:1:7:missed_chance", "lichess:tst01", "lichess:tst02"
WRONG = {"fen": world.FEN, "uci": "h5f3", "san": "Qf3"}


@pytest.fixture
def solving(stockfish):
    """A set of three to solve: (the board while one of them is on show)."""
    made = state.create_set("Mates", "Because.", state_puzzles(MISSED, OTHER, SAFE), "s1")

    def at(puzzle_id: str | None = MISSED, status: str = "solving", wrong: int = 0, hints: int = 0) -> dict:
        index = [MISSED, OTHER, SAFE].index(puzzle_id) if puzzle_id else 2
        puzzle = {"set_id": made["id"], "puzzle_id": puzzle_id, "index": index, "status": status,
                  "wrong_moves": [WRONG] * wrong, "hints": hints}  # fmt: skip
        return board_json(mode="puzzle", puzzle=puzzle, start_fen=world.FEN, fen=world.FEN)

    at.set_id = made["id"]
    return at


def remark(sent: dict, seconds: float = 5, said: list[tuple] = ()) -> dict:
    return watch.remark(board.parse_state(sent), seconds, [{"puzzle_id": p, "reason": r} for p, r in said])


def labels(say: dict) -> list[str]:
    return [o["label"] for o in say["choices"]["options"]]


def test_a_first_wrong_try_passes_in_silence(solving):
    out = remark(solving(wrong=1))
    assert out["say"] is None and out["again_s"] == watch.PATIENCE["club"] - 5


def test_after_a_second_wrong_try_it_gives_a_clue_and_not_the_answer(solving):
    sent = solving(wrong=2)
    out = remark(sent)
    assert out["again_s"] is None and out["say"]["reason"] == "second_miss"
    assert out["say"]["text"] == board.clue(board.parse_state(sent)) and "Qxf7" not in out["say"]["text"]
    assert labels(out["say"]) == ["Give me another clue", "Show me the answer"]
    assert remark(solving(wrong=3), said=[(MISSED, "second_miss")]) == {"say": None, "again_s": None}


def test_without_a_clue_there_is_nothing_to_say(solving, monkeypatch):
    monkeypatch.setattr(board, "clue", lambda parsed: None)
    assert remark(solving(wrong=2)) == {"say": None, "again_s": None}


def test_somebody_who_is_stuck_is_asked_once(solving):
    assert remark(solving(), 60)["again_s"] == 20
    out = remark(solving(), 80)["say"]
    assert out["reason"] == "stuck"
    assert labels(out) == ["Give me a clue", "Show me the answer", "Let me keep looking"]
    assert out["choices"]["options"][0]["message"] == "Give me a clue."
    assert remark(solving(), 200, [(MISSED, "stuck")]) == {"say": None, "again_s": None}
    assert remark(solving(OTHER), 200, [(MISSED, "stuck")])["say"]  # another puzzle


def test_how_long_is_long_goes_by_what_the_player_takes(solving):
    for _ in range(watch.ENOUGH):
        state.record_attempt(OTHER, "solved", True, 0, 0, 45_000, None)
    assert watch.patience() == 90
    for _ in range(watch.NEWEST):
        state.record_attempt(OTHER, "solved", True, 0, 0, 4_000, None)
    assert watch.patience() == watch.LEAST


def test_a_puzzle_solved_at_once_needs_no_word(solving):
    assert remark(solving(status="solved"))["say"] is None
    assert remark(solving(status="skipped", wrong=3))["say"] is None


def test_a_hard_one_and_a_missed_one_get_the_idea(solving):
    hard = remark(solving(status="solved", wrong=2))["say"]
    assert hard["reason"] == "hard" and hard["text"] == "You found it in the end."
    missed = remark(solving(status="failed", wrong=1))["say"]
    assert missed["reason"] == "missed" and labels(missed) == ["Why does it work?", "Three more like it"]
    assert missed["choices"]["options"][0]["message"] == "Why does it work?"
    assert remark(solving(status="failed"), said=[(MISSED, "missed")])["say"] is None


def test_after_two_remarks_in_a_row_the_next_puzzle_passes_in_silence(solving):
    said = [(MISSED, "missed"), (OTHER, "hard")]
    assert remark(solving(SAFE, "failed"), said=said)["say"] is None
    assert remark(solving(SAFE, "failed"), said=said[1:])["say"]


@pytest.mark.parametrize(
    ("solved_one", "text"),
    [
        ("pin", "The ones that got away were mostly about a fork."),
        ("fork", "Shall we do a few more like the ones that got away?"),  # a set of forks: that it was forks is no news
    ],
)
def test_the_end_of_a_set_says_what_the_missed_ones_shared(solving, monkeypatch, solved_one, text):
    for puzzle_id, first in ((MISSED, False), (OTHER, False), (SAFE, True)):
        state.record_attempt(puzzle_id, "solved" if first else "failed", first, 0, 0, 9000, solving.set_id)
    items = [p | {"themes": [solved_one if p["id"] == SAFE else "fork"]} for p in state.get_set_items(solving.set_id)]
    monkeypatch.setattr(state, "get_set_items", lambda set_id: items)
    out = remark(solving(None, "summary"))["say"]
    assert out["reason"] == "set_done" and out["text"] == text
    assert labels(out) == ["More like the ones I missed"]
    assert remark(solving(None, "summary"), said=[(None, "set_done")])["say"] is None


def test_a_skipped_puzzle_did_not_get_away(solving):
    for puzzle_id in (MISSED, OTHER):
        state.record_attempt(puzzle_id, "skipped", False, 0, 0, 900, solving.set_id)
    assert remark(solving(None, "summary"))["say"] is None


def test_a_good_move_that_is_not_the_answer_passes_in_silence(solving):
    for puzzle_id in (MISSED, OTHER):
        state.record_attempt(puzzle_id, "good", False, 2, 0, 900, solving.set_id)
    assert remark(solving(status="good", wrong=2))["say"] is None
    assert remark(solving(None, "summary"))["say"] is None


def test_a_set_without_a_mistake_ends_in_silence(solving):
    for puzzle_id in (MISSED, OTHER, SAFE):
        state.record_attempt(puzzle_id, "solved", True, 0, 0, 9000, solving.set_id)
    assert remark(solving(None, "summary"))["say"] is None


def test_a_board_without_a_set_is_left_alone(solving):
    assert remark(board_json())["say"] is None
    assert (
        remark(board_json(mode="puzzle", puzzle={"set_id": None, "puzzle_id": OTHER, "status": "solving"}))["say"]
        is None
    )


# ---------- what the buttons do ----------


def test_the_answer_is_played_and_explained(solving):
    out = watch.answer(board.parse_state(solving()), "s1")
    assert out["board"]["kind"] == "line" and out["board"]["moves"][0]["san"] == "Qxf7#"
    assert out["says"] and state.get_board_event(out["board"]["id"])


def test_more_like_it_is_a_set_on_the_same_idea(solving):
    out = watch.more_like_it(board.parse_state(solving(status="failed")), "s1")
    assert 1 <= out["set"]["count"] <= watch.MORE and out["says"].endswith("more like it: mate in 1.")


def test_what_a_puzzle_is_about_is_not_how_it_was_made():
    assert watch.ideas_of({"themes": ["short", "crushing", "sacrifice", "fork", "middlegame"]}) == ["fork", "sacrifice"]
    assert watch.ideas_of({"themes": ["endgame", "rookEndgame", "long"]}) == ["rookEndgame"]
    assert watch.ideas_of({"themes": ["short", "opening"]}) == []


def test_the_app_asks_over_the_api(solving, chat_client):
    body = {"board": solving(wrong=2), "seconds": 12, "said": []}
    out = chat_client.post("/api/watch", json=body)
    assert out.status_code == 200 and out.json()["say"]["reason"] == "second_miss"
    assert chat_client.post("/api/watch", json=body | {"seconds": -1}).status_code == 400
    broken = body | {"board": solving() | {"fen": "not a position"}}
    assert chat_client.post("/api/watch", json=broken).status_code == 400


def test_watching_starts_and_stops_when_asked():
    spec = next(s for s in tools.specs("app") if s.name == "watch_solving")
    on, _ = tools.call(spec, {"on": True}, None, board=True)
    off, _ = tools.call(spec, {"on": False}, None, board=True)
    assert on["watch"] == {"on": True} and off["watch"] == {"on": False}
    assert "watch_solving" not in {s.name for s in tools.specs("mcp")}

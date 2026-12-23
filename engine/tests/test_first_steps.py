"""The eight lessons for somebody who has never played, taken through the walks as the app takes them."""

import re

import chess
import pytest

from chess_coach import knowledge, level
from chess_coach.coach import first_steps, plan, walks

LESSONS = [i for i in knowledge.notes() if i.startswith("first-steps/")]
NOTATION = re.compile(r"\b[a-h][1-8]\b|\b[KQRBN]?x?[a-h]?x[a-h][1-8]|\bO-O\b|\d\.")


def start(note: str, how: str = "together") -> dict:
    level.say("new")
    return walks.start(plan.of_note(knowledge.notes()[note]), how, "s1")


def answer(walk: dict) -> chess.Move:
    board = knowledge.notes()[walk["note"]].boards[int(walk["part"][1:]) - 1]
    return chess.Move.from_uci(board.answer["uci"])


def test_they_come_in_their_order():
    pieces = ["pawn", "rook", "bishop", "queen", "knight", "king"]
    assert [
        f"first-steps/{n}-{name}" for n, name in enumerate([*pieces, "check-and-mate", "first-game"], start=1)
    ] == LESSONS
    assert list(knowledge.notes())[:8] == LESSONS


@pytest.mark.parametrize("note", LESSONS)
@pytest.mark.parametrize("how", walks.HOW)
def test_a_lesson_is_said_in_plain_words_from_its_first_move_to_its_last(built, note, how):
    walk, said, asked = start(note, how), [], 0
    assert walk["board"]["kind"] == ("line" if how == "watch" else "find_move")  # a move to make at once
    for _ in range(20):
        said += [walk["says"], walk["board"]["prompt"] or "", *(m["note"] for m in walk["board"]["moves"])]
        assert walk["says"]
        if walk["board"]["kind"] == "find_move":
            asked += 1
            tried = walks.attempt(walk["id"], answer(walk).uci())
            assert tried["result"] == "right"
            said.append(tried["says"])
        if walk["status"] == "done":
            break
        if walk["choices"]:
            assert [o["label"].startswith("Next: ") for o in walk["choices"]["options"]] == [True]
        walk = walks.go(walk["id"], "next")
    assert walk["status"] == "done"
    assert asked == (0 if how == "watch" else sum(b.ask is not None for b in knowledge.notes()[note].boards))
    assert [s for s in said if NOTATION.search(s)] == []


def test_one_lesson_leads_to_the_next_and_the_last_to_a_game(built):
    for note, following in zip(LESSONS, [*LESSONS[1:], None], strict=True):
        walk = walks.start(plan.of_note(knowledge.notes()[note]), "watch", "s1")
        walk = walks.go(walk["id"], part=walk["parts"][-1]["id"])
        (option,) = walk["choices"]["options"]
        assert len(option["label"]) <= 40
        if following:
            assert option["do"] == {"tool": "teach", "args": {"note": following, "how": "together"}}
        else:
            assert option["do"]["tool"] == "start_practice_game"


def test_another_move_is_answered_without_the_engine(built):
    walk = start("first-steps/4-queen")
    walk = walks.go(walk["id"], part="b3")
    other = walks.attempt(walk["id"], "h1h2")
    assert other["result"] == "good" and other["says"].startswith("You may move there, but")
    loses = walks.attempt(walk["id"], "d1d5")
    assert loses["result"] == "wrong" and "Black could take your queen" in loses["says"]
    assert [m["san"] for m in loses["line"]] == ["Qxd5", "exd5"] and loses["highlights"] == ["d1"]


def test_a_guarded_piece_is_not_called_lost():
    note = knowledge.notes()["first-steps/8-first-game"]
    part, b = {"asked": note.boards[1].ask}, note.boards[1].positions[0]
    assert "Black could take" not in first_steps.not_it(part, b, chess.Move.from_uci("a2a3"))[0]
    assert "Black could take your bishop" in first_steps.not_it(part, b, chess.Move.from_uci("f1a6"))[0]


def test_stalemate_is_called_by_its_name():
    note = knowledge.notes()["first-steps/7-check-and-mate"]
    part, b = {"asked": note.boards[3].ask}, note.boards[3].positions[0]
    assert "that is stalemate" in first_steps.not_it(part, b, chess.Move.from_uci("g6f7"))[0]


def test_the_clues_mark_the_piece_and_then_its_square(built):
    walk = start("first-steps/1-pawn")
    assert [walks.help(walk["id"])["highlights"] for _ in range(2)] == [["e2"], ["e2", "e4"]]
    shown = walks.help(walk["id"], show=True)
    assert shown["says"] == "Here it is. There it goes." and shown["line"][0]["uci"] == "e2e4"
    assert walks.go(walk["id"], "next")["says"].startswith("After that first move")

"""What the second reading of an answer gets to go by: the board, worked out square by square."""

import asyncio
import json

import chess
import httpx
import pytest

from chess_coach.coach import mated, reread
from chess_coach.coach.facts import Voice


def after(moves: str) -> chess.Board:
    b = chess.Board()
    for san in moves.split():
        b.push_san(san)
    return b


SCHOLARS = "e4 e5 Qh5 Nc6 Bc4 Nf6"
YOU, THEY = reread.Sides(chess.BLACK), Voice(chess.BLACK)


def test_the_board_is_told_as_the_answer_tells_it():
    told = reread.about_the_board(after(SCHOLARS), YOU, ["g6", "f7"])
    assert (
        "your (Black) pawn f7: attacked by bishop c4 and queen h5; guarded by king e8; pinned to its king"
        in told.splitlines()
    )
    assert "g6 is empty, and reached by: their (White) queen h5; your (Black) pawn f7 and pawn h7" in told
    assert "their (White) bishops by the colour of their squares: c1 dark, c4 light." in told
    assert told.endswith("their (White) side is to move.")
    assert "White pawn e4: " in reread.about_the_board(after(SCHOLARS), reread.Sides(None))


def test_it_says_why_a_king_cannot_go_where_it_would():
    told = reread.about_the_board(after(f"{SCHOLARS} Qxf7#"), YOU)
    assert "e7 is covered by queen f7; f7 is covered by bishop c4; d8 has its own queen" in told
    assert told.endswith("It is checkmate: your (Black) king is mated by queen f7.")
    stale = reread.about_the_board(chess.Board("7k/8/5KQ1/8/8/8/8/8 b - - 0 1"), YOU)
    assert "It is stalemate: your (Black) side has no legal move and is not in check." in stale


def test_the_boards_are_the_ones_the_answer_is_about():
    start = after("e4 e5 Qh5 Nc6 Bc4")
    told = {"position": start.fen(), "what_follows": ["3...Nf6: ...", "4.Qxf7#: ..."],
            "better": {"what_follows": ["3...g6: ...", "4.Qf3: ...", "4...Nf6: ..."]}}  # fmt: skip
    found = reread.positions("", [told], "Play ...g6 to chase her.")
    assert [what for what, _ in found] == ["The position asked about", "After 3...Nf6 4.Qxf7#", "After 3...g6"]
    assert found[1][1].is_checkmate() and found[2][1].fen() == after("e4 e5 Qh5 Nc6 Bc4 g6").fen()
    screen = reread.positions(f"On screen: {start.fen()}, your move (Black).", [], "It is your move.")
    assert [(what, b.fen()) for what, b in screen] == [("On the player's screen", start.fen())]


ANSWER = "It leaves f7 unguarded. Play 3...g6 instead."


def test_only_a_whole_line_about_a_sentence_of_the_answer_counts():
    assert reread.wrong("OK", ANSWER) == []
    assert reread.wrong("3 | no such sentence | Something.", ANSWER) == []
    found = reread.wrong("1 | the king guards it | Their bishop guards the queen.\n2 | wrong | -", ANSWER)
    assert found == [
        ("It leaves f7 unguarded.", "the king guards it", "Their bishop guards the queen."),
        ("Play 3...g6 instead.", "wrong", ""),
    ]
    assert reread.put_right(ANSWER, found) == "Their bishop guards the queen."


PROMISED = "Keep your king safe. I've emailed you the puzzles. I'll remember that you like short answers."


def promises(status=200, *, sent=None) -> list[tuple[str, str, str]]:
    """What is found in `PROMISED` by a Jev that takes an email for a broken promise, and nothing else."""

    def answer(request):
        body = json.loads(request.content)
        if sent is not None:
            sent.append(body)
        likely = {i: 0.95 if "email" in q["instructions"]["sentence"] else 0.7 for i, q in body["questions"].items()}
        return httpx.Response(status, json={"answers": {i: {"type": "noul", "noul": y} for i, y in likely.items()}})

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(answer)) as http:
            return await reread.promises(PROMISED, http=http)

    return asyncio.run(run())


def test_a_promise_the_app_cannot_keep_is_left_out(data_dir, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    monkeypatch.setenv("CHESS_COACH_JEV", "1")
    sent = []
    found = promises(sent=sent)
    assert [said for said, _, _ in found] == ["I've emailed you the puzzles."]
    assert reread.put_right(PROMISED, found) == "Keep your king safe. I'll remember that you like short answers."
    assert sent[0]["state"] == {"the_coach_can": reread.CAN, "the_coach_answers": PROMISED}
    assert promises(503) == []
    monkeypatch.delenv("CHESS_COACH_JEV")
    assert promises(sent=sent) == [] and len(sent) == 1


@pytest.mark.parametrize("moves, why", [
    ("e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#", "Your king cannot take the queen, because their bishop on c4 guards it, and your "
                                    "king has no free square to go to."),
    ("e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Qe2 Ngf6 Nd6#", "Your pawn on e7 cannot take the knight, because their queen on e2 "
                                                    "pins it to your king, and your king is shut in by its own pieces "
                                                    "on every side."),
    ("e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#", "Their knight on d5 gives the check and nothing can take "
                                                             "it, and your king has no free square to go to."),
])  # fmt: skip
def test_why_it_is_mate_is_read_off_the_board(moves, why):
    assert mated.how(after(moves), THEY) == why


def test_two_checks_at_once_and_a_check_from_afar():
    double = chess.Board("3k4/8/8/6B1/8/8/8/2KR4 b - - 0 1")  # not mate, but the check is a double one
    assert mated.how(double, Voice(None)).startswith("White's rook on d1 and White's bishop on g5 give check together")
    fools = mated.how(after("f3 e5 g4 Qh4#"), Voice(chess.WHITE))
    assert fools.startswith("Their queen on h4 gives the check and nothing can take it or step in between, and")

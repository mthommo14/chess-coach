"""The parts of the measure `learn` that decide something: without a browser, without a model, and without Stockfish."""

import random

import chess
import chess.engine
import pytest
from chess_coach import steps

from loops import book, verdict
from loops.learning import count, ways
from loops.learning.cast import CAST, Who
from loops.learning.claims import Checked, Claims, turn_is_right
from loops.learning.head import FIRST_HALF, SIGHT, Learner, Trace, is_right
from loops.measures import learn

START = chess.STARTING_FEN
FORK = {  # White mates on f7, or takes there
    "id": "one", "source": "mine", "kind": "tactic", "phase": "opening", "themes": ["fork", "short"], "rating": 1200,
    "fen": "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 4", "fen_before_lead_in": None,
    "solution": [{"uci": "h5f7", "san": "Qxf7#"}], "acceptable": [],
}  # fmt: skip


# ---------- the learner ----------


def test_half_of_it_is_gone_after_half_the_days():
    assert Trace(on=1, half=2).left(3) == pytest.approx(0.5)


def test_a_meeting_lasts_longer_when_some_of_it_was_forgotten():
    soon, late, failed = Trace(0, FIRST_HALF), Trace(0, FIRST_HALF), Trace(0, FIRST_HALF)
    soon.met(0.01, knew=True)
    late.met(2, knew=True)
    failed.met(2, knew=False)
    assert soon.half == pytest.approx(FIRST_HALF, rel=0.02)
    assert late.half > 2 * FIRST_HALF
    assert (failed.on, failed.half) == (2, FIRST_HALF)


def test_nobody_knows_a_puzzle_before_they_have_met_it():
    learner = Learner(SIGHT["club"], frozenset(), 1)
    assert not learner.begins("one", 0)
    learner.ends("one", 0, knew=False)
    assert learner.begins("one", 0)


def _seeing(looks: list[steps.Look], blind: frozenset = frozenset(), seed: int = 1) -> Learner:
    learner = Learner(SIGHT["weak"], blind, seed)
    learner._seen = lambda board: looks
    return learner


def test_the_same_player_plays_the_same_move_in_the_same_place():
    board = chess.Board()
    looks = [steps.Look(m, 30 - 10 * i, None) for i, m in enumerate(board.legal_moves)]
    played = [_seeing(looks).move(board, 1) for _ in range(5)]
    assert len(set(played)) == 1
    assert len({_seeing(looks, seed=seed).move(board, 1) for seed in range(40)}) > 1


def test_a_blind_spot_makes_a_puzzle_harder():
    board = chess.Board(FORK["fen"])
    looks = [steps.Look(m, 9000 if m.uci() == "h5f7" else -200, None) for m in board.legal_moves]
    sees = _seeing(looks).chance(FORK)
    blind = _seeing(looks, blind=frozenset({"fork"})).chance(FORK)
    assert blind < sees


def test_another_mate_is_as_right_as_the_one_in_the_puzzle():
    board = chess.Board(FORK["fen"])
    other = FORK | {"solution": [{"uci": "c4f7", "san": "Bxf7+"}]}
    assert is_right(other, 0, board, "h5f7")
    assert not is_right(FORK, 0, board, "c4f7")


# ---------- what they press ----------


def _screen(told: str = "", main: str | None = None, *buttons: str, fen: str | None = START) -> dict:
    return {
        "told": told,
        "fen": fen,
        "main": {"label": main} if main else None,
        "buttons": [{"label": b} for b in buttons],
    }


@pytest.mark.parametrize("told", ["Black to play and win", "Your move", "White has 3 right moves"])
def test_the_board_waits_for_them_when_it_says_so(told):
    assert ways.asks(_screen(told), lambda: False)


@pytest.mark.parametrize("told", ["Solved", "The answer", "8 of 8 done", "You won"])
def test_what_is_over_asks_for_nothing(told):
    assert not ways.asks(_screen(told), lambda: True)


def test_a_move_is_on_its_way_while_it_is_the_other_sides_turn():
    black = START.replace(" w ", " b ")
    assert ways.comes(_screen("White to play and win", fen=black))
    assert not ways.comes(_screen("White to play and win"))
    assert ways.comes(_screen("Right. Your move", fen=black) | {"below": "w"})
    assert not ways.comes(_screen("Right. Your move", fen=black) | {"below": "b"})
    assert not ways.comes(_screen("Solved", fen=black) | {"below": "w"})


@pytest.mark.parametrize(
    "told", ["Getting your puzzles", "Stockfish is thinking", "You left your game.", "Left your game 3 of 3 done"]
)
def test_what_goes_away_by_itself_is_waited_for(told):
    assert ways.passes(_screen(told, "Next puzzle"))
    assert not ways.passes(_screen("Your move"))


def test_who_reads_takes_the_next_step_and_who_does_not_takes_the_light_button():
    screen = _screen("", "Once more", "Next step: Pins", "Why was that good?", "Nf6")
    assert ways.on(screen, reads=True)["label"] == "Next step: Pins"
    assert ways.on(screen, reads=False)["label"] == "Once more"


def test_who_goes_round_in_circles_looks_for_something_else():
    screen = _screen("", "Go on", "Let me play")
    assert ways.on(screen, reads=True, enough=lambda b: b["label"] == "Go on")["label"] == "Let me play"
    assert ways.on(screen, reads=True, enough=lambda b: True) is None


def test_nothing_that_the_model_answers_is_pressed():
    assert ways.on(_screen("", None, "What was better?", "Three more like this", "Menu"), reads=True) is None


@pytest.mark.parametrize(("told", "fen", "moves"), [
    ("Your move. Move your pawn two squares ahead.", "k7/8/8/8/8/8/4P3/7K w - - 0 1", {"e2e4"}),
    ("Take the black pawn with yours.", "k7/8/8/3p4/4P3/8/8/7K w - - 0 1", {"e4d5"}),
    ("Move your king two squares towards the rook.", "4k3/8/8/8/8/8/5PPP/4K2R w K - 0 1", {"e1g1"}),
    ("Your move", START, set()),
])  # fmt: skip
def test_who_reads_does_what_a_lesson_tells_them(told, fen, moves):
    assert ways.told_to(told, chess.Board(fen)) == moves
    assert ways.is_free(told) == (not moves)


# ---------- what is counted ----------


def _event(does: str, day: int = 0, at: float = 10, **more) -> dict:
    return {
        "day": day,
        "at": at,
        "does": does,
        "fen": START,
        "told": "",
        "lines": [],
        "main": None,
        "offers": [],
    } | more


def _met(puzzle: str, day: int, first: bool) -> dict:
    return _event("solved" if first else "met", day, puzzle=puzzle, first=first)


def _log(*events: dict, **more) -> dict:
    names = {e["puzzle"] for e in events if "puzzle" in e}
    return {"who": "club", "log": list(events), "trouble": [], "puzzles": {n: FORK | {"id": n} for n in names},
            "chances": dict.fromkeys(names, 0.5), "traces": {n: [0, 2.0] for n in names}} | more  # fmt: skip


def test_presses_until_a_piece_moves_and_a_visit_without_a_move():
    log = _log(
        _event("open"), _event("press"), _event("press"), _event("move", at=33), _event("open", 1), _event("leave", 1)
    )
    got = count.numbers(log)
    assert got["presses until a piece moves"] == (2 + count.NEVER) / 2
    assert got["seconds until a piece moves"] == (33 + count.LONG) / 2


def test_a_slip_has_to_come_back_on_another_day_and_be_solved():
    assert count.put_right([_met("a", 0, False), _met("a", 0, True)], last=7) == 0
    assert count.put_right([_met("a", 0, False), _met("a", 1, True)], last=7) == 1
    assert count.put_right([_met("a", 0, False), _met("a", 2, True)], last=7) == pytest.approx(2 / 3)
    assert count.put_right([_met("a", 0, False), _met("a", 1, False), _met("a", 5, True)], last=7) == pytest.approx(
        1 / 3
    )


def test_a_set_done_over_and_over_is_no_slip_that_came_back():
    whole = [_met("a", 0, False), _met("b", 0, True)]
    over = [_met("a", 1, True), _met("b", 1, True), _met("a", 1, True), _met("b", 1, True)]
    assert count.put_right([*whole, *over], last=1) == 0
    assert count.put_right([*whole, _met("a", 1, True)], last=1) == 1


def test_a_slip_counts_only_for_as_long_as_somebody_looked():
    assert count.put_right([_met("a", 7, False)], last=7) is None
    assert count.put_right([_met("a", 6, False), _met("a", 7, True)], last=7) == 1
    assert count.put_right([_met("a", 0, True)], last=7) is None


def test_what_is_learned_is_what_they_could_not_do_and_still_know():
    hard = _log(_met("a", 0, False), chances={"a": 0.0}, traces={"a": [0, 14.0]})
    known = _log(_met("a", 0, True), chances={"a": 1.0}, traces={"a": [0, 14.0]})
    assert count.numbers(hard)["learned and kept"] == pytest.approx(0.5)
    assert count.numbers(known)["learned and kept"] == 0


def test_the_same_set_once_more_is_a_repeat_and_brings_no_new_idea():
    got = count.numbers(_log(_met("a", 0, True), _met("b", 0, True), _met("a", 0, True), _met("b", 0, True)))
    assert got["same puzzle again that day"] == 0.5
    assert got["neighbours with another idea"] == 0
    assert got["puzzles that fit"] == 1


@pytest.mark.parametrize(
    "said",
    ["The one that got away comes back on Monday.", "Next step: Pins", "3 of your mistakes wait", "Tomorrow: a mate"],
)
def test_a_next_step_has_a_name_or_a_day(said):
    assert count.numbers(_log(_event("leave", lines=[said])))["visits with a next step"] == 1


@pytest.mark.parametrize("said", ["Well done!", "Once more", "You have 120 points", "7 of 8 the first time."])
def test_praise_and_points_are_no_next_step(said):
    assert count.numbers(_log(_event("leave", lines=[said])))["visits with a next step"] == 0


# ---------- what is said about positions ----------


class Knows(Claims):
    """Stands in for Stockfish: the score for the side to move, and the line, are told beforehand."""

    def __init__(self, score: chess.engine.Score, *line: str):
        super().__init__()
        self.score, self.line = score, [chess.Move.from_uci(u) for u in line]

    def _search(self, board, move):
        return {"score": chess.engine.PovScore(self.score, board.turn), "pv": self.line}


def _says(text: str, fen: str = START, knows: Claims | None = None, every: bool = True, fell=None) -> Checked:
    out = Checked()
    (knows or Knows(chess.engine.Cp(0))).check(text, [chess.Board(fen)], out, every, fell)
    return out


def test_a_line_that_can_be_played_is_right_and_one_that_cannot_is_wrong():
    assert _says("Better was 1.e4 e5 2.Nf3 here.").wrong == []
    assert len(_says("Better was 1.e4 e5 2.Nf4 here.").wrong) == 1


def test_a_move_behind_one_that_is_not_told_is_not_judged():
    boards = [chess.Board("7k/8/8/8/8/2p5/8/1R5K b - - 0 35"), chess.Board("7k/8/8/8/8/8/2p5/2R4K b - - 0 36")]
    for text, wrong in (("After 35...c2 it queens with 36...cxb1=Q+.", 0), ("It queens with 36...cxb1=Q+.", 1)):
        out = Checked()
        Knows(chess.engine.Cp(0)).check(text, boards, out)
        assert len(out.wrong) == wrong


def test_a_move_of_another_game_is_not_judged():
    assert _says("After 17.Qxe4 he resigned.").many == 0


def test_a_piece_has_to_stand_where_it_is_said_to():
    assert _says("The knight on g1 guards it.").wrong == []
    assert _says("After 1.Nf3 the knight on f3 guards it.").wrong == []
    assert len(_says("The bishop on g1 guards it.").wrong) == 1
    assert _says("The bishop on g1 guards it.", every=False).many == 0  # it may have stood there before


def test_a_mate_has_to_be_one():
    text, fen = "After 3...d6, 4.Qxf7# mates.", FORK["fen"]
    assert _says(text, fen, Knows(chess.engine.MateGiven, "h5f7")).wrong == []
    assert len(_says("4.Qxf7+ mates in 2.", fen, Knows(chess.engine.Cp(300), "h5f7")).wrong) == 1


def test_what_a_move_wins_has_to_come_off_the_board():
    fen = "4k3/8/8/3q4/4P3/8/8/4K3 w - - 0 1"
    knows = Knows(chess.engine.Cp(500), "e4d5", "e8d7")
    assert _says("1.exd5 wins a queen.", fen, knows).wrong == []
    assert len(_says("1.exd5 wins a queen and a rook.", fen, knows).wrong) == 1


def test_a_win_chance_has_to_be_near_what_stockfish_says():
    fell = (chess.Board(), "e2e4")
    assert _says("That takes you from 52% to 48%.", fell=fell).wrong == []
    assert len(_says("That takes you from 52% to 8%.", fell=fell).wrong) == 1


def test_the_words_about_a_puzzle_are_held_against_it_while_the_next_one_is_there():
    said, wrong = "After 4.Qxf7# the queen on f7 is safe.", "The rook on f7 is safe."
    log = _log(
        _event("solved", puzzle="one", fen=FORK["fen"]),
        _event("open", puzzle="two", lines=[said, wrong]),
        _event("press", puzzle="two", lines=[said, wrong]),
    )
    other = {"id": "two", "fen": "6k1/8/8/8/8/8/8/K6R w - - 0 1", "solution": [{"uci": "h1h7", "san": "Rh7"}]}
    log["puzzles"] = {"one": FORK, "two": FORK | other}
    checked = count.claims(log, {}, Knows(chess.engine.Cp(0)))
    assert checked.many == 3  # each sentence once: the move, and where the queen and the rook stand
    assert len(checked.wrong) == 1


def test_whose_move_it_is():
    assert turn_is_right("White to play and win", START)
    assert turn_is_right("Black to play and win", START) is False
    assert turn_is_right("Solved", START) is None


# ---------- the numbers side by side ----------


def _verdict(tmp_path, monkeypatch, better: bool | None) -> dict:
    """What `verdict` makes of eight learners whose slip comes back the next day in b, or in a, or on both sides."""
    monkeypatch.setattr(learn, "Claims", lambda: Knows(chess.engine.Cp(0)))
    late = [_log(_met("a", 0, False), _met("a", 6, True), _event("leave", 7)) for _ in CAST]
    soon = [_log(_met("a", 0, False), _met("a", 1, True), _event("leave", 7)) for _ in CAST]
    logs = {None: {"a": late, "b": late}, True: {"a": late, "b": soon}, False: {"a": soon, "b": late}}[better]
    raw = learn.numbers(logs, {}, tmp_path)
    return {name: verdict.compare(n, len(raw)) for name, n in raw.items()}


@pytest.mark.parametrize(("better", "said"), [(None, "same"), (True, "better"), (False, "worse")])
def test_eight_learners_are_enough_for_a_verdict(tmp_path, monkeypatch, better, said):
    got = _verdict(tmp_path, monkeypatch, better)
    assert got["own slips put right"]["said"] == said
    assert {n["said"] for name, n in got.items() if name != "own slips put right"} == {"same"}


def test_every_number_that_is_counted_is_judged():
    assert set(count.numbers(_log(_event("open")))) | {"false claims"} == set(learn.WHAT)


def test_the_learners_are_different_people():
    assert len({who.seed for who in CAST.values()}) == len(CAST) == 8
    assert all(isinstance(who, Who) and who.sight in SIGHT for who in CAST.values())
    assert random.Random(CAST["club"].seed).random() != random.Random(CAST["blitz"].seed).random()


def test_the_page_of_the_loop_can_be_read():
    loop = book.loop("learn")
    assert loop.measure == "learn"
    assert book.allowed("app/src/features/desktop/coach/setEnd.ts", loop.may)
    assert not book.allowed("engine/src/chess_coach/harness/1-role.md", loop.may)

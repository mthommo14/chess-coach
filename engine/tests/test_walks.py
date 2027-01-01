"""Lessons on the board: what they are cut into, where the player is, and what is said at each step.

The book is tiny and Stockfish is scripted, so every word here comes from the lesson itself.
"""

import itertools
import threading

import chess
import pytest

from chess_coach import knowledge, level, state
from chess_coach.coach import board as practice
from chess_coach.coach import direct, first, plan, walks
from tests.walk_fakes import ucis


def start(name: str = "Caro-Kann Defense: Test Variation", how: str = "together", side: str | None = None) -> dict:
    return walks.start(plan.of_opening(plan.find_opening(name), side), how, "s1")


def played(walk: dict) -> list[str]:
    """The moves this step plays on the board, as they are written."""
    return [m["san"] for m in (walk["board"]["lead"] or walk["board"])["moves"]]


def through(walk: dict) -> list[dict]:
    """Every step from here to the end of the lesson."""
    out = [walk]
    while out[-1]["status"] != "done" and len(out) < 60:
        out.append(walks.go(walk["id"], "next"))
    return out


# ---------- how a line is cut ----------


def test_the_three_ways_of_taking_a_line():
    part = {
        "id": "moves",
        "fen": chess.STARTING_FEN,
        "moves": ucis("1. e4 c6 2. d4 d5 3. e5"),
        "side": "white",
        "asks": [4],
    }
    cut = {how: [(s.start, s.end, s.asks) for s in plan.steps(part, how)] for how in walks.HOW}
    assert cut["watch"] == [(0, 1, False), (1, 3, False), (3, 5, False)]
    assert cut["together"] == [(0, 1, False), (1, 3, False), (3, 4, True), (4, 5, False)]
    assert cut["you_play"] == [(0, 0, True), (0, 2, True), (2, 4, True), (4, 5, False)]
    assert [(s.start, s.end) for s in plan.steps(part, "together", quick=True)] == [(0, 4), (4, 5)]


@pytest.mark.parametrize("how", walks.HOW)
def test_the_steps_play_every_move_of_a_part_once_and_in_order(stockfish, how):
    walk = start("Italian Game: Shilling Trick", how)
    shown = {}
    for at in through(walk):
        shown.setdefault(at["part"], []).extend(played(at))
    lesson = state.get_walk(walk["id"])["plan"]
    for part in lesson["parts"]:
        assert shown[part["id"]] == openings_sans(part["fen"], part["moves"])


def openings_sans(fen: str, moves: list[str]) -> list[str]:
    board = chess.Board(fen)
    return [board.san_and_push(chess.Move.from_uci(uci)) for uci in moves]


@pytest.mark.parametrize("how", walks.HOW)
def test_every_step_follows_from_the_board_of_the_one_before(stockfish, how):
    fen = None
    for at in through(start("Italian Game: Shilling Trick", how)):
        begins = (at["board"]["lead"] or at["board"])["fen"]
        if at["step"] > 1:
            assert begins == fen
        board = chess.Board(begins)
        for san in played(at):
            board.push_san(san)
        fen = board.fen()
        assert at["board"]["fen"] == (fen if at["board"]["kind"] == "find_move" else begins)


# ---------- what comes later ----------


def test_an_opening_starts_at_once_and_the_rest_follows(stockfish):
    walk = start("Italian Game: Shilling Trick")
    # A trap is not promised before one is found.
    assert [p["name"] for p in walk["parts"]] == ["The moves", "What comes next"]
    trap = walks.go(walk["id"], part="trap")
    assert [p["name"] for p in trap["parts"]] == ["The moves", "What comes next", "A trap"]
    lesson = state.get_walk(walk["id"])["plan"]
    assert plan.finished(lesson) and lesson["win"] == 50.0
    found = next(p for p in lesson["parts"] if p["id"] == "trap")
    board = chess.Board(found["fen"])
    assert openings_sans(found["fen"], found["moves"])[found["slip"]] == "Nxe5"
    for uci in found["moves"]:
        board.push_uci(uci)
    assert board.is_checkmate()
    assert trap["side"] == "black" and trap["board"]["orientation"] == "black"
    assert "4.Nxe5 looks natural, and it is a mistake. What does it allow?" in trap["says"]


def test_without_stockfish_the_lesson_ends_with_the_moves(stockfish):
    stockfish.down = True
    steps = through(start())
    assert [p["id"] for p in steps[-1]["parts"]] == ["moves"]
    assert steps[-1]["status"] == "done"
    assert steps[-1]["says"].endswith("That is the Test Variation.")


def test_the_player_can_take_a_step_while_the_rest_is_worked_out(stockfish, monkeypatch):
    waiting, real = threading.Event(), plan.finish

    def slow(made):
        waiting.wait(60)
        return real(made)

    monkeypatch.setattr(plan, "finish", slow)
    walk = start()
    assert walks.go(walk["id"], "next")["step"] == 2
    waiting.set()
    steps = through(walks.view(walk["id"]))
    assert steps[0]["step"] == 2 and steps[-1]["status"] == "done"


def test_the_word_on_an_opening_is_said_once(stockfish):
    said = [s["says"] for s in through(start("Italian Game: Shilling Trick", "watch"))]
    assert sum("Stockfish" in s for s in said) == 1


@pytest.mark.parametrize(
    ("win", "has"),
    [(50.0, "nothing against it"), (35.0, "somebody who has not seen it"), (20.0, "still good fun"), (None, "")],
)
def test_the_verdict_is_honest_and_kind(win, has):
    assert has in walks._verdict(win, walks.facts.Voice(chess.WHITE))


# ---------- moving about ----------


def test_next_back_again_and_start(stockfish):
    walk = start()
    first, second = walk["board"]["id"], walks.go(walk["id"], "next")
    assert (second["step"], played(second)) == (2, ["c6", "d4"])
    assert walks.go(walk["id"], "again")["board"]["id"] == second["board"]["id"]
    assert walks.go(walk["id"], "back")["board"]["id"] == first
    assert walks.go(walk["id"], "back")["board"]["id"] == first  # there is nothing before it
    walks.go(walk["id"], "next")
    assert walks.go(walk["id"], "start")["board"]["id"] == first


def test_back_from_a_part_goes_to_the_end_of_the_one_before(stockfish):
    walk = start("Italian Game: Shilling Trick")
    walks.go(walk["id"], part="trap")
    before = walks.go(walk["id"], "back")
    assert (before["part"], before["step"]) == ("next", before["steps"])


def test_a_pause_keeps_the_place(stockfish):
    walk = start()
    at = walks.go(walk["id"], "next")
    paused = walks.go(walk["id"], "pause")
    assert (paused["status"], paused["step"]) == ("paused", at["step"])
    assert "carry on" in paused["says"]
    for to in ("next", "again"):  # the step they stopped at comes first
        after = walks.go(walk["id"], to)
        assert (after["status"], after["says"]) == ("going", at["says"])
        walks.go(walk["id"], "pause")


def test_another_way_of_taking_it_keeps_the_place(stockfish):
    walk = start(how="watch")
    walks.go(walk["id"], "next")
    mine = walks.go(walk["id"], how="you_play")
    assert mine["how"] == "you_play" and mine["board"]["kind"] == "find_move"
    assert openings_sans(chess.STARTING_FEN, ucis("1. e4 c6 2. d4 d5"))[-1] in played(mine)


def test_what_cannot_be_done_is_said(stockfish):
    walk = start()
    with pytest.raises(walks.WalkError, match="no part x"):
        walks.go(walk["id"], part="x")
    with pytest.raises(walks.WalkError, match="to is one of"):
        walks.go(walk["id"], "sideways")
    with pytest.raises(walks.WalkError, match="asks for no move"):
        walks.attempt(walk["id"], "e4")
    with pytest.raises(walks.UnknownWalkError):
        walks.view("walk_none")


# ---------- the player's move ----------


def at_the_question(**kwargs) -> dict:
    walk = start(**kwargs)
    while walk["board"]["kind"] != "find_move":
        walk = walks.go(walk["id"], "next")
    return walk


def test_the_right_move_is_praised_once_and_then_on_the_board(stockfish):
    walk = at_the_question()
    assert walk["says"].endswith("The next move makes it the Test Variation. What is it?")
    found = walks.attempt(walk["id"], "e5")
    assert found["result"] == "right" and found["says"].startswith("Yes: 3.e5.")
    after = walks.go(walk["id"], "next")
    assert played(after) == []
    assert "It was" not in after["says"]


def test_playing_every_move_goes_from_question_to_question(stockfish):
    walk = start(how="you_play")
    for move, reply in (("e4", "c6"), ("d4", "d5")):
        assert walks.attempt(walk["id"], move)["result"] == "right"
        walk = walks.go(walk["id"], "next")
        assert walk["board"]["kind"] == "find_move" and walk["status"] == "going"
        assert played(walk) == [reply] and "It was" not in walk["says"]
    walks.attempt(walk["id"], "e5")
    assert walks.go(walk["id"], "next")["status"] == "part_done"


def test_an_answer_in_the_chat_is_played_and_the_lesson_goes_on(stockfish):
    walk = start(how="you_play")
    after = walks.in_words(walk["id"], "e4")
    assert (after["result"], after["step"], played(after)) == ("right", 2, ["e4", "c6"])
    assert after["says"].startswith("Yes: 1.e4.") and after["says"].count("takes space in the middle") == 1
    wrong = walks.in_words(walk["id"], "Nf3")
    assert wrong["step"] == 2 and "Nf3 is a good move too" in wrong["says"]
    shown = walks.in_words(walk["id"])
    assert shown["step"] == 3 and shown["says"].startswith("It is 2.d4.")


def test_again_plays_the_move_they_found_without_telling_it_twice(stockfish):
    walk = at_the_question()
    walks.attempt(walk["id"], "e5")
    walks.go(walk["id"], "next")
    again = walks.go(walk["id"], "again")
    assert played(again) == ["e5"] and "It was" not in again["says"]


def test_going_on_without_finding_it_shows_the_move(stockfish):
    walk = at_the_question()
    after = walks.go(walk["id"], "next")
    assert played(after) == ["e5"] and after["says"].startswith("It was 3.e5.")


def test_a_move_as_good_is_not_called_wrong(stockfish):
    walk = at_the_question()
    found = walks.attempt(walk["id"], "Nc3")
    assert found["result"] == "good"
    assert found["says"].startswith("3.Nc3 is a good move too. This lesson goes another way.")


def test_a_wrong_move_says_what_it_runs_into_and_not_the_answer(stockfish):
    walk = walks.go(start("Italian Game", "you_play")["id"], "next")
    stockfish.line[chess.Board(walk["board"]["fen"]).epd()] = "g1f3"
    walks.attempt(walk["id"], "Nf3")
    walk = walks.go(walk["id"], "next")
    found = walks.attempt(walk["id"], "Nxe5")
    assert found["result"] == "wrong" and found["tries"] == 1
    assert found["says"].startswith("3.Nxe5 is not it.")
    assert "Bc4" not in found["says"] and not found["highlights"]
    again = walks.attempt(walk["id"], "Nxe5")
    assert "The piece to move is your bishop" in again["says"] and again["highlights"] == ["f1"]


def test_a_move_that_cannot_be_played_is_refused_and_not_counted(stockfish):
    walk = at_the_question()
    with pytest.raises(walks.WalkError, match="not a legal move"):
        walks.attempt(walk["id"], "Ke5")
    assert walks.attempt(walk["id"], "Nc3")["tries"] == 1


def test_clues_come_a_little_at_a_time(stockfish):
    walk = at_the_question()
    first, second, third = (walks.help(walk["id"]) for _ in range(3))
    assert all("e5" not in clue["says"] for clue in (first, second))
    assert first["highlights"] == [] and second["highlights"] == ["e4"]
    assert third["says"] == "It goes to e5."
    shown = walks.help(walk["id"], show=True)
    assert shown["result"] == "shown" and shown["line"][0]["san"] == "e5"
    assert "It was" not in walks.go(walk["id"], "next")["says"]


def test_a_hint_goes_further_than_the_clue_that_came_with_a_move(stockfish):
    """It said again, word for word, what stood under the answer to the move."""
    walk = at_the_question()
    said = walks.attempt(walk["id"], "Nc3")
    assert said["result"] == "good" and said["says"].endswith("Take space in the middle.")
    hint = walks.help(walk["id"])
    assert hint["says"] not in said["says"] and hint["highlights"] == ["e4"]


# ---------- for whom ----------


def test_a_player_who_has_never_played_gets_the_clue_with_the_question(stockfish):
    level.say("new")
    walk = at_the_question()
    assert "What is it?" in walk["says"] and not walk["says"].endswith("What is it?")


def test_a_strong_player_starts_at_the_move_that_matters(stockfish):
    level.say("master")
    walk = start()
    assert walk["board"]["kind"] == "find_move" and played(walk) == ["e4", "c6", "d4", "d5"]
    assert walk["says"].startswith("1.e4 c6 2.d4 d5.")


# ---------- notes and lines ----------


def test_a_note_with_positions_can_be_walked_through(stockfish):
    walk = walks.start(plan.of_note(knowledge.notes()["endgames/lucena"]), "together", "s1")
    assert walk["note"] == "endgames/lucena" and walk["opening"] is None
    last = through(walk)[-1]
    play = last["choices"]["options"][-1]
    assert play["label"] == "Let me play it out"
    assert play["do"]["args"]["goal"] == "win"


def ending(name: str, how: str = "together") -> dict:
    return walks.start(plan.of_note(knowledge.notes()[f"endgames/{name}"]), how, "s1")


@pytest.mark.parametrize(
    ("name", "side", "stands", "goal"),
    [
        ("lucena", "white", "You have White, and it is won.", "win"),
        ("philidor", "black", "You have Black, and it can be held.", "draw"),
        ("vancura", "black", "You have Black, and it can be held.", "draw"),  # White moves first there
    ],
)
def test_an_ending_is_tried_and_then_shown_to_its_end(stockfish, name, side, stands, goal):
    steps = through(ending(name))
    assert steps[0]["says"].startswith(stands) and steps[0]["board"]["orientation"] == side
    assert sum(s["board"]["kind"] == "find_move" for s in steps) >= 3
    assert sum(len(played(s)) for s in steps) >= 8
    play = steps[-1]["choices"]["options"][-1]
    assert play["label"] == "Let me play it out"
    assert (play["do"]["args"]["goal"], play["do"]["args"]["color"]) == (goal, side)


@pytest.mark.parametrize("how", walks.HOW)
@pytest.mark.parametrize("who", ["beginner", "strong"])
def test_what_a_note_says_with_its_moves_is_said_once(stockfish, how, who):
    level.say(who)
    said = " ".join(s["says"] for s in through(ending("philidor", how)))
    for _, words in knowledge.notes()["endgames/philidor"].boards[0].says:
        assert said.count(words) == 1, words


def test_a_move_that_holds_as_well_is_not_called_wrong(stockfish):
    walk = ending("philidor")
    found = walks.attempt(walk["id"], "Rg6")
    assert found["result"] == "good" and found["says"] == (
        "1...Rg6 holds the draw too. This lesson goes another way. Look for a quiet move, not a check or a capture."
    )


@pytest.mark.parametrize(
    ("comment", "why", "says"),
    [
        ("Loses nothing at once, but it is not strong enough. Your win chance would be 10%.", None,
         "After it the game is lost."),
        ("Allows mate in 3. Your win chance would be 0%.", "Allows mate in 3.",
         "After it the game is lost. It allows mate in 3. Your win chance would be 0%."),
    ],
)  # fmt: skip
def test_a_lost_ending_is_not_said_to_have_lost_nothing(stockfish, monkeypatch, comment, why, says):
    found = {"win_before": 50.0, "win_after": 0.0, "comment": comment, "why": why, "line": []}
    monkeypatch.setattr(walks, "_runs_into", lambda b, move: found)
    assert walks.attempt(ending("philidor")["id"], "Rf6")["says"] == f"1...Rf6 is not it. {says}"


def test_a_move_that_loses_an_ending_is_wrong_also_when_stockfish_sees_nothing(stockfish):
    for down in (False, True):
        stockfish.down = down
        walk = ending("philidor")
        found = walks.attempt(walk["id"], "Rf6")
        assert found["result"] == "wrong" and "After it the game is lost." in found["says"]
        assert "Rb6" not in found["says"]


def test_a_famous_game_says_who_played_and_who_won(stockfish):
    steps = through(walks.start(plan.of_note(knowledge.notes()["games/opera-game"]), "watch", "s1"))
    assert steps[0]["says"].startswith("Paul Morphy against")
    assert steps[-1]["says"].endswith("That is the whole game. White won.")
    assert sum("still in the middle, so White opens lines" in s["says"] for s in steps) == 1


def test_every_note_with_a_board_makes_a_lesson_with_legal_moves(stockfish):
    taught = 0
    for note in knowledge.notes().values():
        if note.opening or not note.boards:
            continue
        for part in plan.of_note(note)["parts"]:
            assert openings_sans(part["fen"], part["moves"]) is not None
        taught += 1
    assert taught > 50


def test_any_legal_line_can_be_a_lesson(stockfish):
    moves = ["e4", "e5", "Qh5", "b8c6", "Bc4", "Nf6", "Qxf7#"]
    made = plan.of_line(chess.STARTING_FEN, moves, "The Scholar's Mate")
    steps = through(walks.start(made, "together", "s1"))
    assert steps[0]["title"] == "The Scholar's Mate" and steps[-1]["status"] == "done"
    assert any("Checkmate" in s["says"] for s in steps)
    with pytest.raises(plan.PlanError, match="Ke5 cannot be played"):
        plan.of_line(chess.STARTING_FEN, ["e4", "Ke5"], "Nonsense")
    with pytest.raises(plan.PlanError, match="not a legal position"):
        plan.of_line("8/8/8/8/8/8/8/8 w - - 0 1", ["e4"], "Nonsense")
    with pytest.raises(plan.PlanError, match="1 to 40 moves"):
        plan.of_line(chess.STARTING_FEN, [], "Nothing")


# ---------- choices, and what the coach is told ----------


def test_the_end_of_a_part_offers_what_comes_next(stockfish):
    steps = through(start("Italian Game: Shilling Trick"))
    assert all(s["choices"] is None for s in steps if s["step"] < s["steps"])
    ends = [s for s in steps if s["step"] == s["steps"]]
    labels = [[o["label"] for o in s["choices"]["options"]] for s in ends]
    assert labels[0] == ["Show me what comes next", "Let me play the moves", "Give me puzzles on it",
                         "Play it against Stockfish"]  # fmt: skip
    assert labels[1][0] == "Show me a trap"
    assert all(len(label) <= 40 for one in labels for label in one)


def test_an_opening_that_is_done_leads_to_its_lines_from_memory(stockfish):
    """The lesson and the lines stood on the page as two rows, and the first never said that the second is there."""
    end = through(start("Italian Game: Shilling Trick"))[-1]
    lines = next(o for o in end["choices"]["options"] if o["label"] == "Practise its lines from memory")
    assert (
        lines["do"] is None and lines["message"] == "Make me lines of the Shilling Trick as Black to play from memory."
    )
    lines = [{"id": "l1", "name": "Main line", "moves": []}]
    opening = {"name": "Italian Game: Shilling Trick", "eco": "C50"}
    found = {"title": "The Shilling Trick", "intro": "", "opening": opening, "side": "black", "lines": lines,
             "links": []}  # fmt: skip
    state.create_lesson("lesson-1", found, None, None)
    lines = next(
        o for o in walks.view(end["id"])["choices"]["options"] if o["label"] == "Practise its lines from memory"
    )
    done, ok = direct.run(direct.Do(**lines["do"]), None, "s1")
    assert ok and done["lesson"]["id"] == "lesson-1"


def test_a_lesson_on_an_idea_says_what_it_is_and_when_it_fails(stockfish):
    """The lesson on pins was one move, and never said what a pin is."""
    steps = through(walks.start(plan.of_note(knowledge.notes()["tactics/pin"]), "together", "s1"))
    assert steps[0]["says"].startswith("A pinned piece cannot move without exposing something more valuable behind it.")
    assert "It fails when" in steps[-1]["says"] and not any("It fails when" in s["says"] for s in steps[:-1])
    # The board that shows what goes wrong asks for nothing, and offers nobody to play it.
    assert not any(s["board"]["kind"] == "find_move" for s in steps if s["part"] == "b2")
    assert "Let me play the moves" not in [o["label"] for o in steps[-1]["choices"]["options"]]


def test_a_line_from_the_first_move_begins_where_the_idea_does(stockfish):
    walk = walks.start(plan.of_note(knowledge.notes()["strategy/pawn-chains"]), "together", "s1")
    assert walk["side"] == "black" and played(walk) == ["e4", "e6", "d4", "d5", "e5"]
    assert walk["board"]["kind"] == "find_move"


def test_a_lesson_of_the_path_leads_on_to_the_next_thing_of_its_step(stockfish):
    level.say("club")
    end = through(walks.start(plan.of_note(knowledge.notes()["tactics/greek-gift"]), "watch", "s1"))[-1]
    first = end["choices"]["options"][0]
    assert first["label"] == "Next: 8 mixed puzzles"  # which of them are sacrifices is not said
    assert first["do"] == {"tool": "whats_next", "args": {"start": "sacrifice"}}


def test_a_lesson_gone_through_by_its_choices_is_done_at_its_end(stockfish):
    walk = start("Italian Game: Shilling Trick")
    for part in ("next", "trap"):
        while walk["step"] < walk["steps"]:
            walk = walks.go(walk["id"], "next")
        walk = walks.go(walk["id"], part=part)
    assert [p["done"] for p in walk["parts"]] == [True, True, False]
    assert through(walk)[-1]["status"] == "done"


def test_the_later_parts_are_worked_out_once(stockfish):
    """Whoever asks for a later part the moment it is ready still has the plan without it, and has it worked out."""
    walk = start("Italian Game: Shilling Trick")
    before = state.get_walk(walk["id"])
    whole = [p["id"] for p in walks.go(walk["id"], part="trap")["parts"]]
    walks._whole(before)
    assert [p["id"] for p in state.get_walk(walk["id"])["plan"]["parts"]] == whole == ["moves", "next", "trap"]


def test_an_opening_is_taught_against_two_answers_when_its_note_has_them(stockfish):
    """In the Vienna Gambit they may take the pawn, but the right answer is 3...d5, and that one is the main line."""
    walk = walks.go(start("Vienna Game: Vienna Gambit", side="white")["id"], part="next")
    parts = {p["id"]: p["moves"] for p in state.get_walk(walk["id"])["plan"]["parts"]}
    assert (parts["next"][0], parts["other"][0]) == ("d7d5", "e5f4")
    while walk["step"] < walk["steps"]:
        walk = walks.go(walk["id"], "next")
    assert walk["choices"]["options"][0]["label"] == "Show me another answer"
    last = [s for s in through(walk) if s["part"] == "other"][-1]
    assert last["says"].endswith("Black took the pawn, and all the pieces are at home.")
    # Whoever plays against it chooses their own answer: they are taught the right one, and no second.
    walk = walks.go(start("Vienna Game: Vienna Gambit", side="black")["id"], part="next")
    parts = {p["id"]: p["moves"] for p in state.get_walk(walk["id"])["plan"]["parts"]}
    assert parts["next"][0] == "d7d5" and "other" not in parts


def test_what_usually_comes_is_what_our_notes_show_and_not_the_only_line_with_a_name(stockfish):
    """After 1.d4 d5 2.Bf4 c5 the lesson said that 3.e4 usually comes, because one named line has it. Our notes on the
    London, which have another name, both have 3.e3."""
    walk = walks.go(start("Queen's Pawn Game: Accelerated London System, Steinitz Countergambit")["id"], part="next")
    part = next(p for p in state.get_walk(walk["id"])["plan"]["parts"] if p["id"] == "next")
    assert part["moves"][:2] == ["e2e3", "b8c6"] and part["usual"]
    assert walk["says"].startswith("Now what usually comes after it.")


def test_what_nobody_can_call_usual_is_not_called_so(stockfish):
    """No note goes through this position, and only one named line does."""
    walk = walks.go(start("Rat Defense: Test Gambit")["id"], part="next")
    assert walk["says"].startswith("Now one way it can go on.")
    end = [s for s in through(walk) if s["part"] == "next"][-1]
    assert end["says"].endswith("From here it is a normal game.") and "main line" not in end["says"]


def test_only_a_capture_looks_natural_enough_for_a_trap(stockfish, monkeypatch):
    """6...Bd7 loses, and nobody but the search that found it would have thought of it."""
    monkeypatch.setattr(stockfish, "lost", set())
    board = chess.Board()
    for uci in ucis("1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4"):
        board.push_uci(uci)
    assert [m.uci() for m in plan._natural_slips(board, chess.BLACK, 50.0)] == ["f3e5"]
    board.push_uci("e1g1")
    assert plan._natural_slips(board, chess.WHITE, 50.0) == []


def test_what_the_player_must_not_do_is_no_second_answer(stockfish):
    """The note on the King's Gambit has 2...Bc5 3.fxe5, which gets White mated."""
    mated = chess.Board()
    for uci in ucis("1. e4 e5 2. f4 Bc5 3. fxe5 Qh4+ 4. Ke2 Qxe4#"):
        mated.push_uci(uci)
    stockfish.lost.add(mated.epd())
    walk = walks.go(start("King's Gambit")["id"], part="next")
    assert "other" not in [p["id"] for p in walk["parts"]]


def test_a_part_that_was_left_out_comes_after_the_last(stockfish):
    walk = start("Italian Game: Shilling Trick")
    walk = walks.go(walk["id"], part="trap")
    assert not any(p["done"] for p in walk["parts"])
    while walk["step"] < walk["steps"]:
        walk = walks.go(walk["id"], "next")
    assert walk["status"] == "part_done"
    walk = walks.go(walk["id"], "next")
    assert (walk["part"], walk["step"]) == ("moves", 1)
    steps = through(walk)
    # The trap is behind them, and is not gone through again.
    assert {s["part"] for s in steps} == {"moves", "next"} and steps[-1]["status"] == "done"


def test_the_coach_is_told_where_the_player_is_and_what_not_to_say(stockfish):
    walk = at_the_question()
    said = "\n".join(walks.described(walk["id"]))
    assert "The moves of this part so far: 1.e4 c6 2.d4 d5. They are asked for the next one" in said
    assert "e5" not in said and walks.asked_for(walk["id"]) == "3.e5"  # what it is not told it cannot give away
    walks.attempt(walk["id"], "e5")
    assert "The whole line of this part: 1.e4 c6 2.d4 d5 3.e5." in "\n".join(walks.described(walk["id"]))
    assert walks.asked_for(walk["id"]) is None
    assert walks.described("walk_none") == []


def test_no_answer_may_name_the_move_of_the_step(stockfish):
    shown = at_the_question()["board"]
    sent = practice.parse_state(
        {"mode": "find_move", "event_id": shown["id"], "start_fen": shown["fen"], "fen": shown["fen"],
         "walk": {"id": shown["walk"]["id"]}}
    )  # fmt: skip
    assert first.ready_for("why does the pawn go to d4", sent)["secret"] == "e5"
    assert first.ready_for("why not e5 here", sent)["secret"] == ""  # they said it themselves
    assert first.ready_for("just tell me then", sent)["secret"] == ""
    assert first.ready_for("why does the pawn go to d4", None)["secret"] == ""


def test_the_board_tells_the_coach_about_the_lesson(stockfish):
    walk = walks.go(start()["id"], "next")
    shown = {
        "mode": "free", "start_fen": walk["board"]["fen"], "fen": walk["board"]["fen"], "orientation": "white",
        "moves": [], "event_id": walk["board"]["id"], "walk": {"id": walk["id"]},
    }  # fmt: skip
    parsed = practice.parse_state(shown)
    assert practice.on_a_step(parsed)
    said = practice.describe(parsed, "s1")
    assert 'A lesson on the board is open: "The Test Variation"' in said
    elsewhere = practice.parse_state(shown | {"event_id": None})
    assert not practice.on_a_step(elsewhere)


def test_the_list_has_the_last_one_used_first(stockfish, monkeypatch):
    clock = itertools.count(1)
    monkeypatch.setattr(state, "now_iso", lambda: f"2026-11-02T10:00:{next(clock):02}Z")
    one, two = start(), start("Italian Game")
    walks.go(one["id"], "next")
    listed = walks.summaries()
    assert [w["id"] for w in listed] == [one["id"], two["id"]]
    assert "says" not in listed[0] and "choices" not in listed[0]
    # A small picture of where the lesson stands: nothing of the step's own words, arrows or answer.
    stands = walks.view(one["id"])["board"]
    assert set(listed[0]["board"]) == {"fen", "orientation", "last_move"}
    b = chess.Board(stands["fen"])
    for m in stands.get("moves", []):
        b.push_uci(m["uci"])
    assert listed[0]["board"]["fen"] == b.fen() and listed[0]["board"]["last_move"]["san"]


# ---------- over the API ----------


def test_a_lesson_over_the_api(stockfish, chat_client):
    asked = {"opening": "Caro-Kann Defense: Test Variation", "how": "you_play"}
    walk = chat_client.post("/api/walks", json=asked).json()
    assert walk["title"] == "The Test Variation" and walk["board"]["kind"] == "find_move"
    path = f"/api/walks/{walk['id']}"
    tried = chat_client.post(f"{path}/try", json={"move": "e2e4"}).json()
    assert tried["result"] == "right" and tried["choices"] is None
    after = chat_client.post(f"{path}/go", json={"to": "next"}).json()
    assert after["step"] == 2 and chat_client.get(path).json()["says"] == after["says"]
    clue = chat_client.post(f"{path}/help", json={}).json()
    assert clue["result"] == "clue" and "d4" not in clue["says"]
    assert chat_client.post(f"{path}/help", json={"show": True}).json()["line"][0]["san"] == "d4"
    listed = chat_client.get("/api/walks").json()["walks"]
    assert [w["id"] for w in listed] == [walk["id"]] and "choices" not in listed[0]


def test_what_the_api_refuses(stockfish, chat_client):
    line = {"fen": chess.STARTING_FEN, "moves": ["e4", "e9"], "title": "A line"}
    for body, status in (
        ({}, 400),
        ({"opening": "Caro-Kann", "note": "endgames/lucena"}, 400),
        ({"opening": "Nothing Like It"}, 404),
        ({"note": "endgames/nothing"}, 404),
        ({"line": line}, 400),
        ({"opening": "Caro-Kann", "how": "slowly"}, 400),
    ):
        out = chat_client.post("/api/walks", json=body)
        assert out.status_code == status and out.json()["error"]["message"], body
    assert chat_client.get("/api/walks/walk_none").status_code == 404
    walk = chat_client.post("/api/walks", json={"line": line | {"moves": ["e4", "c6"]}}).json()
    assert chat_client.post(f"/api/walks/{walk['id']}/try", json={"move": "e5"}).status_code == 400

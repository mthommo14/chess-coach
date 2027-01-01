from pathlib import Path

import chess
import pytest

from chess_coach import classify, knowledge, notesearch

QUESTIONS = [
    (question, wanted.split(","))
    for question, wanted in (
        line.split("\t")
        for line in Path(__file__).with_name("data").joinpath("questions.tsv").read_text("utf-8").splitlines()
    )
]


def test_every_note_is_well_formed():
    notes = knowledge.notes()
    assert len(notes) >= 300
    assert [f"{n.id}: {p}" for n in notes.values() for p in knowledge.problems(n)] == []
    assert {n.topic for n in notes.values()} == set(knowledge.TOPICS)


def test_every_kind_of_mistake_has_a_note():
    for pattern in classify.PATTERNS:
        assert notesearch.search(pattern=pattern), pattern


def test_every_opening_is_told_from_its_own_moves():
    """An opening's note names a line of the opening book, whose moves come first and are never judged."""
    for note in knowledge.notes().values():
        assert bool(note.opening) == bool(note.topic == "openings" and note.moves), note.id
        if note.opening:
            assert note.boards[0].moves == note.moves and note.boards[0].verdict is None


def _note(header: str = "", body: str = "One idea.") -> knowledge.Note:
    fields = {"title": "T", "level": "everyone"} | dict(ln.split(": ", 1) for ln in header.splitlines())
    return knowledge.Note("tactics/made-up", "tactics", fields, body)


@pytest.mark.parametrize(
    ("line", "wrong"),
    [
        ("`start` | equal | 1.e4 e5 | Fine.", None),
        ("`start` | equal | 1.e4 e4 | Not a move.", "illegal"),
        ("`start` | legal e5 | Not White's move.", "illegal"),
        ("`start` | illegal e4 | It is legal.", "is not illegal e4"),
        ("`start` | mate | 1.f3 e5 2.g4 Qh4# | Fool's mate.", None),
        ("`start` | mate | 1.f3 e5 | No mate.", "is not mate"),
        ("`start` | equal | 1.e4+ e5 | No check.", "e4+ should be e4"),
        ("`start` | brilliant | No such claim.", "unknown claim"),
        ("`8/8/8/8/8/8/8/K7 w - - 0 1` | draw | No black king.", "not a legal position"),
        ("`8/8/8/8/8/8/8/K1k5 w - - 0 1` | dead | Two kings.", None),
        ("start | equal | No quotes.", "not a board"),
    ],
)
def test_a_wrong_board_is_noticed(line, wrong):
    found = knowledge.problems(_note(body=f"One idea.\n\n## Boards\n\n- {line}\n"))
    assert (found == []) if wrong is None else (len(found) == 1 and wrong in found[0])


PINNED = "4k3/3p4/8/4n3/8/8/3P4/R5K1 w - - 0 1"


@pytest.mark.parametrize(
    ("line", "wrong"),
    [
        ("Re1 Ke7 {The king comes to protect it.}", "The king comes to protect it"),
        ("Re1 d6 {A pawn protects it now.}", None),
        ("Re1 d6 {It guards the knight.}", None),
        ("Re1 d6 {Your king guards the knight.}", "Your king guards the knight"),
        ("Re1 d6 {A pawn guards the bishop.}", "A pawn guards the bishop"),
        ("Re1 Ke7 {Nothing guards the knight, and the king has to protect it.}", None),
        ("{The pawn protects it.} Re1 d6", "The pawn protects it"),
    ],
)
def test_a_piece_that_is_said_to_guard_another_one_does(line, wrong):
    """The lesson on pins said that the king on e7 protects a knight on e5, which the rook takes for nothing."""
    found = knowledge.problems(_note(body=f"One idea.\n\n## Boards\n\n- `{PINNED}` | best Re1 | {line} | Won.\n"))
    assert (found == []) if wrong is None else (len(found) == 1 and wrong in found[0]), found


def test_a_board_knows_the_other_moves_that_are_as_good_as_its_own():
    """Who found the other mate of the note about the double check was told that it was not the move."""
    double = "3qkb2/3p1p2/8/8/4N3/8/8/4R1K1 w - - 0 1"
    fork = "4k3/8/8/8/8/1q6/8/R3K3 w - - 0 1"
    boards = _note(
        body=f"One idea.\n\n## Boards\n\n- `{double}` | best Nf6# | Mate.\n- `{fork}` | best Ra8+ or Ra7 | Two.\n"
        f"- `{fork}` | best Ra8+ | One.\n- `{fork}` | equal | None.\n"
    ).boards
    assert [b.answer and b.answer["san"] for b in boards] == ["Nf6#", "Ra8+", "Ra8+", None]
    assert [[m["san"] for m in b.as_good] for b in boards] == [["Nd6#"], ["Ra7"], [], []]
    wrong = knowledge.problems(_note(body=f"One idea.\n\n## Boards\n\n- `{fork}` | best Ra8+ or Rb8 | Two.\n"))
    assert len(wrong) == 1 and "Rb8" in wrong[0]


def test_what_a_board_shows_is_said_in_words():
    fork = "4k3/8/8/8/8/1q6/8/R3K3 w - - 0 1"
    boards = _note(
        body=f"One idea.\n\n## Boards\n\n- `{fork}` | best Ra8+ | 1.Ra8+ Kd7 | Look for a check.\n"
        "- `start` | mate in 2 | A joke.\n- `start` | white better | 1.e4 | So they say.\n"
    ).boards
    assert boards[0].answer == {"uci": "a1a8", "san": "Ra8+"} and boards[0].verdict is None
    assert boards[0].line[1]["uci"] == "e8d7"
    assert boards[1].verdict == "White mates in 2" and boards[2].verdict == "White is better"
    assert boards[2].positions[-1].turn == chess.BLACK


PHILIDOR = "3k4/7R/r7/3PK3/8/8/8/8 b - - 0 1"


def _ending(line: str) -> knowledge.Note:
    fields = {"title": "T", "level": "everyone"}
    return knowledge.Note("endgames/made-up", "endgames", fields, f"One idea.\n\n## Boards\n\n- {line}\n")


def test_an_ending_has_words_with_its_moves_and_marks_what_to_find():
    line = "{Hold the row.} 1...Rb6! {You wait.} 2.Rg7 {They wait too.} Ra6 3.d6 Ra1!"
    board = _ending(f"`{PHILIDOR}` | draw | {line} | It holds.").boards[0]
    assert board.moves == ("Rb6", "Rg7", "Ra6", "d6", "Ra1") and board.finds == (0, 4)
    assert board.says == ((-1, "Hold the row."), (0, "You wait."), (1, "They wait too."))
    assert [m["san"] for m in board.line] == list(board.moves) and board.text == "It holds."


@pytest.mark.parametrize(
    ("start", "claim", "side", "result"),
    [
        (PHILIDOR, "draw", chess.BLACK, "draw"),  # a pawn down, so it is theirs to hold
        ("R7/6k1/P4r2/8/1K6/8/8/8 w - - 0 1", "draw", chess.BLACK, "draw"),  # also when the other side begins
        ("3k4/8/3K4/3P4/8/8/8/8 b - - 0 1", "loss", chess.WHITE, "win"),  # who wins has something to learn
        ("8/8/8/3k4/8/8/8/KQ6 w - - 0 1", "win", chess.WHITE, "win"),
        ("6k1/6Q1/5K2/8/8/8/8/8 b - - 0 1", "mate", chess.WHITE, None),  # who gave it, and not who has no move left
    ],
)
def test_an_ending_is_for_the_side_that_wins_it_or_has_to_hold_it(start, claim, side, result):
    board = _ending(f"`{start}` | {claim} | Words.").boards[0]
    assert (board.learner, board.result) == (side, result)


@pytest.mark.parametrize(
    ("line", "wrong"),
    [
        (f"`{PHILIDOR}` | draw | 1...Rb6! {{You wait.}} | It holds.", None),
        (f"`{PHILIDOR}` | draw | 1...Rb6! 2.Rg7! | White's move is not Black's to find.", "asks for Rg7"),
        ("`8/8/8/3k4/8/8/7K/1Q6 w - - 0 1` | win | 1.Kg3! | Nobody looked this one up.", "endings.json"),
    ],
)
def test_a_wrong_lesson_in_an_ending_is_noticed(line, wrong):
    found = knowledge.problems(_ending(line))
    assert (found == []) if wrong is None else (len(found) == 1 and wrong in found[0]), found


@pytest.mark.parametrize(("moves", "wrong"), [
    ("1.e4 {The middle.} e5", None), ("1.e4! e5 2.Nf3!", None), ("1.e4 e5! 2.Nf3 Nc6!", None),
    ("1.e4! e5!", "asks for e5, which is not the learner's move"),
])  # fmt: skip
def test_who_has_the_first_move_to_find_has_all_of_them_outside_an_ending(moves, wrong):
    line = f"- `start` | equal | {moves} | Fine."
    found = knowledge.problems(_note(body=f"One idea.\n\n## Boards\n\n{line}\n"))
    assert (found == []) if wrong is None else (len(found) == 1 and wrong in found[0]), found


def test_the_moves_that_keep_an_ending_are_known_where_a_lesson_asks():
    keeps = knowledge.as_good(chess.Board(PHILIDOR))
    assert "a6b6" in keeps and "a6f6" not in keeps
    assert knowledge.as_good(chess.Board()) is None


def test_every_lesson_on_an_idea_has_an_end_to_take_away():
    """What to look for, and when it fails."""
    ideas = [n for n in knowledge.notes().values() if n.topic in ("tactics", "mates", "strategy") and n.boards]
    assert len(ideas) > 40 and [n.id for n in ideas if not n.remember or not n.about] == []


def test_search_finds_the_note_a_player_would_mean():
    assert notesearch.search("how do I win with a rook and king")[0].topic == "endgames"
    assert "fork" in notesearch.search("knight fork")[0].id
    assert notesearch.search('"; DROP TABLE t; --') is not None  # search text is never a query language
    assert notesearch.search("zzzzqqq") == []


@pytest.mark.parametrize("passed", ["--", "0000", "Z0", "@@@@"])
def test_a_pass_in_a_question_is_not_one_of_its_moves(passed):
    assert notesearch.moves_in(f"is 1.e4 {passed} any good") == (["e4"], ["e2e4"])
    assert notesearch.moves_in(f"{passed} what is 1.e4 c6") == (["e4", "c6"], ["e2e4", "c7c6"])


def test_a_long_text_is_looked_up_by_its_beginning():
    begins = "how do i win with an extra pawn and stop the rook of my opponent"
    article = " ".join(f"word{n}" for n in range(3000))
    short = " ".join(f"{begins} {article}".split()[: notesearch.MOST_WORDS])
    assert notesearch.meant(f"{begins} {article}")[:3] == notesearch.meant(begins)[:3]
    assert len(notesearch.meant(f"{begins} {article}")) <= 2 * notesearch.MOST_WORDS
    assert [n.id for n in notesearch.search(f"{begins} {article}")] == [n.id for n in notesearch.search(short)] != []


def test_search_understands_how_people_ask():
    """How many of over four hundred everyday questions find the right note: see data/questions.tsv."""
    ids = knowledge.notes()
    assert len(QUESTIONS) > 400 and all(i in ids for _, wanted in QUESTIONS for i in wanted)
    first = top = 0
    for question, wanted in QUESTIONS:
        found = [n.id for n in notesearch.search(question, limit=3)]
        first += bool(found) and found[0] in wanted
        top += any(i in wanted for i in found)
    assert first / len(QUESTIONS) >= 0.9
    assert top / len(QUESTIONS) >= 0.96


def test_moves_and_filters_narrow_the_search():
    assert notesearch.search("what is 1.e4 c6 called?")[0].id == "openings/caro-kann"
    assert notesearch.search("d4 d5 c4")[0].id == "openings/queens-gambit"
    assert {n.topic for n in notesearch.search("king", topic="endgames")} == {"endgames"}
    assert {n.level for n in notesearch.search("king", level="beginner")} == {"beginner"}


def test_a_note_finds_the_players_own_mistakes_on_it(built):
    from chess_coach import review

    found = review.examples(("mateIn1",), ())
    assert found["count"] == 1 and found["costliest"][0]["you_played"] == "4.Qf3"
    assert found["costliest"][0]["better"] == "Qxf7#"
    assert review.examples(("pawnEndgame",), ("endgame_slip",))["count"] == 0  # the theme decides when there is one


def test_a_note_comes_with_one_move_and_without_a_count_that_reads_like_a_habit(built):
    from chess_coach.coach import tools

    mates = next(n for n in knowledge.notes().values() if n.themes == ("mateIn1",))
    mine = tools.read_knowledge({"id": mates.id}, None)["in_your_games"]
    assert mine["you_played"] == "4.Qf3" and mine["better"] == "Qxf7#" and not {"count", "games"} & set(mine)
    without = next(n for n in knowledge.notes().values() if n.themes == ("pawnEndgame",))
    assert "in_your_games" not in tools.read_knowledge({"id": without.id}, None)

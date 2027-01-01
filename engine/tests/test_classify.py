import polars as pl
import pytest

from chess_coach import classify, review, schemas
from chess_coach.coach import tools
from tests import games


def event(**changes) -> dict:
    base = {
        "missed_themes": [], "allowed_themes": [], "best_is_mate": False, "walked_into_mate": False,
        "hung_moved_piece": False, "left_piece_hanging": False, "kind": "error", "best_is_capture": False,
        "best_is_check": False, "phase": "middlegame", "clock_band": "over_3m", "spent_band": "normal",
        "standing": "equal", "prev_loss": None,
    }  # fmt: skip
    return base | changes


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ({"best_is_mate": True, "hung_moved_piece": True}, "missed_mate"),
        ({"walked_into_mate": True, "best_is_capture": True}, "walked_into_mate"),
        ({"hung_moved_piece": True, "missed_themes": ["fork"]}, "hung_moved_piece"),
        ({"left_piece_hanging": True}, "left_piece_hanging"),
        ({"kind": "missed_chance", "best_is_capture": True, "missed_themes": ["fork"]}, "missed_free_material"),
        ({"missed_themes": ["fork"]}, "missed_tactic"),
        ({"allowed_themes": ["pin"]}, "allowed_tactic"),
        ({"missed_themes": ["middlegame", "short"]}, "quiet_mistake"),
        ({"best_is_check": True}, "missed_check"),
        ({"phase": "opening"}, "opening_slip"),
        ({"phase": "endgame"}, "endgame_slip"),
        ({}, "quiet_mistake"),
    ],
)
def test_every_mistake_gets_the_first_kind_that_fits(changes, expected):
    # Stockfish's line wins a piece and the line played wins nothing, except where the opponent gets the tactic.
    gains = (0, -3) if "allowed_themes" in changes else (3, 0)
    assert classify.pattern(event(**changes), *gains) == expected
    assert expected in classify.PATTERNS


@pytest.mark.parametrize(
    ("changes", "gains", "expected"),
    [
        ({"missed_themes": ["fork"]}, (0, 0), "quiet_mistake"),  # a fork that wins nothing
        ({"missed_themes": ["clearance"]}, (3, 0), "quiet_mistake"),  # not a tactic a player would name
        ({"best_is_capture": True}, (-1, -2), "lost_material"),  # the capture only limits the damage
        ({"left_piece_hanging": True}, (-3, -3), "quiet_mistake"),  # the piece was lost whatever was played
        ({"phase": "endgame"}, (0, -5), "lost_material"),  # a rook lost to two checks is not a slip
    ],
)
def test_a_name_needs_material_behind_it(changes, gains, expected):
    assert classify.pattern(event(**changes), *gains) == expected


@pytest.mark.parametrize("where", ["opening", "middlegame", "endgame"])
def test_a_capture_that_fits_no_other_kind_is_not_told_that_there_was_none(where):
    # 24...Bxf2, which takes a pawn and loses the game: what Progress says of its kind has to be true of a capture.
    name = classify.pattern(event(phase=where, uci="c5f2"), 0, 0)
    meaning = classify.PATTERNS[name][1]
    assert "capture" not in meaning and "quiet" not in meaning


def test_contexts_say_when_it_happened():
    found = classify.contexts(event(clock_band="under_1m", spent_band="instant", standing="clearly_won"))
    assert found == ["middlegame", "under_a_minute", "played_instantly", "while_ahead"]
    assert "right_after_their_mistake" in classify.contexts(event(kind="missed_chance", prev_loss=0.3))


@pytest.mark.parametrize(
    ("outcome", "mine", "theirs", "wins", "expected"),
    [
        ("L", "timeout", "win", [50] * 30, "lost_on_time"),
        ("L", "resigned", "win", [50] * 10 + [85] * 6 + [40, 10, 5], "lost_from_winning"),
        ("L", "resigned", "win", [50] * 10 + [20] * 20, "early_blunder"),
        ("L", "resigned", "win", [50] * 10 + [38] * 2 + [20] * 20, "lost_in_opening"),
        ("L", "resigned", "win", [50] * 30 + [20, 18, 15], "one_blunder"),
        ("L", "resigned", "win", [50] * 24 + [45, 45, 38, 38, 30, 30, 22, 22, 14, 14], "outplayed"),
        ("W", "win", "timeout", [50] * 30, "won_on_time"),
        ("W", "win", "resigned", [50] * 10 + [10] * 4 + [90, 95, 99], "comeback"),
        ("W", "win", "resigned", [50] * 10 + [30] * 6 + [8] * 8, "opponent_gave_up"),
        ("W", "win", "abandoned", [50] * 10 + [30] * 6 + [8] * 8, "opponent_gave_up"),
        ("W", "win", "abandoned", [50] * 30, "opponent_gave_up"),
        ("W", "win", "resigned", [50] * 28 + [60, 61], "controlled_win"),
        ("W", "win", "checkmated", [50] * 10 + [10] * 4 + [90, 95, 8], "comeback"),
        ("W", "win", "checkmated", [55] * 20 + [80, 90, 100], "controlled_win"),
        ("W", "win", "checkmated", [55] * 20 + [30, 60, 90, 100], "hard_fought_win"),
        ("D", "agreed", "agreed", [55] * 20 + [90, 90, 50, 50], "drew_from_winning"),
        ("D", "agreed", "agreed", [55] * 20 + [10, 10, 50, 50], "saved_draw"),
        ("D", "agreed", "agreed", [55] * 20, "level_draw"),
        # What was put right again decided nothing: the game was open after the first blunder, and the second lost it.
        ("L", "resigned", "win", [50] * 16 + [20] * 12 + [60] * 2 + [5], "one_blunder"),
        ("L", "resigned", "win", [50] * 4 + [30] * 2 + [55] * 4 + [30] * 2 + [55] * 20 + [5], "one_blunder"),
        ("L", "resigned", "win", [50] * 30 + [20, 45, 15, 15], "outplayed"),  # and here it took two
        ("L", "resigned", "win", [50] * 26 + [35], "lost"),  # one move, and no blunder
        # Whoever stood well at the end gave the game away, and no move lost it.
        ("L", "resigned", "win", [53] * 10, "gave_up"),
        ("L", "abandoned", "win", [50] * 10 + [85] * 6 + [95], "gave_up"),
        ("L", "lose", "win", [53] * 10, "lost"),
        ("W", "win", "lose", [50] * 10 + [10] * 6, "won"),
        ("W", "win", "lose", [55] * 20, "controlled_win"),
        # No move takes back how it stood when a draw was agreed.
        ("D", "agreed", "agreed", [55] * 13 + [94], "drew_from_winning"),
        ("D", "agreed", "agreed", [55] * 12 + [6], "saved_draw"),
    ],
)
def test_every_story(outcome, mine, theirs, wins, expected):
    assert classify.story(outcome, mine, theirs, games.curve(*wins)) == expected


@pytest.mark.parametrize("left", ["resigned", "abandoned"])
def test_a_win_because_they_gave_up_while_ahead_is_not_told_as_a_comeback(left):
    moves = games.curve(*[50] * 10, *[30] * 6, *[8] * 8)  # the player's win chance was 8% when it ended
    name = classify.story("W", "win", left, moves)
    assert classify.verdict(name, "W", moves) == "They gave up a position that was not lost."
    told = classify.verdict(name, "W", moves, neutral=True)
    assert told == "White won when the other side gave up a position that was not lost."
    assert set(classify.STORIES_OF_OTHERS) <= set(classify.STORIES) and len(classify.STORIES) == 19


def test_a_game_that_begins_with_a_queen_more_was_won_from_the_start():
    moves = games.curve(*[95] * 12)
    for m in moves:
        m["mover_win_before"] = 95 if m["mine"] else 5
    assert classify.story("W", "win", "checkmated", moves, set_up=True) == "won_throughout"
    assert classify.story("W", "win", "checkmated", moves) == "controlled_win"


@pytest.mark.parametrize(
    ("outcome", "start", "wins", "expected"),
    [
        ("D", 100, [50] * 9, "drew_from_winning"),
        ("D", 0, [0, 50, 50], "saved_draw"),
        ("L", 100, [4, 0, 0], "lost_from_winning"),
        ("W", 0, [0, 96, 100], "comeback"),
    ],
)
def test_what_a_set_up_position_was_worth_counts_when_the_first_move_gives_it_away(outcome, start, wins, expected):
    mine, theirs = {"D": ("agreed", "agreed"), "L": ("resigned", "win"), "W": ("win", "resigned")}[outcome]
    assert classify.story(outcome, mine, theirs, games.curve(*wins, start=start), set_up=True) == expected


def test_a_spike_the_next_move_takes_back_is_not_a_winning_position():
    wins = [50] * 25 + [95, 50] + [15] * 6
    assert classify.story("L", "resigned", "win", games.curve(*wins)) != "lost_from_winning"


def test_the_verdict_names_the_move_the_game_turned_on():
    g = games.game()
    report = classify.game_report(g, games.rows(g), [])
    assert report["story"] == "lost_in_opening"
    assert report["turning_ply"] == 7
    assert report["verdict"].startswith(
        "In trouble from the opening. The turn came when you played 4.Nxe5: your win chance "
    )
    assert classify.game_report(g, games.rows(g), []) == report  # the same game always reads the same


def test_a_game_of_others_is_told_of_white_and_black():
    played, names = games.rows(games.game()), '[White "Alex"]\n[Black "Sam"]\n\n1. e4 *'
    g = games.game() | {"rules": "study", "pgn": names}
    told = classify.game_report(g, played, [])["verdict"]
    assert told.startswith("White was in trouble from the opening. The turn came when White played 4.Nxe5: White's")
    assert classify.others(g) == "Alex against Sam" and classify.others(g | {"rules": "chess"}) is None
    against_stockfish = g | {"pgn": '[White "You"]\n[Black "Stockfish"]\n\n1. e4 *'}
    assert classify.game_report(against_stockfish, played, [])["verdict"].startswith("In trouble from")


def test_a_blunder_soon_after_a_small_slip_is_the_turn():
    moves = games.curve(56, 56, 49, 49, 48, 49, 8, 11, 8)
    assert classify.turning_point("L", moves)["ply"] == 7  # 49 to 8, and not 56 to 49


def test_what_the_loser_came_back_from_is_not_the_turn():
    moves = games.curve(59, 59, 38, 57, 57, 51, 49, 49, 46, 50, 20, 20, 18)
    assert classify.turning_point("L", moves)["ply"] == 11  # 50 to 20, and not 59 to 38
    moves = games.curve(70, 70, 28, 57, 26, 26, 20)
    assert classify.turning_point("L", moves)["ply"] == 5  # what was given straight back is no turn either


def test_a_bigger_mistake_right_before_the_line_is_crossed_is_the_turn():
    assert classify.turning_point("L", games.curve(85, 85, 52, 52, 44, 44, 30, 30))["ply"] == 3


@pytest.mark.parametrize("wins", [[53] * 6 + [21, 95, 95, 95], [60] * 6 + [45] * 4])
def test_no_move_turned_a_game_that_was_not_lost_when_it_ended(wins):
    lost, won = games.curve(*wins), games.curve(*[100 - w for w in wins])
    assert classify.turning_point("L", lost) is None and classify.turning_point("W", won) is None
    assert classify.verdict(classify.story("W", "win", "timeout", won), "W", won) == (
        "Won on time without a winning position."
    )


def test_a_draw_and_a_game_without_a_turn_have_no_turning_point():
    assert classify.turning_point("D", games.curve(50, 90, 50)) is None
    assert classify.turning_point("L", games.curve(50, 48, 47)) is None


def test_recurring_ranks_by_points_lost_and_is_honest_about_the_sample():
    mistakes = [
        {"event_id": f"{g}:1", "game_id": g, "loss": loss, "pattern": p, "contexts": ["opening"]}
        for g, loss, p in (("1", 0.6, "missed_mate"), ("1", 0.2, "missed_tactic"), ("2", 0.2, "missed_tactic"))
    ]
    few = classify.recurring(mistakes, 2)
    assert [r["pattern"] for r in few["patterns"]] == ["missed_mate", "missed_tactic"]
    assert few["patterns"][1]["games"] == 2 and few["patterns"][0]["share_of_loss"] == 0.6
    assert not few["enough_games"] and "Only 2 analysed games" in few["note"]
    assert classify.recurring(mistakes, 20)["enough_games"]
    assert classify.recurring([], 0)["patterns"] == []


def test_the_quick_review_needs_nothing_stored():
    g = games.game()
    out = review.quick_review(g, games.rows(g, depth=10))
    assert out["depth"] == 10 and out["story"] == "lost_in_opening" and len(out["moves"]) == 14
    turn = next(m for m in out["moments"] if m["ply"] == 7)
    assert turn["by"] == "you" and turn["move"] == "4.Nxe5" and turn["pattern"]


def test_game_addresses():
    for text in ("https://www.chess.com/game/live/123456789", "https://www.chess.com/live/game/123456789?move=4",
                 "chess.com/analysis/game/live/123456789", "123456789"):  # fmt: skip
        assert review.game_id_from(text) == "123456789"
    assert review.game_id_from("https://lichess.org/abcdefgh/black") == "abcdefgh"
    for text in ("https://lichess.org/training", "https://www.chess.com/news", "abcdefgh"):
        with pytest.raises(review.UnknownGameError):
            review.game_id_from(text)


def test_the_tables_hold_one_label_per_event():
    g = games.game()
    moves = pl.DataFrame(games.rows(g), infer_schema_length=None)
    from chess_coach import events

    frame = pl.DataFrame([g], schema=schemas.GAMES)
    found = events.compute(moves, frame)
    mistakes, reports = classify.compute(frame, moves, found)
    assert mistakes.height == found.height > 0
    assert set(mistakes["pattern"]) <= set(classify.PATTERNS)
    assert reports.height == 1 and reports["story"][0] in classify.STORIES


def test_a_missed_way_back_in_a_lost_game_is_said_as_that():
    moves = games.curve(*([50] * 6 + [20] * 19 + [100, 5, 5, 5]))
    name = classify.story("L", "resigned", "win", moves)
    assert name != "lost_from_winning"
    assert "then missed one way back. The turn came when you played" in classify.verdict(name, "L", moves)


def test_a_chance_that_is_missed_without_having_been_behind_is_no_way_back():
    moves = games.curve(50, 50, 48, 100, 7, 7)
    name = classify.story("L", "resigned", "win", moves)
    told = classify.verdict(name, "L", moves)
    assert told.startswith("One early blunder decided it. The turn came when you played 3.Nf3")


def test_opening_names_read_the_way_a_player_writes_them():
    from chess_coach.queries import readable_opening

    assert readable_opening("Petrovs Defense 3.d3 Nc6 4.c3") == "Petrov's Defense"
    assert readable_opening("Caro Kann Defense Exchange Variation") == "Caro-Kann Defense: Exchange Variation"
    assert readable_opening("Queens Pawn Opening 1...d5 2.e3") == "Queen's Pawn Opening"
    assert readable_opening("Undefined") is None
    assert readable_opening(None) is None


def test_a_win_lost_on_the_clock_is_not_called_playable():
    ahead = games.curve(*[50] * 10, *[97] * 20)
    assert classify.verdict("lost_on_time", "L", ahead).startswith("Lost on time in a winning position")
    assert classify.verdict("lost_on_time", "L", games.curve(*[50] * 30)).startswith("Lost on time in a playable")


def test_the_coach_gets_the_clock_and_the_end_of_a_game():
    g = games.game()
    course = tools._course(review.quick_review(g, games.rows(g, depth=10))["moves"])
    assert course["after_your_move"] and course["at_the_end"]["your_win_chance"] < 5
    assert len(course["your_longest_thinks"]) <= 3 and "White" in course["at_the_end"]["material"]

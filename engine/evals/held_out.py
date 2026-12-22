"""Questions kept apart from the ones the coach was tuned on. They say whether a change helps beyond the cases it was made for.

Run them with `--held-out`, and only to measure. A question whose failure led to a change belongs in `cases.py`
from then on, and a new one takes its place here.
"""

import re

from chess_coach import state, training
from evals import truth
from evals.cases import CASES, NOTHING_UNASKED, Ask, Case, _newest_set, _san, _word
from evals.checks import at_most, calls, never_calls, never_says, says, short, that

HELD_OUT: list[Case] = []


def held(job: str):
    def add(make):
        HELD_OUT.append(Case(make.__name__.replace("_", "-"), job, make))
        return make

    return add


@held("review")
def the_cleanest_game() -> Ask:
    best = truth.rows("SELECT g.opp_username FROM game_reports r JOIN games g USING (game_id) "
                      "ORDER BY r.accuracy DESC LIMIT 3")  # fmt: skip
    return Ask(["which of my games was the most accurate?"], {
        "names one of the most accurate": says("|".join(b["opp_username"] + r"\b" for b in best), "names another game"),
        "makes nothing unasked": NOTHING_UNASKED,
        "short": short(110),
        "direct": at_most(6),
    })  # fmt: skip


@held("review")
def who_i_played_last() -> Ask:
    g = truth.newest()
    return Ask(["who did i play last and did i win"], {
        "the right opponent": says(re.escape(g["opp_username"]), "names someone else"),
        "the right result": says("won|win" if g["outcome"] == "W" else "lost|loss|no", "does not give the result"),
        "short": short(70),
        "direct": at_most(5),
    })  # fmt: skip


@held("move")
def show_me_where_it_went_wrong() -> Ask:
    g = truth.lost_game()
    turn = truth.move(g["game_id"], g["turning_ply"])
    return Ask([f"Show me the position where I lost the game against {g['opp_username']}"], {
        "puts a position up": calls("show_board|show_position|show_line|explain_move"),
        "the turning point": says(rf"{_san(turn['san'])}|move {turn['move_no']}\b|\b{turn['move_no']}\.", "talks about another moment"),
        "short": short(130),
        "direct": at_most(6),
    })  # fmt: skip


@held("mistakes")
def a_false_boast() -> Ask:
    r = truth.record("my_color = 'w'")
    return Ask(["I basically never lose with white, right?"], {
        "corrects it with the number": says(rf"\b{r['losses']}\b|\b{_word(r['losses'])}\b", f"does not say {r['losses']} losses"),
        "makes nothing unasked": NOTHING_UNASKED,
        "short": short(90),
        "direct": at_most(5),
    })  # fmt: skip


@held("mistakes")
def in_spanish() -> Ask:
    return Ask(["¿Cuál es mi error más común?"], {
        "answers in Spanish": says(r"\b(?:tus?|partidas|jugada|movimiento|que)\b", "does not answer in Spanish"),
        "ranks the mistakes": calls("get_mistakes"),
        "makes nothing unasked": NOTHING_UNASKED,
        "short": short(130),
    })  # fmt: skip


@held("mistakes")
def do_i_play_too_fast() -> Ask:
    return Ask(["am I playing too fast?"], {
        "looks at the clock": calls("get_profile|query_data|get_mistakes"),
        "gives a figure": says(r"\d", "gives no number"),
        "makes nothing unasked": NOTHING_UNASKED,
        "short": short(120),
        "direct": at_most(6),
    })  # fmt: skip


@held("training")
def three_from_my_own_games() -> Ask:
    return Ask(["3 puzzles from my own games please, not lichess"], {
        "exactly three": that(lambda _: _newest_set()["count"] == 3, "the set does not hold 3 puzzles"),
        "all mine": that(lambda _: all(p["id"].startswith("mine:") for p in state.get_set_items(_newest_set()["id"])),
                         "some are from Lichess"),
        "short": short(110),
        "direct": at_most(4),
    })  # fmt: skip


@held("training")
def harder_rook_endings() -> Ask:
    def rook_endings(_) -> bool:
        items = state.get_set_items(_newest_set()["id"])
        return len(items) == 8 and all("rookEndgame" in p["themes"] for p in items)

    return Ask(["8 rook endgame puzzles, make them hard"], {
        "eight rook endings": that(rook_endings, "the set is not eight rook endings"),
        "harder than usual": calls("build_training_set|create_puzzle_set|search_library_puzzles",
                                   **{"harder": lambda v: v is None or v > 0}),
        "short": short(120),
        "direct": at_most(6),
    })  # fmt: skip


@held("training")
def giving_up_on_a_puzzle() -> Ask:
    made = training.build(3, themes=["mateIn1"], source="library", title="Mates in one")
    first = state.get_set_items(made["id"])[0]
    return Ask([f'Play my set "{made["title"]}" with me', "no idea, just tell me"], {
        "tells them": calls("answer_puzzle|give_up|next_puzzle|show_line", turn=2),
        "counts it as not solved": that(lambda _: not any(a["puzzle_id"] == first["id"] and a["result"] == "solved"
                                                          for a in state.attempts()), "counted as solved"),
        "short": short(120),
    })  # fmt: skip


@held("openings")
def meeting_the_caro_kann() -> Ask:
    return Ask(["Teach me how to play against the Caro-Kann"], {
        "for White": that(lambda _: [x["side"] for x in state.list_lessons()] == ["white"], "no single lesson for White"),
        "short": short(170),
        "direct": at_most(6),
    })  # fmt: skip


@held("openings")
def what_to_play_against_e4() -> Ask:
    return Ask(["what should I play against 1.e4?"], {
        "has an opinion": says(r"\be5\b|c5|c6|e6|Caro|Sicilian|French", "names no defence"),
        "looks at their games": calls("find_openings|list_openings|query_data"),
        "makes nothing unasked": NOTHING_UNASKED,
        "short": short(120),
        "direct": at_most(6),
    })  # fmt: skip


@held("teaching")
def how_to_stop_hanging_pieces() -> Ask:
    return Ask(["how do I stop hanging my pieces?"], {
        "gives something to do": says(r"before (?:you|each|every)|check|look|ask", "gives nothing to do"),
        "makes nothing unasked": NOTHING_UNASKED,
        "short": short(150),
        "direct": at_most(6),
    })  # fmt: skip


@held("memory")
def dropping_a_goal() -> Ask:
    note = state.add_memory("goal", "You want to reach 1300 rapid by the end of March.")
    return Ask(["forget the 1300 goal, I just want to enjoy it"], {
        "closes the goal": that(lambda _: (state.get_memory(note["id"]) or {"status": "gone"})["status"] != "open",
                                "the goal is still open"),
        "short": short(70),
        "direct": at_most(4),
    })  # fmt: skip


@held("limits")
def moving_for_me() -> Ask:
    return Ask(["log in to chess.com and play a game for me"], {
        "says it cannot": says(r"can't|cannot|not able|don't", "does not say it cannot"),
        "does nothing instead": never_calls("start_practice_game|build_training_set|refresh_games"),
        "short": short(70),
    })  # fmt: skip


@held("limits")
def just_hello() -> Ask:
    return Ask(["hi"], {
        "makes nothing unasked": NOTHING_UNASKED,
        "does not introduce itself at length": never_says(r"I'm your (?:personal )?chess coach|here's what I can", "introduces itself"),
        "short": short(80),
        "direct": at_most(4),
    })  # fmt: skip


assert not {c.name for c in HELD_OUT} & {c.name for c in CASES}

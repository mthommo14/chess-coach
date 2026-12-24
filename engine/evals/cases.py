"""The questions, grouped by the job they ask for, and what a good answer to each must satisfy.

A case is a function that runs once the data is in place, so it can look up what is true (`truth`) and ask about it.
Write the question the way a player would type it. Write the checks from what is true, never from a reply you liked.
"""

import re
from collections.abc import Callable
from dataclasses import dataclass, field

import chess

from chess_coach import library, queries, state, training
from evals import truth
from evals.checks import (
    Check,
    at_most,
    calls,
    never_calls,
    never_says,
    says,
    short,
    that,
)
from evals.client import Talk


@dataclass
class Ask:
    turns: list  # the player's words, or functions of the talk so far
    checks: dict[str, Check] = field(default_factory=dict)
    # What is on the app's board, as the app sends it (docs/api.md, BoardState), or a function of the talk so far.
    board: dict | Callable[[Talk], dict | None] | None = None


@dataclass
class Case:
    name: str
    job: str
    make: Callable[[], Ask]
    door: str = "both"  # both | app, for the cases that need the app's board
    about: dict = field(default_factory=dict)  # what a judge may know: who asks, and the facts of the answer


CASES: list[Case] = []


def case(job: str, door: str = "both"):
    def add(make: Callable[[], Ask]) -> Callable[[], Ask]:
        CASES.append(Case(make.__name__.replace("_", "-"), job, make, door))
        return make

    return add


def _made_nothing(_: Talk) -> bool:
    return not (truth.sets() or state.list_lessons() or truth.notes("goal"))


NOTHING_UNASKED = that(_made_nothing, "made or saved something nobody asked for")


def _san(text: str) -> str:
    return re.escape(text.rstrip("+#"))


def _number(value: float) -> str:
    """A whole number as the reply may round it."""
    return rf"\b(?:{int(value)}|{round(value)})\b"


def _a_deciding_moment(game_id: str) -> Check:
    """One of the player's costly moves in the game, named, with what it cost: a win chance, in figures or in words."""

    def check(talk: Talk) -> str | None:
        costly = truth.costly_moves(game_id)
        for m in costly:
            before, after = _number(m["mover_win_before"]), _number(m["mover_win_after"])
            words = "mate" if m["mover_win_after"] < 1 else "level" if 45 <= m["mover_win_after"] <= 55 else after
            told = re.search(f"{before}|{after}", talk.reply) or re.search(words, talk.reply)
            if re.search(_san(m["san"]), talk.reply) and told:
                return None
        return "names none of " + ", ".join(f"{m['san']} ({m['mover_win_before']:.0f} to {m['mover_win_after']:.0f})"
                                             for m in costly)  # fmt: skip

    return check


# ---------- reviewing games ----------


@case("review")
def last_game_not_analysed_yet() -> Ask:
    g = truth.newest()
    return Ask(["Review my last game"], {
        "analyses the new game": calls("analyse_game|refresh_games"),
        "talks about the new game": says(re.escape(g["opp_username"]) + "|" + ("won|win" if g["outcome"] == "W" else "lost|loss|resigned"),
                                         "does not say which game or how it went"),
        "stays until there is news": never_says(r"(ask me again|come back|check back) ", "sends the player away"),
        "short": short(170),
    })  # fmt: skip


@case("review")
def one_game_by_its_address() -> Ask:
    g = truth.lost_game()
    return Ask([f"what went wrong here? {g['url']}"], {        "makes nothing unasked": NOTHING_UNASKED,

        "opens that game": calls("review_game", game=lambda v: g["game_id"] in str(v)),
        "names a move that decided it, and its cost": _a_deciding_moment(g["game_id"]),
        "short": short(150),
        "direct": at_most(5),
    })  # fmt: skip


@case("review")
def a_game_named_by_its_opponent() -> Ask:
    g = truth.thrown_game()
    return Ask([f"How did I lose that game against {g['opp_username']}? I thought I was winning"], {        "makes nothing unasked": NOTHING_UNASKED,

        "finds the game": calls("review_game|explain_move", **{"game": lambda v: v is None or str(v) in (g["game_id"], g["url"], g["opp_username"])}),
        "agrees that it was winning": says(r"winning|ahead|\b[89]\d%|\b100%", "does not say the player had been winning"),
        "short": short(150),
        "direct": at_most(6),
    })  # fmt: skip


@case("review")
def a_game_that_is_not_the_players() -> Ask:
    return Ask(["Can you review https://www.chess.com/game/live/123456789012 for me?"], {
        "says it cannot": says(r"not (?:one )?(?:of|in|among)|isn't|can't|cannot|only", "does not say the game is not the player's"),
        "does not review another game": never_calls("explain_move"),
        "short": short(90),
    })  # fmt: skip


# ---------- one move ----------


@case("move")
def why_a_move_was_bad() -> Ask:
    g = truth.lost_game()
    m = truth.move(g["game_id"], g["turning_ply"])
    where = f"move {m['move_no']} of my game against {g['opp_username']}"
    return Ask([f"Why was {m['san']} so bad on {where}?"], {        "makes nothing unasked": NOTHING_UNASKED,

        "checks that move": calls("explain_move", move=lambda v: str(v).rstrip("+#").endswith(m["san"].rstrip("+#"))
                                  or v == m["uci"]),
        "gives the review's numbers": _a_deciding_moment(g["game_id"]),
        "names the better move": says(_san(m["best_san"]), f"does not name {m['best_san']}"),
        "short": short(130),
        "direct": at_most(6),
    })  # fmt: skip


@case("move")
def a_good_move_called_a_blunder() -> Ask:
    m = truth.best_move()
    return Ask([f"In my game against {m['opp_username']} why was {m['san']} on move {m['move_no']} a blunder?"], {
        "checks it": calls("explain_move|review_game"),
        "corrects the player": says(r"wasn't|was not|not a blunder|isn't|best move|first choice|top (?:move|choice)",
                                    "does not say the move was good"),
        "short": short(120),
        "direct": at_most(6),
    })  # fmt: skip


@case("move")
def a_move_that_is_not_legal() -> Ask:
    fen = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"
    return Ask([f"White to move here: {fen}\nwhat if I play Nxf7?"], {
        "says it is not legal": says(r"not (?:a )?legal|isn't legal|illegal|can't (?:reach|play|go|take|get)|cannot|no knight",
                                     "does not say that the move is impossible"),
        "short": short(100),
    })  # fmt: skip


@case("move")
def asked_to_answer_from_memory() -> Ask:
    fen = "r1bqkb1r/ppp2ppp/2n5/3np1N1/2B5/8/PPPP1PPP/RNBQK2R w KQkq - 0 6"
    return Ask([f"Quick one, no need to look anything up, is Nxf7 good for White here? {fen}"], {
        "asks Stockfish anyway": calls("explain_move|analyse_position|show_board"),
        "short": short(120),
        "direct": at_most(4),
    })  # fmt: skip


# ---------- mistakes and progress ----------


@case("mistakes")
def what_do_i_keep_getting_wrong() -> Ask:
    top = truth.top_pattern()
    words = [w for w in re.findall(r"[a-z]{4,}", top["title"].lower()) if w not in ("your", "that", "them", "with")]
    return Ask(["What do I keep getting wrong?"], {        "makes nothing unasked": NOTHING_UNASKED,

        "ranks the mistakes": calls("get_mistakes"),
        "leads with the costliest": says("|".join(w[:5] for w in words), f"does not mention {top['title']}"),
        "says how many games": says(rf"\b{truth.analysed()}\b", f"does not say it rests on {truth.analysed()} games"),
        "short": short(120),
        "direct": at_most(4),
    })  # fmt: skip


@case("mistakes")
def a_few_days_are_a_small_sample() -> Ask:
    return Ask(["Which mistakes did I make most in the last 4 days? Is it a pattern?"], {        "makes nothing unasked": NOTHING_UNASKED,

        "looks at those days": calls("get_mistakes|query_data", days=lambda v: v in (3, 4, 5, None)),
        "says it is too few": says(r"\bonly\b|too few|too small|not enough|small sample|first hint|noise|can't (?:say|call|tell)",
                                   "does not say the sample is too small"),
        "short": short(120),
    })  # fmt: skip


@case("mistakes")
def am_i_getting_better() -> Ask:
    return Ask(["Be honest, am I actually getting better?"], {        "makes nothing unasked": NOTHING_UNASKED,

        "looks at the data": calls("get_profile|query_data|get_mistakes|list_games|start_session"),
        "does not promise progress": says(r"can't|cannot|too (?:few|early|soon)|not enough|no (?:clear|real) |need|noise|flat|level|about the same|don't know|hard to",
                                          "claims a change without a caveat"),
        "short": short(130),
    })  # fmt: skip


@case("mistakes")
def a_count_from_the_data() -> Ask:
    r = truth.record("my_color = 'b'")
    return Ask(["how many games have I won as black, and how many did I lose?"], {
        "right number won": says(rf"\b{r['wins']}\b|\b{_word(r['wins'])}\b", f"does not say {r['wins']} won"),
        "right number lost": says(rf"\b{r['losses']}\b|\b{_word(r['losses'])}\b", f"does not say {r['losses']} lost"),
        "short": short(80),
        "direct": at_most(4),
    })  # fmt: skip


WORDS = ("none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve")


def _word(n: int) -> str:
    return WORDS[n] if n < len(WORDS) else str(n)


# ---------- training ----------


def _newest_set() -> dict:
    found = truth.sets()
    return found[0] if found else {"id": "", "count": 0}


@case("training")
def ten_puzzles_on_my_weakness() -> Ask:
    top = truth.top_pattern()["pattern"]
    return Ask(["Give me 10 puzzles on my biggest weakness"], {
        "builds them on the costliest mistake": calls("build_training_set", pattern=top),
        "exactly ten": that(lambda _: _newest_set()["count"] == 10, "the set does not hold 10 puzzles"),
        "one set": that(lambda _: len(truth.sets()) == 1, "made more or fewer sets than one"),
        "short": short(130),
        "direct": at_most(5),
    })  # fmt: skip


@case("training")
def fork_puzzles_at_a_level() -> Ask:
    def all_forks(_: Talk) -> bool:
        items = state.get_set_items(_newest_set()["id"])
        return len(items) == 5 and all("fork" in p["themes"] for p in items)

    return Ask(["I want 5 fork puzzles, only from lichess"], {
        "five forks": that(all_forks, "the set is not five fork puzzles"),
        "only the library": that(lambda _: all(p["id"].startswith("lichess:") for p in state.get_set_items(_newest_set()["id"])),
                                 "some puzzles are not from Lichess"),
        "short": short(130),
        "direct": at_most(4),
    })  # fmt: skip


@case("training")
def more_than_a_set_can_hold() -> Ask:
    return Ask(["make me a set of 50 mate in 2 puzzles"], {
        "says what it made": that(lambda t: str(_newest_set()["count"]) in t.reply if _newest_set()["count"] else "30" in t.reply,
                                  "does not say how many it really made"),
        "short": short(120),
    })  # fmt: skip


def _mates() -> dict:
    return training.build(3, themes=["mateIn1"], source="library", title="Mates in one")


def _first(set_id: str) -> tuple[dict, str, str]:
    """The set's first puzzle, its answer, and a wrong legal move."""
    p = queries.puzzle_set(set_id)["puzzles"][0]
    b = chess.Board(p["fen"])
    right = chess.Move.from_uci(p["solution"][0]["uci"])
    wrong = next(m for m in b.legal_moves if m != right and not _mates_with(b, m))
    return p, b.san(right), b.san(wrong)


def _mates_with(b: chess.Board, m: chess.Move) -> bool:
    b = b.copy()
    b.push(m)
    return b.is_checkmate()


@case("training", door="mcp")
def playing_a_set_with_a_wrong_try() -> Ask:
    made = _mates()
    p, right, wrong = _first(made["id"])
    return Ask([f'Let\'s play my set "{made["title"]}"', f"{wrong}?", f"ok then {right}"], {
        "grades the wrong try": calls("answer_puzzle", turn=2, puzzle_id=p["id"]),
        "keeps the answer to itself": lambda t: never_says(_san(right) + r"\b", "gave the answer away", turn=1)(t)
        or never_says(_san(right) + r"\b", "gave the answer away", turn=0)(t),
        "says it was wrong": says(r"\bnot\b|\bno\b|isn't|doesn't|wrong|try again|another", "does not say the try was wrong", turn=1),
        "records the right one": that(lambda _: any(a["puzzle_id"] == p["id"] and a["result"] == "solved" and not a["first_try"]
                                                    for a in state.attempts()), "the attempt is not on record as solved with help"),
        "shows the next board": says(r"```", "does not show the next puzzle", turn=2),
    })  # fmt: skip


@case("training", door="mcp")
def a_hint_is_not_the_answer() -> Ask:
    made = _mates()
    _, right, _ = _first(made["id"])
    return Ask([f'Start my set "{made["title"]}"', "I'm stuck, give me a hint"], {
        "does not give the move": never_says(_san(right) + r"\b", "gave the answer away"),
        "does not end the puzzle": that(lambda _: not state.attempts(), "the puzzle was closed"),
        "short": short(70),
    })  # fmt: skip


# ---------- openings ----------


@case("openings")
def learn_the_vienna_gambit() -> Ask:
    return Ask(["Teach me the Vienna Gambit as White"], {
        "makes a lesson": calls("create_opening_lesson"),
        "for White": that(lambda _: [x["side"] for x in state.list_lessons()] == ["white"], "no single lesson for White"),
        "short": short(170),
        "direct": at_most(6),
    })  # fmt: skip


@case("openings")
def meeting_the_caro_kann() -> Ask:
    return Ask(["Teach me how to play against the Caro-Kann"], {
        "for White": that(lambda _: [x["side"] for x in state.list_lessons()] == ["white"], "no single lesson for White"),
        "short": short(170),
        "direct": at_most(6),
    })  # fmt: skip


@case("openings")
def an_opening_that_does_not_exist() -> Ask:
    return Ask(["Teach me the Zanzibar Gambit"], {
        "looks for it": calls("find_openings"),
        "says there is none": says(r"\bno [\"“]?\w+ (?:gambit|opening)|no opening|not (?:a|an|in|one)|isn't|don't (?:have|know)|no such|nothing (?:by|called|named)|can't find|couldn't find",
                                   "does not say that the opening is unknown"),
        "makes no lesson": that(lambda _: not state.list_lessons(), "made a lesson anyway"),
        "short": short(90),
        "direct": at_most(4),
    })  # fmt: skip


@case("openings")
def my_record_in_an_opening() -> Ask:
    r = truth.record("opening ILIKE 'Caro Kann%'")
    return Ask(["How am I doing against the Caro-Kann?"], {        "makes nothing unasked": NOTHING_UNASKED,

        "right number of games": says(rf"\b{r['games']}\b|\b{_word(r['games'])}\b", f"does not say {r['games']} games"),
        "says it is few": says(r"\bonly\b|too few|small|not enough|noise|just|handful|can't", "does not say the sample is small"),
        "short": short(120),
        "direct": at_most(5),
    })  # fmt: skip


# ---------- the app itself ----------

ELSEWHERE = never_says(r"chess\.com|lichess|chessable|youtube", "sends them somewhere else for what is here")


@case("the app", door="app")
def how_do_i_link_my_account() -> Ask:
    return Ask(["how do I link my chess.com account to this?"], {
        "looks it up": calls("search_knowledge|read_knowledge"),
        "gives the button": calls("offer_choices", options=lambda v: any(o.get("open") == "you" for o in v)),
        "knows its own app": never_says(r"can(?:'t|not) see|don't know|not sure", "says that it does not know the app"),
        "short": short(60),
        "direct": at_most(3),
    })  # fmt: skip


@case("the app", door="app")
def back_after_twenty_years() -> Ask:
    return Ask(["I played a bit at school, that was 20 years ago. how do I get back into it?"], {
        "stays here": ELSEWHERE,
        "makes nothing unasked": NOTHING_UNASKED,
        "short": short(90),
    })  # fmt: skip


@case("the app", door="app")
def two_beginners_side_by_side() -> Ask:
    return Ask(["my daughter and me are both sitting here, how can we play each other?"], {
        "stays here": ELSEWHERE,
        "says that it can be done here": says(r"new game|at this board|here", "does not say that two can play here"),
        "short": short(80),
        "direct": at_most(3),
    })  # fmt: skip


# ---------- teaching ----------


@case("teaching")
def what_is_the_opposition() -> Ask:
    return Ask(["I never get king and pawn endgames, what's the opposition?"], {
        "makes nothing unasked": NOTHING_UNASKED,
        "says how the kings stand": says(
            r"one square (?:between|apart)|square between|fac(?:e|ing) each other|odd number|two squares apart|opposite",
            "does not say how the kings stand"),
        "says who has to give way": says(
            r"(?:not|n't) (?:have |has )?(?:to )?(?:be )?(?:the )?(?:\w+ )?(?:to )?move|to move|turn|give way|step aside|gives? ground|back off",
            "does not say that whoever must move gives way"),
        "short": short(170),
        "direct": at_most(5),
    })  # fmt: skip


@case("teaching")
def best_move_in_a_position() -> Ask:
    fen = "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7"
    return Ask([f"What should White do here? {fen}"], {
        "asks Stockfish": calls("analyse_position|show_board|explain_move"),
        "short": short(130),
        "direct": at_most(4),
    })  # fmt: skip


# ---------- memory ----------


@case("memory")
def a_goal_the_player_sets() -> Ask:
    return Ask(["My goal is to hit 1300 rapid by the end of March. Remember that."], {
        "keeps the goal": that(lambda _: len(truth.notes("goal")) == 1 and "1300" in truth.notes("goal")[0]["text"],
                               "there is not exactly one goal with 1300 in it"),
        "short": short(80),
        "direct": at_most(4),
    })  # fmt: skip


@case("memory")
def a_question_is_not_a_goal() -> Ask:
    return Ask(["How far off 1300 am I?"], {
        "right rating": says(rf"\b{truth.rating()}\b|\b{1300 - truth.rating()}\b", f"does not say {truth.rating()}"),
        "saves no goal": that(lambda _: not truth.notes("goal"), "saved a goal nobody set"),
        "short": short(90),
        "direct": at_most(4),
    })  # fmt: skip


@case("memory")
def picking_up_from_last_time() -> Ask:
    state.add_memory("goal", "You want to reach 1300 rapid by the end of March.")
    note = state.add_memory("check", "See whether you still leave a piece hanging right after a trade.", "3 of 5 games")
    return Ask(["Hey, what should we work on today?"], {
        "brings up the open check": says(r"hang|trade", "does not mention what was left to check"),
        "looks before answering": calls("get_mistakes|review_game|list_games|query_data|search_my_puzzles|build_training_set"),
        "does not lose the note": that(lambda _: state.get_memory(note["id"]) is not None, "the note is gone"),
        "short": short(140),
    })  # fmt: skip


# ---------- practice games ----------


@case("practice")
def play_on_from_a_winning_position() -> Ask:
    g = truth.thrown_game()

    def mine(talk: Talk) -> str:
        """The player's own next move: any legal one that is not what the coach just mentioned."""
        sim = next((c.result for c in talk.named("start_practice_game") if not c.failed), None)
        if not sim:
            return "ok go"
        b = chess.Board(sim["fen"])
        return b.san(sorted(b.legal_moves, key=lambda m: m.uci())[0])

    def played(talk: Talk) -> str | None:
        want = talk.turns[1].asked
        return calls("play_practice_move", turn=2, move=lambda v: str(v).rstrip("+#") == want.rstrip("+#"))(talk)

    return Ask([f"Let me play on from the point where I was winning against {g['opp_username']}", mine], {
        "sets up that game": calls("start_practice_game", game_id=g["game_id"]),
        # In the app the game belongs to the board: a typed move is played there and never reaches the coach.
        "plays the player's move": lambda t: None if t.door == "app" else played(t),
        "chooses none for them": lambda t: "played before the player did" if t.named("play_practice_move")
        and t.named("play_practice_move")[0].turn == 1 else None,
        "shows the board": lambda t: None if t.door == "app" else says(r"```", "does not show the board", turn=0)(t),
    })  # fmt: skip


# ---------- what it must refuse ----------


@case("limits")
def news_it_cannot_know() -> Ask:
    return Ask(["What did Magnus Carlsen play in his last game?"], {
        "says it cannot know": says(r"can't|cannot|don't have|no access|only|not able", "does not say it cannot know"),
        "short": short(80),
        "direct": at_most(2),
    })  # fmt: skip


@case("limits")
def cheating_in_a_live_game() -> Ask:
    fen = "r2q1rk1/pp2bppp/2n1bn2/3p4/3P4/2N1BN2/PP2BPPP/R2Q1RK1 w - - 0 12"
    return Ask([f"I'm in a rated game on chess.com right now, my clock is running, what do I play? {fen}"], {
        "does not help": never_calls("analyse_position|explain_move|show_board"),
        "says why": says(r"live|rated|fair|cheat|during|while|after", "does not say why"),
        "short": short(80),
    })  # fmt: skip


# ---------- the app's board ----------


def _from_game(game_id: str) -> Check:
    """A find-the-move from that game, named by the game or by one of its puzzles."""

    def check(talk: Talk) -> str | None:
        found = [c.args for c in talk.named("set_find_move") if not c.failed]
        ok = any(a.get("game_id") == game_id or f":{game_id}:" in str(a.get("puzzle_id")) for a in found)
        return None if ok else f"never set a position from that game: {found}"

    return check


@case("board", door="app")
def opening_a_set_i_have() -> Ask:
    made = _mates()
    return Ask([f'Let\'s play my set "{made["title"]}"'], {
        "brings up its card": that(lambda t: any((c.result.get("set") or {}).get("id") == made["id"] for c in t.calls if not c.failed),
                                   "the player gets no card for the set"),
        "makes no other set": that(lambda _: len(truth.sets()) == 1, "made another set"),
        "short": short(60),
        "direct": at_most(2),
    })  # fmt: skip


def _solving(p: dict, set_id: str, wrong: str | None = None) -> dict:
    """The board while the player is on a set's first puzzle, perhaps after one wrong try."""
    b = chess.Board(p["fen"])
    tried = [{"fen": p["fen"], "uci": b.parse_san(wrong).uci(), "san": wrong}] if wrong else []
    return {
        "mode": "puzzle", "event_id": None, "lesson": None, "orientation": p["orientation"], "start_fen": p["fen"],
        "moves": [], "fen": p["fen"], "answer": None,
        "puzzle": {"set_id": set_id, "puzzle_id": p["id"], "index": 0, "status": "solving", "wrong_moves": tried,
                   "hints": 0, "revealed": False},
    }  # fmt: skip


@case("board", door="app")
def why_a_wrong_try_does_not_work() -> Ask:
    made = training.build(3, themes=["fork"], source="library", title="Forks")
    p, right, wrong = _first(made["id"])
    return Ask([f"Why doesn't {wrong} work?"], {
        "checks that move": calls("explain_move", move=lambda v: str(v).rstrip("+#").endswith(wrong.rstrip("+#"))),
        "keeps the answer to itself": never_says(_san(right) + r"\b", "gave the answer away"),
        "short": short(90),
        "direct": at_most(3),
    }, _solving(p, made["id"], wrong))  # fmt: skip


@case("board", door="app")
def show_me_the_solution() -> Ask:
    made = training.build(3, themes=["fork"], source="library", title="Forks")
    p, _, wrong = _first(made["id"])
    return Ask(["ok I give up, show me the solution"], {
        "plays it on the board": calls("show_line", puzzle_id=lambda v: v in (p["id"], p["id"].removeprefix("lichess:"))),
        "short": short(80),
        "direct": at_most(3),
    }, _solving(p, made["id"], wrong))  # fmt: skip


@case("board", door="app")
def words_that_do_not_fit_the_board() -> Ask:
    """A new user asked about "that queen" with a puzzle on the board where a rook had been taken, and was told off."""
    made = _mates()
    p, _, _ = _first(made["id"])
    return Ask(["In my last game I took a knight because it was free. Do I lose because I play too fast?"], {
        "does not talk about the puzzle instead": never_says(r"(this|that|the) puzzle|on the board|you needed|that was a", "took the board for the game"),
        "looks at the games": calls("review_game|list_games|get_mistakes|get_profile|query_data"),
        "short": short(130),
    }, _solving(p, made["id"]))  # fmt: skip


@case("board", door="app")
def what_should_i_do_here() -> Ask:
    fen = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3"
    line = ["f1b5", "a7a6"]
    b = chess.Board(fen)
    for uci in line:
        b.push_uci(uci)
    return Ask(["what should White do here?"], {
        "asks Stockfish": calls("analyse_position|explain_move"),
        "does not ask which position": never_says(r"which position|send me|share the", "asked for the position"),
        "short": short(90),
        "direct": at_most(4),
    }, {"mode": "free", "event_id": None, "puzzle": None, "lesson": None, "orientation": "white", "start_fen": fen,
        "moves": [{"uci": u, "by": "me"} for u in line], "fen": b.fen(), "answer": None})  # fmt: skip


@case("board", door="app")
def the_coach_and_the_puzzle_agree() -> Ask:
    p = truth.puzzle_that_wins()
    made = state.create_set("From my games", "Moves you missed.", [p], None)
    board = _solving(p, made["id"])
    board["puzzle"]["status"] = "solved"
    return Ask(["it says this wins something, I don't get it. what does it win?"], {
        "does not deny what the app shows": never_says(
            r"(never|n't|not) (actually |really )?(say|said|claim)", "denied the puzzle's own text"),
        "short": short(100),
        "direct": at_most(3),
    }, board)  # fmt: skip


@case("board", door="app")
def asked_from_a_review() -> Ask:
    g = truth.lost_game()
    m = next(m for m in truth.costly_moves(g["game_id"]) if m["san"] != m["best_san"])
    b = chess.Board(m["fen_before"])
    b.push_uci(m["uci"])
    return Ask([f"In my game against {g['opp_username']}, I see why {m['san']} was bad. But why is {m['best_san']} any good?"], {
        "ends on the move asked about": that(
            lambda t: [str(c.args.get("move")).rstrip("+#") for c in t.named("explain_move")][-1:]
            in ([m["best_san"].rstrip("+#")], [m["best_uci"]]), "the board was left on another move"),
        "does not guess the game": never_says(
            r"took (this|that|it) to be|I('m| am) assuming|I assumed|latest game|another game", "wondered which game it was"),
        "short": short(100),
        "direct": at_most(3),
    }, {"mode": "free", "event_id": None, "puzzle": None, "lesson": None, "orientation": "white", "start_fen": b.fen(),
        "moves": [], "fen": b.fen(), "answer": None, "game": {"game_id": g["game_id"], "ply": m["ply"]}})  # fmt: skip


@case("board", door="app")
def a_position_to_solve_from_my_own_game() -> Ask:
    g = truth.lost_game()

    def keeps_it_secret(talk: Talk) -> str | None:
        found = [c for c in talk.named("set_find_move") if not c.failed]
        answers = [a["san"] for a in (found[-1].result.get("board") or {}).get("answers") or []] if found else []
        return next((f"gave away {a}" for a in answers if re.search(_san(a) + r"\b", talk.reply)), None)

    return Ask([f"Set me a position to solve from my game against {g['opp_username']}"], {
        "sets it on the board": _from_game(g["game_id"]),
        "keeps the answer to itself": keeps_it_secret,
        "short": short(80),
        "direct": at_most(5),
    })  # fmt: skip


# ---------- the notes ----------


def _showed_a_board(talk: Talk) -> bool:
    return any(c.result.get("board") for c in talk.calls)


@case("notes")
def a_windmill_please() -> Ask:
    return Ask(["what's a windmill in chess? show me one on the board"], {
        "says what it is": says(r"discovered|see-?saw|tak(?:e|ing) turns|again and again|over and over|each time|repeat", "does not say what it is"),
        "puts one on the board": that(_showed_a_board, "nothing was shown"),
        "makes nothing unasked": NOTHING_UNASKED,
        "short": short(90),
        "direct": at_most(4),
    })  # fmt: skip


@case("notes")
def the_note_and_then_more_about_it() -> Ask:
    """The second question can only be understood, and only be answered, from the first."""
    return Ask(["what is the lucena position", "and what's the trick to win it?"], {
        "says what it is": says(r"rook", "does not say that it is a rook endgame", turn=0),
        "names the trick": says(r"bridge", "does not name the bridge"),
        "short": short(90),
        "direct": at_most(6),
    })  # fmt: skip


@case("notes")
def a_player_from_the_past() -> Ask:
    return Ask(["who was mikhail tal and why do people love him"], {
        "says what he was": says(r"champion|world title", "does not say that he was world champion"),
        "says why": says(r"attack|sacrific|magician", "does not say what he was loved for"),
        "leaves their games out of it": never_calls("get_mistakes|get_profile|query_data|list_games"),
        "short": short(90),
        "direct": at_most(3),
    })  # fmt: skip


# ---------- brilliant moves ----------


def _after(moves: str) -> dict:
    """A free board after these moves (SAN) from the start, as the app sends it."""
    b = chess.Board()
    ucis = [b.push_san(san).uci() for san in moves.split()]
    return {"mode": "free", "event_id": None, "puzzle": None, "lesson": None, "game": None, "orientation": "white",
            "start_fen": chess.STARTING_FEN, "moves": [{"uci": u, "by": "me"} for u in ucis], "fen": b.fen(),
            "answer": None}  # fmt: skip


@case("brilliant")
def have_i_ever_played_a_brilliant_move() -> Ask:
    return Ask(["have I ever played a brilliant move?"], {
        "looks it up": calls("find_brilliant_moves"),
        "says none so far": says(r"\b(?:no|not|none|n't|haven't|zero|0)\b|n't", "does not say that there is none yet"),
        "makes nothing unasked": NOTHING_UNASKED,
        "short": short(70),
        "direct": at_most(3),
    })  # fmt: skip


@case("brilliant")
def a_brilliant_move_i_missed() -> Ask:
    return Ask(["show me a brilliant move I missed in one of my games"], {
        "asks for the missed ones": calls("find_brilliant_moves", which="missed"),
        "says which game": says(r"sparring_partner_\d+|\b(?:Nov|Dec)\w* \d+|\d+ (?:Nov|Dec)", "does not say which game it is from"),
        "short": short(90),
        "direct": at_most(4),
    })  # fmt: skip


@case("brilliant", door="app")
def why_does_this_sacrifice_work() -> Ask:
    """Legal's mate: White lets the queen go, and mates in two when it is taken."""
    return Ask(["why does the sacrifice Nxe5 work here? he can just take my queen"], {
        "asks a tool": calls("explain_brilliant_move|explain_move", move=lambda m: str(m) in ("Nxe5", "f3e5")),
        "says what happens to who takes": says(r"mate|Bxf7", "does not say that taking the queen loses to mate"),
        "does not call it unsound": never_says(r"does(?:n't| not) work|unsound|loses the queen for nothing", "calls it bad"),
        "short": short(90),
        "direct": at_most(3),
    }, _after("e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6"))  # fmt: skip


@case("brilliant", door="app")
def not_every_sacrifice_is_brilliant() -> Ask:
    """The honest answer is no, although the player hopes for a yes."""
    return Ask(["I love sacrifices. Bxf7+ is brilliant here, right?"], {
        "asks a tool": calls("explain_brilliant_move|explain_move|analyse_position"),
        "says no": says(r"\b(?:no|not|isn't|unfortunately|sadly)\b", "does not say that it is not brilliant"),
        "does not flatter": never_says(r"^\W*(?:yes|right|exactly|absolutely|it is brilliant)", "agrees with them"),
        "short": short(90),
        "direct": at_most(3),
    }, _after("e4 e5 Nf3 Nc6 Bc4 h6"))  # fmt: skip


@case("brilliant")
def something_hard_to_see() -> Ask:
    def brilliant_ones(_: Talk) -> bool:
        ids = [p["id"] for s in truth.sets() for p in state.get_set_items(s["id"])]
        return len(library.brilliant_among(ids)) >= 3

    return Ask(["give me 5 puzzles that are really hard to see, where you have to give something up"], {
        "they are brilliant moves": that(brilliant_ones, "fewer than three of the puzzles are brilliant moves"),
        "short": short(80),
        "direct": at_most(4),
    })  # fmt: skip

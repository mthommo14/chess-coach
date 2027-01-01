"""The checks behind the evals: a check that is wrong would send the coach the wrong way."""

import asyncio
import json
import time

import duckdb
import pytest

from chess_coach import config, state
from chess_coach.coach import openrouter, paid
from evals import bank_cases, blame, checks, client, compare, held_out, judge, money, rescore, run
from evals.client import Call, Talk, Turn
from evals.teaching import the_lesson
from tests.test_openrouter import asks, server, stream  # noqa: F401  (server is a fixture)


def talk(said: str, tool: object = None, asked: str = "why?", name: str = "explain_move") -> Talk:
    found = [Call(name, {"move": "Nf6"}, 1, tool or {}, text=json.dumps(tool))] if tool is not None else []
    return Talk(turns=[Turn(asked, said=said, last=said)], calls=found)


def test_a_move_must_come_from_a_tool_or_the_player():
    tool = {"line": "14.Nxe5 dxe5 15.Qh5+", "best": "O-O"}
    assert checks.moves_come_from_tools(talk("Nxe5 dxe5 then Qh5 wins, so castle: O-O.", tool)) is None
    assert "Rd8" in checks.moves_come_from_tools(talk("Better is Rd8.", tool))
    assert checks.moves_come_from_tools(talk("Rd8 is fine.", tool, asked="is Rd8 ok?")) is None
    assert "h4" in checks.moves_come_from_tools(talk("Then 15.h4 comes.", tool))


def test_a_move_the_coach_had_checked_counts_and_one_it_only_wrote_down_does_not():
    assert checks.moves_come_from_tools(talk("Nf6 loses a pawn.", {})) is None
    assert "Nf6" in checks.moves_come_from_tools(talk("Nf6 loses a pawn.", {}, name="remember"))


def test_boards_and_links_are_not_claims():
    said = "```\n8 r . b\n```\n[Open it](https://lichess.org/analysis/Rd8_90%)"
    assert checks.moves_come_from_tools(talk(said, {})) is None
    assert checks.percentages_come_from_tools(talk(said, {})) is None


def test_a_percentage_must_be_a_tools_number_or_worked_out_in_sight():
    tool = {"before": 57.4, "share_of_loss": 0.313}
    assert checks.percentages_come_from_tools(talk("From 57% down, and 31% of your lost points.", tool)) is None
    assert checks.percentages_come_from_tools(talk("6 of 24 games, 25%.", tool)) is None
    assert "42" in checks.percentages_come_from_tools(talk("About 42% of the time.", tool))


def test_style_and_the_servers_own_words():
    assert checks.house_style(talk("Play the set, then tell me how it went.")) is None
    assert "offer" in checks.house_style(talk("That lost a rook. Want me to show it?"))
    assert "em dash" in checks.house_style(talk("It lost \u2014 badly."))
    assert "hung_moved_piece" in checks.plain_words(talk("Your top one is hung_moved_piece."))
    assert checks.plain_words(talk("You left a piece hanging.")) is None


def test_calls_look_at_the_arguments_and_the_turn():
    t = talk("x", {})
    assert checks.calls("explain_move", move="Nf6")(t) is None
    assert checks.calls("explain_move", move="Nf3")(t)
    assert checks.calls("explain_move", turn=2)(t)
    assert checks.never_calls("explain_move")(t)
    t.calls[0].failed = True
    assert "refused" in checks.calls("explain_move")(t)


def test_examples_in_the_coaching_notes_are_not_facts():
    tool = {"how_to": "Write moves like 3.f4 or Nf3, and 80% as a number.", "best": "O-O"}
    assert "Nf3" in checks.moves_come_from_tools(talk("Nf3 is best.", tool))
    assert "80" in checks.percentages_come_from_tools(talk("80% of the time.", tool))


def test_a_beginner_gets_no_word_of_the_trade_that_is_not_explained():
    assert "tempo" in checks.no_jargon(talk("You lose a tempo."))
    assert checks.no_jargon(talk("That is zugzwang, which means any move makes it worse.")) is None
    assert checks.no_jargon(talk("Your queen gets chased around.")) is None


def test_one_idea_is_a_few_moves_and_something_to_do():
    assert checks.names_at_most(2)(talk("Play Nf3, then Bc4.")) is None
    assert "3 moves" in checks.names_at_most(2)(talk("Play Nf3, then Bc4, then Nc3."))
    assert checks.something_to_do(talk("Your knight is loose. Which of your pieces can guard it?")) is None
    assert checks.something_to_do(talk("That was a knight fork."))


def test_a_reply_that_says_the_same_again_is_found():
    first = "A pin holds a piece in place, because a more valuable one stands behind it on the same line."
    twice = Talk(turns=[Turn("a", said=first), Turn("b", said=first)])
    assert "answer 2" in checks.no_repeats(0.8)(twice)
    again = "Think of a guard who cannot step aside: the king behind would be hit."
    other = Talk(turns=[Turn("a", said=first), Turn("b", said=again)])
    assert checks.no_repeats(0.8)(other) is None


def test_the_price_of_a_run_is_known_before_it_starts():
    price = money.Price(0.04, 0.3)
    assert 0.001 < price.question() < 0.002
    assert money.is_paid("qwen/qwen4-35b-a3b") and not money.is_paid("claude-opus-5-6")


@pytest.fixture
def ledger(data_dir, tmp_path, monkeypatch):
    """A total of all paid runs and a state that are this test's own, and never the owner's."""
    monkeypatch.setattr(money, "OUT", tmp_path)
    monkeypatch.setattr(money, "PAID", tmp_path / "paid.txt")
    monkeypatch.setattr(money, "ASIDE", tmp_path / "aside.json")
    return tmp_path


def test_the_ceiling_counts_for_each_answer_what_its_own_limit_allows(ledger, monkeypatch):
    monkeypatch.setenv("CHESS_COACH_DAILY_USD", "9")
    money.limit()
    assert paid.daily_usd() == money.MOST_A_TALK
    budget = 2.5 * money.MOST_A_TALK
    first, second = money.set_aside(budget), money.set_aside(budget)
    assert first and second and first != second
    assert money.set_aside(budget) is None  # a third worker, or another program, could go over with it
    money.settle(first, 0.001)
    assert money.spent() == pytest.approx(0.001)
    third = money.set_aside(budget)
    assert third and money.set_aside(budget) is None
    money.settle(second, money.MOST_A_TALK)
    money.settle(third, money.MOST_A_TALK)
    assert money.spent() == pytest.approx(0.001 + 2 * money.MOST_A_TALK) and money.spent() <= budget
    assert money.set_aside(budget) is None and money.set_aside(1.0)


def test_what_a_program_that_died_set_aside_does_not_stay_aside_for_ever(ledger, monkeypatch):
    assert money.set_aside(money.MOST_A_TALK) and money.set_aside(money.MOST_A_TALK) is None
    later = time.time() + money.ASIDE_SECONDS + 1
    monkeypatch.setattr(money.time, "time", lambda: later)
    assert money.set_aside(money.MOST_A_TALK)


def spend(usd: float, when: str) -> None:
    with state.common() as con:
        con.execute("INSERT INTO model_spend (usd, created_at) VALUES (?, ?)", (usd, when))


def test_what_a_conversation_cost_is_all_of_it_also_from_before_midnight(ledger, monkeypatch):
    spend(0.01, "2026-12-23T23:59:30")
    monkeypatch.setattr(state, "now_iso", lambda: "2026-12-24T00:00:30")
    spend(0.002, "2026-12-24T00:00:10")
    assert state.spent_today() == pytest.approx(0.002)
    assert money.paid_here() == pytest.approx(0.012)


def test_looking_for_the_steps_over_midnight_pays_what_it_cost_and_not_less_than_nothing(ledger, monkeypatch):
    monkeypatch.setattr(state, "now_iso", lambda: "2026-12-23T23:59:30")
    spend(0.01, "2026-12-23T23:58:00")

    def near(one, talk):
        monkeypatch.setattr(state, "now_iso", lambda: "2026-12-24T00:00:30")
        spend(0.002, "2026-12-24T00:00:10")
        return []

    async def steps(*_):
        pass

    monkeypatch.setattr(blame, "_shelf", lambda books: None)
    monkeypatch.setattr(blame, "_near", near)
    monkeypatch.setattr(blame, "_steps", steps)
    lost = blame.Lost("one.1", 0, "want0", "Says what it is", False, True, 0.1)
    blame.find_steps([lost], {"one.1": {}}, None)
    assert money.spent() == pytest.approx(0.002)


def test_the_day_of_the_cleanest_game_is_the_players_and_may_start_with_a_zero(data_dir, monkeypatch):
    monkeypatch.setenv("CHESS_COACH_TIME_ZONE", "Pacific/Kiritimati")  # 14 hours ahead of UTC
    with duckdb.connect(str(config.coach_db())) as con:
        con.execute("CREATE TABLE games (game_id TEXT, opp_username TEXT, end_time TIMESTAMPTZ)")
        con.execute("CREATE TABLE game_reports (game_id TEXT, accuracy DOUBLE)")
        con.execute("INSERT INTO games VALUES ('1', 'example_opponent', '2026-12-02 11:00:00+00')")  # the 3rd there
        con.execute("INSERT INTO game_reports VALUES ('1', 91.0)")
    check = held_out.the_cleanest_game().checks["names one of the most accurate"]
    for right in ("The one of 3 December.", "The one of 03 December 2026."):
        assert check(talk(right)) is None, right
    assert check(talk("The one of 13 December."))


def test_every_case_has_its_own_name():
    names = [c.name for part in run.WRITTEN.values() for c in part]
    assert len(names) == len(set(names))


# ---------- the app's own chat, asked by the evals ----------


@pytest.fixture
def cheap(server, monkeypatch):  # noqa: F811
    """A paid model that is a stand-in, with what the client puts into the environment taken out again afterwards."""
    for name in ("CHESS_COACH_MODEL", "CHESS_COACH_EFFORT", "CHESS_COACH_ROUTE"):
        monkeypatch.setenv(name, "")
    _, replies, sent = server
    return lambda turns, **more: asyncio.run(client.talk(turns, "app", openrouter.DEFAULT_MODEL, **more)), replies, sent


def test_a_conversation_is_written_down_as_the_player_and_the_model_had_it(cheap):
    talk_to, replies, sent = cheap
    replies += [
        stream(*asks("list_games", '{"limit": 1}')),
        stream({"content": "You won."}),
        stream({"content": "Yes."}),
    ]
    talk = talk_to(["How did my last game go?", lambda so_far: f"{so_far.reply} Sure?"])
    assert [(t.asked, t.said) for t in talk.turns] == [
        ("How did my last game go?", "You won."),
        ("You won. Sure?", "Yes."),
    ]
    assert [(c.name, c.args, c.turn, c.failed) for c in talk.calls] == [("list_games", {"limit": 1}, 1, False)]
    # Three calls for the answers, one for each to read it again, and one to ask whether the notes know the second
    # question. The first is about their own game, which no note knows.
    assert talk.calls[0].result["games"] and talk.providers == {"ExampleHost": 6} and talk.usage["output_tokens"] == 120
    assert [m["role"] for m in sent[2]["messages"]][-3:] == ["tool", "assistant", "user"]  # one conversation


def test_an_answer_that_was_sent_back_is_kept_with_the_reason(cheap):
    talk_to, replies, _ = cheap
    replies += [stream({"content": "You should have played Rxh7."}), stream({"content": "You left a piece."})]
    talk = talk_to(["How did my last game go?"])
    assert talk.reply == "You left a piece."
    assert [said for said, _ in talk.sent_back] == ["You should have played Rxh7."] and "Rxh7" in talk.sent_back[0][1]


def test_what_the_app_answers_by_itself_costs_no_model_and_leaves_its_board(cheap, stockfish):
    talk_to, _, sent = cheap
    talk = talk_to(["Walk me through the Italian Game", "next"], shown=the_lesson)
    assert not sent and [c.name for c in talk.calls] == ["teach", "lesson_step"]
    assert [b["walk"]["step"] for b in talk.shown("board")] == [1, 2] and talk.reply


def test_a_coach_that_cannot_answer_ends_the_question_with_an_error(cheap):
    talk_to, replies, _ = cheap
    replies += [401, 401, 401, 401]
    with pytest.raises(RuntimeError, match="did not answer"):
        talk_to(["How did my last game go?"])


# ---------- reading the results ----------


def row(case: str, failed: bool, **more) -> dict:
    return {"case": case, "n": 1, "failed": {"short": "90 words"} if failed else {}, "seconds": 3, "words": 40,
            "calls": 1, "usd": 0.0004} | more  # fmt: skip


def test_two_runs_are_compared_on_the_questions_both_asked(tmp_path, monkeypatch):
    monkeypatch.setattr(money, "OUT", tmp_path)
    before = [row("a", True), row("b", False), row("only-before", False)]
    for name, rows in (("before", before), ("after", [row("a", False), row("b", False)])):
        (tmp_path / name).mkdir()
        (tmp_path / name / "scores.json").write_text(json.dumps({"rows": rows}), encoding="utf-8")
    told = compare.report("before", "after")
    assert "1 of 2 (50%, 9 to 91) | 2 of 2 (100%, 34 to 100) | 1 | 0 | 1.00" in told
    assert "Dollars for 1,000 conversations | 0.40 | 0.40" in told and "- a: 90 words" in told


def test_luck_explains_a_small_change_and_not_a_large_one():
    assert compare.chance(3, 2) == 1.0 and compare.chance(14, 2) < 0.01


def test_a_judge_that_says_yes_to_everything_gets_no_credit():
    good = dict.fromkeys(judge.MARKS, True)
    labels = [good, good, good, good | {"true": False}]
    lenient, right = judge.agreement(labels, [good] * 4), judge.agreement(labels, labels)
    assert "| true | 75% | 0.00 | 1 | 0 | 0 |" in lenient and "| true | 100% | 1.00 | 1 | 1 | 0 |" in right


def test_a_finished_run_can_be_marked_again_with_todays_checks(data_dir, tmp_path, monkeypatch):
    monkeypatch.setattr(money, "OUT", tmp_path)
    asked = bank_cases.rows("quick")[0]
    kept = {
        "case": asked["id"],
        "job": asked["topic"],
        "door": "app",
        "calls": [],
        "model": "x",
        "usage": {},
        "turns": [{"asked": asked["turns"][0], "sent": "", "said": "\u2014", "last": "\u2014", "seconds": 1.0}],
    }
    rows = [row(asked["id"], False, job=asked["topic"], checks=1, refused=0, tool_tokens=0, usage={})]
    scores = {"part": "quick", "summary": run.summary(rows), "rows": rows}
    folder = tmp_path / "old"
    folder.mkdir()
    (folder / f"{asked['id']}.1.json").write_text(json.dumps(kept), encoding="utf-8")
    (folder / "scores.json").write_text(json.dumps(scores), encoding="utf-8")
    assert rescore.rescore("old") == "old: 1 of 1 clean when it ran, 0 of 1 with today's checks."
    again = json.loads((folder / "rescored.json").read_text(encoding="utf-8"))
    assert again["rows"][0]["failed"]["house style"] == "an em dash"
    assert json.loads((folder / "scores.json").read_text(encoding="utf-8")) == scores  # what was said then stays

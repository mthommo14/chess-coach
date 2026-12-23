"""The checks behind the evals: a check that is wrong would send the coach the wrong way."""

import json

from evals import checks, money, run
from evals.client import Call, Talk, Turn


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


def test_every_case_has_its_own_name():
    names = [c.name for part in run.WRITTEN.values() for c in part]
    assert len(names) == len(set(names))

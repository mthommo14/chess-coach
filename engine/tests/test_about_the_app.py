"""The coach knows the app it lives in: a page about it, and buttons that open the place it speaks of.

What the engine and the app both name is listed in `docs/shared.json`. Each side holds its own values against that list,
here and in the app's tests, and neither reads the other's code.
"""

import json
from pathlib import Path

import pytest

from chess_coach import analyse, knowledge, move_labels, notesearch, steps
from chess_coach.coach import prompts, tools

SHARED = json.loads((Path(__file__).parents[2] / "docs" / "shared.json").read_text("utf-8"))


def choices() -> tools.Spec:
    return next(s for s in tools.specs("app") if s.name == "offer_choices")


def offer(*options: dict) -> tuple[dict, bool]:
    return tools.call(choices(), {"options": list(options)}, "s1", board=True)


def test_one_button_can_open_a_place_of_the_app():
    sent, ok = offer({"label": "Add your account", "open": "you"})
    assert ok and sent["choices"]["options"] == [
        {"label": "Add your account", "message": "Add your account", "do": None, "open": "you"}
    ]
    sent, _ = offer({"label": "White"}, {"label": "Black"})
    assert all("open" not in o for o in sent["choices"]["options"])
    assert not offer({"label": "Add your account", "open": "settings"})[1]


def test_every_page_of_the_app_can_be_opened_and_has_its_name_on_the_page_about_it():
    pages, windows = SHARED["places"]["pages"], SHARED["places"]["windows"]
    told = choices().schema["properties"]["options"]["items"]["properties"]["open"]["enum"]
    assert sorted(told) == sorted([*pages, *windows])
    for place in told:
        sent, ok = offer({"label": "Go there", "open": place})
        assert ok and sent["choices"]["options"][0]["open"] == place
    text = knowledge.notes()["computers/find-your-way"].text
    assert [name for name in pages.values() if f'"{name}"' not in text] == []


def test_a_tool_has_the_name_and_the_label_that_the_app_is_sent():
    assert SHARED["tools"] == tools.LABELS


def test_a_move_has_the_labels_that_the_app_can_show():
    assert SHARED["labels"] == list(move_labels.LABELS)
    bands = {analyse.classify(loss / 100, best) for loss in range(30) for best in (True, False)}
    assert bands == set(SHARED["labels"]) - {"Great", "Miss"}  # which no answer has yet


def test_stockfish_has_the_steps_and_the_numbers_that_the_app_plays_by():
    assert steps.table() == SHARED["steps"]
    assert {name: getattr(steps, name) for name in SHARED["beginner"]} == SHARED["beginner"]


@pytest.mark.parametrize(
    "question",
    [
        "How do I link my account?",
        "I can't use a mouse",
        "is there a dark mode",
        "how do two people play on this computer",
        "how do I paste a game in here",
        "how do I set up a position",
        "how do I turn off the evaluation",
    ],
)
def test_where_something_is_can_be_looked_up(question):
    assert notesearch.search(question, limit=1)[0].id == "computers/find-your-way"


def test_the_coach_is_sent_to_that_page_and_to_the_button(data_dir):
    assert "this app, its keys, their account | `search_knowledge`" in prompts.app_prompt()
    assert "`offer_choices` with `open`" in prompts.app_prompt()
    assert "`open`" not in prompts.rules_for_text_chat()

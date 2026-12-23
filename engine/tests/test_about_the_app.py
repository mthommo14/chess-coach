"""The coach knows the app it lives in: a page about it, and buttons that open the place it speaks of."""

import re
from pathlib import Path

import pytest

from chess_coach import knowledge, notesearch
from chess_coach.coach import doing, prompts, tools

APP = Path(__file__).parents[2] / "app" / "src" / "features" / "desktop"


def offer(*options: dict) -> tuple[dict, bool]:
    spec = next(s for s in tools.specs("app") if s.name == "offer_choices")
    return tools.call(spec, {"options": list(options)}, "s1", board=True)


def test_one_button_can_open_a_place_of_the_app():
    sent, ok = offer({"label": "Add your account", "open": "you"})
    assert ok and sent["choices"]["options"] == [
        {"label": "Add your account", "message": "Add your account", "do": None, "open": "you"}
    ]
    sent, _ = offer({"label": "White"}, {"label": "Black"})
    assert all("open" not in o for o in sent["choices"]["options"])
    assert not offer({"label": "Add your account", "open": "settings"})[1]


def test_every_page_of_the_app_can_be_opened_and_has_its_name_on_the_page_about_it():
    kinds = re.search(r"export type LibraryView = ([^;]+);", (APP / "store" / "model.ts").read_text("utf-8"))
    pages = re.findall(r"'(\w+)'", kinds[1])
    assert sorted(doing.PLACES) == sorted([*pages, "new_game", "game_for_two", "set_up"])
    names = re.findall(r"view: '\w+', label: '([^']+)'", (APP / "shell" / "places.ts").read_text("utf-8"))
    text = knowledge.notes()["computers/find-your-way"].text
    assert len(names) == len(pages) - 1 and [n for n in names if f'"{n}"' not in text] == []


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

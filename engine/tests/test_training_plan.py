"""A plan the player and the coach made is kept, and every conversation after that one knows it."""

from datetime import UTC, datetime

import pytest

from chess_coach import state, training_plan
from chess_coach.coach import direct, prompts, tools

DAYS = ["30 minutes of hard tactics", "The Catalan, 45 minutes", "Rest"]


@pytest.fixture
def on(monkeypatch):
    """Sets the day it is. The 24th of December 2026 is a Thursday."""

    def set_day(day: int, month: int = 12) -> None:
        class Now(datetime):
            @classmethod
            def now(cls, tz=None):
                return datetime(2026 + (month < 12), month, day, 3, tzinfo=UTC).astimezone(tz)

        monkeypatch.setattr(training_plan, "datetime", Now)

    set_day(24)
    return set_day


def call(name: str, **args) -> dict:
    payload, ok = tools.run(next(s for s in tools.specs("app") if s.name == name), args, "s1", board=True)
    assert ok, payload
    return payload


def test_the_plan_is_found_again_in_a_new_conversation(built, on):
    """A strong player made a plan for two weeks, and "what is the plan for tomorrow" then got the path."""
    asked = "What is the plan for tomorrow?"
    assert direct.find(asked, None, "s1") is None  # there is none yet, so the coach says so
    kept = call("training_plan", title="Before your tournament", days=DAYS, starts="tomorrow")
    assert "Before your tournament:\n\n- **Friday 25 December** 30 minutes of hard tactics." in kept["under"]["text"]
    do = direct.find(asked, None, "s2")
    assert do == direct.Do("training_plan", {"tell": "tomorrow"})
    assert direct.run(do, None, "s2")[0]["says"] == "Tomorrow, Friday 25 December: 30 minutes of hard tactics."
    assert 'You made a plan with them, "Before your tournament".' in prompts.app_prompt()

    on(26)
    assert "Today: The Catalan, 45 minutes." in prompts.app_prompt()
    said = call("whats_next")
    assert (
        said["says"] == 'From your plan "Before your tournament". Today, Saturday 26 December: The Catalan, 45 minutes.'
    )
    assert [o["label"] for o in said["choices"]["options"]] == ["Start today's part", "Show me my path"]
    assert "Next:" in call("whats_next", path=True)["says"]
    on(29)
    assert call("training_plan")["says"] == 'Your plan "Before your tournament" ended on Sunday 27 December.'
    assert "Next:" in call("whats_next")["says"]


def test_one_that_repeats_goes_on(built, on):
    call("training_plan", title="Your week", days=DAYS, repeats=True)
    on(1, month=1)
    assert call("training_plan", tell="tomorrow")["says"] == "Tomorrow, Saturday 2 January: 30 minutes of hard tactics."
    assert call("training_plan")["plan"]["days"][0] == {"on": "2026-12-30", "what": DAYS[0]}


@pytest.mark.parametrize(
    ("args", "says"),
    [
        ({"days": ["a", " "]}, "one text for each day"),
        ({"days": ["a" * 301]}, "at most"),
        ({"days": ["a"], "starts": "monday"}, "`starts` is today"),
        ({"days": ["He works on forks"]}, "The player reads this"),
    ],
)
def test_what_is_wrong_with_a_plan_is_told(built, args, says):
    payload, ok = tools.run(next(s for s in tools.SPECS if s.name == "training_plan"), args, "s1", board=True)
    assert not ok and says in payload["error"]


def test_the_player_sees_what_is_kept_and_deletes_it(chat_client, on):
    state.add_memory("goal", "You want to reach 1300 rapid", "from the first talk")
    call("training_plan", title="Old", days=["Rest"])
    call("training_plan", title="New", days=DAYS)
    client = chat_client
    kept = client.get("/api/notes").json()
    assert (kept["plan"]["title"], len(kept["plan"]["days"]), kept["plan"]["today"]) == ("New", 3, "2026-12-24")
    [note] = kept["notes"]
    assert (note["kind"], note["text"]) == ("goal", "You want to reach 1300 rapid") and "evidence" not in note
    for one in (kept["plan"]["id"], note["id"]):
        assert client.delete(f"/api/notes/{one}").json() == {"ok": True}
        assert client.delete(f"/api/notes/{one}").status_code == 404
    assert client.get("/api/notes").json() == {"plan": None, "notes": []}  # and not the old one
    assert "You made a plan" not in prompts.app_prompt()

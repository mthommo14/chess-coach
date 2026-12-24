"""What Jev settles in a turn on the paid model: the checked answer, and a promise the app cannot keep."""

import pytest

from chess_coach.coach import jev, known, reread
from tests.test_openrouter import Fit, Number, ask, server, stream  # noqa: F401 - `server` is a fixture

FORK = next(k for k in known.questions() if k.question == "What is a fork?")


@pytest.fixture
def likely(monkeypatch):
    """How likely Jev finds a yes: what is set for the question, or 0.01."""
    monkeypatch.setenv("CHESS_COACH_JEV", "1")
    set_to = {known.ENGLISH: 1.0}

    async def decide(about, questions, *, what, http=None, patience=jev.PATIENCE):
        yes = {}
        for i, q in questions.items():
            told = q["instructions"] if isinstance(q["instructions"], dict) else {"question": q["instructions"]}
            named = told.get("known_question") or told.get("answers_the_question") or told.get("sentence")
            yes[i] = set_to.get(named or told["question"], 0.01)
        return jev.Decisions(yes)

    monkeypatch.setattr(jev, "decide", decide)
    return set_to


def text(events) -> str:
    return "".join(d["text"] for n, d in events if n == "text_delta")


def test_a_checked_answer_jev_is_sure_of_needs_no_slower_call(server, likely):  # noqa: F811
    client, replies, sent = server
    likely[FORK.question] = 0.95
    replies += [Number("0"), Fit("NO")]  # what the slower model would say, if anybody asked
    assert text(ask(client, "whats a fork then")) == FORK.answer
    assert len(replies) == 2 and not sent


def test_what_jev_is_not_sure_of_is_asked_as_before(server, likely):  # noqa: F811
    client, replies, sent = server
    likely[FORK.question] = 0.6
    number = known.questions().index(FORK) + 1
    replies += [Number(number), Fit("YES")]
    assert text(ask(client, "whats a fork then")) == FORK.answer
    assert not replies and not sent


def test_a_checked_answer_is_said_once_in_a_talk_and_then_the_coach_words_it(server, likely):  # noqa: F811
    client, replies, sent = server
    likely[FORK.question] = 0.95
    session = ask(client, "whats a fork then")[0][1]["session_id"]
    replies += [stream({"content": "Breathe out first."}), stream({"content": "One piece, two targets."})]
    likely[FORK.question] = 0.01
    ask(client, "how can i get a bit calmer before a round tomorrow", session)
    likely[FORK.question] = 0.95
    assert text(ask(client, "sorry, what was a fork again", session)) == "One piece, two targets."
    assert not replies and len(sent) == 2


def test_a_promise_the_app_cannot_keep_does_not_reach_the_player(server, likely):  # noqa: F811
    client, replies, _ = server
    likely["I've emailed you a list."] = 0.95
    replies.append(stream({"content": "Look at every check first. I've emailed you a list."}))
    assert text(ask(client, "how can i get a bit calmer before a round tomorrow")) == "Look at every check first."
    assert reread.BROKEN < 0.95

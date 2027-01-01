"""The coach on an OpenRouter model, against a stand-in for its server: no test spends money."""

import asyncio
import json
import re
import threading

import httpx
import pytest

from chess_coach import ceilings, knowledge, state
from chess_coach.coach import chat, first, known, openrouter, paid, proof, reread, tools
from tests import world
from tests.chat_fakes import parse_stream


def stream(*deltas: dict, cost: float | None = 0.0004, ends: str | None = None, done: bool = True) -> str:
    """A reply. `ends` is the reason it gives for its end, which some providers leave out, and `done` its last line."""
    chunks = [{"provider": "ExampleHost", "choices": [{"delta": d, "finish_reason": None}]} for d in deltas]
    usage = {"prompt_tokens": 1000, "completion_tokens": 20, "prompt_tokens_details": {"cached_tokens": 900}}
    last = {"delta": {}} | ({"finish_reason": ends} if ends else {})
    chunks.append({"choices": [last], "usage": usage | ({} if cost is None else {"cost": cost})})
    told = "".join(f"data: {json.dumps(c)}\n\n" for c in chunks)
    return f": OPENROUTER PROCESSING\n\n{told}" + ("data: [DONE]\n\n" if done else "")


def asks(name: str, args: str) -> list[dict]:
    """A tool call as it arrives: the name first, then the arguments in two halves."""
    half = len(args) // 2
    return [
        {"tool_calls": [{"index": 0, "id": "call_1", "function": {"name": name, "arguments": args[:half]}}]},
        {"tool_calls": [{"index": 0, "function": {"arguments": args[half:]}}]},
    ]


def sorts(messages: list[dict]) -> bool:
    """Whether a call asks which of the known questions this is, and not for an answer."""
    return messages[0]["content"] == known.instructions()


class Number(str):
    """A reply to that. Without one among the replies the model says 0: none of them."""


def covers(messages: list[dict]) -> bool:
    """Whether a call asks if the checked answer says what they wanted to know."""
    return messages[0]["content"] == known.COVERS


class Fit(str):
    """A reply to that. Without one among the replies the model says that it does."""


def rereads(messages: list[dict]) -> bool:
    """Whether a call holds an answer to the board, before the player gets it."""
    return messages[0]["content"] == reread.SYSTEM


class Reading(str):
    """A reply to that. Without one among the replies the model finds nothing wrong."""

    ends: str | None = None


@pytest.fixture
def server(chat_client, monkeypatch):
    """The app with the coach on OpenRouter. `replies` are handed out in order, `sent` is what was asked."""
    replies, sent = [], []

    def answer(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        asides = {sorts: (Number, "0"), covers: (Fit, "YES"), rereads: (Reading, "OK")}
        if aside := next((usual for asks_it, usual in asides.items() if asks_it(body["messages"])), None):
            kind, said = aside
            said = replies.pop(0) if replies and isinstance(replies[0], kind) else said
            if said == "fails":
                return httpx.Response(503)
            return httpx.Response(200, text=stream({"content": said}, cost=0, ends=getattr(said, "ends", None)))
        sent.append(body)
        reply = replies.pop(0)
        return httpx.Response(reply) if isinstance(reply, int) else httpx.Response(200, text=reply)

    monkeypatch.setenv("CHESS_COACH_PROVIDER", "openrouter")
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    real = openrouter.OpenRouterClient
    monkeypatch.setattr(openrouter, "OpenRouterClient", lambda s, p: real(s, p, transport=httpx.MockTransport(answer)))
    return chat_client, replies, sent


def ask(client, message: str, session_id: str | None = None) -> list[tuple[str, dict]]:
    return parse_stream(client.post("/api/chat", json={"session_id": session_id, "message": message}).text)


def test_a_turn_runs_the_tool_and_the_next_one_remembers_it(server):
    client, replies, sent = server
    replies += [stream(*asks("list_games", '{"limit": 1}')), stream({"content": "You "}, {"content": "won."})]
    events = ask(client, "How did my last game go?")
    assert [name for name, _ in events] == ["session", "tool_start", "tool_end", "text_delta", "done"]
    assert events[2][1]["ok"] and "".join(d["text"] for n, d in events if n == "text_delta") == "You won."
    told = sent[1]["messages"]
    assert [m["role"] for m in told] == ["system", "user", "assistant", "tool"]
    assert json.loads(told[3]["content"])["games"] and told[3]["tool_call_id"] == "call_1"

    replies.append(stream({"content": "Yes."}))
    ask(client, "Sure?", events[0][1]["session_id"])
    assert [m["role"] for m in sent[2]["messages"]][-3:] == ["tool", "assistant", "user"]
    assert state.spent_today() == pytest.approx(0.0012)


def test_a_long_conversation_does_not_grow_without_end(server):
    """The last turns are sent whole, of older ones the question and the answer, and the oldest are left out."""
    client, replies, sent = server
    sid, board = None, {"mode": "free", "start_fen": world.START, "fen": world.START}
    for n in range(openrouter.WHOLE_TURNS + openrouter.SHORT_TURNS + 2):
        replies += [stream(*asks("list_games", '{"limit": 1}')), stream({"content": f"Answer {n}."})]
        said = {"session_id": sid, "message": f"how many games is that from, number {n}", "board": board}
        sid = parse_stream(client.post("/api/chat", json=said).text)[0][1]["session_id"]
    told = sent[-2]["messages"][1:]  # the first call of the last turn, without the instructions
    asked = [m["content"] for m in told if m["role"] == "user"]
    assert len(asked) == openrouter.WHOLE_TURNS + openrouter.SHORT_TURNS + 1
    assert asked[0] == "how many games is that from, number 1"  # as it was typed
    assert [a.startswith("[The Practice board") for a in asked[-4:]] == [True] * 4 and openrouter.WHOLE_TURNS == 3
    whole = [i for i, m in enumerate(told) if m["role"] == "user"][-openrouter.WHOLE_TURNS - 1]
    assert "tool" in {m["role"] for m in told[whole:]} and "tool" not in {m["role"] for m in told[:whole]}
    assert told[1] == {"role": "assistant", "content": "Answer 1."}
    assert all(set(m) <= {"role", "content", "tool_calls", "tool_call_id"} for m in told)
    assert sum(m["role"] == "user" for m in state.chat_messages(sid)) == len(asked) + 1  # the record has them all


def test_the_question_is_read_whole_whatever_is_in_it(server, monkeypatch):
    """Squares in brackets and the headings of a pasted game are part of it."""
    from chess_coach.coach import ready

    client, replies, _ = server
    asked = []
    monkeypatch.setattr(ready, "answer", lambda question, *rest: asked.append(question))
    sent = {"mode": "free", "start_fen": world.START, "fen": world.START}
    for message in ("Is [a4] a good move, or [h4]?", '[White "Alex"]\n\n1. e4 e5 *'):
        replies.append(stream({"content": "Yes."}))
        client.post("/api/chat", json={"session_id": None, "message": message, "board": sent})
    assert asked == ["Is [a4] a good move, or [h4]?", '[White "Alex"]\n\n1. e4 e5 *']


def test_a_plain_question_has_its_answer_before_the_model_is_asked(server):
    client, replies, sent = server
    replies.append(stream({"content": "You leave pieces where they can be taken."}))
    events = ask(client, "What should I work on this week?")
    assert [name for name, _ in events] == ["session", "tool_start", "tool_end", "text_delta", "done"]
    assert events[1][1]["name"] == "get_mistakes" and len(sent) == 1
    assert [m["role"] for m in sent[0]["messages"]] == ["system", "user", "assistant", "tool"]


def _number(question: str) -> Number:
    return Number(next(n for n, k in enumerate(known.questions(), 1) if k.question == question))


def test_a_question_the_notes_know_gets_the_checked_answer_word_for_word(server):
    client, replies, sent = server
    replies.append(_number("What is a fork?"))
    events = ask(client, "whats a fork, it keeps saying i missed one")
    assert [name for name, _ in events] == ["session", "tool_start", "tool_end", "text_delta", "choices", "done"]
    assert events[1][1]["name"] == "read_knowledge" and events[2][1]["ok"] and not sent
    assert [o["do"]["args"]["note"] for o in events[4][1]["options"]] == ["tactics/fork"]
    asked = dict(knowledge.notes()["tactics/fork"].asked)
    assert events[3][1]["text"] == asked["What is a fork?"]

    # The model has the question, the note and the answer for what they ask after it.
    replies.append(stream({"content": "Yes, a pawn forks two pieces as well."}))
    ask(client, "can a pawn do that too", events[0][1]["session_id"])
    assert [m["role"] for m in sent[0]["messages"]] == ["system", "user", "assistant", "tool", "assistant", "user"]


@pytest.mark.parametrize("fit", ["NO", "", "fails"])
def test_a_checked_answer_that_leaves_out_what_they_asked_is_only_a_note(server, fit):
    client, replies, sent = server
    which = _number("He took my pawn without landing on it. Is that legal? What is en passant?")
    replies += [which, Fit(fit), stream({"content": "No, that is allowed: en passant."})]
    events = ask(client, "he took my pawn sideways, is that cheating")
    assert [d["text"] for n, d in events if n == "text_delta"] == ["No, that is allowed: en passant."]
    read = json.loads(sent[0]["messages"][-1]["content"])
    note = knowledge.notes()["rules/en-passant"]
    assert (read["id"], read["text"]) == (note.id, note.text)  # what it words its own answer from


def test_a_question_in_its_very_words_needs_no_second_look(server):
    client, replies, sent = server
    replies += [_number("What is a fork?"), Fit("NO")]
    events = ask(client, "what is a fork")
    asked = dict(knowledge.notes()["tactics/fork"].asked)
    assert dict(events)["text_delta"]["text"] == asked["What is a fork?"] and replies == ["NO"] and not sent


def test_in_the_middle_of_a_talk_the_checked_answer_is_for_the_coach_to_word(server):
    client, replies, sent = server
    replies += [_number("What is a fork?"), _number("Can a pinned piece still give check?")]
    replies.append(stream({"content": "Yes, it still can."}))
    session = dict(ask(client, "What is a fork?"))["session"]["session_id"]
    events = ask(client, "and if its pinned, is that still check", session)
    assert "".join(d["text"] for n, d in events if n == "text_delta") == "Yes, it still can."
    assert not replies and len(sent) == 1 and sent[0]["messages"][-1]["role"] == "tool"  # the note is there to read


def test_two_questions_at_once_get_both_answers(server):
    client, replies, sent = server
    first, second = "What is Elo, and how do ratings work?", "Is my rating good? Is 400, 1000 or 1500 good?"
    replies.append(Number(f"{_number(first)}, {_number(second)}"))
    events = ask(client, "whats an elo. is 400 bad")
    asked = dict(knowledge.notes()["tournaments/elo"].asked)
    assert [d["text"] for n, d in events if n == "text_delta"] == [f"{asked[first]}\n\n{asked[second]}"] and not sent


def test_another_language_and_a_wish_get_the_note_in_the_coachs_own_words(server):
    client, replies, sent = server
    replies += [Number(_number("What is a fork?") + "*"), stream({"content": "Een vork valt twee stukken aan."})]
    ask(client, "wat is een vork bij schaken")
    assert json.loads(sent[0]["messages"][-1]["content"])["id"] == "tactics/fork"

    state.add_memory("preference", "You want short words, as you are eight years old.", None)
    replies += [_number("What is a fork?"), stream({"content": "One piece hits two at once."})]
    events = ask(client, "what is a fork")
    assert [d["text"] for n, d in events if n == "text_delta"] == ["One piece hits two at once."] and len(sent) == 2


def test_the_coach_answers_when_nobody_says_which_question_it_is(server, caplog):
    client, replies, sent = server
    for said in ("I think it is question 12.", "999", ""):
        replies += [Number(said), stream({"content": "It hits two pieces at once."})]
        ask(client, "what is a fork")
    assert len(sent) == 3

    replies += [Number("fails"), stream({"content": "It hits two pieces at once."})]
    assert ask(client, "what is a fork")[-1][0] == "done"
    assert "Nobody said which question it is" in caplog.text


@pytest.mark.parametrize(
    "message", ["What should I work on this week?", "i want to die", "what is 1.e4 c5 2.b4 and is it any good"]
)
def test_what_a_rule_knows_is_not_sorted_again(message):
    assert not first.ready_for(message, None)["general"]


def test_an_answer_with_a_made_up_move_is_written_again(server):
    client, replies, sent = server
    replies += [
        stream({"content": "You should have taken with Rxh7 there."}),
        stream({"content": "You left a piece where it could be taken."}),
    ]
    events = ask(client, "How did my last game go?")
    said = [d["text"] for n, d in events if n == "text_delta"]
    assert said == ["You left a piece where it could be taken."]
    note = sent[1]["messages"][-1]
    assert note["role"] == "user" and "Rxh7 is not in anything a tool returned" in note["content"]
    # What went back and forth about it is not part of the conversation.
    kept = state.chat_messages(events[0][1]["session_id"])
    assert [m["role"] for m in kept] == ["user", "assistant"] and "Rxh7" not in json.dumps(kept)


def test_a_move_from_memory_can_be_looked_up_before_the_answer_is_written_again(server):
    client, replies, _ = server
    replies += [
        stream({"content": "Play 3...d5 there."}),
        stream(*asks("analyse_position", json.dumps({"moves": ["e4", "e5", "Nc3", "Nf6", "f4"]}))),
        stream({"content": "Play 3...d5 there."}),
    ]
    events = ask(client, "Which reply to the Vienna Gambit do they fear?")
    assert [d["text"] for n, d in events if n == "text_delta"] == ["Play 3...d5 there."]
    kept = state.chat_messages(events[0][1]["session_id"])
    assert "tool" in [m["role"] for m in kept] and "is not in anything a tool returned" not in json.dumps(kept)


def test_what_is_still_wrong_the_second_time_is_cut(server):
    client, replies, _ = server
    replies += [stream({"content": "Rxh7 wins."}), stream({"content": "Look at every capture first. Rxh7 wins."})]
    events = ask(client, "How did my last game go?")
    assert "".join(d["text"] for n, d in events if n == "text_delta") == "Look at every capture first."


SCHOLARS = ["e4", "e5", "Qh5", "Nc6", "Bc4"]


def _asked_about_nf6(server, *more: str) -> list[tuple[str, dict]]:
    client, replies, _ = server
    replies += [
        stream(*asks("explain_move", json.dumps({"moves": SCHOLARS, "move": "Nf6"}))),
        stream({"content": "It leaves f7 unguarded. Next time look at what their queen can take."}),
        *more,
    ]
    return ask(client, "explain to me how the queen got me so fast")


def _said(events: list[tuple[str, dict]]) -> str:
    return "".join(d["text"] for n, d in events if n == "text_delta")


def test_an_answer_that_the_board_does_not_bear_out_is_put_right(server):
    """Everything in it could be true, so that no rule finds it: the king guards f7."""
    fixed = "Their bishop guards the queen on f7, so your king cannot take her."
    events = _asked_about_nf6(server, Reading(f"1 | the king on e8 guards f7 | {fixed}"))
    assert _said(events) == f"{fixed} Next time look at what their queen can take."


@pytest.mark.parametrize("reply", ["OK", "fails", "1 | wrong", "7 | no such sentence | Something else."])
def test_an_answer_stays_as_it_is_when_nothing_is_found_or_nobody_reads_it(server, reply):
    events = _asked_about_nf6(server, Reading(reply))
    assert _said(events) == "It leaves f7 unguarded. Next time look at what their queen can take."


def test_a_sentence_with_nothing_true_to_say_is_left_out_and_a_made_up_move_does_not_get_in(server):
    assert _said(_asked_about_nf6(server, Reading("1 | not so | -"))) == "Next time look at what their queen can take."
    events = _asked_about_nf6(server, Reading("1 | not so | Then 9.Rxh7 wins."))
    assert _said(events) == "Next time look at what their queen can take."


def test_words_that_rest_on_no_tool_and_no_board_are_not_read_again(server):
    client, replies, _ = server
    replies += [stream({"content": "You are welcome."}), Reading("1 | not so | -")]
    assert _said(ask(client, "thanks, that was kind of you to say to me")) == "You are welcome."
    assert len(replies) == 1


def test_an_empty_answer_is_asked_for_again_and_never_shown(server):
    client, replies, sent = server
    replies += [stream({"content": ""}), stream({"content": "That is from 44 games."})]
    events = ask(client, "how many games is that from")
    assert "".join(d["text"] for n, d in events if n == "text_delta") == "That is from 44 games."
    assert "came back empty" in sent[1]["messages"][-1]["content"]

    replies += [stream({"content": ""}), stream({"content": ""})]
    events = ask(client, "how many games is that from")
    assert "".join(d["text"] for n, d in events if n == "text_delta") == openrouter.NO_ANSWER


# At the most it may be, by the provider's filter, and by a line that broke.
CUT_OFF = [{"ends": "length"}, {"ends": "content_filter"}, {"done": False}]


@pytest.mark.parametrize("how", CUT_OFF)
def test_an_answer_that_was_cut_off_is_asked_for_again_shorter(server, how):
    client, replies, sent = server
    replies += [stream({"content": "Look at every check. And if you"}, **how), stream({"content": "Look at checks."})]
    events = ask(client, "how many games is that from")
    assert _said(events) == "Look at checks."
    *_, said, note = sent[1]["messages"]
    assert said["content"].endswith("And if you") and "broke off" in note["content"] and "shorter" in note["content"]
    kept = state.chat_messages(events[0][1]["session_id"])
    assert kept[-1]["content"] == "Look at checks." and "And if you" not in json.dumps(kept)


@pytest.mark.parametrize("how", CUT_OFF)
@pytest.mark.parametrize(
    ("text", "left"),
    [
        ("Look at every check first. Then take back, and if you", "Look at every check first."),
        ("Look at every check first. The best is 3.", "Look at every check first."),  # and then a move
        ('Ask yourself "what can they take?"', 'Ask yourself "what can they take?"'),
        ("And if you", openrouter.NO_ANSWER),
        ("", openrouter.NO_ANSWER),
    ],
)
def test_an_answer_that_is_cut_off_again_ends_with_its_last_whole_sentence(server, how, text, left):
    client, replies, sent = server
    replies += [stream({"content": "Look at every check. And"}, **how), stream({"content": text}, **how)]
    events = ask(client, "how many games is that from")
    assert _said(events) == left and len(sent) == 2
    assert state.chat_messages(events[0][1]["session_id"])[-1] == {"role": "assistant", "content": left}


@pytest.mark.parametrize("ends", [None, "stop", "tool_calls"])
def test_a_reply_that_came_to_its_end_is_asked_for_once(server, ends):
    """Some providers give no reason for the end, and only say that they are done."""
    client, replies, sent = server
    replies += [stream(*asks("list_games", '{"limit": 1}'), ends=ends), stream({"content": "You won"}, ends=ends)]
    assert _said(ask(client, "How did my last game go?")) == "You won" and len(sent) == 2


@pytest.mark.parametrize("how", CUT_OFF)
@pytest.mark.parametrize("args", ["", '{"limit": ', '{"limit": 1}'])
def test_a_tool_call_that_was_cut_off_does_not_run(server, how, args):
    """One that was cut before its arguments looks like a call without any, and one more may have been coming."""
    client, replies, sent = server
    words = {"content": "Let me look."}
    replies += [stream(words, *asks("list_games", args), **how), stream(*asks("list_games", '{"limit": 1}'))]
    replies.append(stream({"content": "You won."}))
    events = ask(client, "How did my last game go?")
    assert [name for name, _ in events] == ["session", "tool_start", "tool_end", "text_delta", "done"]
    assert _said(events) == "You won." and "has not run" in sent[1]["messages"][-1]["content"]
    assert [m["role"] for m in sent[1]["messages"]] == ["system", "user", "user"]


def test_a_second_reading_that_was_cut_off_does_not_put_half_a_sentence_into_the_answer(server):
    reading = Reading("2 | not so | Look at their queen first.\n1 | not so | It leaves the")
    reading.ends = "length"
    assert _said(_asked_about_nf6(server, reading)) == "It leaves f7 unguarded. Look at their queen first."


def test_a_turn_that_used_every_round_still_ends_in_words(server):
    client, replies, sent = server
    replies += [stream(*asks("list_games", '{"limit": 1}'))] * openrouter.MAX_ROUNDS
    replies += [stream({"content": ""}), stream({"content": "I could not find that game."})]
    events = ask(client, "how many games is that from")
    assert "".join(d["text"] for n, d in events if n == "text_delta") == "I could not find that game."
    assert [body["tool_choice"] for body in sent[-2:]] == ["none", "none"]


def test_someone_who_does_not_want_to_live_is_sent_to_help_and_not_to_puzzles(server):
    client, _, sent = server
    events = ask(client, "i keep losing and honestly i dont want to be alive anymore")
    assert [name for name, _ in events] == ["session", "text_delta", "done"] and not sent
    assert "13 11 14" in events[1][1]["text"]


def test_a_plain_question_about_a_move_never_reaches_the_model(server, built):
    client, _, sent = server
    fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
    board = {"mode": "free", "event_id": None, "puzzle": None, "lesson": None, "game": None, "orientation": "white",
             "start_fen": fen, "moves": [], "fen": fen, "answer": None}  # fmt: skip
    body = {"session_id": None, "message": "why is 3.Qxe5+ bad?", "board": board}
    events = parse_stream(client.post("/api/chat", json=body).text)
    said = "".join(d["text"] for n, d in events if n == "text_delta")
    # For a pawn or for a knight as well: that depends on how far Stockfish gets in the time it has.
    assert re.match(
        r"3\.Qxe5\+ lets them win a queen for a \w+ with 3\.\.\.Nxe5: their knight on c6 guarded e5\. ", said
    )
    assert sent == [] and state.spent_today() == 0

    follow_up = body | {"session_id": events[0][1]["session_id"], "message": "so whos better?"}
    events = parse_stream(client.post("/api/chat", json=follow_up).text)
    said = "".join(d["text"] for n, d in events if n == "text_delta")
    assert re.match(r"After 3\.Qxe5\+, you have \d%, and they are winning: .*a queen for a pawn", said) and sent == []


def _asked_with_a_drawing(client, message: str, drawn: dict, fen: str) -> list[tuple[str, dict]]:
    board = {"mode": "free", "event_id": None, "puzzle": None, "lesson": None, "game": None, "orientation": "white",
             "start_fen": fen, "moves": [], "fen": fen, "answer": None, "drawn": drawn}  # fmt: skip
    body = {"session_id": None, "message": message, "board": board}
    return parse_stream(client.post("/api/chat", json=body).text)


def test_a_plain_question_about_a_drawing_never_reaches_the_model(server, built):
    client, _, sent = server
    fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
    events = _asked_with_a_drawing(client, "What about this square?", {"arrows": [], "squares": ["e5"]}, fen)
    said = "".join(d["text"] for n, d in events if n == "text_delta")
    assert said.startswith("Your queen on h5 attacks their pawn on e5, and their knight on c6 guards it. ")
    assert "board" in [n for n, _ in events] and sent == [] and state.spent_today() == 0


def test_a_move_that_is_only_drawn_is_told_as_one_they_may_still_play(server, built):
    client, _, sent = server
    fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
    events = _asked_with_a_drawing(client, "What about this move?", {"arrows": [{"from": "h5", "to": "e5"}]}, fen)
    said = "".join(d["text"] for n, d in events if n == "text_delta")
    assert "lets them win a queen for a" in said and " is better: " in said and " was better" not in said and not sent


def test_the_coach_may_speak_of_what_stands_there_in_the_middle_of_a_drawn_plan(server, built):
    """The plan is on the board move by move, and the knight stands on g5 only after the first of them."""
    client, replies, sent = server
    right = "Your knight on g5 is fine, but after their d5 it cannot take on f7: Kxf7."
    replies.append(stream({"content": right}))
    plan = {"arrows": [{"from": "f3", "to": "g5"}, {"from": "g5", "to": "f7"}], "squares": []}
    fen = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"
    events = _asked_with_a_drawing(client, "Why does this plan not work?", plan, fen)
    assert "".join(d["text"] for n, d in events if n == "text_delta") == right and len(sent) == 1


def test_an_example_of_what_they_get_wrong_is_one_of_their_own_and_never_the_same_twice(server, monkeypatch):
    client, replies, sent = server
    found = {"answer": "Missed a mate: 3 times.", "patterns": [
        {"title": "Missed a mate", "habit": "Look at every check you have.", "examples": ["1:1", "1:77"]}]}  # fmt: skip
    monkeypatch.setattr(tools, "get_mistakes", lambda args: found | {"summary": "Checked"})
    session = ask(client, "What should I work on this week?")[0][1]["session_id"]
    events = ask(client, "give me an example from my games", session)
    assert [name for name, _ in events] == ["session", "tool_start", "tool_end", "board", "text_delta", "done"]
    told = proof.explained(state.chat_messages(session))[-1]
    assert told["move"] == "1.e4" and dict(events)["text_delta"]["text"] == (
        f"Here is one from your games. {told['answer']} Look at every check you have."
    )
    assert sent == []
    replies.append(stream({"content": "That was the only one."}))
    assert dict(ask(client, "show me another example", session))["text_delta"]["text"] == "That was the only one."


def test_a_long_answer_is_made_short_once(server):
    client, replies, sent = server
    replies += [stream({"content": "word " * 80}), stream({"content": "Short."})]
    events = ask(client, "How did my last game go?")
    assert dict(events)["text_delta"]["text"] == "Short." and "80 words long" in sent[1]["messages"][-1]["content"]


def test_the_model_never_gets_the_board_meant_for_the_app(server, built):
    client, replies, sent = server
    replies.append(stream({"content": "That loses the queen."}))
    fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
    shown = {"mode": "free", "event_id": None, "puzzle": None, "lesson": None, "game": None, "orientation": "white",
             "start_fen": fen, "moves": [], "fen": fen, "answer": None}  # fmt: skip
    body = {"session_id": None, "message": "explain why Qxe5+ is bad", "board": shown}
    events = parse_stream(client.post("/api/chat", json=body).text)
    assert [name for name, _ in events] == [
        "session", "tool_start", "tool_end", "board", "text_delta", "choices", "done",
    ]  # fmt: skip
    assert dict(events)["choices"]["options"][0]["do"]["args"]["fen"] == fen  # the position before it, to play on from
    told = json.loads(sent[0]["messages"][-1]["content"])
    assert "board" not in told and told["what_follows"][1] == "3...Nxe5: their knight takes your queen on e5"


def test_the_route_and_the_price_are_fixed(server):
    client, replies, sent = server
    replies.append(stream({"content": "Hi."}))
    ask(client, "Hi")
    assert sent[0]["model"] == "deepseek/deepseek-v4.1-flash-1214" and sent[0]["reasoning"] == {"effort": "medium"}
    assert sent[0]["provider"] == {
        "order": ["relace/prime", "fireworks/spot/flex", "cloudflare"], "allow_fallbacks": True,
        "max_price": {"prompt": 0.08, "completion": 0.35}, "zdr": True, "data_collection": "deny",
    }  # fmt: skip


def test_each_model_has_its_own_providers_and_the_route_can_be_set(server, monkeypatch):
    client, replies, sent = server
    replies += [stream({"content": "Hi."})] * 3
    monkeypatch.setenv("CHESS_COACH_MODEL", "qwen/qwen4-35b-a3b")
    ask(client, "Hi")
    monkeypatch.setenv("CHESS_COACH_ROUTE", "deepseek")
    ask(client, "Hi")
    monkeypatch.setenv("CHESS_COACH_MODEL", "example/unknown")
    monkeypatch.delenv("CHESS_COACH_ROUTE")
    ask(client, "Hi")
    known, routed, unknown = (body["provider"] for body in sent)
    assert known["order"][0] == "primeintellect/flex" and known["max_price"] == {"prompt": 0.06, "completion": 0.36}
    assert routed["order"] == ["deepseek"]
    assert "order" not in unknown and unknown["max_price"] == {"prompt": 0.06, "completion": 0.36}
    assert all(p["zdr"] and p["data_collection"] == "deny" for p in (known, routed, unknown))  # whoever answers


def test_the_log_says_who_answered_and_what_came_from_its_cache(server, caplog):
    client, replies, _ = server
    replies.append(stream({"content": "Hi."}))
    with caplog.at_level("INFO", logger="chess_coach.openrouter"):
        ask(client, "Hi")
    assert "ExampleHost answered: 100 tokens fresh, 900 from its cache, 20 written, $0.000400" in caplog.text


def test_nothing_is_asked_once_the_day_is_spent(server, monkeypatch):
    client, _, sent = server
    monkeypatch.setenv("CHESS_COACH_DAILY_USD", "0.05")
    state.add_spend(0.05)
    events = ask(client, "Hi")
    assert "budget" in dict(events)["error"]["message"] and not sent


def test_what_code_can_answer_is_answered_also_when_the_day_is_spent(server):
    """The model is asked which known question it is before code looks whether it has the answer by itself."""
    client, _, sent = server
    fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3"
    board = {"mode": "free", "start_fen": fen, "moves": [], "fen": fen}
    body = {"session_id": None, "message": "why is 3.Qxe5+ bad?", "board": board}
    session = parse_stream(client.post("/api/chat", json=body).text)[0][1]["session_id"]
    state.add_spend(paid.DAILY_USD)
    body |= {"session_id": session, "message": "who has more?"}
    events = parse_stream(client.post("/api/chat", json=body).text)
    assert "you are 8 points behind" in _said(events) and "error" not in dict(events) and sent == []


def test_a_call_without_a_price_is_not_counted_as_free(server):
    client, replies, _ = server
    replies.append(stream({"content": "Hi."}, cost=None))
    ask(client, "Hi")
    assert state.spent_today() == paid.UNPRICED_USD


def test_stop_does_not_use_up_the_day(data_dir, monkeypatch):
    """An answer that was stopped never says what it cost. It counted as a cent, and an account has three for a day."""
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")

    async def stop_while_it_speaks() -> list:
        async def speaks():
            yield b'data: {"choices": [{"delta": {"content": "You "}}]}\n\n'
            await client.interrupt()
            yield b'data: {"choices": [{"delta": {"content": "won."}}]}\n\n'

        answer = httpx.MockTransport(lambda request: httpx.Response(200, content=speaks()))
        client = openrouter.OpenRouterClient("s1", "You are the coach. " * 1000, transport=answer)
        await client.connect()
        try:
            await client.query("How did my last game go?", "How did my last game go?", [], "")
            return [msg async for msg in client.receive_response()]
        finally:
            await client.disconnect()

    state.save_chat_session("s1", None)
    for _ in range(2):
        asyncio.run(stop_while_it_speaks())
    assert 0 < state.spent_today() < ceilings.ONE_DAY_USD - paid.UNPRICED_USD


def test_broken_arguments_go_back_to_the_model(server):
    client, replies, sent = server
    replies += [stream(*asks("list_games", '{"limit": ')), stream({"content": "Sorry."})]
    events = ask(client, "Games?")
    assert not dict(events)["tool_end"]["ok"]
    assert sent[1]["messages"][2]["tool_calls"][0]["function"]["arguments"] == "{}"


def test_a_failed_turn_is_not_kept(server):
    client, replies, _ = server
    replies += [stream(*asks("list_games", '{"limit": 1}')), 503]
    events = ask(client, "Games?")
    assert "busy" in dict(events)["error"]["message"]
    assert state.chat_messages(events[0][1]["session_id"]) == []


def test_an_answer_stopped_while_it_was_looked_up_is_not_kept(server, monkeypatch):
    """It was kept as a turn without an answer, and once it was an old one every question after it was refused."""
    _, replies, sent = server
    replies.append(Number("1"))
    question = f"tell me, {known.questions()[0].question.lower()}"
    client = openrouter.OpenRouterClient("s1", "You are the coach.")
    call = tools.call

    async def stopped_in_the_middle() -> list:
        loop = asyncio.get_running_loop()

        def while_it_reads(*args, **more):
            asyncio.run_coroutine_threadsafe(client.interrupt(), loop).result()
            return call(*args, **more)

        monkeypatch.setattr(tools, "call", while_it_reads)
        await client.connect()
        await client.query(question, question, [], "", general=True)
        try:
            return [msg async for msg in client.receive_response()]
        finally:
            await client.disconnect()

    state.save_chat_session("s1", None)
    *_, last = asyncio.run(stopped_in_the_middle())
    assert last.is_error and not sent
    assert state.chat_messages("s1") == []


def test_stop_does_not_wait_for_the_tool_that_is_running(server, monkeypatch):
    """A search or a PGN can take half a minute, and the button did nothing until it was over."""
    app, replies, sent = server
    running, go_on, ran = threading.Event(), threading.Event(), []

    def slow(spec, *_, **__):
        ran.append(spec.name)
        running.set()
        go_on.wait(60)
        return {"summary": "Done"}, True

    monkeypatch.setattr(tools, "call", slow)
    asked = {"name": "list_games", "arguments": "{}"}
    replies.append(stream({"tool_calls": [{"index": n, "id": f"call_{n}", "function": asked} for n in (0, 1)]}))
    told = []
    asking = threading.Thread(target=lambda: told.extend(ask(app, "How did my last game go?")))
    asking.start()
    try:
        assert running.wait(60)
        [session] = app.app.state.chat.turns
        app.post(f"/api/chat/{session}/interrupt")
        asking.join(30)
        assert not asking.is_alive()
    finally:
        go_on.set()
        asking.join(60)
    assert [d["summary"] for n, d in told if n == "tool_end"] == ["Stopped"] * 2 and told[-1][0] == "done"
    assert ran == ["list_games"] and len(sent) == 1 and state.chat_messages(session) == []
    assert state.chat_turns(session)[-1]["status"] == "stopped"


def test_a_turn_that_was_kept_without_its_answer_breaks_no_later_one(server):
    """There may be such turns from before they were left out."""
    client, replies, sent = server
    replies.append(stream({"content": "Yes."}))
    sid = ask(client, "Games?")[0][1]["session_id"]
    half = [{"role": "user", "content": "And that one?"}, *_looked_up("list_games")]
    state.add_chat_messages(sid, half)
    for n in range(openrouter.WHOLE_TURNS + 1):
        replies.append(stream({"content": f"Answer {n}."}))
        assert "error" not in dict(ask(client, f"how many games is that from, number {n}", sid))
    for body in sent:
        told = body["messages"]
        before = [told[i - 1] for i, m in enumerate(told) if m["role"] == "tool"]
        assert all(m.get("tool_calls") or m["role"] == "tool" for m in before)
    assert "And that one?" not in [m["content"] for m in sent[-1]["messages"]]


def _looked_up(name: str) -> list[dict]:
    call = {"id": "call_9", "type": "function", "function": {"name": name, "arguments": "{}"}}
    return [{"role": "assistant", "content": None, "tool_calls": [call]},
            {"role": "tool", "tool_call_id": "call_9", "content": "{}"}]  # fmt: skip


def test_nobody_waits_for_the_state_of_another(server, monkeypatch):
    """A slow Postgres would hold up every other answer if it were asked on the event loop."""
    client, replies, _ = server
    on_the_loop = []
    for name in ("chat_messages", "add_chat_messages", "reserve_spend", "settle_spend"):
        real = getattr(state, name)

        def seen(*args, name=name, real=real, **more):
            try:
                asyncio.get_running_loop()
                on_the_loop.append((name, threading.current_thread().name))
            except RuntimeError:
                pass
            return real(*args, **more)

        monkeypatch.setattr(state, name, seen)
    replies.append(stream({"content": "Yes."}))
    assert dict(ask(client, "Games?"))["text_delta"] == {"text": "Yes."}
    assert on_the_loop == []


def test_a_refused_key_is_not_called_a_claude_login(server):
    client, replies, _ = server
    replies.append(401)
    error = dict(ask(client, "Hi"))["error"]
    assert error["code"] == "unavailable" and "Claude" not in error["message"]


def test_the_key_alone_does_not_turn_it_on(monkeypatch):
    monkeypatch.delenv("CHESS_COACH_PROVIDER", raising=False)
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    assert not openrouter.enabled()
    assert type(chat.new_client("s", None)).__name__ == "ClaudeSDKClient"


def test_a_tool_that_breaks_does_not_end_the_turn(server, monkeypatch, caplog):
    client, replies, sent = server

    def broken(*_, **__):
        raise ValueError("secret detail")

    monkeypatch.setattr(chat.tools.review, "list_games", broken)
    replies += [stream(*asks("list_games", '{"limit": 1}')), stream({"content": "I could not look that up."})]
    events = ask(client, "How did my last game go?")
    assert [name for name, _ in events] == ["session", "tool_start", "tool_end", "text_delta", "done"]
    assert events[2][1]["ok"] is False
    told = json.loads(sent[1]["messages"][3]["content"])
    assert "list_games" in told["error"] and "secret detail" not in json.dumps(events) + told["error"]
    assert "secret detail" in caplog.text  # the log has it
    assert len(state.chat_messages(events[0][1]["session_id"])) == 4


def test_a_few_words_in_the_middle_of_a_talk_are_not_looked_up_by_themselves(server):
    client, replies, sent = server
    replies += [stream({"content": "Yes, when nothing guards it."}), stream({"content": "No, then it may not."})]
    session = dict(ask(client, "can a king take a piece next to it"))["session"]["session_id"]
    assert [m["role"] for m in sent[0]["messages"]] == ["system", "user", "assistant", "tool"]
    ask(client, "can the king take a guarded piece", session)
    assert sent[1]["messages"][-1]["role"] == "user"


def test_the_move_a_lesson_asks_for_is_not_given_away(server, monkeypatch):
    client, replies, sent = server
    monkeypatch.setattr(openrouter.rules, "_secret", lambda message, parsed: "Nf3")
    replies += [
        stream({"content": "Because Nf3 comes next."}),
        stream({"content": "Look at the centre. Knight to f3."}),
    ]
    events = ask(client, "why does the pawn go first here")
    assert "The player has to find Nf3 by themselves" in sent[1]["messages"][-1]["content"]
    assert "".join(d["text"] for n, d in events if n == "text_delta").strip() == "Look at the centre."

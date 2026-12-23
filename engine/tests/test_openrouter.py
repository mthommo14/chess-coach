"""The coach on an OpenRouter model, against a stand-in for its server: no test spends money."""

import json

import httpx
import pytest

from chess_coach import state
from chess_coach.coach import chat, openrouter
from tests.chat_fakes import parse_stream


def stream(*deltas: dict, cost: float | None = 0.0004) -> str:
    chunks = [{"choices": [{"delta": d}]} for d in deltas]
    usage = {"prompt_tokens": 1000, "completion_tokens": 20, "prompt_tokens_details": {"cached_tokens": 900}}
    chunks.append({"choices": [{"delta": {}}], "usage": usage | ({} if cost is None else {"cost": cost})})
    return ": OPENROUTER PROCESSING\n\n" + "".join(f"data: {json.dumps(c)}\n\n" for c in chunks) + "data: [DONE]\n\n"


def asks(name: str, args: str) -> list[dict]:
    """A tool call as it arrives: the name first, then the arguments in two halves."""
    half = len(args) // 2
    return [
        {"tool_calls": [{"index": 0, "id": "call_1", "function": {"name": name, "arguments": args[:half]}}]},
        {"tool_calls": [{"index": 0, "function": {"arguments": args[half:]}}]},
    ]


@pytest.fixture
def server(chat_client, monkeypatch):
    """The app with the coach on OpenRouter. `replies` are handed out in order, `sent` is what was asked."""
    replies, sent = [], []

    def answer(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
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
    assert [name for name, _ in events] == ["session", "tool_start", "tool_end", "text_delta", "text_delta", "done"]
    assert events[2][1]["ok"] and "".join(d["text"] for n, d in events if n == "text_delta") == "You won."
    told = sent[1]["messages"]
    assert [m["role"] for m in told] == ["system", "user", "assistant", "tool"]
    assert json.loads(told[3]["content"])["games"] and told[3]["tool_call_id"] == "call_1"

    replies.append(stream({"content": "Yes."}))
    ask(client, "Sure?", events[0][1]["session_id"])
    assert [m["role"] for m in sent[2]["messages"]][-3:] == ["tool", "assistant", "user"]
    assert state.spent_today() == pytest.approx(0.0012)


def test_the_route_and_the_price_are_fixed(server):
    client, replies, sent = server
    replies.append(stream({"content": "Hi."}))
    ask(client, "Hi")
    assert sent[0]["model"] == "qwen/qwen4-35b-a3b" and sent[0]["reasoning"] == {"effort": "medium"}
    assert sent[0]["provider"] == {
        "order": ["primeintellect/flex", "alibaba"], "allow_fallbacks": True, "max_price": openrouter.MAX_PRICE,
    }  # fmt: skip


def test_nothing_is_asked_once_the_day_is_spent(server, monkeypatch):
    client, _, sent = server
    monkeypatch.setenv("CHESS_COACH_DAILY_USD", "0.05")
    state.add_spend(0.05)
    events = ask(client, "Hi")
    assert "budget" in dict(events)["error"]["message"] and not sent


def test_a_call_without_a_price_is_not_counted_as_free(server):
    client, replies, _ = server
    replies.append(stream({"content": "Hi."}, cost=None))
    ask(client, "Hi")
    assert state.spent_today() == openrouter.UNPRICED_USD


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


def test_a_refused_key_is_not_called_a_claude_login(server):
    client, replies, _ = server
    replies.append(401)
    error = dict(ask(client, "Hi"))["error"]
    assert error["code"] == "unavailable" and "Claude" not in error["message"]


def test_the_key_alone_does_not_turn_it_on(monkeypatch):
    monkeypatch.delenv("CHESS_COACH_PROVIDER", raising=False)
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    assert not openrouter.enabled()
    assert type(chat.new_client("s", False)).__name__ == "ClaudeSDKClient"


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

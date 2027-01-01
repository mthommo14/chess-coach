"""The coach on a model from OpenRouter, for where there is no Claude login (the hosted site).

`OpenRouterClient` stands where `ClaudeSDKClient` does and hands out messages of the same shape, so the chat, its
events and the evals do not know which one is talking. It uses the same tools and the same instructions.

Every call costs money, so a day has a ceiling (CHESS_COACH_DAILY_USD): the most a call can cost is set aside before
it is made, and when the calls since midnight UTC leave no room for that, it is not made. Turned on with
CHESS_COACH_PROVIDER=openrouter, and never by the key alone.
"""

import asyncio
import collections
import contextlib
import dataclasses
import json
import logging
import os
import re
import time
import uuid
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from typing import Any

import httpx

from chess_coach import harness, state
from chess_coach.coach import board as practice
from chess_coach.coach import facts, known, paid, proof, ready, reread, stands, streams, tools, trace
from chess_coach.coach import first as rules
from chess_coach.coach.first import First, Ran
from chess_coach.coach.messages import (
    AssistantMessage,
    ResultMessage,
    TextBlock,
    ToolResultBlock,
    ToolUseBlock,
    UserMessage,
)
from chess_coach.coach.paid import OverBudgetError

log = logging.getLogger("chess_coach.openrouter")

URL = f"{paid.API}/chat/completions"
ANSWER = harness.step("answer")
DEFAULT_MODEL = ANSWER.setting("paid model")


@dataclass(frozen=True)
class Terms:
    """Who may answer for a model, in the order to ask them, and the most they may charge for a million tokens, in
    dollars. After the ones named OpenRouter takes any that is not dearer."""

    providers: str = ""
    prompt: float = 0.06
    completion: float = 0.36


# Nearly nine tenths of what we send comes from the provider's cache, so what counts is the price of that. Left to
# itself, OpenRouter took two providers that are cheap for fresh text and take hardly anything off for cached.
# The ones named here say in their own public terms that they neither keep nor train on what they are sent.
MODELS = {
    # Right more often than the one below: 74 of 100 held-out answers without a false statement, against 60. With the
    # answers from the notes and the second reading it is 88 (`evals/README.md`). Relace writes twice as fast as
    # Fireworks for nearly the same money, and one morning Fireworks was too slow for 48 second readings of 178 answers.
    DEFAULT_MODEL: Terms("relace/prime,fireworks/spot/flex,cloudflare", 0.08, 0.35),
    "qwen/qwen4-35b-a3b": Terms("primeintellect/flex,primeintellect/fp8"),
}
MAX_ROUNDS = ANSWER.count("rounds with tools")  # the last call has its tools off, so a turn always ends in words
MAX_TOKENS = ANSWER.count("tokens of a reply")
FEW_WORDS = 9
MOST_PROOFS = harness.step("check").count("times sent back")
WHOLE_TURNS = ANSWER.count("whole turns")
SHORT_TURNS = ANSWER.count("short turns")
NO_ANSWER = "I have no good answer to that. Ask it another way."
STOPPED = {"error": "The player pressed Stop.", "summary": "Stopped"}  # what a tool returned that nobody waited for
# The player asks for more than the short answer: it may then be longer.
MORE = re.compile(
    r"\b(in detail|more detail|explain (?:it |that )?(?:fully|properly)|teach me|walk me through|lesson)\b", re.I
)


def enabled() -> bool:
    return os.environ.get("CHESS_COACH_PROVIDER") == "openrouter"


def model() -> str:
    return os.environ.get("CHESS_COACH_MODEL") or DEFAULT_MODEL


def terms() -> Terms:
    return MODELS.get(model(), Terms())


def _tools() -> list[dict]:
    return [
        {"type": "function", "function": {"name": s.name, "description": s.description, "parameters": s.schema}}
        for s in tools.specs("app")
    ]


class OpenRouterClient:
    def __init__(self, session_id: str, system: str, transport: httpx.AsyncBaseTransport | None = None):
        self.session_id = session_id
        self.system = system
        self.usage = {"input_tokens": 0, "cache_read_input_tokens": 0, "output_tokens": 0}
        self.cost = 0.0
        self.providers: collections.Counter[str] = collections.Counter()  # who answered, and how many calls
        self.sent_back: list[tuple[str, str]] = []  # every answer the player did not get, and what was wrong with it
        self._transport = transport
        self._http: httpx.AsyncClient | None = None
        self._messages: list[dict] = []
        self._new: list[dict] = []
        self._first: list[First] = []
        self._aside: list[dict] = []  # an answer that was sent back and why; it is never stored
        self._question = self._opening = self._drawing = ""
        self._detail = self._general = self._on_the_board = self._only_drawn = False
        self._here: stands.Here | None = None
        self._look_up: streams.Asked | None = None
        self._looked_up: streams.Context | None = None  # until its tool has told the model
        self._stop = asyncio.Event()

    async def connect(self) -> None:
        self._http = httpx.AsyncClient(
            headers=paid.headers(), timeout=httpx.Timeout(90, connect=10), transport=self._transport
        )
        self._messages = await asyncio.to_thread(state.chat_messages, self.session_id)

    async def disconnect(self) -> None:
        if self._http is not None:
            await self._http.aclose()

    async def query(
        self, prompt: str, question: str, first: Sequence[First], opening: str,
        *, ran: Sequence[Ran] = (), general: bool = False, on_the_board: bool = False,
        look_up: streams.Asked | None = None, secret: str = "", drawing: str = "",
        only_drawn: bool = False, here: stands.Here | None = None,
    ) -> None:  # fmt: skip
        """`prompt` is the player's `question` with the board described before it. `ran` are the tools the question
        plainly needs (`first.py`), which the chat has run already, and `first` those that are left to run here, before
        the model is asked. When they answer it, with `opening` before them, the model is not asked at all (`ready.py`).
        A `general` question may have its answer in the notes (`known.py`), and `look_up` is what to look for in them
        (`streams.py`). `secret` is the move a lesson or a puzzle asks them for, which no answer may name, and `drawing`
        the answer to a plain question about what they drew (`drawn.py`). A move that is `only_drawn` is not played yet,
        and is told so. `here` is the position they see (`stands.py`)."""
        self._stop.clear()
        self._new = [{"role": "user", "content": prompt, "question": question}]
        for one in ran:
            self._new += [_asks(one.id, one.first), _returned(one.id, one.payload)]
        self._ready: list[str] = []  # what the last tools say themselves, in words that are right as they stand
        self._aside = []
        # A few words in the middle of a conversation ("even if it is guarded?") only mean something after the rest of
        # it, so the notes are not searched for them. The model has read the rest, and may search itself.
        goes_on = bool(self._messages) and len(question.split()) <= FEW_WORDS
        self._first = [f for f in first if not (goes_on and f.tool == "search_knowledge")]
        self._question, self._opening = question, opening
        self._detail = bool(MORE.search(self._question))
        self._general, self._on_the_board, self._secret = general, on_the_board, secret
        self._look_up, self._looked_up, self._drawing = look_up, None, drawing
        self._only_drawn, self._here = only_drawn, here

    async def interrupt(self) -> None:
        self._stop.set()

    async def receive_response(self) -> AsyncIterator[Any]:
        """The turn, as Claude's client would tell it. It is stored only when it ends in an answer, so a turn that
        broke off or was stopped never leaves a tool call without one in the conversation."""
        status, failed = None, None
        try:
            habit = ""
            if not self._first and len(self._new) == 1 and (own := await self._example()):
                self._first, habit = [own[0]], own[1]
            looking = None if habit or not self._look_up else asyncio.create_task(self._from_the_notes(self._look_up))
            answers = await self._known() if self._general and not habit else ""
            if looking and answers:
                looking.cancel()
            elif looking:
                self._put_in(await looking)
            for first in self._first:
                self._new.append(_asks(f"first_{uuid.uuid4().hex[:12]}", first))
                async for piece in self._use(self._new[-1]["tool_calls"]):
                    yield piece
            proofs = 0
            earlier = proof.explained(self._messages)
            fresh = proof.explained(self._new)
            if habit and fresh:
                text = f"Here is one from your games. {fresh[-1]['answer']} {habit}"
            else:
                text = (
                    answers or self._drawing or ready.about_a_sacrifice(self._question, proof.results(self._new), fresh)
                )
                text = text or ready.answer(self._question, fresh, earlier, self._opening, self._here)
                text = facts.not_yet(text) if text and self._only_drawn else text
            text = text or ready.about_the_player(self._question, proof.results(self._new), self._said())
            if text and not self._stop.is_set():
                self._new.append({"role": "assistant", "content": text})
                yield AssistantMessage(content=[TextBlock(text=text)], model=model())
            # One more for each time the answer may go back, or a turn that used every round could end in silence.
            for round_no in range(0 if text else MAX_ROUNDS + 1 + MOST_PROOFS):
                if self._stop.is_set():
                    break
                reply, cut_off = await self._complete(use_tools=round_no < MAX_ROUNDS)
                if self._stop.is_set():
                    break
                calls = reply.get("tool_calls") or []
                if calls:
                    reply["content"] = None  # what it says on the way to a tool is not the answer
                if calls and not cut_off:  # half a call may ask for something else than the whole one
                    self._new.append(reply)
                    async for piece in self._use(calls):
                        yield piece
                    if self._stop.is_set():
                        break
                    text = " ".join(self._ready) if len(self._ready) == len(calls) else None
                    text = text or ready.verdict(self._question, proof.explained(self._new), earlier)
                    if not text:
                        continue
                    self._new.append({"role": "assistant", "content": text})
                    yield AssistantMessage(content=[TextBlock(text=text)], model=model())
                    break
                said, last = reply["content"] or "", proofs == MOST_PROOFS
                if cut_off and not last:
                    text, problem = "", proof.note([(said, proof.BROKE_OFF)], 0, proof.MOST_WORDS)
                else:
                    text, problem = self._proof(proof.whole(said) if cut_off else said, last=last)
                if problem:
                    proofs += 1
                    self._send_back(said, problem)
                    self._aside = [{"role": "assistant", "content": said}] if said else []
                    self._aside.append({"role": "user", "content": problem})
                    continue
                text = await self._reread(text)
                self._new.append({"role": "assistant", "content": text})
                yield AssistantMessage(content=[TextBlock(text=text)], model=model())
                break
        except httpx.HTTPStatusError as err:
            status, failed = err.response.status_code, "error_during_execution"
        except httpx.HTTPError:
            status, failed = 503, "error_during_execution"
        if _answer(self._new) is None:
            failed = "error_during_execution"
        if failed is None:
            self._messages += self._new
            await asyncio.to_thread(state.add_chat_messages, self.session_id, self._new)
        yield ResultMessage(
            subtype=failed or "success", is_error=failed is not None, session_id=self.session_id,
            api_error_status=status, total_cost_usd=self.cost, usage=dict(self.usage),
        )  # fmt: skip

    async def _example(self) -> tuple[First, str] | None:
        return await asyncio.to_thread(rules.example, self._question, proof.results(self._messages))

    async def _known(self) -> str:
        """The checked answer to a question the notes know, once Jev or the model has said which one it is. The note is
        read first, for what they ask after it. When it has to be put in other words, for somebody who writes in another
        language or has said how they want to be spoken to, or because it was said before, the model gets the note and
        says it. In the middle of a conversation only what Jev is sure of is said as it stands (`known.sure_of`)."""
        said, before, on_the_board = self._said(), self._before(), self._on_the_board
        found = await known.sure_of(self._question, before, said=said, on_the_board=on_the_board, http=self._http)
        sure, in_english = found is not None, True  # Jev leaves every other language to the model
        if found is None:
            found, in_english = await self._sorted()
        if not found or self._stop.is_set():
            return ""
        self._first = [First("read_knowledge", {"id": i}) for i in dict.fromkeys(k.note for k in found)]
        if not in_english or await asyncio.to_thread(state.list_memory, "preference", limit=1):
            return ""
        answer = "\n\n".join(k.answer for k in found)
        if not known.is_new(answer, said):
            return ""
        fits = sure or known.is_the_same(self._question, found) or (not said and await self._covers(answer))
        return answer if fits else ""

    async def _sorted(self) -> tuple[list[known.Known], bool]:
        """Which known question it is by the model, and whether they wrote in English. When nobody can tell, such as
        when the day's money is spent, code may still have the answer (`ready.py`)."""
        asked = known.asked(self._question, self._before(), on_the_board=self._on_the_board)
        body = self._body(
            [{"role": "system", "content": known.instructions()}, {"role": "user", "content": asked}],
            effort="none", most=known.MAX_TOKENS,
        )  # fmt: skip
        try:
            async with asyncio.timeout(known.PATIENCE):
                reply, _ = await self._send(body, "which known question it is")
        except (TimeoutError, httpx.HTTPError, OverBudgetError) as err:
            log.warning("Nobody said which question it is: %r", err)
            return [], True
        return known.chosen(reply["content"] or "")

    async def _from_the_notes(self, asked: streams.Asked) -> streams.Context | None:
        return await streams.gather(dataclasses.replace(asked, before=self._before()), http=self._http)

    def _put_in(self, context: streams.Context | None) -> None:
        """The passages that answer take the place of the note that the rules or `_known` would have the model read, and
        of nothing else. They come as the result of its own tool, so whatever checks an answer finds them where it finds
        the rest. It is told as well that there are none, unless `_known` has named a note."""
        named = any(f.tool == "read_knowledge" for f in self._first)
        if context and (context.passages or not named):
            others = [f for f in self._first if f.tool not in ("read_knowledge", "search_knowledge")]
            self._first = [*others, First("search_knowledge", {"query": self._question})]
            self._looked_up = context

    async def _covers(self, answer: str) -> bool:
        """Whether the checked answer says what they asked. When nobody can tell, the coach words its own."""
        body = self._body(
            known.covers(self._question, self._before(), answer), effort="low", most=known.THINKING
        )  # fmt: skip
        try:
            async with asyncio.timeout(known.PATIENCE):
                reply, _ = await self._send(body, "whether the checked answer fits")
        except (TimeoutError, httpx.HTTPError, OverBudgetError) as err:
            log.warning("Nobody said whether the answer fits: %r", err)
            return False
        return (reply["content"] or "").strip().upper().startswith("YES")

    async def _reread(self, text: str) -> str:
        """The answer once more, before the player gets it (`reread.py`): without the promises that the app cannot keep,
        and with what is not so put right."""
        broken, wrong = await asyncio.gather(reread.promises(text, http=self._http), self._wrong(text))
        found = [*broken, *wrong]
        if not found or self._stop.is_set():
            return text
        self._send_back(text, "\n".join(f"- {why}: {said}" for said, why, _ in found))
        return self._proof(reread.put_right(text, found), last=True)[0]

    async def _wrong(self, text: str) -> list[tuple[str, str, str]]:
        """What a second call finds wrong in an answer when it holds every sentence to the board and to what the tools
        said. Nothing when nobody reads it in time, and in words that rest on no tool and no board, such as a kind
        word."""
        results = proof.results(self._new) or proof.results(self._messages[self._last_turn() :])
        if not results and not self._on_the_board:
            return []
        side, prompt = practice.player_side(self.session_id), self._new[0]["content"]
        asked = reread.asked(self._question, self._before(), side, prompt, results, text)
        body = self._body(
            [{"role": "system", "content": reread.SYSTEM}, {"role": "user", "content": asked}],
            effort="low", most=reread.MAX_TOKENS,
        )  # fmt: skip
        try:
            async with asyncio.timeout(reread.PATIENCE):
                reply, cut_off = await self._send(body, "a second reading")
        except (TimeoutError, httpx.HTTPError, OverBudgetError) as err:
            log.warning("Nobody read the answer again: %r", err)
            return []
        found = reply["content"] or ""
        return reread.wrong(found.rpartition("\n")[0] if cut_off else found, text)

    def _send_back(self, said: str, problem: str) -> None:
        self.sent_back.append((said, problem))
        trace.note("sent_back", said=said, problem=problem)

    def _last_turn(self) -> int:
        """Where the turn before this one begins."""
        return next((i for i in reversed(range(len(self._messages))) if self._messages[i]["role"] == "user"), 0)

    def _said(self) -> list[str]:
        """Every answer of the coach in this conversation."""
        return [m["content"] for m in self._messages if m["role"] == "assistant" and m.get("content")]

    def _before(self) -> tuple[str, str] | None:
        """What they asked before this, and what they were told."""
        if not self._messages:
            return None
        turn = self._messages[self._last_turn() :]
        return turn[0].get("question") or turn[0]["content"], (_answer(turn) or {}).get("content", "")

    async def _use(self, calls: list[dict]) -> AsyncIterator[Any]:
        """Run the tools of one reply. The app gets everything they return."""
        asked, self._ready = [(c, *_arguments(c)) for c in calls], []
        yield AssistantMessage(
            content=[ToolUseBlock(id=c["id"], name=c["function"]["name"], input=args) for c, args, _ in asked],
            model=model(),
        )
        for c, args, problem in asked:
            payload, ok = await self._run(c["function"]["name"], args, problem)
            self._ready += [payload["says"]] if ok and payload.get("says") else []
            self._new.append(_returned(c["id"], payload))
            result = ToolResultBlock(tool_use_id=c["id"], content=tools.as_text(payload), is_error=not ok)
            yield UserMessage(content=[result])

    async def _run(self, name: str, args: dict, problem: str | None) -> tuple[dict, bool]:
        spec = next((s for s in tools.specs("app") if s.name == name), None)
        if spec is None:
            problem = f"There is no tool called {name}."
        if problem:
            return {"error": problem, "summary": problem}, False
        if name == "search_knowledge" and (context := self._looked_up):
            self._looked_up = None
            context.given()
            spec = dataclasses.replace(spec, run=lambda *_: context.result())
        if self._stop.is_set():
            return STOPPED, False
        doing = asyncio.ensure_future(asyncio.to_thread(tools.call, spec, args, self.session_id, board=True))
        stopping = asyncio.ensure_future(self._stop.wait())
        try:  # once the player presses Stop nobody waits for the tool, which ends by itself
            await asyncio.wait({doing, stopping}, return_when=asyncio.FIRST_COMPLETED)
        finally:
            stopping.cancel()
        return doing.result() if doing.done() else (STOPPED, False)

    def _proof(self, text: str, *, last: bool) -> tuple[str, str | None]:
        """The answer as the player may read it, or what the model has to put right first."""
        if not text.strip():
            return (proof.plainly(self._new) or NO_ANSWER, None) if last else ("", proof.EMPTY)
        text = proof.without_offer(proof.tidy(text))
        seen = proof.Seen(side=practice.player_side(self.session_id))
        for m in [*self._messages, *self._new]:
            if m["role"] != "assistant":  # what the coach said before proves nothing
                seen.add(str(m.get("content") or ""))
            for c in m.get("tool_calls") or []:
                seen.add(c["function"]["arguments"])
        bad = proof.wrong(text, seen)
        if named := proof.names(text, self._secret):
            bad.append((named, f"The player has to find {self._secret} by themselves. Answer without that move."))
        words, most = len(text.split()), proof.MOST_WORDS * (3 if self._detail else 1)
        if last:
            return proof.cut(text, bad) or proof.plainly(self._new) or NO_ANSWER, None
        return (text, proof.note(bad, words, most)) if bad or words > most else (text, None)

    async def _complete(self, use_tools: bool) -> tuple[dict, bool]:
        """The next message of the coach, words or the tools it wants, and whether it was cut off."""
        messages = [
            {"role": "system", "content": self.system},
            *_sent(self._messages),
            *_sent(self._new),
            *self._aside,
        ]
        body = self._body(messages, effort=os.environ.get("CHESS_COACH_EFFORT") or "medium", most=MAX_TOKENS)
        body |= {"tools": _tools(), "tool_choice": "auto" if use_tools else "none"}
        return await self._send(body, "the answer")

    def _body(self, messages: list[dict], *, effort: str, most: int) -> dict:
        body = {
            "model": model(),
            "messages": messages,
            "stream": True,
            "max_tokens": most,
            "reasoning": {"effort": effort},
            "provider": paid.PRIVACY
            | {
                "allow_fallbacks": True,
                "max_price": {"prompt": terms().prompt, "completion": terms().completion},
            },
        }
        if route := os.environ.get("CHESS_COACH_ROUTE") or terms().providers:
            body["provider"]["order"] = route.split(",")
        return body

    async def _send(self, body: dict, what: str) -> tuple[dict, bool]:
        """One call to the model, as the whole message, and whether that was cut off: at the most tokens it may have, by
        the provider's filter, or because the line broke. Its words wait until they have been read (`proof.py`). `what`
        says for the trace what it is asked for."""
        began = time.monotonic()
        text, calls, usage, provider = "", {}, None, "nobody"
        ended = None  # why the reply ended; some providers give no reason and only say that it is done
        async with paid.set_aside(_most(body)) as call:
            try:
                async with self._http.stream("POST", URL, json=body) as response:
                    response.raise_for_status()
                    async for line in response.aiter_lines():
                        if self._stop.is_set():
                            break
                        if not line.startswith("data: "):
                            continue  # comments keep the connection open
                        if line == "data: [DONE]":
                            ended = ended or "done"
                            continue
                        chunk = json.loads(line[6:])
                        if chunk.get("error"):
                            raise httpx.ReadError(str(chunk["error"].get("message")))
                        usage = chunk.get("usage") or usage
                        provider = chunk.get("provider") or provider
                        choice = (chunk.get("choices") or [{}])[0]
                        ended = choice.get("finish_reason") or ended
                        delta = choice.get("delta") or {}
                        if delta.get("content"):
                            text += delta["content"]
                        for part in delta.get("tool_calls") or []:
                            _add_call(calls, part)
            except httpx.HTTPStatusError:
                usage = {"cost": 0}  # refused before it ran
                raise
            finally:
                if usage is None and ended is None:  # the player pressed Stop, it took too long, or the line broke
                    usage = {"cost": _broken_off(body)}
                call.cost = self._count(usage, provider, what, time.monotonic() - began)
        reply: dict = {"role": "assistant", "content": text or None}
        if calls:
            reply["tool_calls"] = [calls[i] for i in sorted(calls)]
        return reply, ended in (None, "length", "content_filter")

    def _count(self, usage: dict | None, provider: str, what: str, seconds: float) -> float:
        """Add a call to what this conversation has used. Returns what it cost."""
        usage = usage or {}
        cost = usage.get("cost")
        cost = paid.UNPRICED_USD if cost is None else float(cost)
        cached = (usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0
        fresh, written = (usage.get("prompt_tokens") or 0) - cached, usage.get("completion_tokens") or 0
        self.usage["input_tokens"] += fresh
        self.usage["cache_read_input_tokens"] += cached
        self.usage["output_tokens"] += written
        self.cost += cost
        self.providers[provider] += 1
        log.info("%s answered: %d tokens fresh, %d from its cache, %d written, $%.6f",
                 provider, fresh, cached, written, cost)  # fmt: skip
        trace.note("model", what=what, provider=provider, fresh=fresh, cached=cached, written=written, usd=cost,
                   seconds=seconds)  # fmt: skip
        return cost


def _asks(id: str, first: First) -> dict:
    """A tool that code runs for the question, as the model would have asked for it."""
    call = {"id": id, "type": "function", "function": {"name": first.tool, "arguments": json.dumps(first.args)}}
    return {"role": "assistant", "content": None, "tool_calls": [call]}


def _returned(id: str, payload: dict) -> dict:
    """What a tool returned, as the model gets it. The board is not for it: that only repeats for the app what the rest
    of the result says in words."""
    told = {k: v for k, v in payload.items() if k not in trace.FOR_THE_APP}
    return {"role": "tool", "tool_call_id": id, "content": tools.as_text(told)}


def _answer(turn: list[dict]) -> dict | None:
    """The message a turn ended in, if it is what the coach said to the player."""
    last = turn[-1]
    return last if last["role"] == "assistant" and last.get("content") else None


def _sent(kept: list[dict]) -> list[dict]:
    """What the model gets of the conversation. The record keeps all of it, for `proof.py` and for the app. A turn that
    was kept without an answer is left out once it is an older one: half a tool call is refused."""
    begins = [i for i, m in enumerate(kept) if m["role"] == "user"]
    turns = [kept[i:j] for i, j in zip(begins, [*begins, len(kept)][1:], strict=True)]
    out = []
    for turn in turns[:-WHOLE_TURNS][-SHORT_TURNS:]:
        if said := _answer(turn):
            out += [{"role": "user", "content": turn[0].get("question") or turn[0]["content"]}, said]
    for turn in turns[-WHOLE_TURNS:]:
        out += [{k: v for k, v in m.items() if k != "question"} for m in turn]
    return out


def _most(body: dict) -> float:
    """The most a call can cost: a token is at least one byte, and nothing dearer than its `Terms` may answer."""
    size = len(json.dumps(body, ensure_ascii=False).encode())
    dollars = (size * terms().prompt + MAX_TOKENS * terms().completion) / 1e6
    return max(paid.UNPRICED_USD, dollars)


def _broken_off(body: dict) -> float:
    """What a call costs that ended before it told its price, at the most: some providers write the answer to its end
    all the same. A day of somebody's questions is only a few cents, so this is nearer to the truth than `_most`: three
    bytes are a token at the least in what is sent, which is mostly English."""
    size = len(json.dumps(body, ensure_ascii=False).encode())
    return (size / 3 * terms().prompt + body["max_tokens"] * terms().completion) / 1e6


def _add_call(calls: dict[int, dict], part: dict) -> None:
    """A tool call arrives in pieces: its id and name first, then its arguments bit by bit."""
    call = calls.setdefault(
        part.get("index", 0), {"id": "", "type": "function", "function": {"name": "", "arguments": ""}}
    )
    call["id"] = part.get("id") or call["id"]
    given = part.get("function") or {}
    call["function"]["name"] = given.get("name") or call["function"]["name"]
    call["function"]["arguments"] += given.get("arguments") or ""


def _arguments(call: dict) -> tuple[dict, str | None]:
    with contextlib.suppress(ValueError):
        args = json.loads(call["function"]["arguments"] or "{}")
        if isinstance(args, dict):
            return args, None
    call["function"]["arguments"] = "{}"  # providers refuse a conversation that holds broken JSON
    return {}, "The arguments were not a JSON object. Call the tool again."

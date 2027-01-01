"""The chat runner: one Claude Agent SDK client per turn, streamed to the app as server-sent events.

- Auth is the Claude Code login on this machine (local testing only). For production set ANTHROPIC_API_KEY; the
  bundled Claude Code CLI uses it in preference to the login. A key is billed for every answer, so the day's limit
  of the paid models holds for it: the most an answer may cost is set aside before it (`paid.set_aside`), Claude Code
  stops the answer there, and what it did cost takes its place. On the plan nothing is counted.
- The coach has only the in-process tools in `tools.py`: no built-in tools (`tools=[]`), no settings, CLAUDE.md
  or plugins (`setting_sources=[]`, plus CLAUDE_CODE_DISABLE_CLAUDE_MDS), no skills (`skills=[]`), no other MCP
  servers or claude.ai connectors (`strict_mcp_config`), no auto memory, and an empty working directory of its own.
- Later turns of a conversation resume its Claude session, whose id is kept with it. Claude Code stores a session as
  a file under ~/.claude/projects/ on this computer and deletes it after 30 days. When it is gone, the conversation
  goes on in a new session that is told what was said (`recap.py`).
- Claude's program takes a second to start. Meanwhile the board is described and the tools that the question plainly
  needs are run (`first.py`), so their line is on the player's board before the coach says a word.
"""

from __future__ import annotations

import asyncio
import contextlib
import dataclasses
import json
import logging
import os
import uuid
from collections.abc import AsyncIterator, Callable
from pathlib import Path

import chess

from chess_coach import errors, harness, level, state, turns
from chess_coach.coach import (
    again,
    board,
    direct,
    drawn,
    first,
    jev,
    lines,
    messages,
    offers,
    openrouter,
    paid,
    recap,
    stands,
    streams,
    tools,
    trace,
    typed,
    unsolved,
)
from chess_coach.coach.halves import Halves
from chess_coach.coach.messages import kind
from chess_coach.coach.prompts import app_prompt as system_prompt
from chess_coach.coach.sse import PING, Translator, sse
from chess_coach.config import Player, data_dir, hosted, player, playing_as, shared_state
from chess_coach.lazy import sdk

log = logging.getLogger("chess_coach.chat")

ANSWER = harness.step("answer")
DEFAULT_MODEL = ANSWER.setting("claude")
PING_SECONDS = 10.0  # the contract requires a ping at least every 15 seconds
MAX_TURNS = 30
TAKE_OVER_SECONDS = 15.0  # how long a new turn waits for one whose app went away to stop
UNREAD_SECONDS = 600.0  # how long an answer may go on after its request is gone
UNAVAILABLE = {"code": "unavailable", "message": "The coach is not available right now."}
SHORT = ANSWER.words("be short")
LOOKED_UP = ANSWER.words("looked up already", "tool", "asked", "returned")
EARLIER = 10  # turns: the lines told in these may be gone on with
STILL_LIVE = 4  # turns: a game against somebody that was named in these may still be going on
SILENT_SECONDS = 300.0  # how long a coach may send nothing at all, not even a thought, before it is given up
# How long a whole answer may take on the hosted copy, where Vercel ends the request after 300 seconds
# (`maxDuration` in hosting/vercel.json) and nobody would hear that it had failed.
HOSTED_SECONDS = 240.0
# When an API key pays for Claude and not the plan: what is set aside for one answer, where Claude Code is told to
# stop it, and the same for the one question at the start. Judged, not measured.
MOST_AN_ANSWER_USD = 0.50
MOST_AT_THE_START_USD = 0.05
ON_THE_PLAN = (None, "none")  # what Claude Code says of its credential when no key pays


def model() -> str:
    return os.environ.get("CHESS_COACH_MODEL") or DEFAULT_MODEL


def workdir() -> Path:
    """The coach's own empty working directory."""
    path = data_dir() / "coach_workdir"
    path.mkdir(parents=True, exist_ok=True)
    return path


def options(
    session_id: str, resume: bool, mcp_server=None, with_tools: bool = True, most: float | None = None
) -> sdk.ClaudeAgentOptions:
    """Claude Code kept to itself. Without tools it is not the coach: it is told nothing, and needs no player.
    `most` is what it may cost in dollars before Claude Code stops it, when a key pays for it."""
    allowed = [f"mcp__{tools.SERVER}__{name}" for name in tools.tool_names()] if with_tools else []
    return sdk.ClaudeAgentOptions(
        model=model(),
        max_budget_usd=most,
        system_prompt=system_prompt() if with_tools else None,
        tools=[],  # no built-in tools at all
        allowed_tools=allowed,
        mcp_servers={tools.SERVER: mcp_server} if mcp_server is not None else {},
        strict_mcp_config=True,
        setting_sources=[],
        skills=[],  # no skills, bundled or installed
        plugins=[],
        permission_mode="dontAsk",  # anything not pre-approved is denied, never prompted
        cwd=str(workdir()),
        include_partial_messages=True,
        max_turns=MAX_TURNS,
        resume=session_id if resume else None,
        session_id=None if resume else session_id,
        env={
            "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1",
            "CLAUDE_CODE_DISABLE_CLAUDE_MDS": "1",
            "CLAUDE_CODE_DISABLE_ATTACHMENTS": "1",  # no skill list or file mentions in the context
            "ENABLE_CLAUDEAI_MCP_SERVERS": "false",
            "CLAUDE_AGENT_SDK_CLIENT_APP": "chess-coach/0.1.0",
        },
    )


def _prompt(message: str, parsed: board.BoardState | None, session_id: str, remembers: bool = True) -> str:
    """The message with the board he sent described before it. Runs Stockfish for an answer or a wrong try.
    `remembers` says whether Claude has its own record of the conversation."""
    # A model from OpenRouter has the whole conversation in the app's record already (`_by_itself`).
    parts = [] if openrouter.enabled() else [recap.missed(session_id, remembers)]
    live = first.is_live(message) or _in_a_live_game(session_id)
    if parsed is not None:
        try:
            parts.append(board.describe(parsed, session_id, check=not live))
        except Exception as err:  # the message still goes through with the bare position
            log.warning("could not describe the board: %s", err)
            parts.append(f"[The Practice board: {parsed.screen.fen()} on screen, mode {parsed.mode}.]")
    try:
        parts.append(typed.describe(message, session_id, check=not live))
    except Exception as err:
        log.warning("could not describe what was pasted: %s", err)
    if (rated := level.named(message)) and not level.is_kept(*rated):
        parts.append(f"[They say their own rating is {rated[0]}: `set_level` with `rating` keeps it.]")
    short = "" if openrouter.enabled() or first.in_trouble(message) else SHORT
    return "\n\n".join(p for p in (*parts, message, short) if p)


def _ready(message: str, parsed: board.BoardState | None, session_id: str) -> dict:
    """What the question needs (`first.ready_for`), with the tools told what is on the board."""
    try:
        if parsed is not None:
            board.seat(parsed, session_id)
        ready = first.ready_for(message, parsed, {board.key(b) for b in again.last_line(session_id)})
        live = _in_a_live_game(session_id)
        ready["first"] = [
            f for f in ready["first"]
            if not (live and f.tool in first.ON_THE_BOARD) and not _gives_away(f, parsed, session_id)
        ]  # fmt: skip
        if openrouter.enabled() and parsed is not None and not live and not first.is_live(message):
            ready["drawing"] = drawn.answer(message, parsed, session_id)
            ready["only_drawn"] = bool(drawn.to_check(parsed)) and drawn.meant(message, parsed)
            if first.only_stands(message, parsed, ready["first"]):
                screen = ready["here"].screen
                ready["here"] = stands.Here(screen, stands.told(screen, session_id))
        return ready
    except Exception:  # the coach has all the tools and can look by itself
        log.exception("could not tell what the question needs")
        return {"question": message, "first": [], "opening": "", "look_up": None}


def _in_a_live_game(session_id: str) -> bool:
    """Whether they said a moment ago that they are in a game: "and what now?" is then about that game too."""
    return any(first.is_live(turn["message"]) for turn in state.chat_turns(session_id)[-STILL_LIVE:])


def _gives_away(one: first.First, parsed: board.BoardState | None, session_id: str) -> bool:
    """Whether it says something of a move where they are still looking for one, other than of a move they have tried.
    "Is it Qxf7?" must look the same whether it is or not."""
    fen = one.args.get("fen")
    if parsed is None or fen is None or not board.is_solving(session_id, at := chess.Board(fen)):
        return False
    path = zip(parsed.path(), (move for move, _ in parsed.moves), strict=False)
    tried = {at.san(move) for b, move in (*parsed.wrong, *path) if board.key(b) == board.key(at)}
    return one.args.get("move") not in tried


def _run(one: first.First, session_id: str) -> tuple[dict, bool]:
    # The tool of the same name for a chat without a board puts nothing on it.
    spec = next(s for s in tools.specs("app" if one.shown else "mcp") if s.name == one.tool)
    return tools.call(spec, one.args, session_id, board=True, ahead=True)


def _told(ran: first.Ran) -> str:
    """What a tool returned, for Claude to have before the question."""
    returned = {k: v for k, v in ran.payload.items() if k not in trace.FOR_THE_APP}
    asked = json.dumps(ran.first.args, ensure_ascii=False)
    return harness.fill(LOOKED_UP, tool=ran.first.tool, asked=asked, returned=tools.as_text(returned)) + "\n\n"


async def _looked_up(turn: Turn, asked: streams.Asked | None) -> str:
    """What the notes say to the question, for Claude to have before it. A model from OpenRouter gets that as the result
    of its own tool (`openrouter.py`)."""
    if openrouter.enabled() or not jev.enabled() or asked is None:
        return ""
    before = await turn.work(recap.before, turn.session_id)
    context = await streams.gather(dataclasses.replace(asked, before=before))
    if context is None:
        return ""
    context.given()
    return f"{context.text}\n\n"


def _claudes_own(session_id: str) -> str | None:
    """The Claude session this conversation goes on in, while Claude Code still has it."""
    if openrouter.enabled():
        return None
    row = state.get_chat_session(session_id)
    known = row and row["sdk_session_id"]
    return known if known and sdk.get_session_info(known, directory=str(workdir())) else None


def forget_claudes(sessions: list[str]) -> None:
    """Delete Claude Code's own files of conversations whose words were deleted for good (`state.forget_chats`). One
    that has no file, such as after its 30 days or when another model answered, is no failure. Any other failure is
    logged and stops nothing: the conversation is gone from the app already. The hosted copy has no such files."""
    if hosted():
        return
    for known in sessions:
        try:
            sdk.delete_session(known, directory=str(workdir()))
        except (FileNotFoundError, ValueError):  # there is none, or it is no id that Claude Code gives
            pass
        except Exception:
            log.exception("could not delete the Claude session of a deleted conversation")


def _offers(message: str, parsed: board.BoardState | None, told: list[tuple[str, dict]]) -> dict | None:
    """The buttons for an answer that has none of its own. The answer is there already, so nothing here may break it."""
    try:
        return offers.after(message, parsed, told)
    except Exception:
        log.exception("could not tell what to offer after an answer")
        return None


def _reader(prompt: str, ran: list[first.Ran], parsed: board.BoardState | None, session_id: str) -> lines.Reader:
    """What plays the lines of the answer through, with every position this conversation has been about so far. More
    come with the results of the tools."""
    reader = lines.Reader()
    reader.halves = Halves(board.player_side(session_id), parsed and parsed.screen)
    if parsed is not None:
        reader.stood([*parsed.path(), parsed.screen, *(b for b, _ in parsed.wrong)])
    for turn in state.chat_turns(session_id)[-EARLIER:]:
        reader.learn([turn["message"], *(e["data"] for e in turn["events"])])
    reader.learn([prompt, *(one.payload for one in ran)])
    return reader


def new_client(session_id: str, claudes: str | None, most: float | None = None):
    """Who does the talking: Claude on this machine's login, or a model from OpenRouter where that is turned on.
    `claudes` is the Claude session to go on in, or None for a new one, and `most` what the answer may cost when a
    key pays for Claude."""
    if openrouter.enabled():
        return openrouter.OpenRouterClient(session_id, system_prompt())
    server = tools.build_server(session_id)
    return sdk.ClaudeSDKClient(options=options(claudes or str(uuid.uuid4()), claudes is not None, server, most=most))


async def _while_it_speaks(answer: AsyncIterator) -> AsyncIterator:
    """The messages of an answer. Raises TimeoutError when none comes for too long."""
    answer = aiter(answer)
    while True:
        async with asyncio.timeout(SILENT_SECONDS):
            try:
                message = await anext(answer)
            except StopAsyncIteration:
                return
        yield message


async def _together(*doing) -> list:
    """What each of them returns. When one fails the others are given up, and nothing of theirs comes later."""
    tasks = [asyncio.ensure_future(one) for one in doing]
    try:
        return await asyncio.gather(*tasks)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


class TurnTakenError(RuntimeError):
    """The conversation is already being answered."""


class _StoppedError(Exception):
    """The player pressed Stop while something was being worked out for the coach."""


class Turn:
    def __init__(self, session_id: str):
        self.session_id = session_id
        self.player: Player | None = player()  # whose conversation it is
        self.token = uuid.uuid4().hex  # which request this is, for the other copies of a hosted app
        self.client: sdk.ClaudeSDKClient | openrouter.OpenRouterClient | None = None
        self.stopped = asyncio.Event()  # the player, or another copy of the app, wants no more of it
        # Set when the app went away mid-turn (closed, reloaded, lost the network). The answer is still finished and
        # kept, unless the player comes back with another question.
        self.abandoned = False
        self.kept: int | None = None  # its row in the conversation that can be read back
        self.events: list[dict] = []  # what the app was sent, for that row
        self.translator = Translator()
        self.trace = trace.Trace()

    async def work(self, what, *args):
        """Something slow, in a thread, which is not waited for any longer once the player presses Stop."""
        doing, stopping = (
            asyncio.ensure_future(asyncio.to_thread(what, *args)),
            asyncio.ensure_future(self.stopped.wait()),
        )
        await asyncio.wait({doing, stopping}, return_when=asyncio.FIRST_COMPLETED)
        stopping.cancel()
        if self.stopped.is_set():
            doing.add_done_callback(lambda late: late.cancelled() or late.exception())  # nobody is there to hear it
            raise _StoppedError
        return doing.result()

    def keep(self, event: str, data: dict) -> None:
        """Remember an event of the stream. Text that follows text is one piece."""
        if event == "text_delta" and self.events and self.events[-1]["event"] == event:
            self.events[-1] = {"event": event, "data": {"text": self.events[-1]["data"]["text"] + data["text"]}}
        else:
            self.events.append({"event": event, "data": data})


class WhoPays:
    """Who pays for what Claude is asked, and the day's limit for it when that is an API key and not the plan. The
    chat has one, and so has whatever else asks Claude through the SDK (`label.py`). `asks_claude` is False while
    somebody else is asked, who has a limit of their own."""

    def __init__(self, asks_claude: Callable[[], bool] = lambda: True) -> None:
        self.asks_claude = asks_claude
        self.paid_by: str | None = None  # where Claude Code said its credential came from, in the last session

    def a_key(self) -> bool:
        """Whether Claude is paid for by an API key and not by the plan. The environment says so before the first
        call, and Claude Code says in every session where its credential came from."""
        return self.asks_claude() and (bool(os.environ.get("ANTHROPIC_API_KEY")) or self.paid_by not in ON_THE_PLAN)

    @contextlib.asynccontextmanager
    async def set_aside(self, most: float) -> AsyncIterator[paid.Call | None]:
        """The day's limit for a call of Claude that a key pays for (`paid.set_aside`). On the plan nothing is set
        aside and nothing is counted. A call costs nothing until Claude is asked (`asking`): one that is stopped
        before that, or that never reaches Claude Code, gives back what was set aside."""
        if not self.a_key():
            yield None
            return
        async with paid.set_aside(most) as call:
            call.cost = 0.0
            yield call

    @staticmethod
    def asking(call: paid.Call | None) -> None:
        """Claude is asked now and may bill for it, so a call that never says what it cost has cost the most."""
        if call is not None:
            call.cost = None

    async def count(self, msg, call: paid.Call | None) -> float:
        """Note who pays for this session and what the call has cost. Returns the dollars, 0 on the plan."""
        if kind(msg) == "SystemMessage" and msg.subtype == "init":
            self.paid_by = msg.data.get("apiKeySource")
        if kind(msg) != "ResultMessage" or not self.a_key() or msg.total_cost_usd is None:
            return 0.0
        if call is not None:
            call.cost = msg.total_cost_usd
        else:  # only Claude Code knew of the key, so nothing was set aside for this one call
            await asyncio.to_thread(state.add_spend, msg.total_cost_usd)
        return msg.total_cost_usd


class ChatManager:
    def __init__(self) -> None:
        self.turns: dict[str, Turn] = {}
        self.status = "unknown"  # until `probe` or a question has shown whether the coach is "ready" or "unavailable"
        self.pays = WhoPays(lambda: not openrouter.enabled())
        self._background: set[asyncio.Task] = set()  # wind-downs of turns whose app went away

    # ----- sessions -----

    def _turn(self, session_id: str) -> Turn | None:
        """The turn that is being answered in this session, when the session is this player's."""
        turn = self.turns.get(session_id)
        return turn if turn is not None and turn.player == player() else None

    def is_running(self, session_id: str) -> bool:
        return self._turn(session_id) is not None

    async def take_over(self, session_id: str, wait: float = TAKE_OVER_SECONDS) -> bool:
        """Whether a new turn can start in the session now.

        A turn whose app has gone away goes on, so that its answer can be read back. When the app sends something
        new instead, typically with Retry after reopening, it should not be told the coach is still answering, so
        that turn is stopped and waited for. A turn whose app is still reading its stream keeps the session: that is
        a real conflict.
        """
        turn = self._turn(session_id)
        if turn is None:
            return True
        if not turn.abandoned:
            return False
        await self._stop(turn)
        loop = asyncio.get_running_loop()
        deadline = loop.time() + wait
        while session_id in self.turns and loop.time() < deadline:
            await asyncio.sleep(0.1)
        return session_id not in self.turns

    async def begin(self, session_id: str | None, message: str = "", board: dict | None = None) -> str:
        """Reserve a turn and keep the question. Returns the session's id. Raises KeyError for an unknown session, and
        TurnTakenError when the session is still being answered."""
        if session_id is None:
            session_id = str(uuid.uuid4())
            await asyncio.to_thread(state.save_chat_session, session_id, None)
        elif await asyncio.to_thread(state.get_chat_session, session_id) is None:
            raise KeyError(session_id)
        if session_id in self.turns:
            raise TurnTakenError(session_id)
        turn = self.turns[session_id] = Turn(session_id)
        try:
            await self._claim(turn)
            turn.kept = await asyncio.to_thread(state.add_chat_turn, session_id, message, board)
        except BaseException:
            await self._release(turn)
            raise
        return session_id

    async def _claim(self, turn: Turn, wait: float = TAKE_OVER_SECONDS) -> None:
        """Take the conversation for this copy of the app, waiting for an answer that was told to stop."""
        loop = asyncio.get_running_loop()
        deadline = loop.time() + wait
        while (answer := await asyncio.to_thread(turns.claim, turn.session_id, turn.token)) != "mine":
            if answer == "taken" or loop.time() >= deadline:
                raise TurnTakenError(turn.session_id)
            await asyncio.sleep(0.5)

    def _forget(self, turn: Turn) -> None:
        if self.turns.get(turn.session_id) is turn:
            del self.turns[turn.session_id]

    async def _release(self, turn: Turn) -> None:
        """The conversation is free again, here and for every other copy of the app."""
        self._forget(turn)
        with contextlib.suppress(Exception):  # it goes stale by itself in a few seconds
            await asyncio.to_thread(turns.release, turn.session_id, turn.token)

    async def _keep_claim(self, turn: Turn) -> None:
        """While the answer is written: say so, and stop when another copy was asked to stop it."""
        while True:
            await asyncio.sleep(turns.BEAT_SECONDS)
            with contextlib.suppress(Exception):  # one missed beat is no reason to break off an answer
                if await asyncio.to_thread(turns.beat, turn.session_id, turn.token):
                    await self._stop(turn)
                    return

    async def read(self, session_id: str) -> dict | None:
        """The whole conversation as the app was told it, or None when there is none with this id."""
        if await asyncio.to_thread(state.get_chat_session, session_id) is None:
            return None
        found = await asyncio.to_thread(state.chat_turns, session_id)
        if found and found[-1]["status"] == "running" and not await self._answering(session_id):
            found = await asyncio.to_thread(state.chat_turns, session_id)  # it may have ended between the two looks
            if found[-1]["status"] == "running":
                found[-1]["status"] = "failed"  # the program stopped in the middle of it
        return {"session_id": session_id, "turns": found}

    async def _answering(self, session_id: str) -> bool:
        return self.is_running(session_id) or await asyncio.to_thread(turns.running, session_id)

    async def leave(self, turn: Turn) -> None:
        """The app that asked is not reading the answer any more."""
        turn.abandoned = True
        with contextlib.suppress(Exception):  # the next question is then told to wait, and nothing is lost
            await asyncio.to_thread(turns.leave, turn.session_id, turn.token)

    async def interrupt(self, session_id: str) -> None:
        turn = self._turn(session_id)
        if turn is not None:
            await self._stop(turn)
        await asyncio.to_thread(turns.stop, session_id)

    async def _stop(self, turn: Turn) -> None:
        turn.stopped.set()
        turn.translator.interrupted = True
        if turn.client is not None:
            with contextlib.suppress(Exception):
                await turn.client.interrupt()

    # ----- streaming -----

    async def stream(self, session_id: str, message: str, parsed: board.BoardState | None = None) -> AsyncIterator[str]:
        turn = self.turns[session_id]
        queue: asyncio.Queue[str | None] = asyncio.Queue()
        producer = asyncio.create_task(self._produce(turn, message, parsed, queue))
        beating = asyncio.create_task(self._keep_claim(turn)) if shared_state() else None
        try:
            yield sse("session", {"session_id": session_id, "turn": turn.kept})
            while True:
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=PING_SECONDS)
                except TimeoutError:
                    yield PING
                    continue
                if item is None:
                    break
                yield item
            await self._release(turn)  # first, because the next question may come as soon as the app reads "done"
            yield sse("done", {})
        finally:
            if self.turns.get(session_id) is not turn:  # it is released
                if beating is not None:
                    beating.cancel()
            else:
                # The request was cancelled. anyio then cancels every await made while this cleans up, so seeing the
                # turn through runs in its own task, which also releases the session.
                turn.abandoned = True
                wind_down = asyncio.get_running_loop().create_task(self._wind_down(turn, producer, beating))
                self._background.add(wind_down)
                wind_down.add_done_callback(self._background.discard)

    async def _wind_down(self, turn: Turn, producer: asyncio.Task, beating: asyncio.Task | None) -> None:
        """Let a turn whose request is gone finish, so its answer is kept, then free its session."""
        with playing_as(turn.player):  # a stream that is dropped can be cleaned up outside its own request
            try:
                await self.leave(turn)
                if not (await asyncio.wait([producer], timeout=UNREAD_SECONDS))[0]:
                    await self.interrupt(turn.session_id)
                    await asyncio.wait([producer], timeout=10)
            finally:
                producer.cancel()
                if beating is not None:
                    beating.cancel()
                await self._release(turn)

    async def _produce(self, turn: Turn, message: str, parsed: board.BoardState | None, queue: asyncio.Queue) -> None:
        tr = turn.translator
        turn.trace = trace.begin()

        async def emit(events) -> None:
            for name, data in events:
                turn.keep(name, data)
                await queue.put(sse(name, data))

        async def end(failed: dict | None = None) -> None:
            try:
                events = tr.finish(failed)
            except Exception:
                log.exception("the last words of an answer could not be told")
                events = [] if turn.stopped.is_set() else [("error", failed or UNAVAILABLE)]
            await emit(events)

        try:
            async with asyncio.timeout(HOSTED_SECONDS if hosted() else None):
                if await self._by_itself(turn, message, parsed, emit):
                    return
                claudes = await turn.work(_claudes_own, turn.session_id)
                async with self.pays.set_aside(MOST_AN_ANSWER_USD) as call:
                    await self._answer(turn, message, parsed, claudes, call, emit)
        except _StoppedError:
            pass
        except openrouter.OverBudgetError as err:
            back = state.iso(err.until)
            await end({"code": "unavailable", "message": str(err), "retry_at": back})
        except Exception as err:
            log.exception("chat turn failed", exc_info=err)
            self.status = "unavailable"
            code = await asyncio.to_thread(errors.keep, err, "an answer of the coach")
            if not turn.stopped.is_set():
                await end(UNAVAILABLE | {"message": errors.with_code(UNAVAILABLE["message"], code)})
        finally:
            try:
                await end()
            finally:  # whatever went wrong, the answer is kept and the stream ends, which frees the conversation
                try:
                    await self._keep(turn)
                finally:
                    await queue.put(None)

    async def _answer(
        self, turn: Turn, message: str, parsed: board.BoardState | None, claudes: str | None,
        call: paid.Call | None, emit,
    ) -> None:  # fmt: skip
        """Ask the coach and tell the app what it says. `call` is what was set aside when a key pays for Claude."""
        tr = turn.translator
        client = new_client(turn.session_id, claudes, MOST_AN_ANSWER_USD if call else None)
        preparing = asyncio.create_task(self._prepare(turn, message, parsed, claudes is not None, emit))
        try:
            await client.connect()
            prompt, ready, ran = await preparing
            if parsed is not None and (kept := board.unsolved_of(turn.session_id)):
                tr.guard = unsolved.Guard(kept, message, board.to_do_first(parsed))
            if turn.stopped.is_set():
                return
            turn.client = client
            self.pays.asking(call)
            await client.query(prompt, **ready)
            for one in ran:
                tools.have_told(one.first.tool, turn.session_id)
            async for msg in _while_it_speaks(client.receive_response()):
                trace.hear(msg, await self.pays.count(msg, call))
                await emit(tr.feed(msg))
                if kind(msg) == "ResultMessage":
                    await asyncio.to_thread(state.save_chat_session, turn.session_id, msg.session_id or turn.session_id)
                    if not msg.is_error:
                        self.status = "ready"
                        tr.choices = tr.choices or await turn.work(_offers, message, parsed, tr.told)
        finally:
            preparing.cancel()
            await asyncio.gather(preparing, return_exceptions=True)
            with contextlib.suppress(Exception):
                await client.disconnect()

    async def _prepare(
        self, turn: Turn, message: str, parsed: board.BoardState | None, remembers: bool, emit
    ) -> tuple[str, dict, list[first.Ran]]:
        """What the coach is asked, what `query` takes besides it, and the tools that have run for it. All that takes
        long is done at the same time."""
        ready = await turn.work(_ready, message, parsed, turn.session_id)
        looks = [f for f in ready["first"] if f.tool != "search_knowledge"]  # the notes are looked up beside them
        ran, notes, prompt, plays = await _together(
            self._look_first(turn, looks, emit), _looked_up(turn, ready["look_up"]),
            turn.work(_prompt, message, parsed, turn.session_id, remembers), turn.work(level.current),
        )  # fmt: skip
        paid = openrouter.enabled()
        trace.note("coach", model=openrouter.model() if paid else model(), level=plays.name, prompt=prompt)
        told = prompt if paid else notes + "".join(_told(one) for one in ran) + prompt
        turn.translator.lines = await turn.work(_reader, told, ran, parsed, turn.session_id)
        if not paid:
            return told, {}, ran
        return told, ready | {"first": [f for f in ready["first"] if f not in looks], "ran": ran}, ran

    async def _look_first(self, turn: Turn, looks: list[first.First], emit) -> list[first.Ran]:
        """Run the tools that the question plainly needs, and put what they show on the board. One that did not work is
        left to the coach, who may see how to ask it better."""
        if not looks:
            return []
        calls = [messages.ToolUseBlock(f"first_{uuid.uuid4().hex[:12]}", one.tool, one.args) for one in looks]
        await self._tell(turn, messages.AssistantMessage(calls, model=""), emit)
        found = await _together(*(turn.work(_run, one, turn.session_id) for one in looks))
        for call, (payload, ok) in zip(calls, found, strict=True):
            result = messages.ToolResultBlock(call.id, tools.as_text(payload), not ok)
            await self._tell(turn, messages.UserMessage([result]), emit)
        done = [first.Ran(c.id, one, payload) for c, one, (payload, ok) in zip(calls, looks, found, strict=True) if ok]
        for one in done[1:]:
            if one.payload.get("how_to") == done[0].payload.get("how_to"):
                one.payload.pop("how_to", None)  # the same job, whose notes are read once
        return done

    async def _tell(self, turn: Turn, msg, emit) -> None:
        """A message that code says in the place of the coach."""
        trace.hear(msg)
        await emit(turn.translator.feed(msg))

    async def _by_itself(self, turn: Turn, message: str, parsed: board.BoardState | None, emit) -> bool:
        """Answer without the coach when the message plainly asks for one thing (`direct.py`). Whether that was done."""
        try:
            do = await turn.work(direct.find, message, parsed, turn.session_id)
        except _StoppedError:
            raise
        except Exception:
            log.exception("could not tell whether the app can answer by itself")
            return False
        if do is None:
            return False
        call = direct.new_id()
        use = messages.ToolUseBlock(call, do.tool, do.args)
        await self._tell(turn, messages.AssistantMessage([use], model=""), emit)
        payload, ok = await turn.work(direct.run, do, parsed, turn.session_id)
        result = messages.ToolResultBlock(call, tools.as_text(payload), not ok)
        await self._tell(turn, messages.UserMessage([result]), emit)
        if ok:
            await self._tell(turn, messages.AssistantMessage([messages.TextBlock(payload["says"])], model=""), emit)
            if openrouter.enabled():
                said = [{"role": "user", "content": message}, {"role": "assistant", "content": payload["says"]}]
                await asyncio.to_thread(state.add_chat_messages, turn.session_id, said)
        return ok

    async def _keep(self, turn: Turn) -> None:
        """Store the answer as it was told, before anyone hears that it has ended."""
        failed = any(e["event"] == "error" for e in turn.events)
        status = "failed" if failed else "stopped" if turn.stopped.is_set() else "done"
        try:
            await asyncio.to_thread(state.end_chat_turn, turn.kept, status, turn.events)
            await asyncio.to_thread(trace.keep, turn.trace, turn.kept, turn.session_id)
        except Exception:
            log.exception("the answer could not be kept")

    # ----- health -----

    async def probe(self) -> str:
        """One tiny request with the same isolation and no tools, to see whether Claude can be reached.
        A paid model is not asked: having its key is enough. When a key pays for Claude the request counts towards
        the day's limit like an answer, and is not made when the day has no room for it."""
        if openrouter.enabled():
            self.status = "ready" if os.environ.get("OPENROUTER_API_KEY") else "unavailable"
            return self.status
        try:
            await asyncio.to_thread(sdk.load)  # takes a second or more, in which the app can already be used
            async with self.pays.set_aside(MOST_AT_THE_START_USD) as call:
                most = MOST_AT_THE_START_USD if call else None
                asked = options(str(uuid.uuid4()), False, None, with_tools=False, most=most)
                client = sdk.ClaudeSDKClient(options=asked)
                await client.connect()
                try:
                    self.pays.asking(call)
                    await client.query("Reply with the single word: ready")
                    ok = False
                    async for msg in client.receive_response():
                        await self.pays.count(msg, call)
                        if kind(msg) == "ResultMessage":
                            ok = not msg.is_error
                finally:
                    with contextlib.suppress(Exception):
                        await client.disconnect()
            self.status = "ready" if ok else "unavailable"
        except Exception as err:
            log.warning("Claude probe failed: %s", err)
            self.status = "unavailable"
        return self.status

"""Walks by Claude as a person: somebody with a goal, a device and habits, who sees pictures of the page and has hands.

    python -m loops.walking.ground loops.walking.people <checkout> [eleven hurry ...] [--steps 45] [--port 8131]
        [--at progress] [--goal "what they want this time"]

It finds what no check can tell: words that make no sense, a way that leads nowhere, a thing that is not what it says.
What it reports is a lead and no bug. Each lead has the steps that led there, so that a round can write a script and see
whether a fresh browser meets it too (`proving.py`). It runs on this machine's Claude login and never on a key.
"""

import argparse
import asyncio
import base64
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field, replace
from pathlib import Path

from loops import places
from loops.walking import checks, ground, kinds, writing
from loops.walking.checks import Fault
from loops.walking.steps import CannotError, Finding, Step

OPUS = "claude-opus-5-6"
SHOWN = 1800  # characters of the page's words that a step tells


@dataclass(frozen=True)
class Person:
    device: str
    who: str
    goal: str
    dark: bool = False
    hands: tuple[str, ...] = ("press", "move", "key", "write", "draw", "scroll", "back", "reload", "wait")
    first: tuple[Step, ...] = ()


PEOPLE = {
    "first": Person(
        "laptop",
        "You are 34 and have never played chess. You do not know the names of the pieces or how they move, and no word of chess. You read what is on the page and do what it seems to ask of you.",  # noqa: E501
        "Find out how the pieces move, and get as far as playing moves in a first game.",
    ),
    "eleven": Person(
        "tablet",
        "You are eleven. You know the rules from school. You do not read long texts, you press what looks like fun, you press twice when nothing happens, and you change your mind all the time.",  # noqa: E501
        "Beat the computer, or at least take its queen. Then do some puzzles. Go back and forth between the two.",
    ),
    "hurry": Person(
        "phone",
        "You play for a club, rated 1400, and you have ten minutes on the train. You know chess words. You want things at once and you lose patience with whatever takes more than two presses.",  # noqa: E501
        "See where your last game went wrong and what you should have played, then do three puzzles, then look up an opening you play.",  # noqa: E501
    ),
    "pencil": Person(
        "tablet on its side",
        "You are 60, a careful player, with an iPad and a Pencil. You like to draw arrows and rings on the board to think, and to try a line and go back again.",  # noqa: E501
        "Open one of your games, find the position where it turned, draw your plan, try two different lines from there, and come back to the game each time with nothing lost.",  # noqa: E501
        dark=True,
    ),
    "keys": Person(
        "desk",
        "You cannot use a mouse. You have a keyboard, and you follow with your eyes where the focus is. Tab, Shift+Tab, Enter, Space, the arrows, Escape and letters are all you have.",  # noqa: E501
        "Play three moves of a game, open one of your old games and go through its moves, and do a puzzle. Always know where you are.",  # noqa: E501
        hands=("key", "write", "wait"),
    ),
    "slow": Person(
        "small phone",
        "You have an old, small phone and a bad connection, which goes away now and then. You turn the phone when text is small. You come back later and expect to find what you did.",  # noqa: E501
        "Do a lesson and two puzzles. In between lose the connection, go on, get it back, reload, and see that everything is still there.",  # noqa: E501
        hands=("press", "move", "write", "scroll", "back", "reload", "wait", "connection", "turn"),
        first=(Step("connection", ("slow",)),),
    ),
}

SYSTEM = """You are a person who uses ChessBrain, a chess coach in the browser, for the first time. You are not a tester: you want to reach your goal, the way this person would, and you use only what this person would use.

{who}

Your goal: {goal}

Begin with `look`. Then do one thing at a time. Each step tells you what is on the page now; `look` gives you a picture, and you should look often, because words alone do not show what is hidden, cut off or in the wrong place. Go to many different places of the app rather than polishing one.

The coach that answers in words is switched off here, and the app says so ("The coach is not signed in"). That is no fault. The moves of the computer and all numbers work.

Whenever something is wrong for you as this person, call `report` at once, while it is on the page: it does not do what it says, something you did is gone, you are stuck, words or numbers do not fit each other or the board, something is hidden, cut off, lies over something else or jumps away, a press does nothing. Report only what you saw happen, in plain words, with what you did just before. Not taste, not wishes, not what might be. Try it once more before you report it, if you can. If all is well, report nothing: a false report costs more than a missed one.

You have about {steps} steps. Stop when they are used or your goal is reached, and end with two sentences on how it went."""  # noqa: E501


@dataclass
class Lead:
    person: str
    kind: str
    says: str
    expected: str
    picture: str
    script: str  # the steps so far, as a proof that still lacks its look
    met: list[str] = field(default_factory=list)  # what the checks by code said on the way


class Walk:
    """One person's browser, which lives in a thread of its own, as Playwright wants it."""

    def __init__(self, name: str, person: Person, browser, on: ground.Ground, out: Path, at: str = ""):
        from loops.walking.player import Player

        self.name, self.person, self.on, self.out = name, person, on, out
        self.player = Player(browser, on.url, person.device, person.dark, patience=2.5)
        self.steps: list[Step] = []
        self.leads: list[Lead] = []
        self.words = ""
        for step in (Step("opens", (at,)), *person.first):
            self.does(step)

    def does(self, step: Step) -> str:
        """One step, and what is new on the page after it."""
        try:
            getattr(self.player, step.verb)(*step.args)
        except CannotError as cannot:
            return f"That was not possible: {cannot}"
        except Exception as error:
            return f"That did not work: {str(error).splitlines()[0]}"
        self.steps.append(step)
        self.player._note(checks.of_log(self.on.said()))
        before, self.words = self.words, self.player.words()
        old = set(before.split(". "))
        new = ". ".join(part for part in self.words.split(". ") if part not in old)
        return f"At {self.player._seen['path']}. New words on the page: {new[:SHOWN] or 'none'}\n{self.told()}"

    def told(self) -> str:
        seen = self.player._seen
        names = [c["name"] + (" (pale)" if c["off"] else "") for c in seen["controls"] if c["name"] and c["inSight"]]
        focus = seen["focus"] or {"name": "nothing"}
        out = [f"In sight to press: {' | '.join(dict.fromkeys(names))[:1500]}", f"The keyboard is on: {focus['name']}"]
        for board in seen["boards"][:1]:
            out.append(f"The board: {board['fen']}")
        return "\n".join(out)

    def picture(self) -> str:
        return base64.b64encode(self.player._page.screenshot(type="jpeg", quality=60, scale="css")).decode()

    def report(self, kind: str, says: str, expected: str) -> str:
        file = self.out / f"{self.name}-{len(self.leads) + 1}.png"
        self.player._picture(file)
        finding = Finding(Fault(kind, "", says), 0, self.person.device, self.person.dark, list(self.steps), [])
        met = [f"{f.kind}: {f.says}" for f in self.player.found]
        self.leads.append(Lead(self.name, kind, says, expected, str(file), writing.script(finding), met))
        return "Written down. Go on."

    def close(self) -> None:
        self.player._close()


def _tools(walk: Walk, pool: ThreadPoolExecutor) -> list:
    from claude_agent_sdk import tool

    async def told(does) -> dict:
        text = await asyncio.get_running_loop().run_in_executor(pool, does)
        return {"content": [{"type": "text", "text": text}]}

    def step(verb: str, *args):
        return told(lambda: walk.does(Step(verb, args)))

    pen = walk.person.device.startswith("tablet")

    @tool("look", "A picture of the page now, and what can be pressed.", {})
    async def look(_: dict) -> dict:
        loop = asyncio.get_running_loop()
        data = await loop.run_in_executor(pool, walk.picture)
        text = await loop.run_in_executor(pool, walk.told)
        return {"content": [{"type": "image", "data": data, "mimeType": "image/jpeg"}, {"type": "text", "text": text}]}

    @tool("report", "Write down something that is wrong for you, while it is on the page.", {
        "type": "object", "required": ["kind", "says", "expected"], "properties": {
            "kind": {"type": "string", "enum": list(kinds.KINDS)}, "says": {"type": "string", "description": "what you did and what you met"},  # noqa: E501
            "expected": {"type": "string"}}})  # fmt: skip
    async def report(args: dict) -> dict:
        return await told(lambda: walk.report(args["kind"], args["says"], args["expected"]))

    @tool(
        "press",
        "Press the button, link or field with this name. `nth` when several have it, from 0.",
        {
            "type": "object",
            "required": ["name"],
            "properties": {"name": {"type": "string"}, "nth": {"type": "integer"}},
        },
    )
    async def press(args: dict) -> dict:
        return await step("presses", args["name"], args.get("nth", 0))

    @tool("move", "Move a piece on the board, such as e2e4, or e7e8q for a queen.", {"squares": str})
    async def move(args: dict) -> dict:
        return await step("moves", args["squares"], "drag")

    @tool(
        "key",
        "Press keys one after the other, such as Tab, Enter, ArrowLeft, Escape, Shift+Tab, g.",
        {
            "type": "object",
            "required": ["keys"],
            "properties": {"keys": {"type": "array", "items": {"type": "string"}}},
        },
    )
    async def key(args: dict) -> dict:
        return await step("key", *args["keys"])

    @tool("write", "Type text into the field that has the cursor.", {"text": str})
    async def write(args: dict) -> dict:
        return await step("types", args["text"])

    @tool(
        "draw",
        "Draw an arrow from one square to another, or a ring when both are the same.",
        {"start": str, "end": str},
    )
    async def draw(args: dict) -> dict:
        return await step("draws", args["start"], args["end"], "pen" if pen else "right")

    @tool("scroll", "Scroll down by so many pixels, or up with a minus.", {"down": int})
    async def scroll(args: dict) -> dict:
        return await step("scrolls", args["down"])

    @tool("back", "The browser's Back.", {})
    async def back(_: dict) -> dict:
        return await step("goes_back")

    @tool("reload", "Load the page again.", {})
    async def reload(_: dict) -> dict:
        return await step("reloads")

    @tool("wait", "Wait some seconds, at most 15.", {"seconds": int})
    async def wait(args: dict) -> dict:
        return await step("waits", min(15, args["seconds"]))

    @tool("connection", "The connection becomes none, slow or good.", {"how": str})
    async def connection(args: dict) -> dict:
        return await step("connection", args["how"])

    @tool("turn", "Turn the phone on its side, or back.", {})
    async def turn(_: dict) -> dict:
        w, h = await asyncio.get_running_loop().run_in_executor(pool, walk.player.window)
        return await step("resizes", h, w)

    hands = {"press": press, "move": move, "key": key, "write": write, "draw": draw, "scroll": scroll, "back": back,
             "reload": reload, "wait": wait, "connection": connection, "turn": turn}  # fmt: skip
    return [look, report, *(hands[name] for name in walk.person.hands)]


async def _goes(walk: Walk, pool: ThreadPoolExecutor, steps: int) -> str:
    from claude_agent_sdk import (
        AssistantMessage,
        ClaudeAgentOptions,
        ClaudeSDKClient,
        ResultMessage,
        SystemMessage,
        TextBlock,
        create_sdk_mcp_server,
    )

    person, tools = walk.person, _tools(walk, pool)
    options = ClaudeAgentOptions(
        model=OPUS, system_prompt=SYSTEM.format(who=person.who, goal=person.goal, steps=steps), tools=[],
        allowed_tools=[f"mcp__app__{t.name}" for t in tools], effort="medium", max_turns=steps + 10,
        mcp_servers={"app": create_sdk_mcp_server("app", tools=tools)}, strict_mcp_config=True, setting_sources=[],
        skills=[], plugins=[], permission_mode="dontAsk", max_buffer_size=places.ONE_MESSAGE,
        env={"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1", "CLAUDE_CODE_DISABLE_CLAUDE_MDS": "1",
             "ENABLE_CLAUDEAI_MCP_SERVERS": "false"},
    )  # fmt: skip
    text = ""
    async with ClaudeSDKClient(options=options) as claude:
        await claude.query("You have just opened the app. Go.")
        async for msg in claude.receive_response():
            if isinstance(msg, SystemMessage) and msg.subtype == "init":
                if msg.data.get("apiKeySource") not in ("none", None):
                    raise RuntimeError("The walk would not run on the Claude login. Stopped before it began.")
            elif isinstance(msg, AssistantMessage):
                text = "".join(b.text for b in msg.content if isinstance(b, TextBlock)) or text
            elif isinstance(msg, ResultMessage):
                used = msg.usage or {}
                text += f"\n[{msg.num_turns} turns, {used.get('output_tokens', 0)} tokens written, {used.get('cache_read_input_tokens', 0) + used.get('input_tokens', 0) + used.get('cache_creation_input_tokens', 0)} read]"  # noqa: E501
    return text


def main() -> None:
    from loops.walking.player import _launch, sync_playwright

    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("checkout", type=Path)
    ap.add_argument("who", nargs="*", help=f"some of {', '.join(PEOPLE)}; all of them when nobody is named")
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--steps", type=int, default=45)
    ap.add_argument("--at", default="", help="the address where they begin, such as progress or puzzles")
    ap.add_argument("--goal", help="another goal than their own, for all who are named")
    ap.add_argument("--out", type=Path, default=places.HOME / "walks" / f"people-{time.strftime('%m%d-%H%M%S')}")
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    leads: list[Lead] = []
    with ground.standing_on(args.checkout.resolve(), args.port) as on, ThreadPoolExecutor(1) as pool:
        here = lambda does, *a: pool.submit(does, *a).result()  # noqa: E731
        playwright = here(lambda: sync_playwright().start())
        try:
            for name in args.who or PEOPLE:
                began = time.monotonic()
                on.fresh()
                browser = here(_launch, playwright)
                person = replace(PEOPLE[name], goal=args.goal or PEOPLE[name].goal)
                walk = here(Walk, name, person, browser, on, args.out, args.at)
                try:
                    said = asyncio.run(_goes(walk, pool, args.steps))
                except Exception as error:
                    said = f"The walk stopped: {type(error).__name__}: {error}"
                finally:
                    here(walk.close)
                    here(browser.close)
                leads += walk.leads
                places.write(
                    args.out / "leads.json", json.dumps([asdict(x) for x in leads], indent=1, ensure_ascii=False)
                )
                print(
                    f"\n{name}: {len(walk.steps)} steps, {len(walk.leads)} leads, {(time.monotonic() - began) / 60:.1f} minutes\n{said}"  # noqa: E501
                )
                for lead in walk.leads:
                    print(f"  - {lead.kind}: {lead.says}\n    expected: {lead.expected}\n    {lead.picture}")
                for fault in walk.player.found:
                    print(f"  by code: {fault.kind}: {fault.says[:200]}")
        finally:
            here(playwright.stop)
    print(f"\n{len(leads)} leads: {args.out}")


if __name__ == "__main__":
    main()

"""Hands and eyes on the app in a fresh Chrome: what a person can do there, and what they would see.

The walker, a person played by Claude and every proof go through this and nothing else. After each step the page comes
to rest, `sense.js` reads it, and `checks.py` says what is wrong; a fault counts when it is still there a moment later.
It needs Playwright, which `ground.command` brings along.
"""

import contextlib
import math
import re
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path

import chess
from playwright.sync_api import Browser, Page, Playwright, sync_playwright
from playwright.sync_api import Error as PlaywrightError

from loops.walking import checks, truth
from loops.walking.checks import Fault
from loops.walking.steps import CannotError, WrongError

SENSE = Path(__file__).with_name("sense.js").read_text(encoding="utf-8")


@dataclass(frozen=True)
class Device:
    width: int
    height: int
    touch: bool = False
    phone: bool = False


DEVICES = {
    "desk": Device(1440, 900),
    "laptop": Device(1280, 720),
    "wide": Device(1920, 1080),
    "half": Device(960, 800),
    "low": Device(1366, 650),
    "phone": Device(390, 844, touch=True, phone=True),
    "small phone": Device(320, 568, touch=True, phone=True),
    "phone on its side": Device(844, 390, touch=True, phone=True),
    "tablet": Device(820, 1180, touch=True),
    "tablet on its side": Device(1180, 820, touch=True),
}

# The page is at rest when nothing has moved for two looks in a row. Stockfish's numbers go on changing and do not count.  # noqa: E501
REST = """async (most) => {
  const look = () => [...document.querySelectorAll('[data-sheet], .leaf, .pill-place, .unfold, dialog[open], [data-testid="desk-board"], .pc')]
    .map((el) => { const r = el.getBoundingClientRect(); return `${r.left | 0},${r.top | 0},${r.width | 0}${el.dataset?.fen ?? ''}`; }).join(';') + location.pathname + document.querySelectorAll('.skeleton').length + document.querySelectorAll('button').length;
  const moves = () => document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity);
  const until = performance.now() + most;
  let [last, same] = [look(), 0];
  while (performance.now() < until && same < 2) {
    await new Promise((go) => setTimeout(go, 60));
    const now = look();
    same = now === last && !moves() ? same + 1 : 0;
    last = now;
  }
}"""  # noqa: E501


LOADS = 8  # seconds after which everything has to be there, on a good connection
ANSWERS = 40  # seconds that the server may take for an answer, on a laptop that does other things too
# Counts what changes on the page from now on: elements, attributes and words.
WATCH = """() => {
  window.__walk?.see.disconnect();
  const kept = { n: 0, see: null };
  kept.see = new MutationObserver((all) => { kept.n += all.length; });
  kept.see.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  window.__walk = kept;
}"""


# What every board of the player is about, by the page's own store.
ON_BOARDS = """() => Object.keys(localStorage).filter((k) => /thread\\.v2/.test(k)).flatMap((k) => {
  const about = (b) => [b.subject.kind, b.retry !== null && 'retry', b.trial?.find && 'find', b.subject.warning && 'warning'];
  try { return JSON.parse(localStorage[k]).boards.map((b) => about(b).filter(Boolean).join(' ')); } catch { return []; }
})"""  # noqa: E501
SCROLL_TO = (
    "([press, id]) => document.querySelectorAll(press)[id]?.scrollIntoView({ block: 'center', inline: 'nearest' })"
)
REACHES = (
    """(spots) => spots.every(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid="desk-board"]'))"""
)


class Player:
    """One person at one device, with a browser that has never been here before."""

    def __init__(self, browser: Browser, base: str, device: str = "desk", dark: bool = False, patience: float = 5.0):
        self._base, self._patience, self._touch = base.rstrip("/"), patience, DEVICES[device].touch
        d = DEVICES[device]
        self._context = browser.new_context(
            viewport={"width": d.width, "height": d.height}, color_scheme="dark" if dark else "light",
            has_touch=d.touch, is_mobile=d.phone, service_workers="block",
        )  # fmt: skip
        self._context.set_default_timeout(15_000)
        self._heard: list[dict] = []
        self._offline = False
        self._judge: truth.Judge | None = None
        self._asked: dict[object, float] = {}  # what the page asked its server for and has not got yet, and since when
        self._art: dict[str, str] = {}
        self._pages: list[Page] = []
        self._page = self._new_page()
        self._seen: dict = {}
        self.found: list[Fault] = []  # everything that was wrong at any step, once each
        self.held: list[str] = []  # what a proof looked at and was right

    # ---------- what it hears ----------

    def _new_page(self) -> Page:
        page = self._context.new_page()
        self._pages.append(page)

        def hear(what: str, text: str, **more) -> None:
            self._heard.append({"what": what, "text": text, "offline": self._offline} | more)

        def answered(got) -> None:
            if got.status >= 400 and got.url.startswith(self._base):
                said = ""
                with contextlib.suppress(PlaywrightError):
                    said = got.text()
                hear("answer", got.url, status=got.status, method=got.request.method, said=said)

        def ended(request) -> None:
            self._asked.pop(request, None)

        page.on(
            "request",
            lambda request: self._asked.update({request: time.monotonic()}) if "/api/" in request.url else None,
        )
        page.on("requestfinished", ended)
        page.on("requestfailed", ended)
        page.on("pageerror", lambda error: hear("error", f"{error}"))
        page.on("console", lambda said: hear("console", said.text) if said.type == "error" else None)
        page.on("response", answered)
        page.on("popup", lambda other: other.close())
        page.on("dialog", lambda dialog: dialog.accept())
        return page

    # ---------- looking ----------

    def _rest(self, most: int = 1500) -> None:
        with contextlib.suppress(PlaywrightError):  # the page went to another address meanwhile
            self._page.evaluate(REST, most)

    def _look(self) -> dict:
        for _ in range(3):
            try:
                self._seen = self._page.evaluate(SENSE)
                return self._seen
            except PlaywrightError as error:
                if "context was destroyed" not in str(error) and "navigation" not in str(error):
                    raise
                self._page.wait_for_load_state()
        raise CannotError("The page never came to rest.")

    def _step(self, does: Callable[[], None], extra: Callable[[dict, dict], list[Fault]] | None = None) -> None:
        """One thing a person does, and what is wrong after it."""
        before, heard = self._seen, len(self._heard)
        does()
        self._rest()
        after = self._look()
        now = checks.standing(after, self._art) + (extra(before, after) if extra else [])
        for wait in (900, 2500, 5000):  # is it still so in a moment, and a while after that?
            if all(f.key in {g.key for g in self.found} for f in now):
                break
            self._page.wait_for_timeout(wait)
            self._rest()
            after = self._look()
            still = checks.standing(after, self._art) + (extra(before, after) if extra else [])
            now = [f for f in still if f.key in {g.key for g in now}]
        self._note(now + checks.of_events(self._heard[heard:], self._base))

    def _note(self, faults: list[Fault]) -> None:
        keys = {f.key for f in self.found}
        for fault in faults:
            if fault.key not in keys:
                keys.add(fault.key)
                self.found.append(fault)

    def _controls(self) -> list[dict]:
        return [c for c in self._seen["controls"] if not c.get("dead")]

    def _find(self, name: str, nth: int = 0) -> dict:
        """What is called so: exactly, or else with these words in it."""
        until = time.monotonic() + self._patience
        while True:
            self._look()
            there = self._controls()
            for fits in (lambda c: c["name"] == name, lambda c: name.lower() in c["name"].lower()):
                hits = [c for c in there if fits(c)]
                if len(hits) > nth:
                    return hits[nth]
            if time.monotonic() > until:
                raise CannotError(f"There is nothing to press that is called “{name}”.")
            self._page.wait_for_timeout(150)

    def _board(self) -> dict:
        boards = [b for b in self._seen["boards"] if b["inSight"] and not b["busy"] and b["fen"]]
        if not boards:
            raise CannotError("There is no board in sight.")
        return max(boards, key=lambda b: (b["free"], b["box"]["w"]))

    # ---------- hands ----------

    def _press_at(self, x: float, y: float) -> None:
        if self._touch:
            self._page.touchscreen.tap(x, y)
        else:
            self._page.mouse.click(x, y)

    def _middle(self, board: dict, square: str) -> tuple[float, float]:
        cell = board["box"]["w"] / 8
        col, row = "abcdefgh".index(square[0]), 8 - int(square[1])
        if board["turned"]:
            col, row = 7 - col, 7 - row
        return board["box"]["x"] + (col + 0.5) * cell, board["box"]["y"] + (row + 0.5) * cell

    def _drag(self, start: tuple[float, float], end: tuple[float, float], button: str = "left", kind: str = "") -> None:
        steps = [(start[0] + (end[0] - start[0]) * i / 6, start[1] + (end[1] - start[1]) * i / 6) for i in range(7)]
        if kind == "pen":
            return self._by_pen(steps)
        if self._touch and button == "left":
            return self._by_finger(steps)
        mouse = self._page.mouse
        mouse.move(*start)
        mouse.down(button=button)
        for spot in steps:
            mouse.move(*spot)
            self._page.wait_for_timeout(16)
        mouse.up(button=button)

    def _by_pen(self, spots: list[tuple[float, float]]) -> None:
        cdp = self._context.new_cdp_session(self._page)
        whats = ["mousePressed", *["mouseMoved"] * (len(spots) - 1), "mouseReleased"]
        for what, (x, y) in zip(whats, [*spots, spots[-1]], strict=True):
            down = int(what != "mouseReleased")
            told = {"type": what, "x": x, "y": y, "button": "left", "buttons": down, "clickCount": 1}
            cdp.send("Input.dispatchMouseEvent", told | {"pointerType": "pen"})
            self._page.wait_for_timeout(16)
        cdp.detach()
        self._page.wait_for_timeout(600)  # nobody has a finger there sooner, and the board takes it for the hand's side

    def _by_finger(self, spots: list[tuple[float, float]]) -> None:
        """The finger stands still before it lifts. After one that lifts on the way Chrome makes no click of the next tap
        for half a second, on an empty page too."""  # noqa: E501
        cdp = self._context.new_cdp_session(self._page)
        still = [(spots[-1][0] + n % 2, spots[-1][1]) for n in range(5)]
        for n, (x, y) in enumerate([*spots, *still]):
            points = [{"x": x, "y": y}]
            cdp.send("Input.dispatchTouchEvent", {"type": "touchMove" if n else "touchStart", "touchPoints": points})
            self._page.wait_for_timeout(16 if n < len(spots) else 30)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        cdp.detach()

    # ---------- what a person does ----------

    def opens(self, path: str = "") -> None:
        """An address of the app, such as "puzzles", in the window that is open."""

        def go() -> None:
            self._page.goto(f"{self._base}/{path.lstrip('/')}", wait_until="load", timeout=60_000)
            self._stands()

        self._online()
        self._step(go)

    def _stands(self) -> None:
        self._page.wait_for_selector('[data-testid="desk-board"], .leaf, .first', state="attached", timeout=60_000)

    def _online(self) -> None:
        if self._offline:
            raise CannotError("Without a connection no page comes.")

    def presses(self, name: str, nth: int = 0) -> None:
        """The button, the link or the field with this name."""
        one = self._find(name, nth)
        if one["off"]:
            raise CannotError(f"“{name}” is pale.")

        def go() -> None:
            self._page.evaluate(WATCH)
            self._press(one)

        def dead(before: dict, after: dict) -> list[Fault]:
            """Nothing on the page has changed at all, and nothing was asked of the server."""
            quiet = (
                one["role"] in ("text", "thing", "separator", "img", "slider")  # a slider may be there already
                or (one["on"] and one["role"] not in ("switch", "checkbox"))  # the one that is chosen already
                or before["path"] != after["path"]
                or name == "Send"
            )
            if quiet or self._page.evaluate("() => window.__walk?.n ?? 1"):
                return []
            return [
                Fault(
                    "does nothing",
                    f"{one['role']} {checks._short(name)}",
                    f"A press on the {one['role']} “{name}” changes nothing.",
                )
            ]

        self._step(go, dead)

    def _press(self, one: dict) -> None:
        until, half = time.monotonic() + self._patience, one.get("edge")
        while not one["inSight"] or "at" not in one or half:  # half under the head of a list: a person scrolls first
            half = False
            if time.monotonic() > until:
                raise CannotError(f"“{one['name']}” cannot be reached with a pointer.")
            self._page.evaluate(SCROLL_TO, [_press_list(), one["id"]])
            self._rest(600)
            # A list that is still being filled has it at another place now.
            same = [c for c in self._look()["controls"] if c["name"] == one["name"]]
            one = min(same, key=lambda c: abs(c["id"] - one["id"]), default=one)
        self._press_at(*one["at"])

    def points_at(self, name: str, nth: int = 0) -> None:
        one = self._find(name, nth)
        if "at" not in one:
            raise CannotError(f"“{name}” cannot be reached with a pointer.")
        self._step(lambda: (self._page.mouse.move(*one["at"]), self._page.wait_for_timeout(300)))

    def key(self, *keys: str) -> None:
        """Keys as Playwright names them: "Escape", "ArrowLeft", "Control+z", "g"."""
        had: list[dict | None] = [None]

        def go() -> None:
            for key in keys[:-1]:
                self._page.keyboard.press(key)
            if keys[-1] in ("Enter", "Space", "Delete"):
                had[0] = self._look()["focus"]
            self._page.keyboard.press(keys[-1])

        self._step(go)
        if had[0] and had[0]["role"] != "text" and not self._seen["focus"]:
            self._goes_on(had[0], keys[-1])

    def _goes_on(self, on: dict, key: str) -> None:
        """Nothing has the keyboard after a press on a button. That is right here, for then the letters are for the
        board, as long as the next Tab goes on from there and not from the top of the page."""
        path = self._seen["path"]
        self._page.wait_for_timeout(1200)
        if self._look()["focus"] or self._seen["path"] != path:
            return
        self._page.keyboard.press("Tab")
        self._page.wait_for_timeout(100)
        there = [c["id"] for c in self._look()["controls"] if not c["off"]]
        to = self._seen["focus"]
        if len(there) > 5 and on["id"] > there[4] and (not to or to["id"] <= there[1]):
            says = f"{key} on the {on['role']} “{on['name']}” left the keyboard nowhere, and the next Tab begins at the top."  # noqa: E501
            self._note([Fault("focus lost", f"{key} on {on['name']}", says)])

    def types(self, text: str) -> None:
        """Into whatever has the cursor."""
        self._step(lambda: self._page.keyboard.type(text))

    def writes(self, text: str, send: bool = False) -> None:
        """Into the text box of the coach."""
        self.presses("Ask the coach")
        self._step(lambda: self._page.keyboard.type(text))
        if send:
            self._step(lambda: self._page.keyboard.press("Enter"))

    def moves(self, uci: str, how: str = "drag") -> None:
        """One move on the board: `how` is "drag", "press", "keys" or "pen"."""
        if not self._until(lambda: self._look() and _to_move(self._board()), self._patience):
            raise CannotError("It is not the player's move.")
        board = self._board()
        position = chess.Board(board["fen"])
        move = chess.Move.from_uci(uci)
        legal = move in position.legal_moves
        here, there = self._middle(board, uci[:2]), self._middle(board, uci[2:4])
        if how != "keys" and any(c["name"].startswith("Draw with") and c["on"] for c in self._controls()):
            raise CannotError("The hand draws now, and moves nothing.")
        if not self._page.evaluate(REACHES, [here, there]):
            raise CannotError("Something lies over the board.")
        # While the coach shows a line the board goes on by itself, and may be at the next move before the hand is.
        plays = any(c["name"].startswith("Pause") for c in self._controls())

        def go() -> None:
            if how == "press":
                self._press_at(*here)
                self._page.wait_for_timeout(60)
                self._press_at(*there)
            elif how == "keys":
                self._page.locator(f'[data-testid="desk-board"] [data-square="{uci[:2]}"]').first.focus()
                self._page.keyboard.press("Enter")
                self._walk_to(uci[:2], uci[2:4], board["turned"])
                self._page.keyboard.press("Enter")
            else:
                self._drag(here, there, kind="pen" if how == "pen" else "")
            if len(uci) == 5 and legal:
                self._page.wait_for_timeout(150)
                what = chess.piece_name(move.promotion)
                self._press(self._find(what))

        self._step(go, lambda _, after: self._was_played(position, move, after) if legal and not plays else [])

    def _walk_to(self, here: str, there: str, turned: bool) -> None:
        cols, rows = ord(there[0]) - ord(here[0]), int(there[1]) - int(here[1])
        if turned:
            cols, rows = -cols, -rows
        for _ in range(abs(cols)):
            self._page.keyboard.press("ArrowRight" if cols > 0 else "ArrowLeft")
        for _ in range(abs(rows)):
            self._page.keyboard.press("ArrowUp" if rows > 0 else "ArrowDown")

    def _was_played(self, position: chess.Board, move: chess.Move, after: dict) -> list[Fault]:
        """In a puzzle or a lesson a move may go back. Anywhere else a legal move is on the board, or an answer to it."""  # noqa: E501
        if self._sends_back() or not after["boards"]:
            return []
        played = position.copy()
        played.push(move)
        if any(checks.follows(played.fen(), b["fen"], 1) for b in after["boards"] if b["fen"]):
            return []
        return [Fault("lost work", "a move", f"{position.san(move)} was played and is not on the board.")]

    def _sends_back(self) -> bool:
        """What is on the board asks for one move, so another one goes back. The page's own store says what it is."""
        kinds = self._page.evaluate(ON_BOARDS)
        return any(kind not in ("play", "game") for kind in kinds) or not self._seen["path"].startswith("/thread")

    def moves_any(self, which: int, how: str = "drag") -> str:
        """The move with this number among those that are allowed, in the order of their names. For a game whose other
        side plays something else each time."""
        if not self._until(lambda: self._look() and _to_move(self._board()), self._patience):
            raise CannotError("It is not the player's move.")
        fen = self._board()["fen"]
        moves = sorted(m.uci() for m in chess.Board(fen).legal_moves)
        if not moves:
            raise CannotError("There is no move here.")
        self.moves(moves[which % len(moves)], how)
        return moves[which % len(moves)]

    def draws(self, start: str, end: str, how: str = "right") -> None:
        """An arrow, or a ring on one square, with the right button or a pen."""
        board = self._board()
        here, there = self._middle(board, start), self._middle(board, end)

        def go() -> None:
            if how == "pen" and start == end:  # a loop on the square: a tap of the pen would pick the piece up
                wide = board["box"]["w"] / 8 * 0.32
                turns = [2 * math.pi * n / 16 for n in range(18)]
                self._by_pen([(here[0] + wide * math.cos(a), here[1] + wide * math.sin(a)) for a in turns])
            else:
                self._drag(here, there, *(("right",) if how == "right" else ("left", "pen")))

        self._step(go)

    def pulls(self, name: str, right: int, down: int) -> None:
        """A sheet by its head or its edge."""
        one = self._find(name)
        x, y = one["box"]["x"] + one["box"]["w"] / 2, one["box"]["y"] + one["box"]["h"] / 2
        self._step(lambda: self._drag((x, y), (x + right, y + down)))

    def scrolls(self, down: int) -> None:
        def go() -> None:
            self._page.mouse.move(self._seen["width"] * 0.75, self._seen["height"] * 0.6)
            self._page.mouse.wheel(0, down)
            self._page.wait_for_timeout(120)

        self._step(go)

    def goes_back(self) -> None:
        def go() -> None:
            self._page.go_back(wait_until="commit")
            self._page.wait_for_timeout(300)  # the address can be the old one for a moment
            if not self._page.url.startswith(self._base):  # out of the app, from its first page
                self._page.go_forward(wait_until="commit")
                self._stands()

        self._somewhere()
        self._step(go)

    def _somewhere(self) -> None:
        if not self._page.url.startswith(self._base):
            raise CannotError("No page of the app is open yet.")

    def goes_forward(self) -> None:
        self._somewhere()
        self._step(lambda: self._page.go_forward(wait_until="commit"))

    def reloads(self) -> None:
        """The same page once more. What was on the board has to be there again."""
        self._online()
        self._somewhere()
        self._page.wait_for_timeout(450)  # what was just done is written down within 300 ms
        before = self._look()

        def go() -> None:
            self._page.reload(wait_until="load", timeout=60_000)
            self._stands()
            self._page.wait_for_timeout(500)

        def gone(_: dict, after: dict) -> list[Fault]:
            if before["path"] != after["path"]:
                return [Fault("lost work", "the place", f"A reload leads from {before['path']} to {after['path']}.")]
            if not before["path"].startswith("/thread") or self._sends_back():
                return []
            had, has = ([b for b in page["boards"] if b["fen"]] for page in (before, after))
            if not had or not has or any(checks.follows(had[0]["fen"], b["fen"], 2) for b in has):
                return []
            return [
                Fault(
                    "lost work",
                    "the position",
                    f"Before the reload the board had {had[0]['fen']}, and after it {has[0]['fen']}.",
                )
            ]

        self._step(go, gone)

    def resizes(self, width: int, height: int) -> None:
        self._step(lambda: self._page.set_viewport_size({"width": width, "height": height}))

    def turns_dark(self, dark: bool = True) -> None:
        self._step(lambda: self._page.emulate_media(color_scheme="dark" if dark else "light"))

    def connection(self, how: str) -> None:
        """ "none", "slow" or "good"."""
        self._offline = self._offline or how == "none"

        def go() -> None:
            self._context.set_offline(how == "none")
            cdp = self._context.new_cdp_session(self._page)
            wait, speed = (400, 400_000) if how == "slow" else (0, -1)
            cdp.send(
                "Network.emulateNetworkConditions",
                {"offline": how == "none", "latency": wait, "downloadThroughput": speed, "uploadThroughput": speed},
            )
            cdp.detach()
            self._page.wait_for_timeout(200)

        self._step(go)
        if how != "none" and self._offline:
            self._page.wait_for_timeout(1500)  # what failed on the way is still told for a moment
            self._offline = False

    def opens_window(self, path: str = "") -> None:
        """A second window of the same browser, which is in front from now on."""
        self._online()
        self._page = self._new_page()
        self.opens(path)

    def goes_to_window(self, number: int) -> None:
        self._page = self._pages[number % len(self._pages)]
        self._step(self._page.bring_to_front)

    def waits(self, seconds: float) -> None:
        def go() -> None:
            self._page.wait_for_timeout(seconds * 1000)
            if (
                seconds >= LOADS and not self._offline
            ):  # a server that is still at work is slow, and nothing is stuck yet
                self._until(lambda: not self._look()["waits"] or not self._asked, ANSWERS)

        def still(before: dict, after: dict) -> list[Fault]:
            if seconds < LOADS or self._offline or not after["waits"]:
                return []
            page = after["path"].split("/")[1] or "start"
            why = (
                f"the server has not answered for {ANSWERS} seconds"
                if self._asked
                else "nothing is on its way any more"
            )
            return [Fault("stuck", f"{page} does not come", f"{after['path']} still shows grey shapes, and {why}.")]

        self._step(go, still)

    def comes_home(self) -> None:
        """Out of everything that is open, by Escape or the browser's Back, to where the menu can be opened."""

        def go() -> None:
            for _ in range(6):
                if self._touch:
                    if not self._look()["dialog"]:
                        break
                    self._page.go_back(wait_until="commit")
                else:
                    self._page.keyboard.press("Escape")
                self._rest(500)

        def locked(_: dict, after: dict) -> list[Fault]:
            ways = [c for c in after["controls"] if c["name"] in ("Menu and search", "Close the menu") and "at" in c]
            if ways and not after["dialog"]:
                return []
            return [
                Fault(
                    "stuck",
                    "no way home",
                    f"At {after['path']} neither Escape nor Back leads to where the menu can be opened.",
                )
            ]

        self._step(go, locked)

    # ---------- what a person sees ----------

    def words(self) -> str:
        """Everything that can be read on the page now."""
        return re.sub(r"\s+", " ", self._page.locator("body").inner_text()).strip()

    def in_sight(self) -> str:
        """What can be read without scrolling: the words that lie open in the window."""
        return " ".join(self._look()["read"])

    def tip_of(self, words: str) -> str:
        """What comes up in a small box when the pointer rests on exactly these words, the last of them on the page. The
        app prints a real minus sign, and a hyphen finds it."""
        printed = "[-\u2212]".join(map(re.escape, words.split("-")))
        said = self._page.get_by_text(re.compile(f"^{printed}$")).last
        try:
            said.hover(timeout=self._patience * 1000)
            tip = self._page.locator('[role="tooltip"], .tip').last
            tip.wait_for(state="visible", timeout=4000)
            return tip.inner_text().strip()
        except PlaywrightError as error:
            raise CannotError(f"Nothing comes up at “{words}”.") from error

    def names(self) -> list[str]:
        """What can be pressed, by its name."""
        return [c["name"] for c in self._look()["controls"] if c["heard"] and not c["off"]]

    def box(self, name: str, nth: int = 0) -> dict:
        """Where something to press lies: x, y, w and h in pixels."""
        return dict(self._find(name, nth)["box"])

    def has_focus(self) -> str:
        """The name of what has the keyboard, or nothing."""
        return (self._look()["focus"] or {"name": ""})["name"]

    def position(self) -> str:
        """The position on the board, as FEN."""
        self._look()
        return self._board()["fen"]

    def told(self, path: str, **body) -> dict:
        """What the server tells the page at this address, such as "/api/games/900000121"."""
        asks = self._context.request
        got = (
            asks.post(self._base + path, data=body, timeout=120_000)
            if body
            else asks.get(self._base + path, timeout=120_000)
        )
        if got.status >= 400:
            raise CannotError(f"{got.status} from {path}")
        return got.json()

    def puzzle(self, name: str) -> dict:
        """The puzzle with this id as the app gets it, or an empty one when it is not there any more."""
        try:
            made = self.told("/api/training-sets", count=1, first=name)
        except CannotError:
            return {}
        first = self.told(f"/api/puzzle-sets/{made['id']}")["puzzles"][0]
        return first if first["id"] == name else {}

    def after(self, move: dict) -> str:
        """The position after a move of a game, as FEN."""
        board = chess.Board(move["fen_before"])
        board.push_uci(move["uci"])
        return board.fen()

    def untrue(self, fen: str, line: list[dict]) -> str:
        """What the app says about the moves of this line and the rules say is false, or nothing."""
        return truth.untrue(fen, line)

    def guarded(self, fen: str, square: str) -> bool:
        """Whether a piece of its own side could take back on this square."""
        board, at = chess.Board(fen), chess.parse_square(square)
        side = board.color_at(at)
        if side is None:
            raise CannotError(f"There is nothing on {square}.")
        return board.is_attacked_by(side, at)

    def loses(self, fen: str, uci: str) -> int:
        """How many points of win chance this move gives away against the best one, by Stockfish."""
        self._judge = self._judge or truth.Judge()
        return self._judge.loses(fen, uci)

    def oversold(self, fen: str, uci: str, says: str) -> str:
        """Which material the app says that this move wins, and Stockfish says is not won, or nothing."""
        self._judge = self._judge or truth.Judge()
        return self._judge.oversold(fen, uci, says)

    def window(self) -> tuple[int, int]:
        return self._seen["width"], self._seen["height"]

    # ---------- what a proof says ----------

    def must(self, right: bool, wrong: str) -> None:
        """`wrong` says what the player meets when it is not right. The same words each time: they name this look."""
        if not right:
            raise WrongError(wrong)
        self.held.append(wrong)

    def must_read(self, words: str) -> None:
        """These words come within a few seconds."""
        self.must(self._until(lambda: words.lower() in self.words().lower()), f"“{words}” is nowhere on the page.")

    def must_not_read(self, words: str) -> None:
        self.must(words.lower() not in self.words().lower(), f"The page says “{words}”.")

    def must_have_met_no(self, kind: str, at: str = "") -> None:
        """No fault of this kind at any step so far, by the checks that every step goes through."""
        name = f"{kind}: {at}" if at else kind
        wanted = Fault(kind, at, "").key
        hits = [f for f in self.found if f.kind == kind and (not at or f.key == wanted)]
        self.must(not hits, name)

    def _until(self, right: Callable[[], bool], seconds: float = 6.0) -> bool:
        until = time.monotonic() + seconds
        while not right():
            if time.monotonic() > until:
                return False
            self._page.wait_for_timeout(150)
        return True

    # ---------- for the walker and the people ----------

    def _picture(self, path: Path) -> None:
        self._page.screenshot(path=path)

    def _close(self) -> None:
        if self._judge:
            self._judge.close()
        with contextlib.suppress(PlaywrightError):
            self._context.close()


def _to_move(board: dict) -> bool:
    return board["free"] and board["own"] == board["fen"].split(" ")[1]


def _press_list() -> str:
    return re.search(r"const PRESS = '(.+)';", SENSE)[1]


@contextlib.contextmanager
def chrome() -> Iterator[Browser]:
    """The installed Chrome, without a window."""
    with sync_playwright() as p:
        browser = _launch(p)
        try:
            yield browser
        finally:
            browser.close()


def _launch(p: Playwright) -> Browser:
    return p.chromium.launch(channel="chrome")

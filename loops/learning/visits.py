"""Lets a made-up learner use the app in the browser for some days, the way a person does: they look at what is on the
page, press what leads on, and move the pieces.

    uv run --no-sync --project engine --with playwright==1.57.0 python -m loops.learning.visits \\
        <checkout> <port> <who> <out>

It writes `<out>/log.json` with everything that happened, and pictures of the moments that somebody would talk about.
The learner knows nothing about the app but words: the light button that Enter presses, answers to press, and what the
line under the board says. What the coach's model would answer is never pressed, and `server.py` has none.
"""

import json
import os
import re
import shutil
import sys
import tempfile
import time
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path

import chess
import duckdb
from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import Page, sync_playwright

from loops import places, stand
from loops.learning import ways
from loops.learning.cast import CAST, Who
from loops.learning.head import SIGHT, Learner, is_right, line_of

HERE = Path(__file__).parent
SCREEN = (HERE / "screen.js").read_text(encoding="utf-8")
DAY = 86_400_000
AT = 9  # hours after the last game of theirs, when they come back the next day
LONG = 12 * 60  # seconds of their time in one visit
AT_MOST = 60  # things done in one visit, whatever they are
TRIES = 2  # wrong moves before they ask for the answer
GAME = 8  # moves of their own in a game against Stockfish, and then they have had enough of it
ENOUGH = 2  # presses of the same button in the same place, and then it is one that leads round in a circle
LOST = 2  # times that they look for something else after a dead end, before they give up
PATIENCE = 1.5  # seconds of the clock on the wall after which a press that changed nothing has done nothing
LONGEST = 20.0  # and as long for something that says it is on its way
MOVES = 8.0  # and for a move that has to come before it is their turn

CLOCK = """(() => { const real = Date; let ahead = %d - real.now(); const now = () => real.now() + ahead;
  globalThis.Date = new Proxy(real, { construct: (of, given) => (given.length ? new of(...given) : new of(now())),
    apply: () => new real(now()).toString(), get: (of, key) => (key === 'now' ? now : Reflect.get(of, key)) });
  globalThis.__later = (ms) => { ahead += ms; }; })()"""


class Visits:
    """All the visits of one learner to one checkout."""

    def __init__(self, page_of, url: str, who: Who, starts: float, out: Path):
        self.page_of, self.url, self.who, self.out = page_of, url, who, out
        self.now, self.day, self.spent = starts, 0, 0.0
        self.starts = starts
        self.learner = Learner(SIGHT[who.sight], who.blind, who.seed)
        self.log: list[dict] = []
        self.trouble: list[str] = []
        self.puzzles: dict[str, dict] = {}
        self.places: dict[str, tuple[dict, int]] = {}  # each position in which one of them asks for a move
        self.unknown: set[str] = set()
        self.pressed: Counter = Counter()  # in this visit: a button in one place of the app
        self.tried: dict[str, set[str]] = defaultdict(set)  # and moves in one position
        self.began = time.time()
        self.page: Page | None = None

    # ---------- time ----------

    def later(self, seconds: float) -> None:
        """So much of the learner's own time goes by, for the page and for the server."""
        self.now += seconds * 1000
        self.spent += seconds
        self.page.evaluate("(ms) => globalThis.__later?.(ms)", seconds * 1000)
        self.page.context.set_extra_http_headers({"X-Learner-Now": str(int(self.now))})

    # ---------- what is on the page ----------

    def look(self) -> dict:
        for _ in range(3):
            try:
                return self.page.evaluate(SCREEN)
            except PlaywrightError:  # it went to another address while it was read
                self.page.wait_for_timeout(200)
        return {"url": "", "fen": None, "told": "", "main": None, "buttons": [], "lines": [], "busy": False}

    @staticmethod
    def _sign(screen: dict) -> tuple:
        return (screen["url"], screen["fen"], screen["told"], (screen["main"] or {}).get("label"),
                tuple(b["label"] for b in screen["buttons"]), len(screen["lines"]))  # fmt: skip

    def settled(self, before: dict | None = None) -> dict:
        """The page once it has answered: nothing is on its way any more, and it stays as it is."""
        began, last, same = time.time(), None, 0
        while (gone := time.time() - began) < LONGEST:
            screen = self.look()
            sign = self._sign(screen)
            same = same + 1 if sign == last else 0
            last = sign
            still = same >= 2 and not screen["busy"] and not ways.WAITS.search(screen["told"])
            if ways.comes(screen) and gone < MOVES:
                still = False
            if still and (before is None or sign != self._sign(before) or gone > PATIENCE):
                return screen
            self.page.wait_for_timeout(60)
        return self.look()

    def note(self, does: str, screen: dict, **more) -> None:
        self.log.append({"day": self.day, "at": round(self.spent, 1), "wall": round(time.time() - self.began, 1),
                         "does": does, "fen": screen["fen"], "told": screen["told"], "lines": screen["lines"],
                         "main": (screen["main"] or {}).get("label"),
                         "offers": [b["label"] for b in ways.offers(screen)]} | more)  # fmt: skip

    def picture(self, name: str) -> None:
        if self.who.pictures and self.day in self.who.pictures:
            file = self.out / f"day{self.day}-{name}.jpg"
            if not file.exists():
                self.page.wait_for_timeout(250)
                self.page.screenshot(path=file, type="jpeg", quality=70)

    # ---------- what they do ----------

    def press(self, button: dict, screen: dict, what: str = "press") -> dict:
        self.note(what, screen, label=button["label"])
        read = sum(len(line.split()) for line in screen["lines"]) / 4 if self.who.reads else 1.5
        self.later(1.0 + min(read, 20))
        self.page.mouse.click(button["x"], button["y"])
        return self.settled(screen)

    def play(self, uci: str, screen: dict) -> dict:
        for square in (uci[:2], uci[2:4]):
            box = self.page.locator(f"[data-testid=desk-board] [data-square={square}]").first.bounding_box()
            self.page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
            self.page.wait_for_timeout(40)
        if len(uci) == 5:
            names = {"q": "queen", "r": "rook", "b": "bishop", "n": "knight"}
            choice = self.page.get_by_role("button", name=re.compile(names[uci[4]], re.I))
            if choice.count():
                choice.first.click()
        return self.settled(screen)

    def known_puzzle(self, fen: str) -> tuple[dict, int] | None:
        """The puzzle of the player's sets that this position belongs to, and how many of its moves were made. The
        server is asked once for each position that is new here."""
        place = _place(fen)
        if place not in self.places and place not in self.unknown:
            self._fetch()
            self.unknown.add(place)
        return self.places.get(place)

    def _fetch(self) -> None:
        api = self.page.context.request
        for one in reversed(api.get(f"{self.url}/api/puzzle-sets").json()["sets"][:4]):
            for puzzle in api.get(f"{self.url}/api/puzzle-sets/{one['id']}").json()["puzzles"]:
                self.puzzles[puzzle["id"]] = puzzle
                board = chess.Board(puzzle["fen"])
                for at, uci in enumerate(line_of(puzzle)):
                    if at % 2 == 0:
                        self.places[_place(board.fen())] = puzzle, at
                    board.push_uci(uci)

    def solve(self, screen: dict, puzzle: dict) -> dict:
        """One puzzle, from its first move to where nothing is asked any more."""
        when = (self.now - self.starts) / DAY
        knows, wrong, tried = self.learner.begins(puzzle["id"], when), 0, set()
        meeting, themes = self.learner.met[puzzle["id"]], frozenset(puzzle["themes"])
        about = {"puzzle": puzzle["id"], "meeting": meeting, "themes": puzzle["themes"], "rating": puzzle["rating"]}
        begun, knows_now = screen, False
        self.picture("asked")
        for _ in range(16):
            at = self._at(screen, puzzle)
            if at is None:
                break
            board = chess.Board(screen["fen"])
            uci = line_of(puzzle)[at]
            if not knows:
                uci = self.learner.move(board, meeting, without=frozenset(tried), themes=themes)
            self.later(5 if knows else self.who.thinks)
            self.note("move", screen, uci=uci, **about)
            screen = self._taken(self.play(uci, screen), puzzle)
            if self._at(screen, puzzle) != at:
                tried.clear()
                knows_now = is_right(puzzle, at, board, uci)  # a good move that is not the answer ends it too
                continue
            wrong += 1
            tried.add(uci)
            self.note("wrong", screen, uci=uci, **about)
            self.picture("wrong")
            shows = next((b for b in screen["buttons"] if ways.SHOWS.match(b["label"])), None)
            if wrong >= TRIES and shows:
                screen, knows_now = self.press(shows, screen, "shown"), True
                break
        screen = self.settled()
        if knows_now:
            self.learner.ends(puzzle["id"], when, knows)
        self.note("solved" if wrong == 0 else "met", screen, first=wrong == 0, begun=begun["lines"], **about)
        self.picture("answered")
        return screen

    def _at(self, screen: dict, puzzle: dict) -> int | None:
        """Which move of the puzzle is asked for now, or None when none is."""
        found = self.known_puzzle(screen["fen"]) if screen["fen"] and self.asks(screen) else None
        return found[1] if found and found[0]["id"] == puzzle["id"] else None

    def _taken(self, screen: dict, puzzle: dict) -> dict:
        """The page once a move in a puzzle has had its answer: the next one is asked for, or it is over. In between the
        board shows what a wrong move runs into."""
        until = time.time() + MOVES
        while self._at(screen, puzzle) is None and self.asks(screen) and time.time() < until:
            self.page.wait_for_timeout(150)
            screen = self.settled()
        return screen

    def asks(self, screen: dict) -> bool:
        return ways.asks(screen, lambda: self.known_puzzle(screen["fen"]) is not None)

    def visit(self, day: int) -> None:
        self.day, self.spent = day, 0.0
        self.now = self.starts + day * DAY
        self.page = self.page_of(self.now)
        self.page.on("pageerror", lambda error: self.trouble.append(f"day {day}: {error}"[:300]))
        self.page.on("response", lambda got: self._answered(got.status, got.url))
        self.page.goto(self.url, wait_until="load")
        self.page.wait_for_timeout(700)
        screen = self.settled()
        self._quiet(screen)
        screen = self.settled()
        self.note("open", screen)
        self.picture("opens")
        self.pressed.clear()
        self.tried.clear()
        moves, lost = 0, 0
        for _ in range(AT_MOST):
            if self.spent > LONG:
                break
            asked = self.asks(screen)
            if asked and (found := self.known_puzzle(screen["fen"])):
                screen, moves = self.solve(screen, found[0]), 0
            elif asked and moves < GAME and not (screen["main"] and moves == 0):  # a free board is there on most pages
                screen, moves = self.move(screen), moves + 1
            elif way := ways.on(screen, self.who.reads, lambda b: self.pressed[self._where(b, screen)] >= ENOUGH):  # noqa: B023
                if ways.REPEATS.search(way["label"]):
                    self.picture("set-over")
                self.pressed[self._where(way, screen)] += 1
                screen, moves = self.press(way, screen), 0
            else:
                self.note("dead end", screen)
                self.picture("dead-end")
                if lost == LOST:
                    break
                screen, moves, lost = self.start_again(screen), 0, lost + 1
        self.note("leave", screen)
        self.picture("leaves")
        self.page.close()

    @staticmethod
    def _where(button: dict, screen: dict) -> tuple:
        return button["label"], screen["url"], screen["told"], screen["fen"] and _place(screen["fen"])

    def move(self, screen: dict) -> dict:
        """A move that belongs to no puzzle: in a lesson, or in a game against Stockfish. Not one again that was not
        taken here, or that they took back."""
        tried = self.tried[_place(screen["fen"])]
        self.later(self.who.thinks / 2)
        uci = self.learner.move(chess.Board(screen["fen"]), without=frozenset(tried))
        tried.add(uci)
        self.note("move", screen, uci=uci)
        after = self.play(uci, screen)
        if after["fen"] == screen["fen"] and self.asks(after):
            self.note("wrong", after, uci=uci)
            shows = next((b for b in after["buttons"] if ways.SHOWS.match(b["label"])), None)
            if len(tried) >= TRIES and shows:
                after = self.press(shows, after, "shown")
        return after

    def start_again(self, screen: dict) -> dict:
        """Nothing here leads on, so they go to a new page, as they would from the menu."""
        self.later(5)
        self.page.keyboard.press("Alt+n")
        return self.settled(screen)

    def _quiet(self, screen: dict) -> None:
        """Stockfish in the browser is turned off, which changes nothing here and leaves the computer to the others."""
        if one := next((b for b in screen["buttons"] if b["named"] == "Engine" and b["pressed"] == "true"), None):
            self.page.mouse.click(one["x"], one["y"])

    def _answered(self, status: int, url: str) -> None:
        if status >= 400:
            self.trouble.append(f"day {self.day}: {status} from {url.removeprefix(self.url)}")


def _place(fen: str) -> str:
    """A position without its counts of moves."""
    return " ".join(fen.split()[:4])


def newest_game(data: Path) -> float:
    with duckdb.connect(str(data / "coach.duckdb"), read_only=True) as con:
        return con.execute("SELECT epoch(max(end_time)) FROM games").fetchone()[0]


def go(checkout: Path, port: int, who: Who, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    data = Path(tempfile.mkdtemp(prefix="learner-", dir=stand._temp()))
    try:
        stand.world(data)
        starts = (newest_game(data) + timedelta(hours=AT).total_seconds()) * 1000
        env = {"LEARNER_NOW": str(starts / 1000), "LEARNER_SEED": str(who.seed)}
        code = (HERE / "server.py").read_text(encoding="utf-8")
        with stand.serving(checkout, port, data, code=code, **env) as url, sync_playwright() as p:
            browser = p.chromium.launch(channel="chrome")
            phone = who.size[0] < 600
            context = browser.new_context(
                viewport={"width": who.size[0], "height": who.size[1]}, has_touch=phone, is_mobile=phone,
                device_scale_factor=2 if phone else 0.7, color_scheme="light", timezone_id="Australia/Perth",
                extra_http_headers={"X-Learner-Now": str(int(starts))},
            )  # fmt: skip
            if who.level:
                context.request.patch(f"{url}/api/player", data={"level": who.level})

            def page_of(now: float) -> Page:
                context.set_extra_http_headers({"X-Learner-Now": str(int(now))})
                context.add_init_script(CLOCK % int(now))
                return context.new_page()

            visits = Visits(page_of, url, who, starts, out)
            began = time.time()
            try:
                for day in who.days:
                    visits.visit(day)
            finally:
                met = [q for i, q in visits.puzzles.items() if visits.learner.met[i]]
                kept = {
                    "who": who.name, "log": visits.log, "trouble": visits.trouble, "puzzles": visits.puzzles,
                    "chances": {q["id"]: visits.learner.chance(q) for q in met},
                    "traces": {i: [t.on, t.half] for i, t in visits.learner.traces.items()},
                    "starts": datetime.fromtimestamp(starts / 1000).isoformat(), "took": round(time.time() - began),
                }  # fmt: skip
                places.write(out / "log.json", json.dumps(kept, indent=1))
                visits.learner.close()
                browser.close()
    finally:
        shutil.rmtree(data, ignore_errors=True)


if __name__ == "__main__":
    if os.name == "nt":
        from chess_coach import fullspeed

        fullspeed.ask()
    folder, port, name, out = sys.argv[1:]
    go(Path(folder).resolve(), int(port), CAST[name], Path(out).resolve())

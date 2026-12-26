"""Drives the pages of two checkouts the way hands do, and writes down what was seen and what it cost.

    python smooth_drive.py <job.json>        with Playwright; `smooth.py` starts it and judges what it writes

The job names what to do, the folder for what comes of it, and the address of each side's server:

- `seen`: all the pulling and pressing, with both sides at once, because nothing in it is a time.
- `slow`: how long nothing moves on a processor that is four times slower, in turns, with nothing else running.
- `strip`: one picture of the steps in which the most went wrong, for whoever mends them.
"""

import base64
import html
import json
import sys
import threading
import time
from collections.abc import Callable, Iterable
from pathlib import Path

from playwright.sync_api import sync_playwright

from loops import places
from loops.measures.browser import LONG_QUESTION, QUESTION, Tab, open_chrome

PAGES = ("play", "games", "puzzles", "lessons", "encyclopedia", "progress", "ai", "you")
WIDE, NARROW = 1760, 344
LOOK_EVERY = 9  # steps of a sweep between two looks for what is cut off or covered
FRESH = ((1760, 900), (1440, 900), (1366, 768), (1280, 720), (1024, 768), (900, 900), (768, 1024), (600, 900),
         (390, 844))  # fmt: skip
SAID = places.STATE / "stockfish-said.json"  # what the real one said to each question, for the next time it is asked
TURNS = {"iPad": (2, (1024, 768)), "large iPad": (2, (1180, 820)), "phone": (3, (844, 390))}


def there_and_back(start: int, end: int, step: int) -> list[int]:
    way = [*range(start, end, -step), end]
    return way + way[-2::-1]


def told(tab: Tab) -> None:
    """Until the whole answer has come."""
    tab.page.wait_for_function("() => { const t = window.__measure.talk; return t.whole > 1 && t.given === t.whole; }",
                               timeout=120_000)  # fmt: skip
    tab.rest()


def forced(events: list[dict]) -> int:
    """How often a script asked where something is while the page had changed, and the browser had to stop and work it
    out: the layouts and stylings within the time of a script. These do not hang on how many frames there were."""
    scripts = {"FunctionCall", "EvaluateScript", "FireAnimationFrame", "TimerFire", "RunMicrotasks", "EventDispatch"}
    runs: dict[int, list[tuple[float, float]]] = {}
    for e in events:
        if e["name"] in scripts and "dur" in e:
            runs.setdefault(e["tid"], []).append((e["ts"], e["ts"] + e["dur"]))
    return sum(
        any(begun <= e["ts"] < ended for begun, ended in runs.get(e["tid"], []))
        for e in events if e["name"] in ("Layout", "UpdateLayoutTree")
    )  # fmt: skip


class Side:
    """One checkout: what was seen on its pages, in the order in which it was done."""

    def __init__(self, browser, base: str, known: dict, state: dict | None = None):
        self.browser, self.base, self.known, self.state = browser, base, known, state
        self.seen: dict = {"paths": [], "looks": {}, "fresh": {}, "counts": {}, "wrong": [], "seconds": {}}

    def tab(self, size: tuple[int, int] = (1440, 900), **more) -> Tab:
        return Tab(self.browser, self.base, self.known, size, self.state, **more)

    def path(self, name: str, kind: str, step: int, trail: list[dict]) -> None:
        """`kind` says what the trail is judged by, in `smooth.py`."""
        self.seen["paths"].append({"name": name, "kind": kind, "step": step, "trail": trail})

    def look(self, tab: Tab, name: str) -> None:
        self.seen["looks"][name] = tab.do("look")

    def all(self, parts: Iterable[Callable[[], None]]) -> None:
        for part in parts:
            begun = time.time()
            part()
            self.seen["seconds"][part.__name__] = round(time.time() - begun, 1)

    # ---------- the beginning ----------

    def begin(self) -> None:
        """One thread with a game that was looked at and a question with its answer, which every page after it finds."""
        with self.tab() as tab:
            tab.open()
            tab.page.keyboard.press("Enter")
            tab.page.wait_for_url("**/thread/**")
            tab.page.wait_for_selector("[data-sheet=score] .moves:not(.empty)", timeout=90_000)
            tab.rest()
            tab.ask(QUESTION)
            tab.page.wait_for_selector(".talk .words ul")
            tab.rest()
            self.state = tab.context.storage_state()

    # ---------- the window ----------

    def sweep(self, tab: Tab, name: str, sizes: list[tuple[int, int]], step: int, kind: str = "window") -> None:
        """Through all these sizes, one after another. What stood there before the end of a step is kept as well."""
        tab.size(*sizes[0])
        tab.rest()  # the talk goes to its place a moment later, and the line that is read is picked there
        tab.do("start", {"line": True})
        tab.do("settled", list(sizes[0]))
        trail = []
        for at, (width, height) in enumerate(sizes):
            tab.size(width, height)
            *before, last = tab.do("settled", [width, height])
            trail.append({"w": width, "h": height, "at": last["at"], "before": [f["at"] for f in before]})
            if at % (LOOK_EVERY if kind == "window" else 3) == 0:
                self.look(tab, f"{name} {width}x{height}")
        tab.do("stop")
        self.path(name, kind, step, trail)

    def window(self) -> None:
        with self.tab((WIDE, 900)) as tab:
            tab.open()
            self.sweep(tab, "900 high", [(w, 900) for w in there_and_back(WIDE, NARROW, 7)], 7)
            self.sweep(tab, "640 high", [(w, 640) for w in there_and_back(WIDE, NARROW, 11)], 11)
            self.sweep(tab, "1280 wide", [(1280, h) for h in there_and_back(900, 460, 7)], 7)
            self.sweep(tab, "1024 wide", [(1024, h) for h in there_and_back(900, 460, 11)], 11)
            self.seen["wrong"] += tab.wrong

    def pages(self) -> None:
        with self.tab((WIDE, 900)) as tab:
            for page in PAGES:
                tab.open(page)
                self.sweep(tab, page, [(w, 900) for w in range(WIDE, NARROW, -47)], 47, "page")
            self.seen["wrong"] += tab.wrong

    def fresh(self) -> None:
        """Where everything lies on a page that is opened in a window of this size, beside where it lies when the window
        was pulled to this size."""
        with self.tab() as pulled:
            pulled.open()
            for size in FRESH:
                pulled.size(*size)
                pulled.rest()
                with self.tab(size) as tab:
                    self.seen["fresh"]["{}x{}".format(*size)] = [tab.open().do("now"), pulled.do("now")]
                    self.seen["wrong"] += tab.wrong

    def turned(self) -> None:
        """A tablet and a phone that are turned, twice."""
        for name, (dense, (long, short)) in TURNS.items():
            ways = [(long, short), (short, long)]
            with self.tab(ways[0], touch=True, dense=dense) as tab:
                tab.open()
                self.sweep(tab, f"{name} turned", ways * 2 + ways[:1], long - short, "turn")
                for way in ways:
                    tab.size(*way)
                    tab.rest()
                    self.look(tab, f"{name} {way[0]}x{way[1]}")
                    with self.tab(way, touch=True, dense=dense) as other:
                        self.seen["fresh"][f"{name} {way[0]}x{way[1]}"] = [other.open().do("now"), tab.do("now")]
                self.seen["wrong"] += tab.wrong

    # ---------- a hand ----------

    def pull(self, tab: Tab, name: str, grip: str, way: tuple[int, int], far: int, step: int = 7) -> None:
        """Takes an edge and pulls it out and in, a few pixels in each frame, and lets go of it."""
        box = tab.page.locator(grip).bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        tab.do("start", {"line": True})
        tab.page.mouse.move(x, y)
        tab.page.mouse.down()
        tab.do("settled")
        trail = []
        for by in [*range(0, far, step), *range(far, -far, -step), *range(-far, 1, step)]:
            hand = (x + way[0] * by, y + way[1] * by)
            tab.page.mouse.move(*hand)
            *before, last = tab.do("settled")
            trail.append({"hand": hand, "at": last["at"], "before": [f["at"] for f in before]})
        tab.page.mouse.up()
        *before, last = tab.do("settled")
        trail.append({"hand": None, "at": last["at"], "before": [f["at"] for f in before]})
        tab.do("stop")
        self.path(name, "pull", step, trail)
        tab.page.locator(grip).dblclick()
        tab.page.mouse.move(5, 5)
        tab.rest()

    def pulls(self) -> None:
        with self.tab() as tab:
            tab.open()
            self.pull(tab, "edge of the talk", '[aria-label="How wide the coach\'s sheet is"]', (-1, 0), 260)
            self.pull(tab, "edge of the scoresheet", '[aria-label="How wide the scoresheet is"]', (1, 0), 200)
            tab.page.keyboard.press("Control+b")
            tab.rest()
            self.pull(tab, "edge of the list", '[aria-label="How wide the list is"]', (1, 0), 120)
            tab.page.keyboard.press("Control+b")
            tab.size(1280, 800)
            tab.rest()
            self.pull(tab, "edge between the sheets", '[aria-label="How high the scoresheet is"]', (0, 1), 200)
            self.seen["wrong"] += tab.wrong

    def finger(self) -> None:
        """The sheet of a phone, pulled up over the board and down again by its head."""
        with self.tab((390, 844), touch=True, dense=3) as tab:
            tab.open()
            head = tab.page.locator("[data-sheet=talk] .pull-head").bounding_box()
            x, y = head["x"] + head["width"] / 3, head["y"] + 12

            def touch(what: str, at: float | None) -> dict:
                points = [] if at is None else [{"x": x, "y": at}]
                tab.cdp.send("Input.dispatchTouchEvent", {"type": what, "touchPoints": points})
                *before, last = tab.do("settled")
                return {"hand": None if at is None else [x, at], "at": last["at"], "before": [f["at"] for f in before]}

            tab.do("start")
            tab.do("settled")
            trail = [touch("touchStart", y)]
            trail += [touch("touchMove", y - by) for by in [*range(0, 280, 8), *range(280, -1, -8)]]
            trail.append(touch("touchEnd", None))
            tab.do("stop")
            self.path("the sheet of a phone", "pull", 8, trail)
            self.seen["wrong"] += tab.wrong

    def panels(self) -> None:
        """Everything that opens and closes. A movement is seen by its own time, so a slow frame changes nothing."""
        with self.tab() as tab:
            tab.open()
            tab.cdp.send("Animation.enable")
            for width in (1440, 1180):
                tab.size(width, 900)
                tab.rest()
                begun = tab.do("now")
                for name, button in {
                    "the talk goes": "[data-sheet=talk] .put-away",
                    "the talk comes": "[data-tongue=talk]",
                    "the scoresheet goes": "[data-sheet=score] .put-away",
                    "the scoresheet comes": "[data-tongue=score]",
                    "the list goes": "[data-sheet=list] .put-away",
                    "the engine goes": "main.stage button.engine",
                    "the engine comes": "main.stage button.engine",
                }.items():
                    if "list" in name:  # it comes by its key, and what a key does is there at once
                        tab.page.keyboard.press("Control+b")
                        tab.rest()
                    before = tab.do("now")
                    # Its time goes a hundred times slower until we have all of it, however busy the computer is.
                    tab.cdp.send("Animation.setPlaybackRate", {"playbackRate": 0.01})
                    tab.page.click(button)
                    way = tab.do("through")
                    tab.cdp.send("Animation.setPlaybackRate", {"playbackRate": 1})
                    tab.page.mouse.move(5, 5)
                    tab.rest()
                    trail = [{"at": at, "before": []} for at in (before, *way, tab.do("now"))]
                    self.path(f"{name} at {width}", "panel", 0, trail)
                self.seen["fresh"][f"all put away and back at {width}"] = [begun, tab.do("now")]
            self.seen["wrong"] += tab.wrong

    def moves(self) -> None:
        """Along the moves of the game, with the bar of the chances beside the board."""
        with self.tab() as tab:
            tab.open()
            tab.do("start")
            tab.do("settled")
            trail = []
            for _ in range(24):
                tab.page.keyboard.press("ArrowRight")
                tab.rest()
                *before, last = tab.do("settled")
                trail.append({"at": last["at"], "before": [f["at"] for f in before]})
            self.path("along the moves", "moves", 0, trail)
            self.seen["wrong"] += tab.wrong

    # ---------- an answer that comes in pieces ----------

    def answer(self) -> None:
        for name, size, touch in (("answer", (1440, 900), False), ("answer on a phone", (390, 844), True)):
            with self.tab(size, touch=touch) as tab:
                tab.open()
                tab.ask(LONG_QUESTION, every=1, held=True)
                tab.rest()  # what goes up for the question goes by its own time, and is not looked at here
                tab.do("start", {"words": True})
                tab.do("settled")
                tab.answers()
                told(tab)
                self.path(name, "answer", 0, [{"at": f["at"], "before": []} for f in tab.do("stop")])
                self.look(tab, name)
                self.seen["wrong"] += tab.wrong

    # ---------- what it costs ----------

    def counted(self, tab: Tab, name: str, act: Callable[[], None]) -> None:
        """What the browser had to do for this: how often it laid the page out and styled it, how many elements it
        styled, and how many functions ran."""
        events: list[dict] = []
        tab.cdp.on("Tracing.dataCollected", lambda got: events.extend(got["value"]))
        done = []
        tab.cdp.on("Tracing.tracingComplete", lambda e: done.append(e))
        tab.cdp.send("Profiler.enable")
        tab.cdp.send("Profiler.startPreciseCoverage", {"callCount": True, "detailed": False})
        tab.cdp.send("Tracing.start", {"transferMode": "ReportEvents",
                                       "traceConfig": {"includedCategories": ["devtools.timeline"]}})  # fmt: skip
        tab.do("drawn.start")
        before = tab.counts()
        act()
        after = tab.counts()
        drawn = tab.do("drawn.stop")
        ran = tab.cdp.send("Profiler.takePreciseCoverage")["result"]
        tab.cdp.send("Profiler.stopPreciseCoverage")
        tab.cdp.send("Tracing.end")
        while not done:
            tab.page.wait_for_timeout(20)
        ours = [(f["functionName"] or "without a name", f["ranges"][0]["count"])
                for s in ran if "/_expo/" in s["url"] for f in s["functions"]]  # fmt: skip
        self.seen["counts"][name] = {
            "layouts": after["LayoutCount"] - before["LayoutCount"],
            "stylings": after["RecalcStyleCount"] - before["RecalcStyleCount"],
            "forced": forced(events),
            "styled": sum(e["args"].get("elementCount", 0) for e in events if e["name"] == "UpdateLayoutTree"),
            "calls": sum(n for _, n in ours), "most": sorted(ours, key=lambda x: -x[1])[:5], **drawn,
        }  # fmt: skip

    def costs(self) -> None:
        with self.tab() as tab:
            tab.open()
            tab.do("drawn.start")
            tab.do("drawn.stop")

            def window() -> None:
                for width in there_and_back(1440, 704, 8):
                    tab.size(width, 900)
                    tab.do("after", 3)

            def edge() -> None:
                grip = tab.page.locator('[aria-label="How wide the coach\'s sheet is"]').bounding_box()
                x, y = grip["x"] + 10, grip["y"] + 300
                tab.page.mouse.move(x, y)
                tab.page.mouse.down()
                for by in there_and_back(200, 0, 5):
                    tab.page.mouse.move(x - by, y)
                    tab.do("after", 3)
                tab.page.mouse.up()
                tab.page.mouse.move(5, 5)
                tab.rest()

            def along() -> None:
                for _ in range(20):
                    tab.page.keyboard.press("ArrowRight")
                    tab.rest()

            def answer() -> None:
                tab.ask(LONG_QUESTION, every=2)
                told(tab)

            for part in (window, edge, along, answer):
                tab.rest()
                self.counted(tab, part.__name__, part)
            self.seen["wrong"] += tab.wrong


PARTS = ("window", "pages", "fresh", "turned", "pulls", "finger", "panels", "moves", "answer", "costs")


def seen(job: dict) -> None:
    """Both sides at once. The second begins when the first has heard what Stockfish says, so both hear the same."""
    known: dict = json.loads(SAID.read_text(encoding="utf-8")) if SAID.exists() else {}
    before = len(known)
    trouble: list[BaseException] = []

    def one(name: str, begun: threading.Event, wait: threading.Event | None) -> None:
        try:
            with sync_playwright() as p:
                browser = open_chrome(p)
                side = Side(browser, job["sides"][name], known)
                if wait and not before:
                    wait.wait()
                side.all([side.begin])
                begun.set()
                for part in job.get("parts") or PARTS:
                    side.all([getattr(side, part)])
                    said = json.dumps(side.seen | {"state": side.state})
                    Path(job["out"], f"seen-{name}.json").write_text(said, encoding="utf-8")
                browser.close()
        except BaseException as error:
            trouble.append(error)
            raise
        finally:
            begun.set()

    events = [threading.Event() for _ in job["sides"]]
    hands = [
        threading.Thread(target=one, args=(name, events[n], events[n - 1] if n else None))
        for n, name in enumerate(job["sides"])
    ]
    for hand in hands:
        hand.start()
    for hand in hands:
        hand.join()
    if len(known) > before:
        places.write(SAID, json.dumps(known))
    if trouble:
        sys.exit(f"It did not get to the end: {trouble[0]}")


def slow(job: dict) -> None:
    """How long nothing could move, in ms, while the window is pulled and while an answer comes."""
    known: dict = json.loads(SAID.read_text(encoding="utf-8")) if SAID.exists() else {}
    out: dict = {name: {"a pull": [], "an answer": []} for name in job["sides"]}
    with sync_playwright() as p:
        browser = open_chrome(p, hurry=False)
        for turn in range(job.get("turns", 2)):
            for name in list(job["sides"])[:: 1 if turn % 2 == 0 else -1]:
                with Side(browser, job["sides"][name], known, job["states"][name]).tab() as tab:
                    tab.open()
                    tab.cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
                    for what, act in {
                        "a pull": lambda tab=tab: [
                            (tab.size(w, 900), tab.do("after", 2)) for w in there_and_back(1440, 704, 32)
                        ],
                        "an answer": lambda tab=tab: (tab.ask(LONG_QUESTION, every=1), told(tab)),
                    }.items():
                        tab.do("after", 30)
                        before = len(tab.do("slow.all"))
                        act()
                        tab.do("after", 30)
                        out[name][what].append(sum(blocked for *_, blocked in tab.do("slow.all")[before:]))
                    tab.cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
        browser.close()
    Path(job["out"], "times.json").write_text(json.dumps(out), encoding="utf-8")


# ---------- what the worst steps look like ----------


def framed(picture: bytes | None, size: tuple[int, int], here: dict, there: dict) -> str:
    """One side of a pair: what was seen, with a line round each thing that lies elsewhere in the other one."""
    scale = 420 / size[1]
    boxes = ""
    for name, (x, y, w, h) in here.items():
        if name in there and max(abs(a - b) for a, b in zip((x, y, w, h), there[name], strict=True)) < 0.5:
            continue
        place = f"left:{x * scale:.1f}px;top:{y * scale:.1f}px;width:{w * scale:.1f}px;height:{h * scale:.1f}px"
        boxes += f'<i style="{place}"><b>{html.escape(name)}</b></i>'
    src = f'<img src="data:image/png;base64,{base64.b64encode(picture).decode()}">' if picture else ""
    return f'<div class="one" style="width:{size[0] * scale:.0f}px">{src}{boxes}</div>'


STYLE = """body { margin: 16px; font: 14px sans-serif; background: white } h2 { font-size: 15px; margin: 18px 0 4px }
p { margin: 0 0 6px; color: #444 } .pair { display: flex; gap: 12px } .one { position: relative; height: 420px;
background: #ddd; overflow: hidden } img { width: 100%; height: 100% } i { position: absolute; outline: 2px solid red }
b { position: absolute; left: 0; top: 0; font: 11px sans-serif; background: red; color: white; padding: 0 3px }"""


def strip(job: dict) -> None:
    ((name, base),) = job["sides"].items()
    pairs = []
    with sync_playwright() as p:
        browser = open_chrome(p)
        with Side(browser, base, {}, job["states"][name]).tab() as tab:
            tab.open()
            for n, moment in enumerate(job["moments"], 1):
                shown = ""
                for one, other in (("before", "after"), ("after", "before")):
                    step = moment[one]
                    size, picture = (step["w"], step["h"]) if "w" in step else (1440, 900), None
                    if moment["pictured"]:
                        tab.size(*size)
                        tab.rest()
                        picture = tab.picture()
                    shown += framed(picture, size, step["at"], moment[other]["at"])
                title, said = html.escape(moment["title"]), html.escape("; ".join(moment["said"][:10]))
                pairs.append(f'<h2>{n}. {title}</h2><p>{said}</p><div class="pair">{shown}</div>')
        page = browser.new_page(viewport={"width": 1700, "height": 900})
        page.set_content(f"<style>{STYLE}</style>{''.join(pairs)}")
        page.screenshot(path=Path(job["out"], "strip.png"), full_page=True)
        browser.close()


def main() -> None:
    job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    {"seen": seen, "slow": slow, "strip": strip}[job["do"]](job)


if __name__ == "__main__":
    main()

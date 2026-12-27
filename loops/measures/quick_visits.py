"""What a browser asks for: on a first visit, on a second one, and on each page.

    python quick_visits.py <job.json>        with Playwright; `quick.py` starts it and judges what it writes

Nothing of `page.js` is in the way before the page has come: the app's own Stockfish and its own requests are counted.
"""

import json
import sys
import threading
import time
import zlib
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from loops.measures.browser import open_chrome, script_of_the_page

PAGES = ("play", "games", "puzzles", "lessons", "encyclopedia", "progress", "ai", "you")
LATENCY = 400  # ms for each request, so that what waits for what is seen, and not how fast this computer is
USABLE = """(() => {
  const wait = () => {
    const board = document.querySelector('main.stage .grid');
    // Before React has taken it, the board is a picture of the last visit.
    if (board && Object.keys(board).some((key) => key.startsWith('__react'))) window.__usable = performance.now();
    else requestAnimationFrame(wait);
  };
  wait();
})()"""


class Visit:
    """One page from its address until nothing is asked for any more."""

    def __init__(self, context, latency: int = 0):
        self.page = context.new_page()
        self.page.add_init_script(USABLE)
        self.cdp = context.new_cdp_session(self.page)
        self.cdp.send("Network.enable")
        if latency:
            slow = {"offline": False, "latency": latency, "downloadThroughput": -1, "uploadThroughput": -1}
            self.cdp.send("Network.emulateNetworkConditions", slow)
        self.asked: dict[str, list[str]] = {}  # by address: each time it was asked for
        self.times: dict[str, list[float]] = {}  # when that was, by the day and by the browser, and its end
        self.kept: set[str] = set()  # what the browser had already
        self.same: set[str] = set()  # what it asked about, and heard that it is still the same
        self.cdp.on("Network.requestServedFromCache", lambda e: self.kept.add(e["requestId"]))
        self.cdp.on("Network.responseReceived", self._answered)
        self.cdp.on("Network.responseReceivedExtraInfo", self._said)
        self.cdp.on("Network.requestWillBeSent", self._asked)
        self.cdp.on("Network.loadingFinished", self._came)
        self.all: list = []
        self.wrong: list[str] = []
        self.page.on("request", lambda r: self.all.append(r))
        self.page.on("pageerror", lambda e: self.wrong.append(str(e)[:200]))

    def _asked(self, e: dict) -> None:
        self.asked.setdefault(e["request"]["url"], []).append(e["requestId"])
        self.times[e["requestId"]] = [e["wallTime"], e["timestamp"]]

    def _came(self, e: dict) -> None:
        if e["requestId"] in self.times:
            self.times[e["requestId"]].append(e["timestamp"])

    def _answered(self, e: dict) -> None:
        if e["response"].get("fromDiskCache") or e["response"].get("fromPrefetchCache"):
            self.kept.add(e["requestId"])

    def _said(self, e: dict) -> None:
        if e["statusCode"] == 304:  # the answer that the page is given says 200 all the same
            self.same.add(e["requestId"])

    def go(self, url: str) -> dict:
        self.page.goto(url, wait_until="load", timeout=90_000)
        self.page.wait_for_function("() => window.__usable || document.querySelector('section.leaf')", timeout=90_000)
        self.rest()
        self.page.evaluate(script_of_the_page())
        seen = self.page.evaluate("() => window.__measure.look()")
        came = self.page.evaluate("() => [window.__usable ?? null, performance.timeOrigin]")
        out = {"usable": came[0], "words": seen["words"], "press": seen["press"], "wrong": self.wrong,
               "requests": [self._one(r, came[1]) for r in self.all]}  # fmt: skip
        self.page.close()
        return out

    def rest(self, still: float = 1.5, most: float = 60) -> None:
        """Until all that was asked for has come and nothing new was asked for."""
        until, many, since = time.time() + most, -1, time.time()
        while time.time() < until:
            self.page.wait_for_timeout(100)
            waiting = [r for r in self.all if r.timing["responseEnd"] < 0 and not r.failure]
            if len(self.all) != many or waiting:
                many, since = len(self.all), time.time()
            elif time.time() - since > still:
                return
        raise RuntimeError(f"This page asks for more and more: {[r.url for r in self.all[-5:]]}")

    def _one(self, request, origin: float) -> dict:
        path, answer = urlsplit(request.url), request.response()
        one = self.asked[request.url].pop(0) if self.asked.get(request.url) else ""
        if len(self.times.get(one, [])) == 3:
            day, asked, came = self.times[one]
            begun, took = day * 1000 - origin, (came - asked) * 1000
        else:  # asked for by a worker, whose requests this session does not hear of
            begun, took = request.timing["startTime"] - origin, max(0, request.timing["responseEnd"])
        name = path.path + (f"?{path.query}" if path.query else "")
        out = {"method": request.method, "path": name, "kept": one in self.kept, "begun": begun, "ended": begun + took,
               "status": 304 if one in self.same else answer.status if answer else None}  # fmt: skip
        if path.path.startswith("/api/"):
            out["bytes"] = len(zlib.compress(answer.body()))
        return out


def side(browser, base: str) -> dict:
    out: dict = {"pages": {}}
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    out["first"] = Visit(context, LATENCY).go(f"{base}/")
    out["second"] = Visit(context, LATENCY).go(f"{base}/")
    for page in PAGES:
        out["pages"][page] = Visit(context).go(f"{base}/{page}")
    context.close()
    return out


def main() -> None:
    job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    trouble: list[BaseException] = []

    def one(name: str) -> None:
        try:
            with sync_playwright() as p:
                browser = open_chrome(p)
                seen = side(browser, job["sides"][name])
                browser.close()
            Path(job["out"], f"visits-{name}.json").write_text(json.dumps(seen), encoding="utf-8")
        except BaseException as error:
            trouble.append(error)
            raise

    hands = [threading.Thread(target=one, args=(name,)) for name in job["sides"]]
    for hand in hands:
        hand.start()
    for hand in hands:
        hand.join()
    if trouble:
        sys.exit(f"It did not get to the end: {trouble[0]}")


if __name__ == "__main__":
    main()

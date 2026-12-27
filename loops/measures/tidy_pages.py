"""Whether two servers show the same pages, for `tidy`. It runs in a Python with Playwright and the installed Chrome:

    uv run --no-project --with playwright==1.57.0 python tidy_pages.py <address of a> <address of b> <folder>

Every page is opened on both sides, wide in light and as a phone in dark, and a few things are pressed. Two views are
the same when they hold the same things in the same places and their pictures are alike. What differs is looked at
again, and counts when it differs each of three times. The bar of the chances and what Stockfish says are only there or
not: Stockfish works on them for as long as the computer gives it, and comes to another depth each time.
"""

import base64
import contextlib
import json
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import Browser, Page, sync_playwright
from playwright.sync_api import Error as PlaywrightError

LOOKS = {"wide": (1440, 900, "light"), "phone": (390, 844, "dark")}
SOLVE, ROW = "button:has-text('Solve')", "[data-row], tbody tr, .rows > *"
VIEWS: dict[str, list[tuple[str, str]]] = {  # an address, and what is done there: (what, on what)
    "": [], "play": [], "games": [], "puzzles": [], "lessons": [], "ai": [], "encyclopedia": [], "progress": [],
    "you": [], "you/looks": [], "encyclopedia/tactics": [], "encyclopedia/tactics/fork": [],
    "games?opened": [("click", ROW), ("key", "ArrowLeft"), ("key", "ArrowLeft")],
    "puzzles?begun": [("click", SOLVE)],
    "?keys": [("key", "?")],
    "?menu": [("key", "/"), ("type", "fork")],
    "play?turned": [("key", "f")],
}  # fmt: skip
TIMED = ".chance, .stockfish"
LOOKED = 3  # times at what differs
# Everything that is drawn: what it is, what it says and where it lies. Names that are made anew each time are left out.
SHAPE = """(timed) => {
  const out = [];
  const walk = (e, deep) => {
    if (e.nodeType === 3) { const t = e.data.trim(); if (t) out.push(' '.repeat(deep) + t); return; }
    if (e.nodeType !== 1 || /^(SCRIPT|STYLE|LINK|NOSCRIPT)$/.test(e.tagName)) return;
    const r = e.getBoundingClientRect(), only = e.matches(timed);
    const told = [...e.attributes].filter((a) => !/^(id|for|style|d|points|aria-(controls|labelledby|describedby|activedescendant))$/.test(a.name) && (!only || a.name === 'class'))
      .map((a) => `${a.name}=${a.value}`).sort();
    out.push(`${' '.repeat(deep)}<${e.tagName.toLowerCase()} ${told.join(' ')}> ${[r.x, r.y, r.width, r.height].map(Math.round)}`);
    if (!only) for (const kid of e.childNodes) walk(kid, deep + 1);
  };
  walk(document.body, 0);
  return location.pathname + '\\n' + out.join('\\n');
}"""  # noqa: E501
LUCK = "(() => { let s = 7; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; })()"
# How many points of two pictures are clearly another colour.
UNLIKE = """async ([a, b]) => {
  const read = async (data) => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height);
  };
  const [x, y] = [await read(a), await read(b)];
  if (x.width !== y.width || x.height !== y.height) return -1;
  let n = 0;
  for (let i = 0; i < x.data.length; i += 4) {
    if (Math.max(...[0, 1, 2].map((c) => Math.abs(x.data[i + c] - y.data[i + c]))) > 24) n += 1;
  }
  return n;
}"""
ALIKE = 40  # points that may differ, out of a million


def rest(page: Page) -> str:
    """The shape of the page once it no longer changes, or as it is after 20 seconds."""
    with contextlib.suppress(PlaywrightError):
        page.wait_for_load_state("load", timeout=60_000)
        page.wait_for_load_state("networkidle", timeout=10_000)
    before, same, until = "", 0, time.time() + 20
    while time.time() < until and same < 4:
        now = page.evaluate(SHAPE, TIMED)
        same = same + 1 if now == before else 0
        before = now
        page.wait_for_timeout(200)
    return re.sub(r"\b[a-z]+_[0-9A-Za-z]{8,}|[0-9a-f]{8}-[0-9a-f-]{27}", "<id>", before)


def do(page: Page, how: str, on: str) -> None:
    if how == "click":
        page.locator(on).first.click(timeout=4_000)
    elif how == "type":
        page.keyboard.type(on)
    else:
        page.keyboard.press(on)


def views(browser: Browser, sides: tuple[str, str], what: str, look: str, start: float) -> list[tuple[str, bytes]]:
    """What both sides show. They are opened together, so that one loads while the other is waited for."""
    width, height, theme = LOOKS[look]
    phone = look == "phone"
    contexts = [browser.new_context(viewport={"width": width, "height": height}, color_scheme=theme, has_touch=phone,
                                    is_mobile=phone, reduced_motion="reduce") for _ in sides]  # fmt: skip
    try:
        pages, wrong = [], ([], [])
        for context, base, errors in zip(contexts, sides, wrong, strict=True):
            context.clock.install(time=start)
            context.add_init_script(LUCK)
            page = context.new_page()
            page.on("pageerror", lambda error, errors=errors: errors.append(f"error: {error}"))
            page.goto(f"{base}/{what.split('?')[0]}", wait_until="commit", timeout=60_000)
            pages.append(page)
        shapes = [rest(page) for page in pages]
        for step in VIEWS[what]:
            for page, errors in zip(pages, wrong, strict=True):
                try:
                    do(page, *step)
                except PlaywrightError:
                    errors.append(f"no {step[1]}")
            shapes = [rest(page) for page in pages]
        hide = f"{TIMED} {{ visibility: hidden !important }}"
        return [("\n".join([*errors, shape]), page.screenshot(animations="disabled", caret="hide", style=hide))
                for page, errors, shape in zip(pages, wrong, shapes, strict=True)]  # fmt: skip
    finally:
        for context in contexts:
            context.close()


def compare(browser: Browser, judge: Page, sides: tuple[str, str], what: str, look: str, start: float) -> dict:
    (shape_a, seen_a), (shape_b, seen_b) = views(browser, sides, what, look, start)
    points = 0
    if seen_a != seen_b:
        points = judge.evaluate(UNLIKE, [base64.b64encode(s).decode() for s in (seen_a, seen_b)])
    return {"same": shape_a == shape_b and 0 <= points <= ALIKE, "points": points, "shape": shape_a == shape_b,
            "a": (shape_a, seen_a), "b": (shape_b, seen_b)}  # fmt: skip


def main() -> None:
    sides, folder = (sys.argv[1], sys.argv[2]), Path(sys.argv[3])
    folder.mkdir(parents=True, exist_ok=True)
    start, out = time.time(), {}
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        judge = browser.new_page()
        for look in LOOKS:
            for what in VIEWS:
                name, got, times = f"{what or 'start'} {look}", {"same": False}, 0
                while not got["same"] and times < LOOKED:
                    got, times = compare(browser, judge, sides, what, look, start), times + 1
                    seen = {side: got.pop(side) for side in "ab"}
                    for side, (shape, picture) in ({} if got["same"] else seen).items():
                        file = f"{re.sub(r'[^a-z]+', '-', name)}-{side}"
                        (folder / f"{file}.png").write_bytes(picture)
                        (folder / f"{file}.txt").write_text(shape, encoding="utf-8")
                out[name] = got | {"times": times, "lines": len(seen["a"][0].split("\n"))}
                print(f"{'same' if got['same'] else 'OTHER'} {name} {out[name]}", flush=True)
        browser.close()
    (folder / "pages.json").write_text(json.dumps(out, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()

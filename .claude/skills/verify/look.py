# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright==1.57.0"]
# ///
"""Open pages in the installed Chrome at every size the site promises, in light and dark, and say what is broken.

    uv run .claude/skills/verify/look.py http://127.0.0.1:8031 [page ...] [--sizes 1440x900,390x844] [--allow 503]

A page is its address without the first slash (`library`), which Git Bash would turn into a Windows folder.
A page fails when it does not load, shows nothing, throws an error, asks its own server for something that
fails, or scrolls sideways. --allow names the answers that are right this time: a server without data says 503.
The pictures go to the folder; a page can pass and still look wrong, so look at them.
Exit 0 when every page passed.
"""

import argparse
import contextlib
import re
import sys
from pathlib import Path

from playwright.sync_api import Browser, ConsoleMessage, Playwright, Response, sync_playwright
from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import TimeoutError as PlaywrightTimeout

SIZES = "1440x900,1280x720,1920x1080,960x800,390x844,320x568"
SIDEWAYS = "() => document.documentElement.scrollWidth - document.documentElement.clientWidth"


def open_browser(p: Playwright) -> Browser:
    """The installed Chrome, or the browser of `uv run --with playwright playwright install chromium`."""
    try:
        return p.chromium.launch(channel="chrome")
    except PlaywrightError:
        return p.chromium.launch()


def look(browser: Browser, base: str, path: str, size: str, theme: str, picture: Path, allowed: set[int]) -> list[str]:
    """Open one page, take its picture, and return what is wrong with it."""
    width, height = map(int, size.split("x"))
    phone = width < 600
    context = browser.new_context(
        viewport={"width": width, "height": height}, color_scheme=theme, has_touch=phone, is_mobile=phone
    )
    page = context.new_page()
    found: list[str] = []
    page.on("pageerror", lambda error: found.append(f"error: {error}"))

    def heard(said: ConsoleMessage) -> None:
        # Chrome says it once more for each failed request, and those are judged below.
        if said.type == "error" and not (said.location or {}).get("url", "").startswith(f"{base}/api/"):
            found.append(f"console: {said.text}")

    def answered(got: Response) -> None:
        if got.status >= 400 and got.status not in allowed and got.url.startswith(base):
            found.append(f"{got.status} from {got.url}")

    page.on("console", heard)
    page.on("response", answered)
    try:
        page.goto(f"{base}/{path}", wait_until="load", timeout=60_000)
        # A page that keeps asking (a live score, a running job) is looked at as it stands.
        with contextlib.suppress(PlaywrightTimeout):
            page.wait_for_load_state("networkidle", timeout=8_000)
        page.wait_for_timeout(500)
        if not page.inner_text("body").strip():
            found.append("the page is empty")
        if (over := page.evaluate(SIDEWAYS)) > 0:
            found.append(f"scrolls sideways by {over} px")
        page.screenshot(path=picture)
    except PlaywrightError as error:
        found.append(f"did not open: {error.message.splitlines()[0]}")
    context.close()
    return list(dict.fromkeys(found))


def main() -> int:
    parser = argparse.ArgumentParser(description="Open pages at every size, in light and dark.")
    parser.add_argument("base", help="the address of a running server")
    parser.add_argument(
        "paths", nargs="*", default=[""], help="the pages to open, with no first slash (default: the start page)"
    )
    parser.add_argument("--out", type=Path, default=Path(".scratch_verify/shots"), help="where the pictures go")
    parser.add_argument("--sizes", default=SIZES, help=f"default: {SIZES}")
    parser.add_argument("--allow", default="", help="failed answers that are right this time, such as 503")
    args = parser.parse_args()
    allowed = {int(status) for status in args.allow.split(",") if status}
    args.out.mkdir(parents=True, exist_ok=True)
    base = args.base.rstrip("/")
    failed = 0
    with sync_playwright() as p:
        browser = open_browser(p)
        for path in args.paths:
            name = re.sub(r"\W+", "-", path).strip("-") or "start"
            for size in args.sizes.split(","):
                for theme in ("light", "dark"):
                    picture = args.out / f"{name}-{size}-{theme}.png"
                    problems = look(browser, base, path, size, theme, picture, allowed)
                    failed += bool(problems)
                    print(f"{'FAIL' if problems else 'ok  '} {path or 'start'} {size} {theme}  {picture}", flush=True)
                    for problem in problems:
                        print(f"       {problem[:300]}", flush=True)
        browser.close()
    print(f"{failed} views have a problem" if failed else "every page passed; now look at the pictures")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

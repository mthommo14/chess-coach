"""Chrome for the measures that need one: a page with a recorder, and stand-ins for Stockfish and the coach (`page.js`).

This part runs in a Python that has Playwright, which the engine's has not: `with_playwright` is the command for that.
"""

import base64
import json
import time
from pathlib import Path

HERE = Path(__file__).parent
PLAYWRIGHT = "playwright==1.57.0"  # the same as .claude/skills/verify/look.py

QUESTION = "What should I look at here?"
LONG_QUESTION = "Tell me all about this opening."
ANSWERS = {
    QUESTION: "Look at your king first. It still stands in the middle, and **both** of its files can be opened.\n\n"
    "- Castle before you go for a pawn.\n- Bring the last knight out.\n- Then put a rook on the open file.\n\n"
    "What would you play here?",
}
_PART = """### {title}

You begin with the pawn in the middle, because it lets two pieces out at once. After **1.e4 e5 2.Nf3 Nc6** both sides \
have one knight in play, and the pawn on e5 is looked at once and guarded once.

1. Bring out the knights before the bishops, as long as nothing is in danger.
2. Castle early, *before* the middle is opened.
3. Move a piece twice only when it wins something.

| Move | What it is for | How often |
|---|---|---|
| 3.Bc4 | It looks at f7 | often |
| 3.Bb5 | It asks the knight | often |
| 3.d4 | It opens the middle | seldom |

"Do I lose a pawn there?" you may ask. Sometimes, for a move or two, and you get it back when the other side has to \
guard the king. `Nf3` and `Nc3` stand ready for that.

"""
ANSWERS[LONG_QUESTION] = "".join(_PART.format(title=t) for t in ("The first moves", "The middle", "Your king", "Later"))


def with_playwright(script: Path, *args: str) -> list[str]:
    return ["uv", "run", "--no-project", "--with", PLAYWRIGHT, "python", str(script), *args]


def script_of_the_page(**given: object) -> str:
    return (HERE / "page.js").read_text(encoding="utf-8").replace("/* GIVEN */ {}", json.dumps(given))


def open_chrome(p, hurry: bool = True):
    """The installed Chrome. In a hurry it draws as fast as it can, and what waits for a frame waits for no screen."""
    fast = ["--disable-frame-rate-limit", "--disable-gpu-vsync"]
    return p.chromium.launch(channel="chrome", args=fast if hurry else [])


class Tab:
    """One page over one server, with everything in it that happens the same way in every run."""

    def __init__(self, browser, base: str, known: dict, size: tuple[int, int] = (1440, 900), state: dict | None = None,
                 touch: bool = False, dense: int = 1):  # fmt: skip
        self.base, self.known, self.touch, self.dense = base, known, touch, dense
        self.context = browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=touch,
                                           is_mobile=touch, device_scale_factor=dense, storage_state=state,
                                           reduced_motion="no-preference")  # fmt: skip
        self.context.add_init_script(
            script_of_the_page(answers=ANSWERS, stockfish=known, day=time.strftime("%Y-%m-%dT00:00:00Z"))
        )
        self.page = self.context.new_page()
        self.wrong: list[str] = []
        self.page.on("pageerror", lambda e: self.wrong.append(f"error: {str(e)[:200]}"))
        self.page.on("console", lambda m: m.type == "error" and self.wrong.append(f"console: {m.text[:200]}"))
        self.cdp = self.context.new_cdp_session(self.page)
        self.cdp.send("Performance.enable")
        self.at = size

    def __enter__(self) -> "Tab":
        return self

    def __exit__(self, *_: object) -> None:
        heard = self.do("heard")
        self.known.update({asked: said for asked, said in heard.items() if said and said[-1].startswith("bestmove")})
        self.context.close()

    def do(self, what: str, *args: object):
        """Calls something of `page.js`, or reads it."""
        call = "typeof f === 'function' ? f(...args) : f"
        return self.page.evaluate(f"([args]) => {{ const f = window.__measure.{what}; return {call}; }}", [list(args)])

    def open(self, path: str = "") -> "Tab":
        self.page.goto(f"{self.base}/{path}", wait_until="load", timeout=60_000)
        return self.rest()

    def rest(self) -> "Tab":
        said = self.do("quiet")
        if said != "quiet":
            raise RuntimeError(f"The page does not come to rest: {said}.")
        return self

    def size(self, width: int, height: int) -> None:
        self.at = (width, height)
        turned = ("landscapePrimary", 90) if width > height else ("portraitPrimary", 0)
        self.cdp.send("Emulation.setDeviceMetricsOverride", {
            "width": width, "height": height, "deviceScaleFactor": self.dense, "mobile": self.touch,
            **({"screenOrientation": {"type": turned[0], "angle": turned[1]}} if self.touch else {}),
        })  # fmt: skip

    def counts(self) -> dict[str, float]:
        return {m["name"]: m["value"] for m in self.cdp.send("Performance.getMetrics")["metrics"]}

    def picture(self) -> bytes:
        """The page in the size it was pulled to: Playwright's own picture goes back to the first size."""
        width, height = self.at
        clip = {"x": 0, "y": 0, "width": width, "height": height, "scale": 1}
        return base64.b64decode(self.cdp.send("Page.captureScreenshot", {"format": "png", "clip": clip})["data"])

    def ask(self, question: str, every: int = 0, held: bool = False) -> None:
        """Sends a question the way a player does. The answer comes a piece in each `every` frames, or at once, and one
        that is held begins with `answers`."""
        self.page.evaluate(
            "([every, held]) => { Object.assign(window.__measure.talk, { every, held }); }", [every, held]
        )
        box = self.page.locator("textarea").first
        if not box.is_visible():  # a phone has the box in its sheet, which is pulled up for it
            self.page.click(".to-ask")
        box.fill(question)
        box.press("Enter")

    def answers(self) -> None:
        self.page.evaluate("() => { window.__measure.talk.held = false; }")

"""Walks through the app with many random but sensible steps, and writes down what is wrong on the way.

    python -m loops.walking.ground loops.walking.walker <checkout> [--minutes 15] [--seeds 1-20] [--port 8131]

Every walk has a seed, which says the device, the light, the way of the hand and what is likely next, so the same seed
begins the same walk again. A fault is made shorter by code: steps go as long as it still comes, and what is left is
written as a script that a fresh browser runs (`writing.py`). Only a script that shows it again is a finding.
"""

import argparse
import contextlib
import json
import random
import re
import sys
import time
from dataclasses import asdict
from pathlib import Path

import chess
from playwright.sync_api import Browser
from playwright.sync_api import Error as PlaywrightError

from loops import places
from loops.walking import checks, facts, ground, listed, proving, writing
from loops.walking.checks import Fault
from loops.walking.player import DEVICES, Player, _to_move, chrome
from loops.walking.steps import Finding, Step, do, shorten

PAGES = ("", "", "", "play", "games", "puzzles", "puzzles", "lessons", "encyclopedia", "progress", "ai", "you")
WAYS = ("mouse", "mouse", "keys")  # of a desk; on glass it is always the finger, and a pen on a tablet
LETTERS = "PGULERIYSBFVTM"
NOT_THIS = ("Load it again", "Start fresh")  # they are only there when something broke, and hide it
SAYS = ("What should I do here?", "Nf3", "e4", "What is a fork?", "I'm 1200", "e2e4", "How do I win this?", "Zzz qqq",
        "1. e4 e5 2. Nf3 Nc6 3. Bb5", "8/8/8/4k3/8/4K3/4P3/8 w - - 0 1")  # fmt: skip
WINDOWS = (
    (1440, 900),
    (1280, 720),
    (1100, 800),
    (960, 800),
    (820, 700),
    (700, 900),
    (500, 800),
    (390, 844),
    (1366, 650),
    (1920, 1080),
)


# Pages behind the pages, which few steps lead to by chance. Those that depend on the player's data come from the server.  # noqa: E501
BEHIND = {
    "you": ["you/mind", "you/looks", "you/players"], "puzzles": ["puzzles/new", "puzzles/found"],
    "play": ["play/setup"], "lessons": ["lessons/any"],
}  # fmt: skip


def behind(told: facts.Told) -> dict[str, list[str]]:
    """Every address of the app that no single press leads to from the start, by its page."""
    topics = told("/api/encyclopedia")["topics"]
    more = {
        "lessons": [f"lessons/step:{step['id']}" for step in told("/api/path")["steps"]],
        "progress": [f"progress/{m['pattern']}" for m in told("/api/progress")["mistakes"]],
        "encyclopedia": [f"encyclopedia/{at['id']}" for topic in topics for at in (topic, *topic["notes"])],
    }
    return {page: [*BEHIND.get(page, []), *more.get(page, [])] for page in BEHIND | more}


class Walk:
    def __init__(self, seed: int, steps: int, behind: dict[str, list[str]] | None = None):
        self.seed, self.most, self.behind = seed, steps, behind or BEHIND
        self.dice = random.Random(seed)
        self.device = self.dice.choice(list(DEVICES))
        self.dark = self.dice.random() < 0.35
        self.glass = DEVICES[self.device].touch
        self.way = "glass" if self.glass else self.dice.choice(WAYS)
        self.pressed: dict[str, int] = {}
        self.answers: dict[str, str] = {}
        self.steps: list[Step] = []
        self.paths: list[str] = []

    def words(self) -> str:
        return f"seed {self.seed}, {self.device}, {'dark' if self.dark else 'light'}, {self.way}"

    # ---------- what is likely next ----------

    def next(self, player: Player) -> Step:
        seen, dice = player._seen, self.dice
        free = [b for b in seen["boards"] if b["fen"] and _to_move(b) and b["inSight"] and not b["asks"]]
        controls = [c for c in seen["controls"] if c["heard"] and not c["off"] and c["name"] and ("at" in c or c["scrolls"])  # noqa: E501
                    and not c["name"].startswith(NOT_THIS) and not (c["href"] or "/").startswith("http")]  # fmt: skip
        likely = {
            "press": 40 if controls and self.way != "keys" else 0,
            "move": 16 if free else 0, "wrong move": 2 if free else 0, "draw": 3 if free else 0,
            "steps": 5, "back": 5, "forward": 1.5, "reload": 3, "go": 4, "write": 4, "scroll": 3, "point": 0 if self.glass else 2,  # noqa: E501
            "tab": 30 if self.way == "keys" else 0, "letter": 16 if self.way == "keys" else 3 if self.way == "mouse" else 0,  # noqa: E501
            "escape": 5 if not self.glass else 0, "window": 3 if self.way == "mouse" else 1, "dark": 1, "connection": 1.5,  # noqa: E501
            "second": 1, "pull": 2 if self.way == "mouse" else 0, "wait": 2,
        }  # fmt: skip
        what = dice.choices(list(likely), list(likely.values()))[0]
        return getattr(self, f"_{what.replace(' ', '_')}")(player, controls, free)

    def _press(self, player: Player, controls: list[dict], free: list[dict]) -> Step:
        weights = [(1 if "at" in c else 0.3) / (1 + 2 * self.pressed.get(c["name"], 0)) for c in controls]
        one = self.dice.choices(controls, weights)[0]
        self.pressed[one["name"]] = self.pressed.get(one["name"], 0) + 1
        same = [c for c in player._controls() if c["name"] == one["name"]]
        return Step("presses", (one["name"], same.index(one)) if len(same) > 1 else (one["name"],))

    def _hand(self) -> str:
        if self.way == "keys":
            return "keys"
        if self.device.startswith("tablet") and self.dice.random() < 0.3:
            return "press"
        return self.dice.choice(("drag", "press"))

    def _move(self, player: Player, controls: list[dict], free: list[dict]) -> Step:
        fen = free[0]["fen"]
        known = self._answer(player, fen)
        if known and self.dice.random() < 0.7:
            return Step("moves", (known, self._hand()))
        moves = sorted(m.uci() for m in chess.Board(fen).legal_moves)
        if not moves:
            return Step("key", ("ArrowLeft",))
        which = self.dice.randrange(len(moves))
        # Against Stockfish the position is another one each time, so the move is told by its number.
        if player._sends_back():
            return Step("moves", (moves[which], self._hand()))
        return Step("moves_any", (which, self._hand()))

    def _answer(self, player: Player, fen: str) -> str | None:
        """The move that a puzzle asks for, from what the server tells the app, so that a walk gets past the first one."""  # noqa: E501
        if fen not in self.answers and "/thread" in player._seen["path"]:
            with contextlib.suppress(PlaywrightError):
                self.answers |= player._page.evaluate(ANSWERS)
            self.answers.setdefault(fen, "")
        return self.answers.get(fen) or None

    def _wrong_move(self, player: Player, controls: list[dict], free: list[dict]) -> Step:
        files, ranks = "abcdefgh", "12345678"
        here, there = self.dice.sample([file + rank for file in files for rank in ranks], 2)
        return Step("moves", (here + there, "drag" if self.way != "keys" else "keys"))

    def _draw(self, player: Player, controls: list[dict], free: list[dict]) -> Step:
        spot = lambda: self.dice.choice("abcdefgh") + self.dice.choice("12345678")  # noqa: E731
        return Step("draws", (spot(), spot(), "pen" if self.glass else "right"))

    def _steps(self, player: Player, controls: list[dict], free: list[dict]) -> Step:
        if self.glass:
            return Step("presses", (self.dice.choice(("Back one move", "On one move")),))
        return Step(
            "key",
            (self.dice.choice(("ArrowLeft", "ArrowLeft", "ArrowRight", "Home", "End")),)
            * self.dice.choice((1, 1, 2, 5)),
        )

    def _back(self, *_) -> Step:
        return Step("goes_back")

    def _forward(self, *_) -> Step:
        return Step("goes_forward")

    def _reload(self, *_) -> Step:
        return Step("reloads")

    def _go(self, *_) -> Step:
        if self.dice.random() < 0.5:
            return Step("opens", (self.dice.choice(PAGES),))
        return Step("opens", (self.dice.choice(self.behind[self.dice.choice(list(self.behind))]),))

    def _write(self, *_) -> Step:
        return Step("writes", (self.dice.choice(SAYS), self.dice.random() < 0.6))

    def _scroll(self, *_) -> Step:
        return Step("scrolls", (self.dice.choice((300, 900, 3000, -600)),))

    def _point(self, player: Player, controls: list[dict], free: list[dict]) -> Step:
        there = [c for c in controls if "at" in c]
        return Step("points_at", (self.dice.choice(there)["name"],)) if there else Step("waits", (1,))

    def _tab(self, *_) -> Step:
        keys = [self.dice.choice(("Tab", "Tab", "Tab", "Shift+Tab", "ArrowDown", "ArrowRight"))] * self.dice.randint(
            1, 6
        )
        return Step("key", (*keys, *(["Enter"] if self.dice.random() < 0.6 else [])))

    def _letter(self, *_) -> Step:
        return Step(
            "key",
            (
                self.dice.choice(
                    (
                        *LETTERS.lower(),
                        "/",
                        "?",
                        "Enter",
                        "Space",
                        "Alt+n",
                        "Alt+ArrowUp",
                        "Alt+ArrowDown",
                        "Control+z",
                        "Control+j",
                        "Control+b",
                        "1",
                        "2",
                    )
                ),
            ),
        )

    def _escape(self, *_) -> Step:
        return Step("key", ("Escape",))

    def _window(self, player: Player, *_) -> Step:
        if self.glass:
            return Step("resizes", (player._seen["height"], player._seen["width"]))  # somebody turns it on its side
        return Step("resizes", self.dice.choice(WINDOWS))

    def _dark(self, *_) -> Step:
        return Step("turns_dark", (self.dice.random() < 0.5,))

    def _connection(self, *_) -> Step:
        return Step("connection", (self.dice.choice(("none", "slow", "good", "good")),))

    def _second(self, player: Player, *_) -> Step:
        if len(player._pages) > 1:
            return Step("goes_to_window", (self.dice.randrange(len(player._pages)),))
        return Step("opens_window", (self.dice.choice(PAGES),))

    def _pull(self, *_) -> Step:
        name = self.dice.choice(("How wide the scoresheet is", "How wide the coach's sheet is"))
        return Step("pulls", (name, self.dice.choice((-400, -120, 60, 150, 500)), 0))

    def _wait(self, *_) -> Step:
        return Step("waits", (self.dice.choice((1, 3)),))


ANSWERS = """async () => {
  const out = {};
  const told = await (await fetch('/api/puzzle-sets')).json();
  for (const { id } of (told.sets ?? []).slice(0, 4)) {
    const set = await (await fetch(`/api/puzzle-sets/${id}`)).json();
    for (const puzzle of (set.set ?? set).puzzles ?? []) out[puzzle.fen] = puzzle.solution?.[0]?.uci ?? puzzle.acceptable?.[0]?.uci ?? puzzle.acceptable?.[0] ?? '';
  }
  return out;
}"""  # noqa: E501


def walk(browser: Browser, on: ground.Ground, one: Walk, pictures: Path) -> list[Finding]:
    """The whole walk, and each fault with the steps that led to it."""
    on.fresh()
    player = Player(browser, on.url, one.device, one.dark, patience=0.5)
    out: list[Finding] = []

    def took(step: Step, before: str) -> None:
        one.steps.append(step)
        one.paths.append(before)
        player._note(checks.of_log(on.said()))
        for fault in player.found[len(out) :]:
            picture = pictures / f"seed{one.seed}-{len(out)}.png"
            with contextlib.suppress(PlaywrightError):
                player._picture(picture)
            out.append(
                Finding(fault, one.seed, one.device, one.dark, list(one.steps), list(one.paths), picture=str(picture))
            )

    try:
        first = one._go()
        do(player, first)
        took(first, "/")
        for _ in range(one.most):
            step, before = one.next(player), player._seen["path"]
            if do(player, step):
                took(step, before)
        for end in (
            Step("waits", (9,)),
            Step("comes_home"),
        ):  # what is on its way has to come, and every place has a way out
            before = player._seen["path"]
            if do(player, end):
                took(end, before)
    finally:
        player._close()
    return out


def met(browser: Browser, on: ground.Ground, finding: Finding, steps: list[Step]) -> bool:
    """Whether the same fault comes with these steps, in a fresh browser."""
    on.fresh()
    player = Player(browser, on.url, finding.device, finding.dark, patience=1.5)
    try:
        for step in steps:
            do(player, step)
            player._note(checks.of_log(on.said()))
            if finding.fault.key in {f.key for f in player.found}:
                return True
        return False
    except PlaywrightError:  # these steps lead nowhere
        return False
    finally:
        player._close()


def _read(file: Path) -> list[Finding]:
    out = []
    for f in json.loads(file.read_text(encoding="utf-8")):
        steps = [Step(s["verb"], tuple(s["args"])) for s in f["steps"]]
        out.append(Finding(**f | {"fault": Fault(**f["fault"]), "steps": steps}))
    return out


def next_seeds(many: int) -> range:
    """Seeds that no walk on this computer has had."""
    file = places.HOME / "walks" / "next-seed.txt"
    with places.locked("seeds"):
        first = int(file.read_text(encoding="utf-8")) if file.exists() else 1000
        places.write(file, str(first + many))
    return range(first, first + many)


def on_the_list() -> set[tuple[str, str]]:
    """What the bugs of the list ask for, when it is one of the checks that every step goes through."""
    asks = re.compile(r'player\.must_have_met_no\("([^"]*)", ("(?:[^"\\\\]|\\\\.)*")\)')
    found = [m for state in ("open", "mended") for p in listed.those(state) for m in asks.finditer(p.text)]
    return {Fault(m[1], json.loads(m[2]), "").key for m in found}


def confirm(checkout: Path, port: int, findings: list[Finding]) -> None:
    """Each script three times, in browsers that were never here, on a server that has just begun. One that does not say
    the same each time gets a moment more before it looks, and when that does not help, it is no finding."""
    for pause in ((), (Step("waits", (3,)),)):
        open_ = [f for f in findings if not f.shown]
        for finding in open_:
            finding.steps = [*finding.steps, *pause]
            finding.script = writing.script(finding)
        proofs = [listed.read(f.script, str(n)) for n, f in enumerate(open_)]
        runs = proving.several(checkout, port, proofs, listed.TIMES) if proofs else {}
        for n, finding in enumerate(open_):
            finding.why = listed.shows(runs[str(n)])
            finding.shown = not finding.why


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("checkout", type=Path)
    ap.add_argument("--port", type=int, default=0, help="any free one when it is not said")
    ap.add_argument("--seeds", help="such as 1-20; without it, seeds that nobody has walked yet")
    ap.add_argument("--steps", type=int, default=50)
    ap.add_argument("--minutes", type=float, default=15, help="no new walk begins after so long")
    ap.add_argument("--only-look", action="store_true", help="tell the faults, and make nothing shorter")
    ap.add_argument("--again", type=Path, help="no walks: make the faults of this findings.json shorter")
    ap.add_argument("--all", action="store_true", help="also what is on the list already")
    ap.add_argument("--out", type=Path, default=places.HOME / "walks" / f"{time.strftime('%m%d-%H%M%S')}")
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    first, _, last = (args.seeds or "").partition("-")
    seeds = range(int(first), int(last or first) + 1) if first else next_seeds(int(args.minutes * 2) + 1)
    findings: dict[tuple, Finding] = {f.fault.key: f for f in (_read(args.again) if args.again else [])}
    known = set() if args.all else on_the_list()
    began, walked, stepped, met_again = time.monotonic(), 0, 0, set()
    checkout = args.checkout.resolve()

    def keep() -> None:
        told = json.dumps([asdict(f) for f in findings.values()], indent=1, ensure_ascii=False)
        places.write(args.out / "findings.json", told)

    with ground.standing_on(checkout, args.port) as on, chrome() as browser:
        pages = behind(facts.Told(on.url))
        for seed in [] if args.again else seeds:
            if time.monotonic() - began > args.minutes * 60:
                print(f"Time is up before seed {seed}.")
                break
            one = Walk(seed, args.steps, pages)
            try:
                found = walk(browser, on, one, args.out)
            except PlaywrightError as error:
                print(f"{one.words()}: the browser gave up after {len(one.steps)} steps: {str(error).splitlines()[0]}")
                continue
            walked, stepped = walked + 1, stepped + len(one.steps)
            print(f"{one.words()}: {len(one.steps)} steps, {len(found)} faults")
            for finding in found:
                key = finding.fault.key
                if key in known:
                    met_again.add(key)
                elif key in findings:
                    findings[key].also.append(seed)
                else:
                    findings[key] = finding
                    print(
                        f"   {finding.fault.kind}: {finding.fault.says[:200]} [{finding.steps[-1].verb} {finding.steps[-1].args}, step {len(finding.steps)}]"  # noqa: E501
                    )
            keep()
        met_more = []
        for finding in [] if args.only_look else findings.values():
            long = len(finding.steps)
            if shorten(finding, lambda steps, f=finding: met(browser, on, f, steps)):
                met_more.append(finding)
            else:
                finding.why = "it does not come again with the same steps"
            print(
                f"{finding.fault.kind}: {finding.fault.at}: {finding.why or f'{long} steps made {len(finding.steps)}'}"
            )
            keep()
    confirm(checkout, args.port, met_more)
    for finding in met_more:
        print(
            f"{'SHOWN' if finding.shown else 'not shown, for ' + finding.why}: {finding.fault.kind}: {finding.fault.at}"
        )
        if finding.shown:
            places.write(args.out / f"{writing.slug(finding.fault)}.py", finding.script)
    keep()
    shown, minutes = sum(f.shown for f in findings.values()), (time.monotonic() - began) / 60
    print(
        f"{walked} walks, {stepped} steps, {len(findings)} new faults ({len(met_again)} on the list already), {shown} shown three times, {minutes:.1f} minutes: {args.out}"  # noqa: E501
    )


if __name__ == "__main__":
    main()

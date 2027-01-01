"""The files a person reads and changes: one for each loop, and one ledger of what its rounds tried.

A loop is `loops/<name>.md`: what it is for, in words, under a few settings between two lines of +++ . Its ledger is
`loops/ledger/<name>.jsonl`, a line for each round, kept or not, so that nobody tries the same thing twice. Its ideas
are `loops/ideas/<name>.jsonl`: what could be tried next, from whoever saw it, each until a round took it.
"""

import json
import re
import tomllib
from dataclasses import dataclass
from functools import cache
from pathlib import Path

HERE = Path(__file__).parent
LEDGER, IDEAS = HERE / "ledger", HERE / "ideas"
NOT_LOOPS = {"README", "ROUND", "SHIP"}

# What says how a change is judged. The one that is judged never changes it.
JUDGES = (
    "loops/**", ".no-mistakes.yaml", "docs/REVIEW.md", "AGENTS.md", "CLAUDE.md", "app/jest.config.js",
    "engine/evals/judge.py", "engine/evals/marking.py", "engine/evals/ruler.py", "engine/evals/compare.py",
    "engine/evals/checks.py", "engine/evals/truth.py", "engine/evals/labels.jsonl", "engine/evals/bank/**",
    "engine/evals/threads/**", "engine/evals/finding.jsonl", "engine/evals/choosing.jsonl",
    "engine/src/chess_coach/harness/7-mark.md",
)  # fmt: skip
# Who may come in and how much they may use, what is sent to them, what is kept of a player, where the site runs, and
# the worker that reads everybody's games. A fault here cannot be taken back, so it waits.
OWNERS = (
    "engine/src/chess_coach/migrations.py", "engine/src/chess_coach/accounts*.py", "engine/src/chess_coach/signin.py",
    "engine/src/chess_coach/codes.py", "engine/src/chess_coach/mail.py", "engine/src/chess_coach/ceilings.py",
    "engine/src/chess_coach/coach/paid.py", "engine/src/chess_coach/work_queue.py",
    "engine/src/chess_coach/worker*.py", "engine/src/chess_coach/supabase.py",
    "engine/src/chess_coach/supabase-ca.crt", "app/src/features/signin/**", "app/PRIVACY.md", "hosting/**",
    "scripts/**",
)  # fmt: skip


@dataclass(frozen=True)
class Loop:
    name: str
    goal: str  # one sentence, for a person
    may: tuple[str, ...]  # the files a round may change
    adds: tuple[str, ...] = ()  # where it may add a file beside those of JUDGES, and never change one that is there
    weight: float = 1.0  # how often it has a turn, beside the others
    measure: str = ""  # the module in `measures/` that takes its numbers
    proof: bool = False  # a round has to bring a test, or a script, that fails without its change
    listed: bool = False  # each round gets the worst bug of `proofs/open`, and what it mends goes to `proofs/mended`
    most_lines: int = 400  # that came or went in one round
    gone: float = 1.0  # what a line that went counts towards that, beside one that came
    words_free: bool = False  # whether lines of Markdown count towards that
    fewer_tests: bool = False  # whether a round may take tests away
    beside: bool = False  # whether it may run while another loop has the same files open
    alone: bool = False  # whether it needs the computer for itself
    tries: int = 3  # how often one round may be judged
    rest_after: int = 4  # rounds in a row that brought nothing, and then it rests for a day
    paused: str = ""  # why it has no turns for now


def loop(name: str) -> Loop:
    text = (HERE / f"{name}.md").read_text(encoding="utf-8")
    _, head, _ = text.split("+++", 2)
    told = tomllib.loads(head)
    return Loop(name=name, **told | {k: tuple(told.get(k, ())) for k in ("may", "adds")})


def loops() -> list[Loop]:
    return [loop(f.stem) for f in sorted(HERE.glob("*.md")) if f.stem not in NOT_LOOPS]


def _read(file: Path) -> list[dict]:
    return [json.loads(x) for x in file.read_text(encoding="utf-8").splitlines() if x] if file.exists() else []


def rows(name: str) -> list[dict]:
    return _read(LEDGER / f"{name}.jsonl")


def add(name: str, row: dict) -> None:
    LEDGER.mkdir(exist_ok=True)
    with (LEDGER / f"{name}.jsonl").open("a", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")


# ---------- what could be tried ----------


def ideas(name: str) -> list[dict]:
    """Every idea there ever was, the open ones among them with `done` empty. The most valuable first."""
    return sorted(_read(IDEAS / f"{name}.jsonl"), key=lambda i: (-i["worth"], i["id"]))


def open_ideas(name: str) -> list[dict]:
    """What a round may take up now: nobody took it yet, and it does not wait for the owner."""
    return [i for i in ideas(name) if not i["done"] and not i.get("owner")]


def _write_ideas(name: str, every: list[dict]) -> None:
    IDEAS.mkdir(exist_ok=True)
    lines = [json.dumps(i, ensure_ascii=False) for i in sorted(every, key=lambda i: i["id"])]
    (IDEAS / f"{name}.jsonl").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")


def add_idea(name: str, what: str, why: str, worth: int, told_by: str, *, owner: bool = False) -> dict:
    every = ideas(name)
    idea = {"id": 1 + max((i["id"] for i in every), default=0), "what": what, "why": why, "worth": worth,
            "from": told_by, "done": ""} | ({"owner": True} if owner else {})  # fmt: skip
    _write_ideas(name, [*every, idea])
    return idea


def close_idea(name: str, number: int, by: str) -> None:
    every = ideas(name)
    for idea in every:
        if idea["id"] == number:
            idea["done"] = by
    _write_ideas(name, every)


# ---------- which files ----------


@cache
def _pattern(glob: str) -> re.Pattern:
    out = re.escape(glob).replace(r"\*\*/", "(?:.*/)?").replace(r"\*\*", ".*").replace(r"\*", "[^/]*")
    return re.compile(out + r"\Z")


def fits(name: str, glob: str) -> bool:
    return bool(_pattern(glob).match(name))


def allowed(name: str, may: tuple[str, ...]) -> bool:
    """A glob with ! before it takes away what one before it gave."""
    out = False
    for glob in may:
        if fits(name, glob.removeprefix("!")):
            out = not glob.startswith("!")
    return out


def forbidden(name: str, new: bool, loop: Loop) -> bool:
    """Whether a file says how changes are judged, so that no round may touch it. A loop that writes new questions may
    add them, and that is all: what is there already is what the others are held to."""
    judges = any(fits(name, glob) for glob in JUDGES)
    return judges and not (new and allowed(name, loop.adds))


def overlap(a: str, b: str) -> bool:
    """Whether two globs could name the same file, judged by the folders they begin with."""
    if a.startswith("!") or b.startswith("!"):
        return False
    a, b = (re.split(r"[*]", glob)[0] for glob in (a, b))
    return a.startswith(b) or b.startswith(a)

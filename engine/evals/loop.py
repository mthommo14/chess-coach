"""Goes on improving the coach by itself: one change to a file of the harness at a time, kept only when the coach is
better by more than its marks move by nothing.

    uv run python -m evals.loop luck --times 3             how much the marks move when nothing is changed
    uv run python -m evals.loop run --trials 5 --cents 5   five changes, for five cents at the most

`luck` takes the coach as it was committed last into a folder of its own, so that nobody's work on the app gets into a
comparison, and asks it all the conversations of `threads/tuning/` a few times. Each trial of `run` then goes like this:

1. Claude reads the files of the harness and the coach's rules for speaking, which step lost the most (`blame.py`) and
   what was tried before (`TRIED.md`), and proposes one change with its reason. Code refuses whatever is not one word or
   number that this coach reads, and a reason or a wording that names what a conversation is about. The rules for truth
   and everything that marks cannot be changed at all.
2. The cheapest measure comes first. A change of the search is marked by the questions of `finding.py`, one of what Jev
   is asked by the passages in `choosing.jsonl`, which were marked by hand. Only one that is better there goes on.
3. A sentence for the coach is held against no sentence at all, on a few first messages. When it does no better, what
   goes on is the coach without it.
4. The conversations to try on are asked with the change, once, and again if it was better. It has to be better by more
   than luck, or as good and shorter, cheaper or faster.
5. Then it has to hold on the conversations to confirm on, which are about other subjects. No answer more may be false,
   Claude's marks must not speak against it, and with `--budget` the paid coach is asked as well.
6. What is kept becomes the coach that the next change is held against, and a commit with the numbers in its message.
   Kept or not, it is a row in `TRIED.md`, which is in git.

The coach is the one on the Claude login. It costs nothing but what Jev and the vectors cost, a cent or so for all the
conversations, and that needs the OPENROUTER_API_KEY. `.scratch_evals/loop/page.html` shows every trial, and what was
said is beside it. Stop it whenever you like: the same command goes on where it was.
"""

import argparse
import asyncio
import collections
import dataclasses
import hashlib
import html
import io
import json
import math
import os
import re
import shutil
import statistics
import subprocess
import sys
import tarfile
import time
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from chess_coach import harness, knowledge, state
from chess_coach.coach import chat, jev, openrouter
from evals import blame, finding, judge, marking, money, notes, ruler, threads, world

ENGINE = Path(__file__).resolve().parents[1]
FILES = ENGINE / "src" / "chess_coach" / "harness"  # where a change that is kept goes
LOOP = money.OUT / "loop"
TRIED = Path(__file__).with_name("TRIED.md")  # its table is the last thing in it, and every trial adds a row

# The conversations are split once, by what they are about: a change that only fits some subjects does not hold on the
# others. A new conversation belongs to the side of its kind.
TRY_ON = ("rule", "endgame", "game", "puzzle", "nerves", "meant", "talk")
TRY, CONFIRM = "try", "confirm"
FIRST = "first"  # the first messages of a few of those to try on
FIRST_ONES = 8

ROUNDS = 2  # how often a change is asked each conversation
SURE = 1.96  # standard deviations: luck alone gives as much once in forty times
CHEAPER = 0.9  # of what the same measure cost before: then it counts as cheaper
WORKERS = 4
PROPOSALS = 3  # how often Claude may try again when its change is refused
SHOWN = 14  # of the points that were lost, for the one who proposes
EXPECTED = 0.0004  # dollars for a conversation, until some have been asked
EXPECTED_PAID = 0.002  # the same with the paid coach

# Which measure sees a word or a number, by the module that reads it. A module that is not here is never reached by the
# conversations on the Claude login, so nothing that only it reads can be tried.
FIND, CHOOSE, TALK = "finding", "choosing", "conversations"
SEEN_BY = {
    "shelf.finding": FIND,
    "shelf.vectors": FIND,
    "coach.streams": CHOOSE,
    "coach.jev": CHOOSE,
    "coach.chat": TALK,
}
SHELF_AGAIN = {("find", "numbers"), ("find", "longest")}  # the shelf would have to be built again
# How long the app waits for the vectors and for Jev. Here it waits longer: in a slow minute of the network Jev was late
# for one question in five, and that would have looked like a worse coach. So these cannot be tried either.
WAITS = {("find", "wait"), ("choose", "patience")}
WAIT_HERE = 10  # seconds
FIXED = "7-mark.md"
VOICE = "voice.md"  # the one file of the playbook that may be changed; rules for truth are never up for trial
VOICE_IS_IN = ENGINE / "src" / "chess_coach" / "coach" / "playbook" / "rules"
UNSEEN = "not seen by the cheap measure"  # a wording for the coach, and not for Jev
OPUS = "claude-opus-5-6"  # who proposes, and who marks beside Jev

ASK_CLAUDE = """You improve a chess coach by changing one thing at a time in the files that say how it works.

You get those files, the coach's rules for speaking (voice.md), a list of the words and numbers that can be tried, where the last conversations lost marks, and what was tried before. Propose the one change that you think gains the most, and say why.

- Change one entry of the list: one number, or the text of one wording between its fences. In voice.md it is one rule or one example: put other words in its place, take it out, or add one. Nothing else in the files.
- Say what a good answer has rather than what it must not have. A sentence is tried against no sentence at all, so it has to do something.
- Go after the biggest loss that such a change can reach. If it cannot be reached, look for a wording that can be shorter, or a number that saves time, with answers as good.
- The reason is about coaching or about how a small or a large model reads, and holds for any player and any question. It never names what one of the conversations is about: such a change only learns the test by heart.
- Do not try again what was tried, nor nearly the same. Learn from it.
- Keep the blanks such as {{question}} as they are. Plain words, no em dash. A wording that got longer has to earn it.
- Make a change that is large enough to be seen: a tenth of a number up or down is lost in luck.

End with only this in a ```json block:
{"file": "3-streams.md", "old": "the exact text in the file that goes, found there only once", "new": "what stands there instead", "why": "one or two sentences"}"""  # noqa: E501


class RefusedError(Exception):
    """A change that may not be tried. Says why, for the one who proposed it."""


class StoppedError(Exception):
    """The loop cannot go on now. The trial stays open, and the next call goes on with it."""


# ---------- money ----------


@dataclass
class Purse:
    """What this call may spend, in dollars."""

    most: float
    spent: float = 0.0

    def may(self, usd: float) -> bool:
        return self.spent + usd <= self.most

    def need(self, usd: float) -> None:
        if not self.may(usd):
            raise StoppedError(
                f"The next step could cost {100 * usd:.1f} cents, and {100 * self.spent:.1f} of the "
                f"{100 * self.most:.1f} allowed are spent."
            )


def _paid_here() -> float:
    """Dollars that calls of this process and its data folder have cost, ever."""
    with state.common() as con:
        return con.execute("SELECT coalesce(sum(usd), 0) FROM model_spend").fetchone()[0]


# ---------- the coach that is measured ----------


@dataclass
class Stand:
    """The coach as it was at a commit, with the harness that was kept last."""

    commit: str
    model: str
    ruler: dict[str, dict]  # what its marks were measured with
    within: float = 0.0  # how far the mark of one conversation is off by nothing, as a standard deviation
    usd: float = EXPECTED  # for a conversation

    @property
    def folder(self) -> Path:
        return LOOP / f"stand-{self.commit}"

    @property
    def harness(self) -> Path:
        return self.folder / "harness"

    @property
    def data(self) -> Path:
        return self.folder / "data"

    @property
    def src(self) -> Path:
        return self.folder / "engine" / "src"

    def save(self) -> None:
        text = json.dumps(dataclasses.asdict(self), indent=1)
        (LOOP / "stand.json").write_text(text, encoding="utf-8")


def _stand() -> Stand | None:
    path = LOOP / "stand.json"
    return Stand(**json.loads(path.read_text(encoding="utf-8"))) if path.exists() else None


def _git(*args: str) -> str:
    for _ in range(10):
        done = subprocess.run(["git", *args], cwd=ENGINE, capture_output=True, encoding="utf-8")
        if "index.lock" not in done.stderr:
            break
        time.sleep(2)  # somebody else commits in this moment
    if done.returncode:
        raise StoppedError(f"git {args[0]}: {done.stderr.strip()}")
    return done.stdout.strip()


def _mark(paths: Collection[Path], more: str = "") -> str:
    told = hashlib.sha256(more.encode())
    for path in sorted(paths):
        told.update(path.name.encode() + path.read_bytes().replace(b"\r\n", b"\n"))
    return told.hexdigest()[:8]


def mark_of(folder: Path) -> str:
    """A short name for a harness: the same words and numbers have the same one."""
    return _mark([*folder.glob("[0-9]-*.md"), *(folder / "playbook").rglob("*.md")])


def what_measures() -> dict[str, dict]:
    """What marks the coach, for each kind of marks as `ruler.py` tells it: who, with which words, and every point of
    every conversation. And the questions of the two cheap measures."""
    threads._always.cache_clear()  # as they are now, and not as they were when this began
    names = [thread.name for thread in threads.load("tuning")]
    cheap = {path.name: path.read_text(encoding="utf-8") for path in (notes.HERE, finding.HERE)}
    return {
        "jev": marking.ruler_of("jev", jev.MODEL, names),
        "claude": marking.ruler_of("claude", OPUS, names),
        "judge": ruler.of(OPUS, ruler.claude_code(), {"the words that ask the judge": judge.SYSTEM}, {}),
        "cheap": ruler.of("", "", cheap, {}),
    }


def _same_ruler(stand: Stand) -> None:
    """Stops when the marks of before cannot be held against those of now."""
    now = what_measures()
    if other := [what for name, was in stand.ruler.items() for what in ruler.differences(was, now[name])]:
        raise StoppedError(f"What measures has changed: {'; '.join(dict.fromkeys(other))}. Run `luck` again first.")


def _take(commit: str, model: str) -> Stand:
    """The code and the notes of a commit in a folder of their own, with Stockfish and a player's data."""
    stand = Stand(commit, model, what_measures())
    if stand.harness.exists():
        return stand
    shutil.rmtree(stand.folder, ignore_errors=True)
    packed = subprocess.run(
        ["git", "archive", commit, "engine/src", "third_party"], cwd=ENGINE.parent, capture_output=True, check=True
    ).stdout
    with tarfile.open(fileobj=io.BytesIO(packed)) as tar:
        tar.extractall(stand.folder, filter="data")
    fish = Path("node_modules/stockfish/bin")
    (stand.folder / "engine" / fish).mkdir(parents=True)
    for path in (ENGINE / fish).glob("stockfish-19-lite-single*"):
        shutil.copy(path, stand.folder / "engine" / fish)
    own = stand.src / "chess_coach"
    (stand.data / "shelf").mkdir(parents=True)
    _python(stand, own / "harness", "-c", "from chess_coach.cli import main; main()", "shelf", "build")
    usual = money.OUT / "world"
    if not (usual / "coach.duckdb").exists():
        world.build(usual)
    shutil.copytree(usual, stand.folder / "world")
    shutil.copytree(stand.data / "shelf", stand.folder / "world" / "shelf", dirs_exist_ok=True)
    shutil.copytree(own / "harness", stand.harness, ignore=shutil.ignore_patterns("*.py", "__pycache__"))
    shutil.copytree(own / "coach" / "playbook", stand.harness / "playbook")
    _wait_longer(stand.harness)
    return stand


def _wait_longer(folder: Path) -> None:
    for step, name in WAITS:
        path = folder / Path(harness.read(folder)[step].file).name
        text = re.sub(rf"^{name}: \S+", f"{name}: {WAIT_HERE}", path.read_text(encoding="utf-8"), count=1, flags=re.M)
        path.write_text(text, encoding="utf-8", newline="\n")


def _python(stand: Stand, folder: Path, *args: str, log: Path | None = None) -> str:
    """Runs Python with the coach of the stand and the harness of `folder`. Returns the last line it wrote."""
    env = os.environ | {
        "PYTHONPATH": str(stand.src), "CHESS_COACH_HARNESS": str(folder), "CHESS_COACH_JEV": "1",
        "CHESS_COACH_MEANING": "1", "CHESS_COACH_DATA_DIR": str(stand.data), "PYTHONUTF8": "1",
    }  # fmt: skip
    for name in ("CHESS_COACH_PROVIDER", "CHESS_COACH_MODEL", "CHESS_COACH_ROUTE"):
        env.pop(name, None)
    log = log or stand.folder / "log.txt"
    with log.open("a", encoding="utf-8") as file:
        done = subprocess.run([sys.executable, *args], cwd=ENGINE, env=env, stdout=file, stderr=subprocess.STDOUT)
    last = (log.read_text(encoding="utf-8", errors="replace").strip() or "nothing was said").splitlines()[-1]
    if done.returncode:
        raise StoppedError(f"{' '.join(args[:3])}: {last}")
    return last


# ---------- the conversations ----------


def parts() -> dict[str, list[str]]:
    out: dict[str, list[str]] = {TRY: [], CONFIRM: []}
    for thread in threads.load("tuning"):
        out[TRY if thread.kind in TRY_ON else CONFIRM].append(thread.name)
    return out | {FIRST: out[TRY][:: len(out[TRY]) // FIRST_ONES][:FIRST_ONES]}


def _run(stand: Stand, folder: Path, part: str, n: int, model: str) -> str:
    """The name of a round, below `.scratch_evals/`."""
    paid = "paid-" if money.is_paid(model) else ""
    return f"loop/stand-{stand.commit}/runs/{mark_of(folder)}-{paid}{part}-{n}"


def _missing(run: str, names: Sequence[str]) -> list[str]:
    return [name for name in names if not (money.OUT / run / f"{name}.1.json").exists()]


def _rounds(
    stand: Stand, folder: Path, part: str, times: int, purse: Purse, *, model: str = "", budget: float | None = None
) -> list[str]:
    """The runs in which the coach with this harness was asked the conversations of a part so often, marked by Jev.
    What is not there yet is asked now."""
    model, names, out = model or stand.model, parts()[part], []
    for n in range(1, times + 1):
        run = _run(stand, folder, part, n, model)
        (money.OUT / run).mkdir(parents=True, exist_ok=True)
        if missing := _missing(run, names):
            purse.need(len(missing) * (EXPECTED_PAID if money.is_paid(model) else stand.usd))
            print(f"  {time.strftime('%H:%M')} {part}, round {n}: {len(missing)} conversations", flush=True)
            scores = money.OUT / run / "scores.json"
            scores.unlink(missing_ok=True)
            limit = ["--budget", str(budget)] if budget else []
            limit += ["--messages", "1"] if part == FIRST else []
            _python(
                stand, folder, "-m", "evals.run", "--door", "app", "--part", "threads", "--model", model, *limit,
                "--workers", str(WORKERS), "--world", str(stand.folder / "world"), "--name", run, "--only", *missing,
                log=money.OUT / run / "log.txt",
            )  # fmt: skip
            purse.spent += json.loads(scores.read_text(encoding="utf-8"))["summary"]["usd"] if scores.exists() else 0
            if missing := _missing(run, names):
                raise StoppedError(f"{len(missing)} conversations were not answered. {run}/log.txt says why.")
        _marks(run, "jev", purse)
        out.append(run)
    return out


def _forget(run: str, marks: str, now: dict) -> None:
    """Takes away the marks that another ruler made, so that they are made again. What was said stays."""
    if (was := ruler.kept(run, marks)) and ruler.differences(was, now):
        (money.OUT / run / f"{marks}.json").unlink(missing_ok=True)
        blame.file(run).unlink(missing_ok=True)


def _marks(run: str, marker: str, purse: Purse) -> None:
    _forget(run, f"marks-{marker}", what_measures()[marker])
    before = _paid_here()
    if len(threads.kept_marks(run, marker)) < len(threads.talks(run)):
        asyncio.run(threads._mark_all(run, marker, OPUS, 3, False))
    purse.spent += _paid_here() - before
    if left := len(threads.talks(run)) - len(threads.kept_marks(run, marker)):
        raise StoppedError(f"{left} conversations of {run} could not be marked by {marker}.")


def _seconds(run: str) -> dict[str, float]:
    return {
        name: statistics.mean(t["seconds"] for t in talk["turns"]) for (name, _), talk in threads.talks(run).items()
    }


def _true(run: str) -> dict[str, float]:
    """Which conversations have nothing false in them, by the judge who can look at the board."""
    _forget(run, "judged", what_measures()["judge"])
    _own_python("-m", "evals.judge", run, "--workers", "3")
    found = json.loads((money.OUT / run / "judged.json").read_text(encoding="utf-8"))
    if left := len(threads.talks(run)) - len(found):
        raise StoppedError(f"The judge has not marked {left} conversations of {run}.")
    return {key.rpartition(".")[0]: float(marks["true"]) for key, marks in found.items()}


def _own_python(*args: str) -> None:
    """The markers run as they are in the checkout, and not with the harness that is tried."""
    if subprocess.run([sys.executable, *args], cwd=ENGINE).returncode:
        raise StoppedError(f"{' '.join(args[:3])} ended with an error.")


# ---------- luck ----------


def gather(rounds: Sequence[Mapping[str, float]]) -> dict[str, list[float]]:
    """What every round gave a conversation."""
    return {name: [marks[name] for marks in rounds] for name in rounds[0]}


def within(rounds: Sequence[Mapping[str, float]]) -> float:
    """How far the mark of one conversation is off by nothing but luck, as a standard deviation."""
    return math.sqrt(statistics.mean(statistics.variance(marks) for marks in gather(rounds).values()))


@dataclass(frozen=True)
class Held:
    """The coach before and after a change, on the same conversations."""

    before: float
    after: float
    luck: float  # a difference as large as this comes by nothing once in twenty times, either way

    @property
    def more(self) -> float:
        return self.after - self.before

    @property
    def better(self) -> bool:
        return self.more > self.luck


def held(before: Sequence[Mapping[str, float]], after: Sequence[Mapping[str, float]], within: float) -> Held:
    """Compared conversation by conversation. Luck is what the same coach moves by itself, or how unevenly the change
    did among the conversations, whichever is more."""
    a, b = gather(before), gather(after)
    moved = [statistics.mean(b[name]) - statistics.mean(a[name]) for name in b]
    n = len(moved)
    by_itself = within * math.sqrt((1 / len(before) + 1 / len(after)) / n)
    uneven = statistics.stdev(moved) / math.sqrt(n) if n > 1 else math.inf
    first, second = (statistics.mean(statistics.mean(x[name]) for name in b) for x in (a, b))
    return Held(first, second, SURE * max(by_itself, uneven))


def faster(before: Sequence[Mapping[str, float]], after: Sequence[Mapping[str, float]]) -> bool:
    """Whether the answers come sooner by more than luck. `held` with nothing known of the clock itself."""
    seconds = held(before, after, 0)
    return -seconds.more > seconds.luck


def _of(runs: Sequence[str], marker: str = "jev") -> list[dict[str, float]]:
    return [marking.of_run(run, marker) for run in runs]


def _whole(first: Sequence[Mapping[str, float]], second: Sequence[Mapping[str, float]]) -> list[dict[str, float]]:
    """Two parts as one."""
    return [{**a, **b} for a, b in zip(first, second, strict=False)]


# ---------- a change ----------


@dataclass(frozen=True)
class Change:
    file: str
    old: str
    new: str
    why: str


@dataclass(frozen=True)
class Made:
    """What a change does to the one entry that it changes."""

    step: str
    entry: str
    old: str
    new: str


def _place(folder: Path, name: str) -> Path:
    """Where a file that may be changed stands: a step, or the rules for speaking in the playbook beside them."""
    return folder / "playbook" / "rules" / VOICE if name == VOICE else folder / name


def entries(folder: Path) -> dict[tuple[str, str], str]:
    """Every number and every wording of a harness, by its step and its name."""
    return {
        (name, entry): text
        for name, step in harness.read(folder).items()
        for entry, (_, text) in [*step.head.items(), *step.wording.items()]
    }


_STEP = re.compile(r'^(\w+) = harness\.step\("(\w+)"\)', re.M)
_READS = re.compile(r'\b(\w+)\.(setting|number|share|count|words)\(\s*"([^"]+)"')


def measured_by(src: Path) -> dict[tuple[str, str], str]:
    """The words and numbers that can be tried, each with the cheapest measure that sees it."""
    out = {}
    for module, measure in SEEN_BY.items():
        text = (src / "chess_coach" / f"{module.replace('.', '/')}.py").read_text(encoding="utf-8")
        steps = dict(_STEP.findall(text))
        for name, how, entry in _READS.findall(text):
            key = steps.get(name, ""), entry
            if key[0] and how != "setting" and key not in SHELF_AGAIN | WAITS:  # a setting is the name of a model
                out[key] = measure
    return out


def _words(text: str) -> set[str]:
    return set(re.findall(r"[a-z]{3,}", text.lower()))


def subjects(found: Sequence[threads.Thread], usual: str, titles: str) -> set[str]:
    """The words that say what one of the conversations is about: from its name, names in its description, and what a
    note is called. A word that several conversations have, or `usual`, the harness itself, says nothing about one."""
    said = {t.name: _words(" ".join([t.name, t.about, *(turn.says for turn in t.turns)])) for t in found}
    often = collections.Counter(word for words in said.values() for word in words)
    out: set[str] = set()
    for t in found:
        names = " ".join(re.findall(r"(?<=[a-z,] )[A-Z][a-z]{2,}", t.about))
        out |= _words(t.name.partition("-")[2]) | _words(names) | (_words(t.about) & _words(titles))
    return {word for word in out if often[word] <= 2} - _words(usual)


def _subjects(folder: Path) -> set[str]:
    files = [*(p for p in folder.glob("*.md") if p.name != FIXED), _place(folder, VOICE)]
    usual = "\n".join(p.read_text(encoding="utf-8") for p in files)
    return subjects(threads.load("tuning"), usual, " ".join(n.title for n in knowledge.notes().values()))


_BLANK = re.compile(r"\{\{\w+\}\}")


def rules(text: str) -> list[str]:
    """The rules for speaking one by one, and the examples."""
    return [rule for rule in re.split(r"\n(?=- )|\n\n", text.strip())]


def _in_the_voice(before: str, after: str) -> Made:
    """The one rule that is another one, that is gone or that is new."""
    old, new, at = rules(before), rules(after), 0
    while old and new and old[0] == new[0]:
        old, new, at = old[1:], new[1:], at + 1
    while old and new and old[-1] == new[-1]:
        old, new = old[:-1], new[:-1]
    if max(len(old), len(new)) != 1:
        raise RefusedError(f"it must change one rule, and it changes {max(len(old), len(new)) or 'none'}")
    if sorted(_BLANK.findall(before)) != sorted(_BLANK.findall(after)):
        raise RefusedError("a {{blank}} is gone or new, and the app fills them in")
    return Made("voice", f"rule {at + 1}", "".join(old), "".join(new))


def make(change: Change, base: Path, into: Path, can: Collection[tuple[str, str]], named: set[str]) -> Made:
    """The harness of `base` with the change in it, in `into`, and what it does. Raises RefusedError with what is wrong.
    `can` is what may be tried, and `named` what no reason may name."""
    allowed = [*(p.name for p in sorted(base.glob("[0-9]-*.md")) if p.name != FIXED), VOICE]
    if change.file not in allowed:
        raise RefusedError(f"`{change.file}` may not be changed, only {', '.join(allowed)}")
    text = _place(base, change.file).read_text(encoding="utf-8")
    if not change.old or text.count(change.old) != 1:
        raise RefusedError(f"`old` stands {text.count(change.old)} times in {change.file}, and it must be there once")
    if "\u2014" in change.new + change.why:
        raise RefusedError("there is an em dash in it")
    if len(change.why.split()) < 5:
        raise RefusedError("it has no reason")
    now = text.replace(change.old, change.new)
    shutil.rmtree(into, ignore_errors=True)
    shutil.copytree(base, into)
    _place(into, change.file).write_text(now, encoding="utf-8", newline="\n")
    made = _in_the_voice(text, now) if change.file == VOICE else _in_a_step(base, into)
    if made.step != "voice" and (made.step, made.entry) not in can:
        raise RefusedError(f"`{made.entry}` is not in the list of what can be tried")
    if about := named & (_words(change.why) | (_words(made.new) - _words(made.old))):
        raise RefusedError(
            f"it names what single conversations are about ({', '.join(sorted(about))}). Say it for every question"
        )
    return made


def _in_a_step(base: Path, into: Path) -> Made:
    try:
        before, after = entries(base), entries(into)
    except harness.BrokenError as err:
        raise RefusedError(f"the file cannot be read any more: {err}") from err
    changed = [key for key in {**before, **after} if before.get(key) != after.get(key)]
    if len(changed) != 1:
        told = ", ".join(f"`{name}`" for _, name in changed) or "nothing that is read"
        raise RefusedError(f"it must change one number or one wording, and it changes {told}")
    return Made(*changed[0], before.get(changed[0], ""), after.get(changed[0], ""))


def _sentences(text: str) -> list[str]:
    return re.split(r"(?<=[.!?])\s+", text)


def without(old: str, new: str) -> str:
    """`new` with every sentence taken out that `old` does not have. Empty when nothing is left."""
    lead = "- " if new.startswith("- ") else ""
    had, left = _sentences(old.removeprefix("- ")), new.removeprefix(lead)
    for sentence in _sentences(left):
        if sentence not in had:
            left = left.replace(sentence, "", 1)
    left = re.sub(r"[ \t]*\n\s*\n?", "\n  " if lead else "\n", re.sub(r"(?<=\S)[ \t]{2,}", " ", left)).strip()
    return lead + left if left else ""


def shorter(before: str, after: str) -> bool:
    """Whether a wording got shorter. For a number the measures say whether it saves anything."""
    return len(after.split()) < len(before.split())


# ---------- the cheap measures ----------


def _cheaply(stand: Stand, folder: Path, what: str, purse: Purse) -> dict:
    out = stand.folder / f"{what}-{mark_of(folder)}.json"
    if not out.exists():
        purse.need(0.006)
        print(f"  {time.strftime('%H:%M')} {what}", flush=True)
        log = stand.folder / f"{what}.log"
        _python(stand, folder, "-m", "evals.notes", what, "--data", str(stand.data), "--out", str(out), log=log)
        purse.spent += json.loads(out.read_text(encoding="utf-8"))["usd"]
    return json.loads(out.read_text(encoding="utf-8"))


def passes(before: dict, after: dict, *, number: bool, light: bool) -> tuple[bool, str]:
    """Whether a change is worth asking the conversations about, by a measure that costs next to nothing."""
    if not number and "asked" in after and after["asked"] == before["asked"]:
        return True, UNSEEN
    if after["seen"] == before["seen"] and not light:
        return False, "changes nothing on the questions of the cheap measure"
    a, b = (statistics.mean(x["scores"]) for x in (before, after))
    if b > a or (light and b == a):
        return True, f"{a:.3f} to {b:.3f}"
    return False, f"no better on the cheap measure: {a:.3f} to {b:.3f}"


# ---------- who proposes ----------


def _lost(stand: Stand, purse: Purse) -> str:
    """Where the coach as it is now lost its marks, on the conversations to try on alone."""
    run = _rounds(stand, stand.harness, TRY, 1, purse)[0]
    talks = {f"{name}.{n}": talk for (name, n), talk in threads.talks(run).items()}
    found, _ = blame.kept(run)
    if not found:
        purse.need(0.02)
        before = _paid_here()
        os.environ["CHESS_COACH_MEANING"] = "1"
        found = blame.lost(run, ["jev"])
        blame.find_steps(found, talks, None)
        blame._keep(run, found, {})
        purse.spent += _paid_here() - before
    worst = sorted(found, key=lambda one: -one.cost)[:SHOWN]
    points = [
        f"- {blame.STEPS[one.step]}: {'it did what it must not: ' if one.never else ''}{one.text}" for one in worst
    ]
    return "\n".join([blame.table(found, len(talks)), "", "Points that cost the most:", *points])


def _short(text: str, most: int = 300) -> str:
    text = " ".join(text.split())
    return repr(text if len(text) <= most else f"{text[:most]}...")


def _proposal(text: str) -> Change:
    try:
        said = json.loads(text.rpartition("```json")[2].partition("```")[0])
        return Change(*(str(said[name]) for name in ("file", "old", "new", "why")))
    except (ValueError, KeyError, TypeError) as err:
        raise RefusedError(f"the block at the end could not be read: {err}") from err


def _tried(stand: Stand) -> set[Made]:
    """What was held against this coach already."""
    return {Made(r["step"], r["entry"], r["old"], r["new"]) for r in journal() if r["stand"] == stand.commit}


def _propose(stand: Stand, into: Path, purse: Purse) -> dict:
    """A trial with a change that may be tried, or without one when every proposal was refused."""
    can, values, steps = measured_by(stand.src), entries(stand.harness), harness.read(stand.harness)
    before = purse.spent
    files = [stand.harness / Path(steps[name].file).name for name in steps if name in {step for step, _ in can}]
    paper = "\n\n".join([
        *(f"===== {p.name}\n{p.read_text(encoding='utf-8')}" for p in [*files, _place(stand.harness, VOICE)]),
        "===== What can be tried, and what marks it first",
        "\n".join(f"- step {key[0]}, `{key[1]}`: {measure}" for key, measure in can.items() if key in values),
        f"- {VOICE}, any one rule or example: {TALK}",
        "===== Where the conversations lost marks", _lost(stand, purse),
        "===== What was tried before", TRIED.read_text(encoding="utf-8"),
    ])  # fmt: skip
    trial: dict = {"stand": stand.commit, "base": mark_of(stand.harness), "refused": []}
    named, harness_of = _subjects(stand.harness), into / "harness"
    for _ in range(PROPOSALS):
        no = "".join(f"\n\nYour proposal was refused: {why}. Make another one." for why in trial["refused"])
        try:
            change = _proposal(asyncio.run(judge.reply(ASK_CLAUDE, paper + no, OPUS)))
            made = make(change, stand.harness, harness_of, can, named)
            if made in _tried(stand):
                raise RefusedError("it was tried before")
            try:
                last = _python(stand, harness_of, "-c", "import chess_coach.coach.chat as c; print(c.__file__)")
            except StoppedError as err:
                raise RefusedError(f"the coach does not start with it: {err}") from err
            if not Path(last).is_relative_to(stand.src):
                raise StoppedError(f"The coach that would be asked is not the one of the stand: {last}")
        except RefusedError as err:
            print(f"  refused: {err}"[:300], flush=True)
            trial["refused"].append(str(err))
            continue
        trial |= dataclasses.asdict(change) | dataclasses.asdict(made) | {
            "text": [change.old, change.new], "measure": can.get((made.step, made.entry), TALK),
        }  # fmt: skip
        break
    trial["usd"] = purse.spent - before
    return trial


# ---------- one trial ----------


@dataclass
class Verdict:
    folder: Path  # the harness that was asked last
    kept: bool = False
    why: str = ""
    row: dict = field(default_factory=dict)  # for the journal: the marks, and the change when it became another one

    def marks(self, name: str, before: float, after: float, asked: str, *luck: float) -> None:
        self.row[name] = [round(x, 4) for x in (before, after, *luck)]
        self.row["last"] = [*self.row[name][:2], asked]

    def held(self, name: str, told: Held, asked: str) -> None:
        self.marks(name, told.before, told.after, asked, told.luck)


def _or_nothing(trial: dict, stand: Stand, into: Path) -> tuple[Made, tuple[str, str]] | None:
    """The coach without the sentence that is tried, in `into`, and which text went for that. None when there is no
    such coach: nothing was added, or it is the one of before, or the harness does not go without the wording."""
    bare = without(trial["old"], trial["new"])
    if bare in (trial["old"], trial["new"]):
        return None
    text = trial["old"] if bare or trial["step"] != "voice" else f"\n{trial['old']}", bare
    try:
        made = make(Change(trial["file"], *text, trial["why"]), stand.harness, into, measured_by(stand.src), set())
    except RefusedError:
        return None
    return made, text


def _judge(trial: dict, folder: Path, stand: Stand, purse: Purse, budget: float | None) -> Verdict:
    """The way of a change from the cheapest measure to the dearest. It ends at the first that speaks against it."""
    out = Verdict(folder)
    number, light = _is_number(trial["old"]), shorter(trial["old"], trial["new"])
    if trial["measure"] != TALK:
        before, after = (_cheaply(stand, f, trial["measure"], purse) for f in (stand.harness, folder))
        light = light or (0 < after["usd"] <= CHEAPER * before["usd"])
        goes_on, out.why = passes(before, after, number=number, light=light)
        a, b = (statistics.mean(x["scores"]) for x in (before, after))
        out.marks("cheap", a, b, f"{len(after['scores'])} questions of the {trial['measure']} measure")
        if not goes_on:
            return out

    seen = trial["measure"] != TALK and out.why != UNSEEN
    if not number and not seen and (bare := _or_nothing(trial, stand, folder.parent / "without")):
        made, text = bare
        ways = [folder.parent / "without", folder]
        none, said = (statistics.mean(_of(_rounds(stand, f, FIRST, 1, purse))[0].values()) for f in ways)
        out.marks("sentence", none, said, f"{FIRST_ONES} first messages, without and with it")
        print(f"  without the sentence {none:.3f}, with it {said:.3f}", flush=True)
        if said <= none:
            out.why = "no better than no sentence at all, and to leave it out was tried before"
            if made in _tried(stand):
                return out
            out.row |= dataclasses.asdict(made) | {"text": text, "proposed": trial["new"]}
            out.folder, light = ways[0], True

    def asked(part: str, times: int) -> tuple[list[str], list[str]]:
        there = [
            n for n in range(1, 9) if not _missing(_run(stand, stand.harness, part, n, stand.model), parts()[part])
        ]
        return (
            _rounds(stand, stand.harness, part, max([*there, times]), purse),
            _rounds(stand, out.folder, part, times, purse),
        )

    def seconds(runs: Sequence[str]) -> list[dict[str, float]]:
        return [_seconds(run) for run in runs]

    for times in range(1, ROUNDS + 1):
        was, now = asked(TRY, times)
        told = held(_of(was), _of(now), stand.within)
        light = light or faster(seconds(was), seconds(now))
        often = ("once", "twice")[times - 1]
        out.held("try", told, f"{len(_of(now)[0])} conversations, {often}")
        out.row["seconds"] = _middle(seconds(was), seconds(now))
        print(f"  to try on: {told.before:.3f} to {told.after:.3f}, luck {told.luck:.3f}", flush=True)
        if told.more < 0 or (told.more == 0 and not light):
            out.why = f"no better when asked {often}: {told.more:+.3f}"
            return out
    if not (told.better or light):
        out.why = f"{told.more:+.3f} may be luck, which is {told.luck:.3f}"
        return out

    was2, now2 = asked(CONFIRM, ROUNDS)
    other, whole = (
        held(_of(was2), _of(now2), stand.within),
        held(_whole(_of(was), _of(was2)), _whole(_of(now), _of(now2)), stand.within),
    )
    out.held("confirm", other, "")
    out.held("whole", whole, f"{len(_of(now)[0]) + len(_of(now2)[0])} conversations, twice")
    print(f"  to confirm on: {other.before:.3f} to {other.after:.3f}, luck {other.luck:.3f}", flush=True)
    better = told.better and other.more > 0 and whole.better
    if not better and not (light and other.more >= 0):
        out.why = f"it does not hold on the other conversations: {other.more:+.3f}"
        return out

    pairs = [(was[:ROUNDS], now), (was2[:ROUNDS], now2)]
    true = [[_true(run) for run in runs] for pair in pairs for runs in pair]
    before, after = (
        statistics.mean(v for x in found for v in x.values()) for found in (true[0] + true[2], true[1] + true[3])
    )
    out.row["true"] = [round(before, 4), round(after, 4)]
    if after < before:
        out.why = f"fewer conversations without anything false: {before:.0%} to {after:.0%}"
        return out
    for run in [run for pair in pairs for runs in pair for run in runs]:
        _marks(run, "claude", purse)
    claude = held(
        _whole(_of(pairs[0][0], "claude"), _of(pairs[1][0], "claude")),
        _whole(_of(now, "claude"), _of(now2, "claude")), 0,
    )  # fmt: skip
    out.row["claude"] = [round(claude.before, 4), round(claude.after, 4)]
    if claude.more < 0:
        out.why = f"Claude's marks speak against it: {claude.more:+.3f}"
        return out
    if budget and purse.may(2 * len(parts()[CONFIRM]) * EXPECTED_PAID):
        model = openrouter.DEFAULT_MODEL
        both = [
            _of(_rounds(stand, f, CONFIRM, 1, purse, model=model, budget=budget)) for f in (stand.harness, out.folder)
        ]
        paid = held(*both, stand.within)
        out.row["paid"] = [round(paid.before, 4), round(paid.after, 4)]
        if paid.more < -paid.luck:
            out.why = f"the paid coach got worse with it: {paid.more:+.3f}"
            return out
    out.kept, out.why = True, "better by more than luck" if better else "as good, and shorter, cheaper or faster"
    return out


def _is_number(text: str) -> bool:
    return bool(re.fullmatch(r"-?\d+(\.\d+)?", text))


def _middle(*ways: Sequence[Mapping[str, float]]) -> list[float]:
    return [round(statistics.median(v for one in way for v in one.values()), 1) for way in ways]


def message(row: dict) -> str:
    """For the commit of a change that was kept."""

    def told(name: str) -> str:
        before, after, *_ = row[name]
        return f"{before:.3f} to {after:.3f}"

    what = f"from {row['old']} to {row['new']}" if _is_number(row["old"]) else "to other words"
    why = "It did no better than no sentence at all." if "proposed" in row else row["why"]
    return (
        f"Change `{row['entry']}` in {row['file']} {what if row['new'] else 'to nothing'}: {row['verdict']}\n\n"
        f"{why}\n\n"
        f"Trial {row['n']} of evals.loop, against {row['stand']}. The mark of the conversations to try on went from "
        f"{told('try')}, and of those to confirm on from {told('confirm')}. "
        f"By nothing it moves by {row['whole'][2]:.3f}. Conversations without anything false: {told('true')}. "
        f"Seconds for an answer: {row['seconds'][0]:g} to {row['seconds'][1]:g}.\n"
    )


def _commit(row: dict) -> str:
    """Puts the change into the checkout. Returns the commit, or why there is none."""
    path, (old, new) = VOICE_IS_IN / VOICE if row["file"] == VOICE else FILES / row["file"], row["text"]
    text = path.read_text(encoding="utf-8")
    if text.count(old) != 1:
        return "not committed: the file in the checkout reads otherwise by now"
    if _git("status", "--porcelain", "--", str(path)):
        return "not committed: somebody else is changing the file in the checkout"
    path.write_text(text.replace(old, new), encoding="utf-8", newline="\n")
    try:
        _git("commit", "-m", message(row), "--", str(path), str(TRIED))
    except StoppedError as err:
        return f"changed in the checkout, and not committed: {err}"
    return _git("rev-parse", "--short", "HEAD")


def _next(stand: Stand, purse: Purse) -> tuple[int, Path, dict]:
    """The trial that was not finished, or a new one."""
    done = {row["n"] for row in journal()}
    n = max(done, default=0) + 1
    folder = LOOP / "trials" / f"{n:03d}"
    kept = folder / "trial.json"
    if kept.exists():
        trial = json.loads(kept.read_text(encoding="utf-8"))
        if trial["stand"] == stand.commit and trial["base"] == mark_of(stand.harness):
            return n, folder, trial
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    trial = _propose(stand, folder, purse)
    kept.write_text(json.dumps(trial, indent=1, ensure_ascii=False), encoding="utf-8")
    return n, folder, trial


def _trial(stand: Stand, purse: Purse, budget: float | None) -> dict:
    _same_ruler(stand)
    n, folder, trial = _next(stand, purse)
    row = {"file": "", "step": "", "entry": "", "old": "", "new": "", "why": ""} | trial | {"n": n}
    if not trial.get("file"):
        verdict = Verdict(folder, why=f"no proposal was allowed: {'; '.join(trial['refused'])}")
    else:
        print(f"Trial {n}: {row['file']}, {row['entry']}: {_short(row['old'])} to {_short(row['new'])}\n  {row['why']}",
              flush=True)  # fmt: skip
        before = purse.spent
        try:
            verdict = _judge(trial, folder / "harness", stand, purse, budget)
            _same_ruler(stand)
        finally:  # what an unfinished one has cost counts when it is taken up again
            trial["usd"] += purse.spent - before
            (folder / "trial.json").write_text(json.dumps(trial, indent=1, ensure_ascii=False), encoding="utf-8")
    row |= {"kept": verdict.kept, "verdict": verdict.why, "usd": trial["usd"], "at": time.strftime("%Y-%m-%d %H:%M"),
            **verdict.row}  # fmt: skip
    if "last" in row:
        with TRIED.open("a", encoding="utf-8", newline="\n") as file:
            file.write(tried(row, stand.model) + "\n")
    if verdict.kept:
        row["commit"] = _commit(row)
        shutil.rmtree(stand.harness)
        shutil.copytree(verdict.folder, stand.harness)
    with (LOOP / "journal.jsonl").open("a", encoding="utf-8") as file:
        file.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"  {'KEPT' if row['kept'] else 'Thrown away'}: {row['verdict']}. {100 * row['usd']:.2f} cents", flush=True)
    return row


# ---------- the journal ----------


def journal() -> list[dict]:
    path = LOOP / "journal.jsonl"
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()] if path.exists() else []


def _pair(row: dict, name: str, how: str = ".3f") -> str:
    if name not in row:
        return "-"
    before, after, *luck = row[name]
    return f"{before:{how}} to {after:{how}}" + (f" (luck {luck[0]:{how}})" if luck else "")


COLUMNS = {
    "Trial": lambda r: str(r["n"]),
    "What changed": lambda r: (
        f"{r['file']}, {r['entry']}: {_short(r['old'], 160)} to {_short(r['new'], 160)}" if r["file"] else "nothing"
    ),
    "Why": lambda r: r["why"],
    "Cheap measure": lambda r: _pair(r, "cheap"),
    "Without and with the sentence": lambda r: _pair(r, "sentence"),
    "To try on": lambda r: _pair(r, "try"),
    "To confirm on": lambda r: _pair(r, "confirm"),
    "Nothing false": lambda r: _pair(r, "true", ".0%"),
    "Seconds": lambda r: _pair(r, "seconds", ".1f"),
    "Cents": lambda r: f"{100 * r['usd']:.2f}",
    "Kept": lambda r: f"{'yes' if r['kept'] else 'no'}: {r['verdict']}",
}


def tried(row: dict, model: str) -> str:
    """The row of a trial in TRIED.md, with the marks of what was asked last."""
    before, after, asked = row["last"]
    who = model if "sentence" in row or "try" in row else jev.MODEL if row["measure"] == CHOOSE else "nobody"
    what = f"{_short(row['old'], 200)} became {_short(row['new'], 200) if row['new'] else 'nothing'}"
    if "proposed" in row:
        what += f", because {_short(row['proposed'], 200)} did no better than nothing"
    cells = [
        row["at"][:10], f"{row['file']}, `{row['entry']}`", what, f"{before:.3f}", f"{after:.3f}", asked, who,
        f"{'yes' if row['kept'] else 'no'}: {row['verdict']}",
    ]  # fmt: skip
    return f"| {' | '.join(cell.replace('|', '/') for cell in cells)} |"


_STYLE = """
:root { color-scheme: light dark; --paper: light-dark(#ffffff, #191919); --ink: light-dark(#191919, #efefef);
  --soft: light-dark(#666666, #9c9c9c); --line: light-dark(#e6e6e6, #333333); --mark: light-dark(#257de0, #338ced); }
body { margin: 0 auto; max-width: 1180px; padding: 32px 24px; background: var(--paper); color: var(--ink);
  font: 15px/1.5 system-ui, sans-serif; }
h1 { font-size: 22px; margin: 0 0 4px; } p { color: var(--soft); margin: 0 0 24px; max-width: 70ch; }
svg { display: block; width: 100%; height: auto; margin-bottom: 24px; } svg text { fill: var(--soft); font-size: 12px; }
.scroll { overflow-x: auto; } table { border-collapse: collapse; font-size: 13px; min-width: 1000px; }
th, td { text-align: left; vertical-align: top; padding: 8px 12px 8px 0; border-bottom: 1px solid var(--line); }
th { color: var(--soft); font-weight: 500; white-space: nowrap; } td { overflow-wrap: anywhere; }
tr.kept td { font-weight: 600; }
"""


def picture(rows: Sequence[dict]) -> str:
    """The mark on the conversations to try on, trial by trial, with what luck could give around the coach it was held
    against. A trial that ended at a cheap measure has no mark."""
    asked = [row for row in rows if "try" in row]
    if not asked:
        return ""
    wide, high, left, top = 1120, 300, 48, 16
    values = [v for r in asked for v in (r["try"][1], r["try"][0] - r["try"][2], r["try"][0] + r["try"][2])]
    low, most = math.floor(min(values) * 20) / 20, math.ceil(max(values) * 20) / 20
    step = (wide - left - 16) / len(rows)
    places = {row["n"]: left + step * (at + 0.5) for at, row in enumerate(rows)}

    def x(row: dict) -> float:
        return places[row["n"]]

    def y(value: float) -> float:
        return top + (high - top - 32) * (most - value) / (most - low)

    out = [f'<svg viewBox="0 0 {wide} {high}" role="img" aria-label="The mark of every trial">']
    for n in range(round((most - low) * 20) + 1):
        at = low + n / 20
        out.append(f'<line x1="{left}" x2="{wide - 16}" y1="{y(at):.1f}" y2="{y(at):.1f}" stroke="var(--line)"/>'
                   f'<text x="{left - 8}" y="{y(at) + 4:.1f}" text-anchor="end">{at:.2f}</text>')  # fmt: skip
    for row in rows:
        out.append(f'<text x="{x(row):.1f}" y="{high - 8}" text-anchor="middle">{row["n"]}</text>')
    half = min(step * 0.35, 28)
    for row in asked:
        before, after, luck = row["try"]
        what = html.escape(f"Trial {row['n']}, {row['entry']}: {before:.3f} to {after:.3f}. {row['verdict']}")
        out.append(
            f'<g><title>{what}</title><rect x="{x(row) - half:.1f}" width="{2 * half:.1f}" y="{y(before + luck):.1f}" '
            f'height="{y(before - luck) - y(before + luck):.1f}" fill="var(--mark)" opacity="0.12"/>'
            f'<line x1="{x(row) - half:.1f}" x2="{x(row) + half:.1f}" y1="{y(before):.1f}" y2="{y(before):.1f}" '
            f'stroke="var(--soft)" stroke-width="1.5"/><circle cx="{x(row):.1f}" cy="{y(after):.1f}" r="5" '
            f'fill="{"var(--mark)" if row["kept"] else "var(--paper)"}" stroke="var(--mark)" stroke-width="2"/></g>'
        )
    return "\n".join([*out, "</svg>"])


def page(rows: Sequence[dict]) -> str:
    head = "".join(f"<th>{name}</th>" for name in COLUMNS)
    body = "".join(
        f"<tr{' class="kept"' if r['kept'] else ''}>"
        + "".join(f"<td>{html.escape(tell(r))}</td>" for tell in COLUMNS.values()) + "</tr>"
        for r in rows
    )  # fmt: skip
    kept = sum(r["kept"] for r in rows)
    return (
        f'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
        f"<title>What the loop tried</title><style>{_STYLE}</style><h1>What the loop tried</h1>"
        f"<p>{len(rows)} changes, {kept} kept, for {100 * sum(r['usd'] for r in rows):.1f} cents. Each circle is the "
        "mark of the conversations to try on with one change, and it is filled when the change was kept. The line is "
        "the coach it was held against, and the band is what luck alone gives. A number without a circle is a change "
        f"that ended before any conversation was asked.</p>{picture(rows)}"
        f'<div class="scroll"><table><tr>{head}</tr>{body}</table></div></html>'
    )


# ---------- the commands ----------


def _ready(stand: Stand) -> None:
    if not os.environ.get("OPENROUTER_API_KEY"):
        raise StoppedError(
            "Without OPENROUTER_API_KEY nobody chooses the notes, and a change of that would do nothing."
        )
    world.use(stand.data)
    state.init()


def told_luck(rounds: Sequence[Mapping[str, float]], stand: Stand) -> str:
    """What the marks do when nothing is changed."""
    means = [statistics.mean(marks.values()) for marks in rounds]
    n, gaps = len(rounds[0]), [abs(a - b) for i, a in enumerate(means) for b in means[:i]]
    most = SURE * stand.within * math.sqrt((1 / len(rounds) + 1 / ROUNDS) / n)
    return (
        f"The same coach, asked {len(rounds)} times: {', '.join(f'{m:.3f}' for m in means)}. Two rounds differ by "
        f"{statistics.mean(gaps):.3f} on average and by {max(gaps):.3f} at the most. One conversation moves by "
        f"{stand.within:.3f}. A change that is asked {ROUNDS} times has to gain more than {most:.3f}."
    )


def luck(args: argparse.Namespace) -> None:
    LOOP.mkdir(parents=True, exist_ok=True)
    commit = _git("rev-parse", "--short", args.at)
    new = not (LOOP / f"stand-{commit}" / "harness").exists()
    stand = _take(commit, chat.DEFAULT_MODEL)
    _ready(stand)
    purse = Purse(args.cents / 100)
    if new:  # its shelf has just been built
        purse.spent = _paid_here()
        money.pay(purse.spent)
    if (kept := _stand()) and kept.commit == stand.commit:
        stand.usd = kept.usd
    try:
        runs = {part: _rounds(stand, stand.harness, part, args.times, purse) for part in (TRY, CONFIRM)}
    finally:
        print(f"This cost {100 * purse.spent:.2f} cents.")
    rounds = {part: _of(found) for part, found in runs.items()}
    rounds["all"] = _whole(rounds[TRY], rounds[CONFIRM])
    stand.within = within(rounds["all"])
    summaries = [json.loads((money.OUT / run / "scores.json").read_text(encoding="utf-8"))["summary"]
                 for found in runs.values() for run in found]  # fmt: skip
    stand.usd = sum(s["usd"] for s in summaries) / sum(s["conversations"] for s in summaries)
    stand.save()
    for part, found in rounds.items():
        print(f"\n{part}, {len(found[0])} conversations. {told_luck(found, stand)}")


def run(args: argparse.Namespace) -> None:
    if (stand := _stand()) is None:
        raise StoppedError("Nobody knows yet how much the marks move by nothing. Run `luck` first.")
    _ready(stand)
    if since := int(_git("rev-list", "--count", f"{stand.commit}..HEAD", "--", "src")):
        print(f"The coach is the one of {stand.commit}. {since} commits changed it since; `luck` takes the newest.")
    purse = Purse(args.cents / 100)
    try:
        for _ in range(args.trials):
            _trial(stand, purse, args.budget)
            (LOOP / "page.html").write_text(page(journal()), encoding="utf-8")
    finally:
        print(f"This cost {100 * purse.spent:.2f} cents. Every trial is in {LOOP / 'page.html'}")
        if _git("status", "--porcelain", "--", str(TRIED)):
            _git("commit", "-m", "Write down what the loop tried and did not keep", "--", str(TRIED))


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    do = ap.add_subparsers(required=True, metavar="luck | run")
    one = do.add_parser("luck", help="ask the coach as it is several times, to see how much its marks move by nothing")
    one.add_argument("--times", type=int, default=3)
    one.add_argument("--cents", type=float, default=5, help="the most that this call may cost")
    one.add_argument("--at", default="HEAD", help="the commit whose coach is asked")
    one.set_defaults(do=luck)
    one = do.add_parser("run", help="try changes, and keep those that are better by more than that")
    one.add_argument("--trials", type=int, default=5)
    one.add_argument("--cents", type=float, default=5, help="the most that this call may cost")
    one.add_argument("--budget", type=float, help="ask the paid coach too before a change is kept, as long as all paid "
                     "runs together have cost less than so many dollars")  # fmt: skip
    one.set_defaults(do=run)
    args = ap.parse_args()
    world.use(LOOP / "data")  # whatever reads the data folder before the one of the stand is there
    try:
        args.do(args)
    except StoppedError as err:
        sys.exit(f"Stopped: {err}")
    except KeyboardInterrupt:
        sys.exit("Stopped. The same command goes on where it was.")


if __name__ == "__main__":
    main()

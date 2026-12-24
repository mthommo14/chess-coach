"""The way from a question to its answer, as files that anybody can read and change: `MAP.md`, and one file a step.

A step's file begins with its numbers. Then it says in plain words what the step gets, does and hands on, how you see
that it worked and when it cannot work, each once and in bold at the start of a line. Under `## Words: <name>`, between
two fences, stands exactly what a model is sent. Under `## Still in the code` stands what has not moved here yet, one to
a line by its module and its name. The code takes numbers and words from here and has no copy of its own:

    CHOOSE = harness.step("choose")
    ENOUGH = CHOOSE.share("enough")
    ANSWERS = CHOOSE.words("does it answer")

That belongs at the top of a module. So a file with a fault stops the app at start, with the file and the line, and
never in the middle of an answer. The files are read once, and a change counts after a restart.

CHESS_COACH_HARNESS names another folder with these files, to try a change without touching the app (`evals/loop.py`).
A folder `playbook` in it then takes the place of the coach's own.
"""

import contextlib
import hashlib
import math
import os
import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

HERE = Path(__file__).parent
ROOT = Path(os.environ.get("CHESS_COACH_HARNESS") or HERE)
PLAYBOOK = ROOT / "playbook"  # what the coach itself is told; `coach/prompts.py` reads it
if not PLAYBOOK.is_dir():
    PLAYBOOK = HERE.parent / "coach" / "playbook"

SAYS = ("Gets", "Does", "Hands on", "You see that it worked", "When it cannot work")  # every step, about itself
_IN_HEAD = re.compile(r"([a-z][a-z ]*): +(.+?)(?:\s+#.*)?")  # "enough: 0.5  # how sure Jev must be"
_WORDS = re.compile(r"## Words: (.+)")
_STILL = "## Still in the code"
_PLACE = re.compile(r"- `(\w+(?:\.\w+)+)`: .+")  # "- `coach.jev.MODEL`: who decides"
_FENCE = "```"
_NUMBER = re.compile(r"-?\d+(\.\d+)?")
_BLANK = re.compile(r"\{\{(\w+)\}\}")


class BrokenError(RuntimeError):
    """A file of the harness cannot be used as it is. Says which one, where, and what to do."""

    def __init__(self, file: str, line: int, what: str):
        super().__init__(f"{file}, line {line}: {what}")


@dataclass(frozen=True)
class Step:
    file: str  # "harness/2-choose.md"
    head: dict[str, tuple[int, str]]  # by name: the line it is on, and its value
    wording: dict[str, tuple[int, str]]  # by name: the line of its heading, and the text
    still: dict[str, int]  # what has not moved here yet, such as "coach.jev.MODEL", and the line that says so
    head_ends: int
    ends: int

    def setting(self, name: str) -> str:
        """A value that is no number, such as the name of a model."""
        return _gave(self.file, name, self._in_head(name)[1])

    def number(self, name: str, least: float = 0, most: float = math.inf) -> float:
        line, value = self._in_head(name)
        if not _NUMBER.fullmatch(value):
            raise BrokenError(self.file, line, f"`{name}` must be a number such as 2 or 0.5, and it is `{value}`")
        if not least <= float(value) <= most:
            wanted = f"{least:g} or more" if most == math.inf else f"from {least:g} to {most:g}"
            raise BrokenError(self.file, line, f"`{name}` must be {wanted}, and it is {value}")
        return _gave(self.file, name, float(value))

    def share(self, name: str) -> float:
        """A number from 0 to 1, such as how sure is sure enough."""
        return self.number(name, 0, 1)

    def count(self, name: str) -> int:
        found = self.number(name)
        if found != int(found):
            raise BrokenError(self.file, self.head[name][0], f"`{name}` must be a whole number, and it is {found:g}")
        return int(found)

    def words(self, name: str, *blanks: str) -> str:
        """What a model is sent, word for word. `blanks` are the places that `fill` fills in, `{{like_this}}`."""
        _seen(self.file, name)
        if name not in self.wording:
            raise BrokenError(self.file, self.ends, f"the part `## Words: {name}` is missing, and the code sends it")
        line, text = self.wording[name]
        if (there := set(_BLANK.findall(text))) != set(blanks):
            wanted, found = _list(blanks), _list(sorted(there))
            raise BrokenError(self.file, line, f"the blanks in `{name}` must be {wanted}, and they are {found}")
        return _gave(self.file, name, text)

    def _in_head(self, name: str) -> tuple[int, str]:
        _seen(self.file, name)
        if name not in self.head:
            raise BrokenError(self.file, self.head_ends, f"`{name}: ...` is missing above this line")
        return self.head[name]


_watching: list[dict[tuple[str, str], list[str | float]]] = []  # one for everybody who is `watching` now


@contextlib.contextmanager
def watching() -> Iterator[dict[tuple[str, str], list[str | float]]]:
    """Every number and wording that is read meanwhile, by the file of its step and its name, with what the code got
    each time: the very text, and a number before it is made a whole one. One that is not there is among them, with
    nothing. Modules that are loaded inside it show what the code takes from the files when the app starts."""
    _watching.append({})
    try:
        yield _watching[-1]
    finally:
        _watching.pop()


def _seen(file: str, name: str) -> None:
    for read in _watching:
        read.setdefault((file, name), [])


def _gave[Got: (str, float)](file: str, name: str, got: Got) -> Got:
    for read in _watching:
        read.setdefault((file, name), []).append(got)
    return got


def _list(blanks: Iterable[str]) -> str:
    return " and ".join(f"{{{{{name}}}}}" for name in blanks) or "none"


def fill(words: str, /, **blanks: object) -> str:
    return _BLANK.sub(lambda m: str(blanks[m[1]]), words)


def step(name: str) -> Step:
    """One step, by its name without the number: "find", "choose" and so on."""
    return _steps()[name]


def version() -> str:
    """A short mark that changes with every word and number of a step or of the playbook. It goes into every trace, so
    that nobody compares two answers without seeing that they were made by different rules."""
    told = hashlib.sha256()
    playbook = [p for p in sorted(PLAYBOOK.rglob("*.md")) if p.name != "README.md"]  # it is read anew for every turn
    for path, text in [*_own().items(), *((p, _text(p)) for p in playbook)]:
        told.update(f"{path.name}\n{text}\n".encode())
    return told.hexdigest()[:8]


# ---------- reading the files ----------


@lru_cache(maxsize=1)
def _own() -> dict[Path, str]:
    return _texts(ROOT)


@lru_cache(maxsize=1)
def _steps() -> dict[str, Step]:
    return _parsed(_own())


def read(folder: Path) -> dict[str, Step]:
    """Every step in a folder, in order."""
    return _parsed(_texts(folder))


def _texts(folder: Path) -> dict[Path, str]:
    return {path: _text(path) for path in sorted(folder.glob("[0-9]-*.md"))}


def _parsed(texts: dict[Path, str]) -> dict[str, Step]:
    return {path.stem.partition("-")[2]: _parse(_named(path), text) for path, text in texts.items()}


def _text(path: Path) -> str:
    """The file whichever editor saved it: with Windows' line ends or without, and with a mark at its start or not."""
    raw = path.read_bytes()
    try:
        return raw.decode("utf-8-sig").replace("\r\n", "\n")
    except UnicodeDecodeError as err:
        line = raw.count(b"\n", 0, err.start) + 1
        raise BrokenError(_named(path), line, "it is not saved as UTF-8. Choose UTF-8 when saving") from err


def _named(path: Path) -> str:
    return f"{path.parent.name}/{path.name}"


def _parse(file: str, text: str) -> Step:
    lines = [line.rstrip() for line in text.rstrip().split("\n")]
    if lines[0] != "---" or "---" not in lines[1:]:
        raise BrokenError(file, 1, "it must begin with a line `---`, then its numbers, then `---` again")
    ends = lines.index("---", 1)
    head: dict[str, tuple[int, str]] = {}
    for n, line in enumerate(lines[1:ends], 2):
        if not line or line.startswith("#"):
            continue
        if not (m := _IN_HEAD.fullmatch(line)):
            raise BrokenError(file, n, f"expected `name: value`, and it is `{line}`")
        if m[1] in head:
            raise BrokenError(file, n, f"`{m[1]}` is there already, on line {head[m[1]][0]}")
        head[m[1]] = n, m[2]
    wording: dict[str, tuple[int, str]] = {}
    for n, name, words in _worded(file, lines, ends + 1):
        if name in wording:
            raise BrokenError(file, n, f"`## Words: {name}` is there already, on line {wording[name][0]}")
        wording[name] = n, words
    _says_it_all(file, lines, ends + 1)
    return Step(file, head, wording, _still(file, lines, ends + 1), ends + 1, len(lines))


def _outside(lines: list[str], begin: int) -> Iterator[tuple[int, str]]:
    """Every line that is not between two fences, with its number."""
    fenced = False
    for n, line in enumerate(lines[begin:], begin + 1):
        if fenced:
            fenced = line != _FENCE
        elif line.startswith(_FENCE):
            fenced = True
        else:
            yield n, line


def _says_it_all(file: str, lines: list[str], begin: int) -> None:
    """Raises unless each of SAYS begins one line, in bold and outside the fences."""
    found: dict[str, int] = {}
    for n, line in _outside(lines, begin):
        if part := next((part for part in SAYS if line.startswith(f"**{part}")), None):
            if part in found:
                raise BrokenError(file, n, f"`**{part}` is there already, on line {found[part]}")
            found[part] = n
    for part in SAYS:
        if part not in found:
            raise BrokenError(file, len(lines), f"no line begins with `**{part}`, and every step says that of itself")


def _still(file: str, lines: list[str], begin: int) -> dict[str, int]:
    """What stands under `## Still in the code`, each with its line."""
    found: dict[str, int] = {}
    listed = False
    for n, line in _outside(lines, begin):
        if line.startswith("## "):
            listed = line == _STILL
        elif listed and line:
            if not (m := _PLACE.fullmatch(line)):
                wanted = "- `coach.jev.MODEL`: what it is"
                raise BrokenError(file, n, f"under `{_STILL}` a line must read like {wanted}, and it is `{line}`")
            if m[1] in found:
                raise BrokenError(file, n, f"`{m[1]}` is there already, on line {found[m[1]]}")
            found[m[1]] = n
    return found


def _worded(file: str, lines: list[str], begin: int) -> Iterator[tuple[int, str, str]]:
    """Every `## Words:` part: the line of its heading, its name, and what stands between its fences."""
    heading: tuple[int, str] | None = None  # of a part whose words have not come yet
    opened = 0  # the line of a fence that is not closed yet
    for n, line in enumerate(lines[begin:], begin + 1):
        if opened:
            if line != _FENCE:
                continue
            if heading:
                if not (words := "\n".join(lines[opened : n - 1]).strip()):
                    raise BrokenError(file, opened, f"there is nothing between the fences of `{heading[1]}`")
                yield *heading, words
            heading, opened = None, 0
        elif line.startswith(_FENCE):
            opened = n
        elif line.startswith("## "):
            if heading:
                break
            heading = (n, m[1]) if (m := _WORDS.fullmatch(line)) else None
    if opened:
        raise BrokenError(file, opened, f"this fence is never closed by a line with only {_FENCE}")
    if heading:
        raise BrokenError(file, heading[0], f"`{heading[1]}` has no words between two lines {_FENCE}")

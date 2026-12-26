"""The list of bugs that all rounds share. A bug is a script that shows it: `loops/proofs/open/<name>.py` until it is
mended, and `loops/proofs/mended/<name>.py` from then on, so that it cannot come back.

    \"\"\"What the player meets, in one or two sentences.\"\"\"

    KIND = "lost work"       one of `kinds.py`, which says how much it counts
    DEVICE = "phone"         one of `DEVICES` in `player.py`
    DARK = False


    def proof(player):
        player.opens("puzzles")
        player.presses("Something new")
        player.must_read("Which puzzles?")

Everything here is plain Python, so that the judge and the tests can use it without a browser. `proving.py` runs them.
"""

import ast
import functools
import re
from dataclasses import dataclass
from pathlib import Path

from loops import places
from loops.walking import kinds

TIMES = 3  # a proof has to say the same so often in a row
SETTINGS = {"KIND": str, "DEVICE": str, "DARK": bool}
MODULES = {"chess", "re"}
NEVER = {"open", "eval", "exec", "compile", "getattr", "setattr", "delattr", "globals", "locals", "vars", "input", "breakpoint",  # noqa: E501
         "type", "super", "dir"}  # fmt: skip


@dataclass(frozen=True)
class Proof:
    name: str
    says: str
    kind: str
    device: str
    dark: bool
    text: str

    @property
    def weight(self) -> int:
        return kinds.weight(self.kind)

    @property
    def looks(self) -> frozenset[str]:
        """What it asks for at last, in the words that stand in the script. Two bugs with the same are one."""
        tree = ast.parse(self.text)
        return frozenset(ast.unparse(call) for call in _musts(tree))


@functools.cache
def _words_of_player() -> tuple[set[str], set[str]]:
    """What a person can do and see, by the names of the methods, and the names of the devices."""
    tree = ast.parse(Path(__file__).with_name("player.py").read_text(encoding="utf-8"))
    player = next(n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == "Player")
    does = {f.name for f in player.body if isinstance(f, ast.FunctionDef) and not f.name.startswith("_")}
    devices = next(n.value for n in tree.body if isinstance(n, ast.Assign) and n.targets[0].id == "DEVICES")
    return does, {k.value for k in devices.keys}


def _musts(tree: ast.AST) -> list[ast.Call]:
    return [
        n
        for n in ast.walk(tree)
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr.startswith("must")
    ]


def read(text: str, name: str) -> Proof:
    tree = ast.parse(text)
    told = {
        n.targets[0].id: n.value.value
        for n in tree.body
        if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name) and isinstance(n.value, ast.Constant)
    }
    says = re.sub(r"\s+", " ", ast.get_docstring(tree) or "").strip()
    return Proof(name, says, told.get("KIND", ""), told.get("DEVICE", ""), told.get("DARK", False), text)


def complaints(text: str) -> list[str]:
    """Why this is no proof. It may only do what a person can do and look at what a person sees, and none of its looks
    may be skipped: a script that catches errors, reaches into the page or reads files could say whatever it likes."""
    try:
        tree = ast.parse(text)
    except SyntaxError as error:
        return [f"It is no Python: {error}"]
    proof, out = read(text, ""), []
    if len(proof.says) < 20:
        out.append("It does not say what the player meets, in words at its top.")
    if proof.kind not in kinds.KINDS:
        out.append(f"KIND is {proof.kind!r}, and has to be one of {', '.join(kinds.KINDS)}.")
    does, devices = _words_of_player()
    if proof.device not in devices:
        out.append(f"DEVICE is {proof.device!r}, and has to be one of {', '.join(sorted(devices))}.")
    main = [n for n in tree.body if isinstance(n, ast.FunctionDef)]
    if [f.name for f in main] != ["proof"] or [a.arg for a in main[0].args.args] != ["player"]:
        return [*out, "It has to have one function, `proof(player)`."]
    for node in tree.body:
        plain = (
            isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name) and node.targets[0].id in SETTINGS
        )
        words = isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant)
        if not (plain or words or node is main[0] or isinstance(node, ast.Import)):
            out.append(f"Line {node.lineno}: only the settings and `proof(player)` stand at the top.")
    if not _musts(main[0]):
        out.append("It never says what must be right.")
    for node in ast.walk(tree):
        out += [f"Line {node.lineno}: {why}" for why in _wrong_with(node, does, proof.kind)]
    return list(dict.fromkeys(out))


def _wrong_with(node: ast.AST, does: set[str], said: str) -> list[str]:
    match node:
        case ast.Import():
            return [f"{n.name} is not for a proof." for n in node.names if n.name not in MODULES]
        case ast.ImportFrom():
            return ["only `import chess` and `import re`."]
        case (
            ast.Try()
            | ast.TryStar()
            | ast.With()
            | ast.While()
            | ast.Raise()
            | ast.Return()
            | ast.ClassDef()
            | ast.Global()
        ):
            return [f"no `{type(node).__name__.lower()}` in a proof: it has to run from top to bottom."]
        case ast.If() | ast.IfExp() if _musts(node):
            return ["what must be right may not depend on an `if`."]
        case ast.Name(id=name) if name in NEVER or name.startswith("__"):
            return [f"`{name}` is not for a proof."]
        case ast.Attribute(attr=name) if name.startswith("_"):
            return [f"`{name}` is not for a proof."]
        case ast.Attribute(value=ast.Name(id="player"), attr=name) if name not in does:
            return [f"`player.{name}` is nothing a person does or sees."]
        case ast.Call(func=ast.Attribute(attr="must_have_met_no"), args=[ast.Constant(value=kind), *_]) if kind != said:
            return [f"it looks for {kind!r}, and its KIND is {said!r}."]
        case ast.Call(func=ast.Attribute(attr="must"), args=args) if len(args) != 2 or not isinstance(
            args[1], ast.Constant
        ):
            return ["`must` needs fixed words that name the look, the same each time."]
    return []


# ---------- the list ----------


def those(state: str, checkout: Path | None = None) -> list[Proof]:
    """`state` is "open" or "mended". The worst first."""
    folder = (checkout or places.BASE) / "loops" / "proofs" / state
    every = [read(f.read_text(encoding="utf-8"), f.stem) for f in sorted(folder.glob("*.py"))]
    return sorted(every, key=lambda p: (-p.weight, p.name))


def next_one(tried: dict[str, int]) -> Proof | None:
    """The worst open bug. One that rounds have tried and dropped waits behind the others of the same weight, and
    after three rounds behind all."""

    def place(p: Proof) -> tuple:
        return tried.get(p.name, 0) >= 3, -p.weight, tried.get(p.name, 0), p.name

    return min(those("open"), key=place, default=None)


def land(mended: dict[str, str]) -> None:
    """What was proven stays: its script goes over to the mended ones, which every later change is held against."""
    top = places.BASE / "loops" / "proofs"
    for name, text in mended.items():
        places.write(top / "mended" / f"{name}.py", text)
        (top / "open" / f"{name}.py").unlink(missing_ok=True)


def gone(before: dict[str, dict], after: dict[str, dict]) -> dict[str, str]:
    """The open bugs that a round's own checkout no longer shows, although nobody was sent to mend them: something else
    took them away, and their script is worth as much as any other from now on."""
    ends = {name: (before[name]["how"], after[name]["how"]) for name in before.keys() & after.keys()}
    return {p.name: p.text for p in those("open") if ends.get(p.name) in (("wrong", "right"), ("right", "right"))}


def twins(new: Proof, others: list[Proof]) -> list[str]:
    """Bugs on the list that this one is again."""
    return [p.name for p in others if p.kind == new.kind and p.looks & new.looks]


# ---------- what the runs of a proof say ----------


def shows(runs: list[dict]) -> str:
    """Why these runs do not show the bug, or nothing: each has to meet it, in the same words."""
    if len(runs) < TIMES:
        return f"it ran {len(runs)} times and not {TIMES}"
    for run in runs:
        if run["how"] == "lost":
            return f"it does not get to the place: {run['says']}"
        if run["how"] == "right":
            return "the page is right"
    said = {run["says"] for run in runs}
    return "" if len(said) == 1 else f"it says something else each time: {' | '.join(sorted(said))}"


def mended(before: list[dict], after: list[dict]) -> str:
    """Why these runs do not show that the bug was there and is gone, or nothing."""
    if why := shows(before):
        return f"Before the change it does not show the fault: {why}."
    if len(after) < TIMES:
        return f"After the change it ran {len(after)} times and not {TIMES}."
    look = before[0]["says"]
    for run in after:
        if run["how"] == "wrong":
            return f"After the change it is still wrong: {run['says']}"
        if run["how"] == "lost":
            return f"After the change it does not get to the place any more: {run['says']}."
        if look not in run["held"]:
            return f"After the change it never looked whether this is right: {look}"
    new = set.intersection(*(set(run["met"]) for run in after)) - set.union(*(set(run["met"]) for run in before))
    return f"On the way it now meets what was not there before: {'; '.join(sorted(new))}." if new else ""

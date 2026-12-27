"""One step of a walk, what a walk found, and how the steps that lead there are made fewer. Plain Python, without a
browser: `player.py` has the hands.
"""

import time
from collections.abc import Callable
from dataclasses import dataclass, field

from loops.walking.checks import Fault


class CannotError(Exception):
    """The step is not possible here: the thing to press is not there, or the piece cannot move."""


class WrongError(Exception):
    """What the player meets is wrong. The only way in which a proof says that the fault is there."""


@dataclass(frozen=True)
class Step:
    verb: str  # a method of `Player`
    args: tuple = ()


@dataclass
class Finding:
    fault: Fault
    seed: int
    device: str
    dark: bool
    steps: list[Step]
    paths: list[str]  # where the player was before each step
    script: str = ""
    shown: bool = False
    why: str = ""  # it is not shown
    picture: str = ""
    also: list[int] = field(default_factory=list)  # other seeds that met it


def do(player, step: Step) -> bool:
    """One step. False when it was not possible here."""
    try:
        getattr(player, step.verb)(*step.args)
        return True
    except CannotError:
        return False


def shorten(finding: Finding, met: Callable[[list[Step]], bool], seconds: float = 300) -> bool:
    """Takes away steps as long as the fault is still met. False when it does not come again at all."""
    until = time.monotonic() + seconds
    steps, best = finding.steps, None
    for last in (1, 2, 4, 8):  # most faults need a place and a few steps
        if last < len(steps) and not finding.paths[-last].startswith("/thread"):
            few = [Step("opens", (finding.paths[-last].lstrip("/"),)), *steps[-last:]]
            if met(few):
                best = few
                break
    if best is None:
        if not met(steps):
            return False
        best = steps
    size = max(1, len(best) // 2)
    while size and time.monotonic() < until:
        at, shorter = 0, False
        while at < len(best) and time.monotonic() < until:
            fewer = best[:at] + best[at + size :]
            # Without a page that is opened there is nothing to walk on.
            if any(s.verb == "opens" for s in fewer[:3]) and met(fewer):
                best, shorter = fewer, True
            else:
                at += size
        size = size if shorter and size == 1 else size // 2
    finding.steps, finding.paths = best, []
    return True

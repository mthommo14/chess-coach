"""Conversations with what a good answer to each message does, marked in shades and not as right or wrong.

    uv run python -m evals.threads check                  every conversation can be read, and its facts hold
    uv run python -m evals.run --door app --part threads  asks the coach all of them

A conversation is one TOML file in `evals/threads/tuning/` or `evals/threads/held_out/`; `evals/README.md` says how to
write one. `evals/threads/always.toml` holds what every answer is held to.
"""

import argparse
import sys
import tomllib
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import chess

from evals.bank import prove
from evals.bank_cases import set_level
from evals.cases import Ask, Case
from evals.client import Talk
from evals.teaching import free, the_lesson

HERE = Path(__file__).with_name("threads")
PARTS = {"threads": "tuning", "threads_held_out": "held_out"}  # as `evals.run --part` calls them, and their folder
KINDS = {
    "rule": "learning a rule",
    "opening": "learning an opening",
    "game": "a game they played",
    "nerves": "nerves, anger and giving up",
    "puzzle": "puzzles and tactics",
    "endgame": "endgames",
    "plan": "what to aim for",
    "numbers": "their own numbers",
    "history": "players and the past",
    "belief": "a wrong belief",
    "talk": "small talk in between",
    "change": "a change of subject",
    "meant": "no, I meant something else",
    "impatient": "short of patience",
    "language": "another language, or little English",
}
TURNS, WANTED = (2, 5), (2, 6)  # how many turns a conversation has, and how many points a turn


@dataclass(frozen=True)
class Point:
    """One thing a good answer does, or must not do, and how much it counts: 1 a little, 3 the most."""

    text: str
    weight: int


@dataclass(frozen=True)
class Turn:
    says: str
    want: tuple[Point, ...]
    never: tuple[Point, ...]
    facts: tuple[dict, ...]
    board: dict | None  # what the player puts on the board with this message


@dataclass(frozen=True)
class Thread:
    name: str
    about: str
    kind: str
    level: str
    turns: tuple[Turn, ...]


def _points(rows: list) -> tuple[Point, ...]:
    return tuple(Point(text, weight) for weight, text in rows)


def _turn(raw: dict) -> Turn:
    if odd := set(raw) - {"says", "want", "never", "fact", "board"}:
        raise ValueError(f"a turn has no field {', '.join(sorted(odd))}")
    return Turn(raw["says"], _points(raw["want"]), _points(raw.get("never", [])), tuple(raw.get("fact", [])),
                raw.get("board"))  # fmt: skip


def read(path: Path) -> Thread:
    raw = tomllib.loads(path.read_text(encoding="utf-8"))
    if odd := set(raw) - {"about", "kind", "level", "turn"}:
        raise ValueError(f"a conversation has no field {', '.join(sorted(odd))}")
    return Thread(path.stem, raw["about"], raw["kind"], raw["level"], tuple(_turn(t) for t in raw["turn"]))


def load(folder: str) -> list[Thread]:
    return [read(path) for path in sorted((HERE / folder).glob("*.toml"))]


@cache
def _always() -> dict[str, tuple[Point, ...]]:
    raw = tomllib.loads((HERE / "always.toml").read_text(encoding="utf-8"))
    return {name: _points(raw[name]) for name in ("want", "later", "never")}


def points(thread: Thread, turn: int) -> tuple[list[Point], list[Point]]:
    """What the answer to this turn, from 0, should do and must not do: its own points, then what holds for all."""
    own, always = thread.turns[turn], _always()
    return [*own.want, *always["want"], *(always["later"] if turn else ())], [*own.never, *always["never"]]


# ---------- asking the coach ----------


def _put(board: dict) -> dict:
    """The board of a turn as the app sends it."""
    at, played = chess.Board(board.get("fen", chess.STARTING_FEN)), []
    for san in board.get("moves", "").split():
        played.append(at.push_san(san).uci())
    return free(board.get("fen", chess.STARTING_FEN), tuple(played), board.get("side", "white"))


def _on_screen(thread: Thread) -> Callable[[Talk], dict | None]:
    """What the player has before them as they type: their own board, or what the coach showed after it."""

    def board(talk: Talk) -> dict | None:
        now = len(talk.turns)
        own = next((i for i in range(now, -1, -1) if thread.turns[i].board), None)
        since = Talk(turns=talk.turns[own or 0 :])
        return the_lesson(since) or (_put(thread.turns[own].board) if own is not None else None)

    return board


def _case(thread: Thread) -> Case:
    def make() -> Ask:
        set_level(thread.level)
        return Ask([t.says for t in thread.turns], board=_on_screen(thread))

    about = {"level": thread.level, "turns": [t.says for t in thread.turns],
             "facts": [f for t in thread.turns for f in t.facts]}  # fmt: skip
    return Case(thread.name, thread.kind, make, "app", about)


def cases(part: str) -> list[Case]:
    return [_case(thread) for thread in load(PARTS[part])]


# ---------- are they well made? ----------


def malformed(thread: Thread) -> list[str]:
    out = []
    if thread.kind not in KINDS:
        out.append(f"kind is one of {', '.join(KINDS)}")
    if thread.level not in prove.LEVELS:
        out.append(f"level is one of {', '.join(prove.LEVELS)}")
    if not TURNS[0] <= len(thread.turns) <= TURNS[1]:
        out.append(f"{len(thread.turns)} turns, and not {TURNS[0]} to {TURNS[1]}")
    for i, turn in enumerate(thread.turns, 1):
        every = [*turn.want, *turn.never]
        if not WANTED[0] <= len(turn.want) <= WANTED[1]:
            out.append(f"turn {i} wants {len(turn.want)} things, and not {WANTED[0]} to {WANTED[1]}")
        if any(p.weight not in (1, 2, 3) for p in every):
            out.append(f"turn {i} has a weight that is not 1, 2 or 3")
        if any("\u2014" in text for text in (turn.says, *(p.text for p in every))):
            out.append(f"turn {i} has an em dash")
        if turn.board:
            try:
                if not chess.Board(_put(turn.board)["fen"]).is_valid():
                    out.append(f"turn {i} has an impossible position")
            except ValueError as err:
                out.append(f"turn {i} has a board that cannot be: {err}")
    return out


def check(folder: str, web: bool, only: str) -> list[str]:
    """Everything that is wrong with the conversations of a folder. Every fact is proven again."""
    wrong = []
    for path in sorted((HERE / folder).glob("*.toml")):
        if not path.stem.startswith(only):
            continue
        try:
            thread = read(path)
        except (ValueError, KeyError, TypeError) as err:
            wrong.append(f"{path.stem}: cannot be read: {type(err).__name__}: {err}")
            continue
        facts = [f for t in thread.turns for f in t.facts]
        wrong += [f"{path.stem}: {why}" for why in malformed(thread) + prove.disproved({"facts": facts}, web)]
    asked = Counter(" / ".join(t.says.lower() for t in thread.turns) for thread in load(folder)) if not wrong else {}
    return wrong + [f"asked {n} times: {text[:80]}" for text, n in asked.items() if n > 1]


def _check(args: argparse.Namespace) -> None:
    try:
        wrong = check(args.folder, args.web, args.only)
    finally:
        prove.Position.engine.quit()
    if wrong:
        sys.exit("\n".join(wrong))
    found = [t for t in load(args.folder) if t.name.startswith(args.only)]
    facts = [f for thread in found for t in thread.turns for f in t.facts]
    print(f"{len(found)} conversations with {sum(len(t.turns) for t in found)} turns and {len(facts)} facts, "
          f"and everything holds{'' if args.web else ' (public pages not read, that is --web)'}.")  # fmt: skip


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    do = ap.add_subparsers(required=True)
    one = do.add_parser("check", help="read every conversation and prove its facts")
    one.add_argument("folder", nargs="?", default="tuning", choices=list(PARTS.values()))
    one.add_argument("--only", default="", help="the beginning of a name")
    one.add_argument("--web", action="store_true", help="read the public pages that facts are quoted from too")
    one.set_defaults(run=_check)
    args = ap.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()

"""Conversations with what a good answer to each message does, marked in shades and not as right or wrong.

    uv run python -m evals.threads check                   every conversation can be read, and its facts hold
    uv run python -m evals.run --door app --part threads   asks the coach all of them
    uv run python -m evals.threads mark <run>              Claude marks the answers, on the login and for nothing
    uv run python -m evals.blame <run>                     which step lost each point that was missed
    uv run python -m evals.threads report <run> [<before>] one page to read, alone or beside an earlier run
    uv run python -m evals.threads agree                   how well Claude agrees with the marks made by hand
    uv run python -m evals.threads from-traces             the last kept conversation as the draft of a file

A conversation is one TOML file in `evals/threads/tuning/` or `evals/threads/held_out/`; `evals/README.md` says how to
write one. `evals/threads/always.toml` holds what every answer is held to, and `evals/threads/other_words/` the same
questions as somebody else would type them, for the loops: a coach that only knows the words of the first file learned
the test by heart.
"""

import argparse
import asyncio
import dataclasses
import json
import sys
import tomllib
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import chess

from evals import client, money, world
from evals.bank import prove
from evals.bank_cases import set_level
from evals.cases import Ask, Case
from evals.client import Talk
from evals.teaching import free, the_lesson

HERE = Path(__file__).with_name("threads")
PARTS = {"threads": "tuning", "threads_held_out": "held_out"}  # as `evals.run --part` calls them, and their folder
OTHER_WORDS = HERE / "other_words"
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
MARKS = "marks-claude"  # the file of marks in the folder of a run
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


def in_other_words(thread: Thread) -> Thread:
    """The same conversation, with the same points, as somebody else would type it."""
    says = tomllib.loads((OTHER_WORDS / f"{thread.name}.toml").read_text(encoding="utf-8"))["says"]
    turns = (dataclasses.replace(turn, says=other) for turn, other in zip(thread.turns, says, strict=True))
    return dataclasses.replace(thread, turns=tuple(turns))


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
    out = free(board.get("fen", chess.STARTING_FEN), tuple(played), board.get("side", "white"))
    if drawn := board.get("drawn"):  # arrows as moves, "b7c6", and squares by their names
        arrows = [{"from": a[:2], "to": a[2:]} for a in drawn.get("arrows", [])]
        out["drawn"] = {"arrows": arrows, "squares": drawn.get("squares", []), "crosses": drawn.get("crosses", [])}
    return out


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
        if folder == PARTS["threads"]:
            try:
                in_other_words(thread)
            except (OSError, ValueError, KeyError) as err:
                wrong.append(f"{path.stem}: no other words for each of its turns in other_words/: {err}")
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


# ---------- marks ----------


def talks(run: str) -> dict[tuple[str, int], dict]:
    """The conversations of a run as they were kept, by their name and how often they were asked."""
    known = {path.stem for folder in PARTS.values() for path in (HERE / folder).glob("*.toml")}
    out = {}
    for path in sorted((money.OUT / run).glob("*.json")):
        name, _, n = path.stem.rpartition(".")
        if name in known and n.isdigit():
            out[name, int(n)] = json.loads(path.read_text(encoding="utf-8"))
    return out


def threads_by_name() -> dict[str, Thread]:
    """Those to tune on and those kept apart. A run of either is marked in the same way."""
    return {t.name: t for folder in PARTS.values() for t in load(folder)}


def marks_file(run: str) -> Path:
    return money.OUT / run / f"{MARKS}.json"


def kept_marks(run: str) -> dict[str, list[dict[str, str | bool]]]:
    """By conversation and by turn: for each point the words that Claude gave for its yes, or False."""
    path = marks_file(run)
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def _own_data() -> None:
    """A data folder for what the markers keep, such as the money of the day."""
    from chess_coach import state

    data = money.OUT / "marking"
    data.mkdir(parents=True, exist_ok=True)
    world.use(data)
    state.init()


async def _mark_all(run: str, model: str, workers: int, again: bool) -> None:
    from evals import marking, ruler

    done, found, asked = {} if again else kept_marks(run), threads_by_name(), talks(run)
    now, was = marking.ruler_of(model, {name for name, _ in asked}), ruler.kept(run, MARKS)
    if done and was and (other := ruler.differences(was, now)):
        told = "\n".join(f"- {what}" for what in other)
        sys.exit(f"{run} was marked with another ruler. Not the same:\n{told}\nMark all of it again with --again.")
    if was or not done:  # marks from before there were rulers stay without one
        ruler.keep(run, MARKS, now)
    gate = asyncio.Semaphore(workers)

    async def one(name: str, n: int, talk: dict) -> None:
        async with gate:
            if (key := f"{name}.{n}") in done:
                return
            try:
                done[key] = await marking.of_talk(found[name], talk, model)
            except client.Billed:
                raise
            except Exception as err:
                print(f"NO  {key} could not be marked: {err!r}"[:200], flush=True)
                return
            marks_file(run).write_text(json.dumps(done, indent=1), encoding="utf-8")
            turns = [marking.marks(found[name], i, yes) for i, yes in enumerate(done[key])]
            print(f"{marking.of_thread(turns):.2f}  {key}", flush=True)

    await asyncio.gather(*(one(name, n, talk) for (name, n), talk in asked.items()))


def _mark(args: argparse.Namespace) -> None:
    from evals import marking

    _own_data()
    asyncio.run(_mark_all(args.name, args.model, args.workers, args.again))
    print(marking.in_a_line(args.name))


def _agree(args: argparse.Namespace) -> None:
    from evals import marking

    _own_data()
    print(asyncio.run(marking.agree(args.model, args.times)))


def _report(args: argparse.Namespace) -> None:
    from evals import page

    print(page.write(args.name, args.before))


def _from_traces(args: argparse.Namespace) -> None:
    from evals import draft

    print(f"{draft.last(args.back)}\nIt holds a player's own words. What to do with it stands at its top.")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    do = ap.add_subparsers(required=True)

    one = do.add_parser("check", help="read every conversation and prove its facts")
    one.add_argument("folder", nargs="?", default="tuning", choices=list(PARTS.values()))
    one.add_argument("--only", default="", help="the beginning of a name")
    one.add_argument("--web", action="store_true", help="read the public pages that facts are quoted from too")
    one.set_defaults(run=_check)

    marker = argparse.ArgumentParser(add_help=False)
    marker.add_argument("--model", default="claude-opus-5-6", help="which Claude marks, on this machine's login")
    one = do.add_parser("mark", parents=[marker], help="mark the answers of a run")
    one.add_argument("name")
    one.add_argument("--workers", type=int, default=3)
    one.add_argument("--again", action="store_true", help="also what is marked already")
    one.set_defaults(run=_mark)

    one = do.add_parser("agree", parents=[marker], help="Claude's marks against those made by hand")
    one.add_argument("--times", type=int, default=1, help="mark so often, to see how much the marks move")
    one.set_defaults(run=_agree)

    one = do.add_parser("report", help="one HTML page about a run")
    one.add_argument("name")
    one.add_argument("before", nargs="?", help="an earlier run to put beside it")
    one.set_defaults(run=_report)

    one = do.add_parser("from-traces", help="a conversation that was really had, as the draft of a file")
    one.add_argument("--back", type=int, default=1, help="1 is the last one, 2 the one before it")
    one.set_defaults(run=_from_traces)

    args = ap.parse_args()
    args.run(args)


if __name__ == "__main__":
    from evals import threads  # the module that the others import, and not a second copy of it

    threads.main()

"""Marks what the coach answered in a conversation of `evals/threads/` against its points, one yes or no for each.

Claude marks, on this machine's login, and nobody else: Jev chooses what the coach is given, so it has no say in how
good the answer is. Claude gets what was said before, the answer, what the app showed beside it, and the proven facts.
The shade comes from the weights: a turn has the share of its weights that was met, less a part for each thing that must
not happen, and a conversation the mean of its turns.

Whether a chess statement is true is not asked here. That is for `judge.py`, which can look at the board.

The wording and the numbers are in `harness/7-mark.md`. `labels.jsonl` and `python -m evals.threads agree` say how well
Claude does with them; run it again after every change.
"""

import asyncio
import json
import math
import re
import statistics
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass

from chess_coach import harness
from evals import client, judge, money, ruler, threads
from evals.threads import Point, Thread, points

MARK = harness.step("mark")  # how Claude is asked, and what its answers count
NEVER_COSTS = MARK.share("a wrong thing costs")
FOR_CLAUDE = MARK.words("for the one who marks")

MODEL = "claude-opus-5-6"
LABELS = threads.HERE / "labels.jsonl"


@dataclass(frozen=True)
class Mark:
    point: Point
    never: bool
    own: bool  # of this turn, and not from `always.toml`
    done: bool  # whether the answer does it

    @property
    def good(self) -> bool:
        return self.done != self.never


# ---------- what Claude gets ----------


def _line(moves: list[dict]) -> str:
    return "; ".join(m["san"] + (f" ({m['note']})" if m.get("note") else "") for m in moves)


def in_words(event: dict) -> str:
    """What the app showed, for somebody who cannot see it."""
    data = event["data"]
    match event["event"]:
        case "board":
            what = {"line": "a line of moves on the board", "find_move": "a position with a move to find"}
            told = [what.get(data["kind"], "a position on the board"), data.get("caption"), data.get("prompt")]
            told += [f"moves: {_line(data['moves'])}"] if data.get("moves") else []
            if walk := data.get("walk"):
                told.append(f'step {walk["step"]} of {walk["steps"]} of the lesson "{walk["title"]}"')
            return ". ".join(str(t).rstrip(".") for t in told if t)
        case "choices":
            return f"buttons to press: {', '.join(o['label'] for o in data['options'])}"
        case "puzzle_set":
            made = data["set"]
            return f'a set of {made["count"]} puzzles, "{made["title"]}". {made["rationale"] or ""}'.strip()
        case "lesson":
            return f'a lesson on the board, "{data["lesson"]["title"]}", with {data["lesson"]["line_count"]} lines'
        case "play":
            return f"a position to play out against the computer: {data['title']}"
        case other:
            return other.replace("_", " ")


def given(thread: Thread, talk: dict, turn: int) -> dict:
    """What there is to know about one answer. It holds nothing about how the coach came to it."""

    def shown(t: dict) -> list[str]:
        return [in_words(e) for e in t["shown"]]

    now, facts = talk["turns"][turn], [f["fact"] for f in thread.turns[turn].facts]
    return {
        "player_is": judge.LEVELS[thread.level],
        "said_before": [{"player": t["asked"], "coach": t["said"], "shown_beside_it": shown(t)}
                        for t in talk["turns"][:turn]],
        "player_wrote": now["asked"],
        "answer": now["said"],
        "shown_beside_it": shown(now),
        "proven_facts": facts,
    }  # fmt: skip


def _ids(want: Sequence[Point], never: Sequence[Point], letter: str) -> list[tuple[str, str]]:
    return [(f"{letter}{i}", p.text) for i, p in enumerate([*want, *never], 1)]


def paper(states: list[dict], asked: list[tuple[Sequence[Point], Sequence[Point]]]) -> str:
    """The answers of a conversation for Claude, each with its points, and what was said before the first of them."""
    out = [f"The player is {states[0]['player_is']}."]
    for t in states[0]["said_before"]:
        out += [
            f"\nBefore that, the player wrote: {t['player']}",
            f"\nThe coach answered:\n{t['coach'] or '(nothing)'}",
        ]
        out += [f"\nThe app showed beside it: {x}" for x in t["shown_beside_it"]]
    for i, (state, (want, never)) in enumerate(zip(states, asked, strict=True)):
        ids = _ids(want, never, chr(ord("a") + i))
        out += [f"\n===== ANSWER {i + 1}", f"The player wrote: {state['player_wrote']}",
                f"\nThe coach answered:\n{state['answer'] or '(nothing)'}"]  # fmt: skip
        out += [f"\nThe app showed beside it: {x}" for x in state["shown_beside_it"]]
        out += ["\nProven facts, which the coach was not given:", *(f"- {f}" for f in state["proven_facts"])]
        out += ["\nThings a good answer does:", *(f"{n}: {text}" for n, text in ids[: len(want)])]
        out += ["\nThings it must not do:", *(f"{n}: {text}" for n, text in ids[len(want) :])]
    return "\n".join(out)


def _plain(text: str) -> str:
    """Only the letters and figures, so that a quote is not refused for a comma, a curly mark or a line end, also one
    that is written as \\n in what a tool returned."""
    return " ".join(re.findall(r"\w+", text.replace("\\n", " ").lower()))


def stands_in(quote: str, text: str) -> bool:
    """Whether the words that Claude gives for its yes are in a text."""
    there = _plain(text)
    parts = [_plain(part) for part in re.split(r"\.\.\.(?=\s|$)|\u2026", quote)]  # but "...Nf6" is a move of Black's
    return any(parts) and all(f" {part} " in f" {there} " for part in parts if part)


async def ask[T](what: str, system: str, prompt: str, model: str, read: Callable[[list | dict], T]) -> T:
    """What Claude answers in its block of JSON, as `read` takes it. Asked once more when it cannot be read."""

    async def once() -> T:
        text = await judge.reply(system, prompt, model)
        return read(json.loads(re.split(r"```(?:json)?", text)[-2] if "```" in text else text))

    try:
        return await once()
    except client.Billed:
        raise
    except Exception as err:
        print(f"What Claude said about {what} could not be read, asking again: {err!r}"[:200], flush=True)
        return await once()


async def by_claude(
    states: list[dict], asked: list[tuple[Sequence[Point], Sequence[Point]]], model: str = MODEL, what: str = "answers"
) -> list[dict[str, str | bool]]:
    """For every answer of a conversation in one go: the words of the answer behind each yes, and False for a no. A yes
    whose words are neither in the answer nor in what the app showed beside it is a no."""

    def read(said: list[dict]) -> list[dict[str, str | bool]]:
        out = []
        for i, (state, found, (want, never)) in enumerate(zip(states, said, asked, strict=True)):
            there = " ".join([state["answer"], *state["shown_beside_it"]])
            quotes = [found[n] for n, _ in _ids(want, never, chr(ord("a") + i))]
            yes = [q if isinstance(q, str) and stands_in(q, there) else False for q in quotes]
            if made_up := [q for q, y in zip(quotes, yes, strict=True) if q and not y]:
                print(f"Not in the answer, so it does not count: {made_up}"[:300], flush=True)
            keys = [f"want{k}" for k in range(len(want))] + [f"never{k}" for k in range(len(never))]
            out.append(dict(zip(keys, yes, strict=True)))
        return out

    return await ask(what, FOR_CLAUDE, paper(states, asked), model, read)


# ---------- the score ----------


def marks(thread: Thread, turn: int, yes: dict[str, str | bool]) -> list[Mark]:
    want, never = points(thread, turn)
    own = thread.turns[turn]
    out = [Mark(p, False, i < len(own.want), bool(yes[f"want{i}"])) for i, p in enumerate(want)]
    return out + [Mark(p, True, i < len(own.never), bool(yes[f"never{i}"])) for i, p in enumerate(never)]


def of_turn(found: Sequence[Mark]) -> float:
    want, never = [m for m in found if not m.never], [m for m in found if m.never]
    met = sum(m.point.weight for m in want if m.good) / sum(m.point.weight for m in want)
    return max(0.0, met - NEVER_COSTS * sum(m.point.weight for m in never if not m.good))


def of_thread(turns: Sequence[Sequence[Mark]]) -> float:
    return sum(map(of_turn, turns)) / len(turns)


def ruler_of(model: str, names: Iterable[str]) -> dict:
    """What decides the marks of these conversations (`ruler.py`)."""
    known = threads.threads_by_name()
    asked = {n: [[t.says, points(known[n], i), [f["fact"] for f in t.facts]] for i, t in enumerate(known[n].turns)]
             for n in names}  # fmt: skip
    plain = json.loads(json.dumps(asked, default=lambda point: [point.text, point.weight]))
    words = {"the words that ask the marker": FOR_CLAUDE, "what a wrong thing costs": NEVER_COSTS}
    return ruler.of(model, ruler.claude_code(), words, plain)


async def of_talk(thread: Thread, talk: dict, model: str = MODEL) -> list[dict[str, str | bool]]:
    """The marks for every answer of a conversation that was kept."""
    states = [given(thread, talk, i) for i in range(len(talk["turns"]))]
    asked = [points(thread, i) for i in range(len(talk["turns"]))]
    return await by_claude(states, asked, model, thread.name)


def of_run(run: str) -> dict[str, float]:
    """The score of each conversation of a run, as the mean of every time it was asked."""
    found: dict[str, list[float]] = {}
    known = threads.threads_by_name()
    for key, turns in threads.kept_marks(run).items():
        name = key.rpartition(".")[0]
        found.setdefault(name, []).append(of_thread([marks(known[name], i, yes) for i, yes in enumerate(turns)]))
    return {name: statistics.mean(scores) for name, scores in sorted(found.items())}


def asked(run: str) -> int:
    """How many conversations a run was asked. One whose coach ended in an error or ran out of money kept no file, and
    only `scores.json` still names it."""
    path = money.OUT / run / "scores.json"
    rows = json.loads(path.read_text(encoding="utf-8"))["rows"] if path.exists() else []
    return len({row["case"] for row in rows} | {name for name, _ in threads.talks(run)})


def spread(values: Sequence[float]) -> float:
    """How far a mean of so many conversations may be off by the choice of conversations, 95 times of 100. Fewer than
    two cannot say, so it is without end."""
    return 1.96 * statistics.stdev(values) / len(values) ** 0.5 if len(values) > 1 else math.inf


def difference(before: dict[str, float], after: dict[str, float]) -> tuple[float, float, int]:
    """How much better the second run is on the conversations that both have, how far that may be off by luck, and how
    many those are. Conversation by conversation, because one is far harder than another."""
    both = [after[name] - before[name] for name in after if name in before]
    return (statistics.mean(both), spread(both), len(both)) if both else (0.0, math.inf, 0)


def off_by(off: float) -> str:
    """What `spread` found, in words."""
    return f"give or take {off:.2f}" if math.isfinite(off) else "too few conversations to say how far off that may be"


def luck(by: float, off: float, n: int) -> str:
    """What `difference` found, in words."""
    if not math.isfinite(off):
        return f"{n} conversation{'s' * (n != 1)} in common, which cannot tell a change from luck"
    return f"give or take {off:.2f} over {n} conversations: {'more than' if abs(by) > off else 'may be'} luck"


def in_a_line(run: str) -> str:
    scores = list(of_run(run).values())
    if not scores:
        return f"{run}: nothing is marked yet."
    return (
        f"{run}: {statistics.mean(scores):.2f} ({off_by(spread(scores))}) over {len(scores)} of {asked(run)} "
        "conversations asked, marked by Claude"
    )


# ---------- how far to trust the marks ----------


def labels() -> list[dict]:
    """The answers that were marked by hand: `state` as `given` returns it, and `points`, each with `text`, `never`,
    `yes`, and `why` where it was close."""
    return [json.loads(line) for line in LABELS.read_text(encoding="utf-8").splitlines()]


def agreement(pairs: Sequence[tuple[bool, bool]]) -> str:
    """Of what was marked by hand as done, and of what was marked as not done, how much Claude sees the same way.
    Apart, because most points are met, and a marker that always says yes would look good."""
    yes, no = [b for a, b in pairs if a], [not b for a, b in pairs if not a]
    same = sum(yes) + sum(no)
    n = len(pairs)
    by_chance = (len(yes) * sum(b for _, b in pairs) + len(no) * sum(not b for _, b in pairs)) / n**2
    kappa = f"{(same / n - by_chance) / (1 - by_chance):.2f}" if by_chance < 1 else "none"
    return f"{sum(yes)} of {len(yes)} | {sum(no)} of {len(no)} | {100 * same / n:.0f}% | {kappa}"


async def agree(model: str, times: int) -> str:
    rows = labels()
    gate = asyncio.Semaphore(3)

    async def one(row: dict) -> dict[str, bool]:
        want, never = ([Point(p["text"], 1) for p in row["points"] if p["never"] == kind] for kind in (False, True))
        async with gate:
            found = await by_claude([row["state"]], [(want, never)], model, row["thread"])
        return {at: bool(yes) for at, yes in found[0].items()}

    rounds = [await asyncio.gather(*(one(row) for row in rows)) for _ in range(times)]
    out = ["| Points | Seen as done | Seen as not done | Together | Kappa |", "|---|---|---|---|---|"]
    found = []
    for i, row in enumerate(rows):
        for kind in ("want", "never"):
            own = [p for p in row["points"] if p["never"] == (kind == "never")]
            found += [(row, p, [r[i][f"{kind}{k}"] for r in rounds]) for k, p in enumerate(own)]
    for title, chosen in (("Things to do", [f for f in found if not f[1]["never"]]),
                          ("Things not to do", [f for f in found if f[1]["never"]]), ("All", found)):  # fmt: skip
        out.append(f"| {title} | {agreement([(p['yes'], got[0]) for _, p, got in chosen])} |")
    if times > 1:
        turned = sum(len(set(got)) > 1 for *_, got in found)
        out += ["", f"Marked {times} times: {turned} of {len(found)} change between yes and no."]
    out += ["", "Where they differ:"]
    for row, p, got in found:
        if got[0] != p["yes"]:
            hand = f"by hand {'yes' if p['yes'] else 'no'}{', ' + p['why'] if p.get('why') else ''}"
            what = f"{'NOT TO DO: ' if p['never'] else ''}{p['text']}"
            out.append(f"- {row['thread']} {row['turn'] + 1}: {what} (Claude {'yes' if got[0] else 'no'}, {hand})")
    return "\n".join(out)

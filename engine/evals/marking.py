"""Marks what the coach answered in a conversation of `evals/threads/` against its points, one yes or no for each.

Jev marks a run for a tenth of a cent, and Claude on this machine's login marks it as well, because Jev must not be the
only judge of what Jev chose. Both get the same: what was said before, the answer, what the app showed beside it, and
the proven facts. The shade comes from the weights: a turn has the share of its weights that was met, less a part for
each thing that must not happen, and a conversation the mean of its turns.

Whether a chess statement is true is not asked here. That is for `judge.py`, which can look at the board.

The wording and the numbers are in `harness/7-mark.md`. `labels.jsonl` and `python -m evals.threads agree` say how well
the markers do with them; run it again after every change.
"""

import asyncio
import json
import re
import statistics
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from chess_coach import harness
from evals import client, judge, money, ruler, threads
from evals.threads import Point, Thread, points

MARK = harness.step("mark")  # how Jev and Claude are asked, and what their answers count
MET = MARK.share("met")
NEVER_COSTS = MARK.share("a wrong thing costs")
PATIENCE = MARK.number("patience")
TO_DO = {
    "asks": MARK.words("a thing to do"),
    "yes": MARK.words("yes, it is done"),
    "no": MARK.words("no, it is not done"),
}
NOT_TO_DO = {
    "asks": MARK.words("a thing not to do"),
    "yes": MARK.words("yes, it happens"),
    "no": MARK.words("no, it does not happen"),
}
FOR_CLAUDE = MARK.words("for Claude")

LABELS = threads.HERE / "labels.jsonl"
TRIES = 3


@dataclass(frozen=True)
class Mark:
    point: Point
    never: bool
    own: bool  # of this turn, and not from `always.toml`
    yes: float  # how sure the marker is that the answer does it, 0 to 1

    @property
    def good(self) -> bool:
        return (self.yes >= MET) != self.never


# ---------- what the marker gets ----------


def sure(mark: float | str | bool) -> float:
    """How sure a marker is of a yes. Claude gives the words that show it, and nothing for a no."""
    return float(mark) if isinstance(mark, (int, float)) else float(bool(mark))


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


# ---------- Jev ----------


def questions(want: Sequence[Point], never: Sequence[Point]) -> dict[str, dict]:
    from chess_coach.coach import jev

    out = {f"want{i}": jev.question(**TO_DO, point=p.text) for i, p in enumerate(want)}
    return out | {f"never{i}": jev.question(**NOT_TO_DO, point=p.text) for i, p in enumerate(never)}


async def ask_jev(about: dict, asked: dict[str, dict], what: str) -> dict[str, float]:
    """How likely a yes is to each question. It is asked again when it is silent, and everything it costs is counted."""
    from chess_coach.coach import jev

    for wait in range(TRIES):
        await asyncio.sleep(5 * wait)
        got = await jev.decide(about, asked, what=what, patience=PATIENCE)
        money.pay(got.usd)
        if not got.failed:
            return got.yes
    raise RuntimeError(f"Jev did not answer: {got.failed}")


async def by_jev(state: dict, want: Sequence[Point], never: Sequence[Point]) -> dict[str, float]:
    """How likely it is that the answer does each of the points."""
    return await ask_jev(state, questions(want, never), "marks")


# ---------- Claude ----------


def _ids(want: Sequence[Point], never: Sequence[Point], letter: str) -> list[tuple[str, str]]:
    return [(f"{letter}{i}", p.text) for i, p in enumerate([*want, *never], 1)]


def paper(states: list[dict], asked: list[tuple[Sequence[Point], Sequence[Point]]]) -> str:
    """A whole conversation for Claude, with the points of each answer."""
    out = [f"The player is {states[0]['player_is']}."]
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
    """Only the letters and figures, so that a quote is not refused for a comma, a curly mark or a line end."""
    return " ".join(re.findall(r"\w+", text.lower()))


def stands_in(quote: str, state: dict) -> bool:
    """Whether the words a marker gives for its yes are in the answer or in what the app showed beside it."""
    there = _plain(" ".join([state["answer"], *state["shown_beside_it"]]))
    parts = [_plain(part) for part in re.split(r"\.\.\.(?=\s|$)|\u2026", quote)]  # but "...Nf6" is a move of Black's
    return any(parts) and all(f" {part} " in f" {there} " for part in parts if part)


async def by_claude(
    states: list[dict], asked: list[tuple[Sequence[Point], Sequence[Point]]], model: str
) -> list[dict[str, str | bool]]:
    """For every answer of a conversation in one go: the words of the answer behind each yes, and False for a no. A yes
    whose words are not in the answer is a no."""
    text = await judge.reply(FOR_CLAUDE, paper(states, asked), model)
    said = json.loads(re.split(r"```(?:json)?", text)[-2] if "```" in text else text)
    out = []
    for i, (state, found, (want, never)) in enumerate(zip(states, said, asked, strict=True)):
        quotes = [found[n] for n, _ in _ids(want, never, chr(ord("a") + i))]
        yes = [q if isinstance(q, str) and stands_in(q, state) else False for q in quotes]
        if made_up := [q for q, y in zip(quotes, yes, strict=True) if q and not y]:
            print(f"Not in the answer, so it does not count: {made_up}"[:300], flush=True)
        keys = [f"want{k}" for k in range(len(want))] + [f"never{k}" for k in range(len(never))]
        out.append(dict(zip(keys, yes, strict=True)))
    return out


# ---------- the score ----------


def marks(thread: Thread, turn: int, yes: dict[str, float | str]) -> list[Mark]:
    want, never = points(thread, turn)
    own = thread.turns[turn]
    out = [Mark(p, False, i < len(own.want), sure(yes[f"want{i}"])) for i, p in enumerate(want)]
    return out + [Mark(p, True, i < len(own.never), sure(yes[f"never{i}"])) for i, p in enumerate(never)]


def of_turn(found: Sequence[Mark]) -> float:
    want, never = [m for m in found if not m.never], [m for m in found if m.never]
    met = sum(m.point.weight for m in want if m.good) / sum(m.point.weight for m in want)
    return max(0.0, met - NEVER_COSTS * sum(m.point.weight for m in never if not m.good))


def of_thread(turns: Sequence[Sequence[Mark]]) -> float:
    return sum(map(of_turn, turns)) / len(turns)


def ruler_of(marker: str, model: str, names: Iterable[str]) -> dict:
    """What decides the marks of these conversations (`ruler.py`)."""
    from chess_coach.coach import jev

    known = threads.threads_by_name()
    asked = {n: [[t.says, points(known[n], i), [f["fact"] for f in t.facts]] for i, t in enumerate(known[n].turns)]
             for n in names}  # fmt: skip
    plain = json.loads(json.dumps(asked, default=lambda point: [point.text, point.weight]))
    words = {"the words that ask the marker": [FOR_CLAUDE] if marker == "claude" else [TO_DO, NOT_TO_DO],
             "the numbers that make a mark": [MET, NEVER_COSTS]}  # fmt: skip
    if marker == "claude":
        return ruler.of(model, ruler.claude_code(), words, plain)
    return ruler.of(jev.MODEL, "Jev", words, plain)


async def of_talk(thread: Thread, talk: dict, marker: str, model: str) -> list[dict[str, float | str]]:
    """The marks of `marker`, `jev` or `claude`, for every answer of a conversation that was kept."""
    states = [given(thread, talk, i) for i in range(len(talk["turns"]))]
    asked = [points(thread, i) for i in range(len(talk["turns"]))]
    if marker == "jev":
        return list(await asyncio.gather(*(by_jev(s, *a) for s, a in zip(states, asked, strict=True))))
    for last in (False, True):
        try:
            return await by_claude(states, asked, model)
        except client.Billed:
            raise
        except Exception as err:
            if last:
                raise
            print(f"Claude's marks for {thread.name} could not be read, asking again: {err!r}"[:200], flush=True)
    raise AssertionError


def of_run(run: str, marker: str) -> dict[str, float]:
    """The score of each conversation of a run, as the mean of every time it was asked."""
    found: dict[str, list[float]] = {}
    known = threads.threads_by_name()
    for key, turns in threads.kept_marks(run, marker).items():
        name = key.rpartition(".")[0]
        found.setdefault(name, []).append(of_thread([marks(known[name], i, yes) for i, yes in enumerate(turns)]))
    return {name: statistics.mean(scores) for name, scores in sorted(found.items())}


def spread(values: Sequence[float]) -> float:
    """How far a mean of so many conversations may be off by the choice of conversations, 95 times of 100."""
    return 1.96 * statistics.stdev(values) / len(values) ** 0.5 if len(values) > 1 else 0.0


def difference(before: dict[str, float], after: dict[str, float]) -> tuple[float, float, int]:
    """How much better the second run is on the conversations that both have, how far that may be off by luck, and how
    many those are. Conversation by conversation, because one is far harder than another."""
    both = [after[name] - before[name] for name in after if name in before]
    return (statistics.mean(both), spread(both), len(both)) if both else (0.0, 0.0, 0)


def in_a_line(run: str, marker: str) -> str:
    scores = list(of_run(run, marker).values())
    if not scores:
        return f"{run}: nothing is marked by {marker} yet."
    return (
        f"{run}, marked by {marker}: {statistics.mean(scores):.2f} (give or take {spread(scores):.2f}) "
        f"over {len(scores)} conversations"
    )


# ---------- how far to trust a marker ----------


def labels() -> list[dict]:
    """The answers that were marked by hand: `state` as `given` returns it, and `points`, each with `text`, `never`,
    `yes`, and `why` where it was close."""
    return [json.loads(line) for line in LABELS.read_text(encoding="utf-8").splitlines()]


def agreement(pairs: Sequence[tuple[bool, bool]]) -> str:
    """Of what was marked by hand as done, and of what was marked as not done, how much the marker sees the same way.
    Apart, because most points are met, and a marker that always says yes would look good."""
    yes, no = [b for a, b in pairs if a], [not b for a, b in pairs if not a]
    same = sum(yes) + sum(no)
    n = len(pairs)
    by_chance = (len(yes) * sum(b for _, b in pairs) + len(no) * sum(not b for _, b in pairs)) / n**2
    kappa = f"{(same / n - by_chance) / (1 - by_chance):.2f}" if by_chance < 1 else "none"
    return f"{sum(yes)} of {len(yes)} | {sum(no)} of {len(no)} | {100 * same / n:.0f}% | {kappa}"


async def agree(marker: str, model: str, times: int) -> str:
    rows = labels()
    gate = asyncio.Semaphore(3)

    async def one(row: dict) -> dict[str, float]:
        want, never = ([Point(p["text"], 1) for p in row["points"] if p["never"] == kind] for kind in (False, True))
        async with gate:
            if marker == "jev":
                return await by_jev(row["state"], want, never)
            return {at: sure(yes) for at, yes in (await by_claude([row["state"]], [(want, never)], model))[0].items()}

    rounds = [await asyncio.gather(*(one(row) for row in rows)) for _ in range(times)]
    out = ["| Points | Seen as done | Seen as not done | Together | Kappa |", "|---|---|---|---|---|"]
    found = []
    for i, row in enumerate(rows):
        for kind in ("want", "never"):
            own = [p for p in row["points"] if p["never"] == (kind == "never")]
            found += [(row, p, [r[i][f"{kind}{k}"] for r in rounds]) for k, p in enumerate(own)]
    for title, chosen in (("Things to do", [f for f in found if not f[1]["never"]]),
                          ("Things not to do", [f for f in found if f[1]["never"]]), ("All", found)):  # fmt: skip
        out.append(f"| {title} | {agreement([(p['yes'], got[0] >= MET) for _, p, got in chosen])} |")
    if times > 1:
        moved = [max(got) - min(got) for *_, got in found]
        turned = sum(len({g >= MET for g in got}) > 1 for *_, got in found)
        out += ["", f"Marked {times} times: a mark moves by {statistics.mean(moved):.3f} on average and by "
                f"{max(moved):.2f} at the most, and {turned} of {len(found)} change between yes and no."]  # fmt: skip
    out += ["", "Where they differ:"]
    for row, p, got in found:
        if (got[0] >= MET) != p["yes"]:
            hand = f"by hand {'yes' if p['yes'] else 'no'}{', ' + p['why'] if p.get('why') else ''}"
            what = f"{'NOT TO DO: ' if p['never'] else ''}{p['text']}"
            out.append(f"- {row['thread']} {row['turn'] + 1}: {what} ({marker} {got[0]:.2f}, {hand})")
    return "\n".join(out)

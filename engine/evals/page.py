"""One page about a run of conversations: every answer with its marks, what the coach had before it, and what lost the
points. With an earlier run beside it, every answer of both. It is a file for the browser and needs no server.

`python -m evals.threads report <run> [<before>]` writes it to `.scratch_evals/<run>/report.html`.
"""

import collections
import json
import statistics
from collections.abc import Callable, Iterator, Sequence
from html import escape
from pathlib import Path

from evals import blame, marking, money, ruler, threads
from evals.blame import STEPS, Lost
from evals.marking import Mark
from evals.threads import Thread

MARKERS = {"jev": "Jev", "claude": "Claude"}
PROOFS = {
    "passage": "Asked again, it comes with the right passage and not without: the search or the choice lost it.",
    "model": "Asked again, it is missing even with the right passage: the model or the prompt lost it.",
    "luck": "Asked again, it comes without the passage too: that was luck.",
}
JS = """
const picks = [...document.querySelectorAll('select')];
function show() {
  for (const talk of document.querySelectorAll('.talk'))
    talk.hidden = picks.some(p => p.value && talk.dataset[p.name] !== p.value);
}
picks.forEach(p => p.addEventListener('change', show));
function open() { const at = document.getElementById(location.hash.slice(1)); if (at) at.open = true; }
addEventListener('hashchange', open); open();
"""


class Run:
    """A run with every mark that there is of it."""

    def __init__(self, name: str):
        self.name = name
        self.talks = {f"{n}.{i}": talk for (n, i), talk in threads.talks(name).items()}
        self.marks = {m: kept for m in MARKERS if (kept := threads.kept_marks(name, m))}
        self.scores = {m: marking.of_run(name, m) for m in self.marks}
        lost, self.again = blame.kept(name)
        self.lost = {(one.talk, one.turn, one.at): one for one in lost}
        self.about = _about(name)

    def of(self, thread: Thread) -> float | None:
        """The mark of a conversation, as the mean of the markers."""
        found = [scores[thread.name] for scores in self.scores.values() if thread.name in scores]
        return statistics.mean(found) if found else None

    def at(self, thread: Thread, key: str, turn: int) -> dict[str, list[Mark]]:
        return {m: marking.marks(thread, turn, kept[key][turn]) for m, kept in self.marks.items() if key in kept}

    def quote(self, key: str, turn: int, at: str) -> str:
        """The words of the answer that Claude gave for its yes."""
        found = self.marks.get("claude", {}).get(key)
        return found[turn][at] if found and isinstance(found[turn][at], str) else ""


def _about(run: str) -> str:
    """Who answered, and with which state of the code."""
    path = money.OUT / run / "scores.json"
    if not path.exists():
        return ""
    told = json.loads(path.read_text(encoding="utf-8"))
    made = told.get("made") or {}
    at = f" at commit {made['commit']}{', with files changed since' * made['changed_since']}" if made else ""
    return f"{told['model']}{at}"


# ---------- pieces ----------


def _shade(mark: float | None) -> str:
    return f'style="--lost: {1 - mark:.2f}"' if mark is not None else 'style="--lost: 0"'


def _bars(rows: Sequence[tuple[str, float, str]], most: float, kind: str = "") -> str:
    """Rows of a title, a length and what to write behind it."""
    cells = (
        f'<span>{escape(title)}</span><span><i class="{kind}" style="width: {100 * value / most:.1f}%"></i></span>'
        f'<span class="num">{escape(told)}</span>'
        for title, value, told in rows
    )
    return f'<div class="bars">{"".join(cells)}</div>'


def _verdict(marks: Sequence[Mark], quote: str) -> str:
    """What the markers say of one point: a word, so that nobody has to tell colours apart. `quote` is what Claude gave
    for its yes, to see when the mouse rests on it."""
    good = [m.good for m in marks]
    if not good:
        return ""
    never, title = marks[0].never, escape(f'"{quote}"' if quote else "")
    if all(good):
        return f'<span class="met" title="{title}">{"kept clear" if never else "done"}</span>'
    if not any(good):
        return f'<span class="missed" title="{title}">{"happened" if never else "missing"}</span>'
    who = ", ".join(f"{who} {m.yes:.2f}" for who, m in zip(MARKERS.values(), marks, strict=False))
    return f'<span class="split" title="{escape(who)} {title}">they differ</span>'


def _coach(turn: dict, title: str = "") -> str:
    head = f"<small>{escape(title)}</small>" if title else ""
    beside = "".join(f'<div class="beside">Shown beside it: {escape(marking.in_words(e))}</div>' for e in turn["shown"])
    return f'<div class="coach">{head}{escape(turn["said"]) or "(nothing)"}{beside}</div>'


def _why(one: Lost | None) -> str:
    if one is None:
        return ""
    out = [STEPS[one.step][0].upper() + STEPS[one.step][1:] + (f" ({one.where})." if one.step == "unused" else ".")]
    if one.right:
        out.append(f"The shelf has it in {', '.join(list(one.right)[:2])}.")
    if one.proof:
        out.append(PROOFS[one.proof])
    return f'<div class="why">{escape(" ".join(out))}</div>'


def _points(thread: Thread, key: str, turn: int, runs: Sequence[Run]) -> str:
    """The points of one turn, a column of verdicts for each run."""
    found = [list(zip(*run.at(thread, key, turn).values(), strict=True)) for run in runs]
    want, never = threads.points(thread, turn)
    names = [*(f"want{i}" for i in range(len(want))), *(f"never{i}" for i in range(len(never)))]
    rows = []
    for i, (at, point) in enumerate(zip(names, [*want, *never], strict=True)):
        quotes = [run.quote(key, turn, at) for run in runs]
        cells = "".join(
            f'<td class="at">{_verdict(f[i], q) if f else ""}</td>' for f, q in zip(found, quotes, strict=True)
        )
        text = f"{'Must not happen: ' if at.startswith('never') else ''}{point.text}"
        why = _why(runs[-1].lost.get((key, turn, at)))
        rows.append(f'<tr>{cells}<td class="at weight quiet">weight {point.weight}</td>'
                    f"<td>{escape(text)}{why}</td></tr>")  # fmt: skip
    return f'<table class="points">{"".join(rows)}</table>'


def _had(trace: dict) -> str:
    """What the coach had before it, in short, and all of it when it is opened."""
    from chess_coach.coach import trace as traces

    tools = [s["name"] for s in trace["steps"] if s["step"] == "tool"]
    taken = [i["title"] for s in trace["steps"] if s["step"] == "items" for i in s["items"] if i["taken"]]
    short = [f"passages: {', '.join(taken)}"] * bool(taken) + [f"tools: {', '.join(tools)}"] * bool(tools)
    if not blame.by_the_model(trace["steps"]):
        short.append("no model worded this answer")
    told = f"How it came to this answer. {'; '.join(short) or 'Nothing was looked up'}."
    return (
        f'<details class="more"><summary>{escape(told)}</summary><pre>{escape(traces.in_words(trace))}</pre></details>'
    )


def _again(thread: Thread, turn: int, ways: dict | None) -> str:
    if not ways or not (ways["with"] or ways["without"]):
        return ""

    def column(way: str, title: str) -> str:
        marks = [marking.of_turn(marking.marks(thread, turn, a["yes"])) for a in ways[way]]
        said = "".join(f"<p>{m:.2f} {escape(a['said'])}</p>" for m, a in zip(marks, ways[way], strict=True))
        return f"<div><b>{title}</b>{said}</div>"

    told = f"Asked again, with {', '.join(ways['passages'])} put in by hand and without"
    return (
        f'<details class="more"><summary>{escape(told)}</summary><div class="again">'
        f"{column('with', 'With it')}{column('without', 'Without it')}</div></details>"
    )


# ---------- the page ----------


def _talk(thread: Thread, runs: Sequence[Run]) -> str:
    now, key = runs[-1], f"{thread.name}.1"
    mark = now.of(thread)
    turns = []
    for i, turn in enumerate(thread.turns):
        answers = [r.talks[key]["turns"][i] for r in runs]
        titles = [r.name for r in runs] if len(runs) > 1 else [""]
        said = "".join(_coach(a, t) for a, t in zip(answers, titles, strict=True))
        turns.append(
            f'<div class="turn"><div class="said"><div class="player">{escape(turn.says)}</div>{said}</div>'
            f"{_points(thread, key, i, runs)}{_had(now.talks[key]['traces'][i])}"
            f"{_again(thread, i, now.again.get(f'{key} {i}'))}</div>"
        )
    before = ""
    if len(runs) > 1 and (was := runs[0].of(thread)) is not None and mark is not None:
        before = f"{mark - was:+.2f} from {was:.2f}, "
    side = f"{before}{threads.KINDS[thread.kind]}, {thread.level}"
    return (
        f'<details class="talk{" two" if len(runs) > 1 else ""}" id="{thread.name}" data-kind="{thread.kind}" '
        f'data-level="{thread.level}"><summary><span class="mark shade num" {_shade(mark)}>'
        f"{'-' if mark is None else f'{mark:.2f}'}</span><span>{escape(thread.about)}</span>"
        f'<span class="small quiet num">{escape(side)}</span></summary>{"".join(turns)}</details>'
    )


def _groups(found: Sequence[Thread], run: Run, of: Callable[[Thread], str]) -> str:
    groups: dict[str, list[float]] = collections.defaultdict(list)
    for thread in found:
        if (mark := run.of(thread)) is not None:
            groups[of(thread)].append(mark)
    rows = sorted((statistics.mean(marks), name, len(marks)) for name, marks in groups.items())
    return _bars([(name, mark, f"{mark:.2f} in {n}") for mark, name, n in rows], 1)


def _steps(run: Run) -> str:
    lost = list(run.lost.values())
    rows = []
    for step, title in STEPS.items():
        if mine := [one for one in lost if one.step == step]:
            cost = sum(one.cost for one in mine) / len(run.talks)
            proofs = collections.Counter(one.proof for one in mine if one.proof)
            names = {"passage": "mended by the passage", "model": "not even then", "luck": "by luck"}
            told = "".join(f", {n} {names[p]}" for p, n in proofs.most_common())
            rows.append((title, cost, f"{cost:.3f} in {len(mine)} point{'s' * (len(mine) > 1)}{told}"))
    rows.sort(key=lambda row: -row[1])
    return _bars(rows, rows[0][1], "lost")


def _number(value: str, title: str, more: str) -> str:
    return f'<div><b class="num">{value}</b>{escape(title)}<div class="small quiet">{escape(more)}</div></div>'


def _head(runs: Sequence[Run]) -> Iterator[str]:
    now = runs[-1]
    yield f"<h1>{escape(now.name)}: {len(now.talks)} conversations, marked in shades</h1>"
    yield f'<p class="quiet">{escape(now.about)} answered. A mark is the share of the points of an answer that it met, '
    yield "by their weights, less a tenth for each weight of a thing that must not happen. 1.00 is everything.</p>"
    yield '<div class="runs">'
    for run in runs:
        for marker, scores in run.scores.items():
            values = list(scores.values())
            title = f"{run.name}, marked by {MARKERS[marker]}"
            yield _number(f"{statistics.mean(values):.2f}", title, f"give or take {marking.spread(values):.2f}")
    if len(runs) > 1:
        for marker in [m for m in now.scores if m in runs[0].scores]:
            by, off, n = marking.difference(runs[0].scores[marker], now.scores[marker])
            told = f"give or take {off:.2f} over {n} conversations: {'more than' if abs(by) > off else 'may be'} luck"
            yield _number(f"{by:+.2f}", f"from {runs[0].name}, by {MARKERS[marker]}", told)
    yield "</div>"


def html(runs: Sequence[Run]) -> str:
    """The last of the runs is the one that the page is about."""
    now = runs[-1]
    known = threads.threads_by_name()
    keys = [k for k in now.talks if k.endswith(".1") and all(k in run.talks for run in runs)]
    found = [known[k.rpartition(".")[0]] for k in keys]
    found.sort(key=lambda t: (now.of(t) is None, now.of(t) or 0, t.name))
    out = [*_head(runs), "<h2>Every conversation</h2>"]
    out.append('<p class="quiet small">The deeper the red, the more was lost. The weakest come first.</p>')
    squares = (
        f'<a class="shade num" {_shade(now.of(t))} href="#{t.name}" title="{escape(t.about)}">'
        f"{'-' if now.of(t) is None else f'{now.of(t):.2f}'}</a>"
        for t in found
    )
    out.append(f'<div class="squares">{"".join(squares)}</div>')
    if now.lost:
        out.append("<h2>Where the marks are lost</h2>")
        out.append('<p class="quiet small">Only points that every marker calls lost, and how much of the mark of the '
                   "whole run each step cost. The step is a guess from what the turn kept of itself. Asking again with "
                   "the right passage put in by hand shows whether that mends it, whether the point is missing even "
                   "then, or whether it comes by luck without the passage.</p>")  # fmt: skip
        out.append(_steps(now))
    out.append("<h2>The mean mark, and in how many conversations</h2>")
    out.append('<div class="cols"><div><p class="quiet">By what they are about</p>')
    out.append(_groups(found, now, lambda t: threads.KINDS[t.kind]))
    out.append('</div><div><p class="quiet">By level</p>')
    out.append(_groups(found, now, lambda t: t.level))
    out.append("</div></div><h2>The conversations</h2>")
    for name, title, of in (("kind", "about", lambda t: t.kind), ("level", "level", lambda t: t.level)):
        values = "".join(f"<option>{v}</option>" for v in sorted({of(t) for t in found}))
        out.append(f'<label class="pick">Which {title} <select name="{name}"><option value="">all</option>{values}'
                   "</select></label>")  # fmt: skip
    out += [_talk(t, runs) for t in found]
    css = Path(__file__).with_suffix(".css").read_text(encoding="utf-8")
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" '
        f'content="width=device-width, initial-scale=1"><title>{escape(now.name)}</title><style>{css}</style></head>'
        f"<body><main>{''.join(out)}</main><script>{JS}</script></body></html>"
    )


def write(run: str, before: str | None = None) -> Path:
    """Two runs only when they were marked in the same way. Otherwise the program ends and says what differs."""
    for marker in [m for m in MARKERS if before and all(threads.kept_marks(r, m) for r in (before, run))]:
        if warning := ruler.hold(before, run, f"marks-{marker}"):
            print(warning)
    path = money.OUT / run / (f"report-against-{before}.html" if before else "report.html")
    path.write_text(html([Run(name) for name in (before, run) if name]), encoding="utf-8")
    return path

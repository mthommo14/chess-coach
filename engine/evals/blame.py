"""Which step lost it: for every point that an answer missed, the first step on the way that should have brought it.

    uv run python -m evals.blame <run>              each lost point put down to a step, by what the turn kept of itself
    uv run python -m evals.blame <run> --replay 3   and those turns asked again, with the right passage put in by hand

What the turn kept (`coach/trace.py`) shows what the coach had before it, and Claude says which of those texts hold what
the point needs, with the words that say it. That is a guess at the cause. `--replay` is the proof: the turn is asked
again so many times with the passage that holds it, and as often without. Comes the point only with the passage, then
the search or the choice lost it. Is it missing even then, it is the model or the prompt. Does it come without, it was
luck.

Everything goes to `.scratch_evals/<run>/blame.json`, and `python -m evals.threads report <run>` shows it.
"""

import argparse
import asyncio
import collections
import dataclasses
import json
import multiprocessing
import os
import shutil
import sys
import tempfile
import uuid
from collections.abc import Container, Iterator, Mapping, Sequence
from concurrent.futures import Future, ProcessPoolExecutor, ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from pathlib import Path

from chess_coach import harness, shelf, state
from chess_coach.coach import chat, engine, openrouter, tools
from chess_coach.coach.first import First
from chess_coach.shelf import build
from chess_coach.shelf.passages import Passage
from evals import client, marking, money, threads, world
from evals.bank_cases import set_level
from evals.threads import Thread

MARK = harness.step("mark")
LOOKED_AT = MARK.count("passages looked at")
FOR_CLAUDE = MARK.words("for the one who looks for the step")

STEPS = {
    "shelf": "the shelf does not have it",
    "nothing": "nothing was looked up",
    "search": "the search did not find it",
    "jev": "Jev threw it out",
    "budget": "the budget cut it",
    "wrong": "something wrong was let in",
    "unused": "the model had it and did not use it",
    "own": "the model said something of its own",
    "tool": "no tool was asked for it, or there is none",
    "check": "a check took it out",
    "note": "a note was said word for word",
    "manner": "the way the model answers",
    "unknown": "nobody could say where",
}
SEARCH, READ = "search_knowledge", "read_knowledge"
PUT_IN = 2  # passages by hand, as many as the app lets in


@dataclass
class Lost:
    """A point that an answer missed, or a thing that must not happen and did."""

    talk: str  # its name and how often it was asked, "rule-first-day.1"
    turn: int  # from 0
    at: str  # which of the points, as the marks call them: "want2"
    text: str
    never: bool
    own: bool  # of this turn, and not from `always.toml`
    cost: float  # of the mark of its conversation
    step: str = ""  # one of STEPS
    where: str = ""  # the text that decided it, by its name
    right: list[str] = field(default_factory=list)  # the passages of the shelf that hold it, the best first
    proof: str = ""  # after a replay: "passage", "model" or "luck"


# ---------- what was lost ----------


def lost(run: str) -> list[Lost]:
    known, out = threads.threads_by_name(), []
    for key, turns in sorted(threads.kept_marks(run).items()):
        thread = known[key.rpartition(".")[0]]
        for i, yes in enumerate(turns):
            found = marking.marks(thread, i, yes)
            whole = sum(m.point.weight for m in found if not m.never)
            for at, one in zip(yes, found, strict=True):
                if not one.good:
                    part = marking.NEVER_COSTS if one.never else 1 / whole
                    cost = one.point.weight * part / len(turns)
                    out.append(Lost(key, i, at, one.point.text, one.never, one.own, cost))
    return out


# ---------- what the coach had ----------


def before_it(traces: list[dict], turn: int) -> Iterator[tuple[str, str]]:
    """The texts that the model had when it answered, each with a name: what was put in and what its tools returned, in
    this turn and in the one before, which it still sees whole."""
    for i in range(max(0, turn - 1), turn + 1):
        when = "" if i == turn else ", for the question before"
        for s in traces[i]["steps"]:
            if s["step"] == "context":
                yield f"what was put in{when}", s["text"]
            elif s["step"] == "tool" and s["ok"]:
                yield f"{s['name']}{when}", s["result"]


def by_the_model(steps: list[dict]) -> bool:
    """Whether a model worded the answer. If not, the player got a note, or what a tool says, word for word."""
    return any(s["step"] == "model" and s["what"] == "the answer" for s in steps)


def left_out(steps: list[dict], right: Sequence[str]) -> tuple[str, str]:
    """What became of the passages that hold it, on the way to the model, and which of them it is said of. Nothing was
    looked up in the turn; or one of them went in, and the model had it; or the best of those that the search found
    was left out, by Jev or for want of room; or the search found none of them."""
    if not any(s["step"] in ("search", "items") or (s["step"] == "tool" and s["name"] == SEARCH) for s in steps):
        return "nothing", right[0]
    items = {i["id"]: i for s in steps if s["step"] == "items" for i in s["items"]}
    found = [items[i] for i in right if i in items]
    if went_in := [i for i in found if i["taken"]]:
        return "unused", went_in[0]["id"]
    if found:
        return "jev" if found[0]["why"] == "does not answer" else "budget", found[0]["id"]
    return "search", right[0]


# ---------- which step ----------


def paper(thread: Thread, talk: dict, turn: int, asked: Mapping[str, Lost], texts: Mapping[str, str]) -> str:
    """One answer for Claude, what it missed, and every text that may hold it. Both have the names that Claude uses."""
    now = marking.given(thread, talk, turn)
    out = [f"The player is {now['player_is']}.", f"The player wrote: {now['player_wrote']}",
           f"\nThe coach answered:\n{now['answer'] or '(nothing)'}"]  # fmt: skip
    out += [f"\nThe app showed beside it: {x}" for x in now["shown_beside_it"]]
    out += ["\nWhat went wrong with it:"]
    out += [f"{i}: {'it did what it must not: ' if one.never else 'it missed: '}{one.text}" for i, one in asked.items()]
    return "\n".join([*out, *(f"\n===== {i}\n{text}" for i, text in texts.items())])


async def _steps_of(lost_here: list[Lost], thread: Thread, talk: dict, near: list[Passage]) -> None:
    """Fills in `step`, `where` and `right` of everything that one answer lost."""
    turn = lost_here[0].turn
    steps = talk["traces"][turn]["steps"]
    had = {f"H{n}": both for n, both in enumerate(before_it(talk["traces"], turn), 1)}
    shelf_has = {f"S{n}": passage for n, passage in enumerate(near, 1)}
    sent_back = {f"D{n}": s["said"] for n, s in enumerate((s for s in steps if s["step"] == "sent_back"), 1)}
    texts = {i: f"{name}\n{text}" for i, (name, text) in had.items()}
    texts |= {i: f"{p.title}\n{p.text}" for i, p in shelf_has.items()} | sent_back
    # What every answer is held to is about the manner, so only an answer that was sent back can have had it.
    asked = {f"p{n}": one for n, one in enumerate(lost_here, 1) if one.own or (sent_back and not one.never)}

    def read(said: dict) -> dict[str, dict]:
        def held(quotes: dict[str, str], letter: str) -> list[str]:
            """The texts whose own words were given for it, in the order Claude gave them."""
            return [i for i, quote in (quotes or {}).items()
                    if i[0] == letter and i in texts and marking.stands_in(str(quote), texts[i])]  # fmt: skip

        return {i: {"needs": said[i].get("needs", ""), **{k: held(said[i].get("texts"), k) for k in "HSD"}}
                for i in asked}  # fmt: skip

    what = f"{lost_here[0].talk} {turn + 1}"
    try:
        about = paper(thread, talk, turn, asked, texts)
        found = await marking.ask(what, FOR_CLAUDE, about, marking.MODEL, read) if asked else {}
    except client.Billed:
        raise
    except Exception as err:
        print(f"Nobody could say what lost the points of {what}: {err!r}"[:200], flush=True)
        for one in lost_here:
            one.step = "unknown"
        return

    names, worded = {id(one): i for i, one in asked.items()}, by_the_model(steps)
    for one in lost_here:
        said = found.get(names.get(id(one), ""), {"needs": "manner", "H": [], "S": [], "D": []})
        manner = not one.own or said["needs"] == "manner"
        if one.never:
            led = said["H"]
            one.step, one.where = ("wrong", had[led[0]][0]) if led else ("own", "")
            if not worded:
                one.step = "note"
            continue
        one.right = [] if manner else [shelf_has[i].id for i in said["S"]]
        if said["D"]:
            one.step, one.where = "check", sent_back[said["D"][0]]
        elif not worded:
            one.step, one.where = "note", ", ".join(name for name, _ in had.values())
        elif manner:
            one.step = "manner"
        elif said["H"]:
            one.step, one.where = "unused", had[said["H"][0]][0]
        elif one.right:
            one.step, one.where = left_out(steps, one.right)
        else:
            one.step = "tool" if said["needs"] == "tool" else "shelf"


def _near(one: Lost, talk: dict) -> list[Passage]:
    """The passages of the shelf that may hold it: near to the question, and near to the point itself."""
    if one.never or not one.own:
        return []
    asked = talk["turns"][one.turn]["asked"]
    ways = [[f.passage for f in shelf.find(text, limit=LOOKED_AT)] for text in (one.text, f"{asked}\n{one.text}")]
    both = (p for pair in zip(*ways, strict=False) for p in pair)
    return list({p.id: p for p in both}.values())[:LOOKED_AT]


def _shelf(books: Path | None) -> None:
    """The notes as they are now, and the books of a folder, ready to be searched."""
    for path in books.glob("*.jsonl") if books else ():
        shutil.copy(path, shelf.passages.folder() / path.name)
    build.run()


async def _steps(found: list[Lost], talks: dict[str, dict], near: list[list[Passage]]) -> None:
    known, gate = threads.threads_by_name(), asyncio.Semaphore(4)
    turns: dict[tuple[str, int], list[tuple[Lost, list[Passage]]]] = collections.defaultdict(list)
    for point, texts in zip(found, near, strict=True):
        turns[point.talk, point.turn].append((point, texts))

    async def one(talk: str, both: list[tuple[Lost, list[Passage]]]) -> None:
        points = [point for point, _ in both]
        every = {p.id: p for _, texts in both for p in texts}
        async with gate:
            await _steps_of(points, known[talk.rpartition(".")[0]], talks[talk], list(every.values()))
        for point in points:
            print(f"{point.talk} {point.turn + 1}: {STEPS[point.step]}: {point.text}"[:200], flush=True)

    await asyncio.gather(*(one(talk, both) for (talk, _), both in turns.items()))


def find_steps(found: list[Lost], talks: dict[str, dict], books: Path | None) -> None:
    before = money.paid_here()
    shelf.passages.folder().mkdir(parents=True, exist_ok=True)
    _shelf(books)
    with ThreadPoolExecutor(8) as pool:
        near = list(pool.map(lambda one: _near(one, talks[one.talk]), found))
    money.pay(money.paid_here() - before)  # for the vectors
    asyncio.run(_steps(found, talks, near))


# ---------- the turn again, with the right passage put in by hand ----------


class Handed(openrouter.OpenRouterClient):
    """The coach with these passages in the place of what the app looks up for the question. They come as the result
    of its own tool, so whatever checks an answer works as it always does."""

    passages: tuple[Passage, ...] = ()

    async def query(self, prompt, question, first, opening, **more) -> None:
        more.pop("look_up", None)
        rest = [f for f in first if f.tool not in (SEARCH, READ)]
        await super().query(prompt, question, rest, opening, **more | {"general": False})
        self._first = [First(SEARCH, {"query": question}), *rest]

    async def _run(self, name: str, args: dict, problem: str | None) -> tuple[dict, bool]:
        if name != SEARCH or not self.passages:
            return await super()._run(name, args, problem)
        told = [{"note": p.note or p.path, "title": p.title, "text": p.text} for p in self.passages]
        out = {"passages": told, "about": "These answer it.", "summary": f"Found {len(told)} passages"}
        self.passages = ()
        spec = dataclasses.replace(next(s for s in tools.specs("app") if s.name == SEARCH), run=lambda *_: out)
        return await asyncio.to_thread(tools.call, spec, args, self.session_id, board=True)


def seed(talk: dict, turn: int) -> str | None:
    """The conversation up to this turn, as if it had just been had. Returns its session."""
    if not turn:
        return None
    session = str(uuid.uuid4())
    state.save_chat_session(session, None)
    for t, trace in zip(talk["turns"][:turn], talk["traces"], strict=False):
        told = [{"role": "user", "content": t["sent"] or t["asked"], "question": t["asked"]}]
        for n, s in enumerate(s for s in trace["steps"] if s["step"] == "tool"):
            i = f"before_{trace['id']}_{n}"
            called = {"name": s["name"], "arguments": json.dumps(s["args"])}
            told += [{"role": "assistant", "content": "", "tool_calls": [
                {"id": i, "type": "function", "function": called}]},
                {"role": "tool", "tool_call_id": i, "content": s["result"]}]  # fmt: skip
        state.add_chat_messages(session, [*told, {"role": "assistant", "content": t["said"]}])
        kept = state.add_chat_turn(session, t["asked"], trace["board"])
        state.end_chat_turn(kept, "done", [{"event": "text_delta", "data": {"text": t["said"]}}, *t["shown"]])
    return session


async def _answer(talk: dict, turn: int, passages: Sequence[Passage], model: str, price: money.Price) -> dict:
    if passages:

        def with_them(session_id: str, *_) -> Handed:
            made = Handed(session_id, chat.system_prompt())
            made.passages = tuple(passages)
            return made

        chat.new_client = with_them
    app = client._App(model, None, price)
    app.session = seed(talk, turn)
    out = client.Talk(turns=[client.Turn(talk["turns"][turn]["asked"])], model=model, door="app")
    await app.ask(out, client._Listener(out), talk["traces"][turn]["board"])
    return dataclasses.asdict(out.turns[0])


def _again(level: str, talk: dict, turn: int, passages: Sequence[Passage], model: str, price: money.Price) -> dict:
    """One answer, in a process and with data of its own, as `run.run_case` does it."""
    data = Path(tempfile.mkdtemp(prefix="data-again-", dir=money.OUT))
    shutil.copytree(money.OUT / "world", data, dirs_exist_ok=True)
    world.use(data)
    money.limit()
    out = {"turn": None}
    try:
        set_level(level)
        out["turn"] = asyncio.run(asyncio.wait_for(_answer(talk, turn, passages, model, price), 180))
    except Exception as err:
        out["failed"] = f"{type(err).__name__}: {err}"[:200]
    finally:
        engine.close()
        world.stop_jobs()
        out["usd"] = money.paid_here()
        shutil.rmtree(data, ignore_errors=True)
    return out


def _worth_it(found: list[Lost], texts: Container[str]) -> list[tuple[tuple[str, int], list[str]]]:
    """The turns to ask again, those that lost the most first, each with the passages to put in: for every lost point
    the one that holds it best, and no more than the app would let in. `texts` are those that this copy of the coach
    has, which may be older than the one that looked for them."""
    turns: dict[tuple[str, int], list[Lost]] = collections.defaultdict(list)
    for one in found:
        if any(i in texts for i in one.right):
            turns[one.talk, one.turn].append(one)
    out = []
    for key, points in sorted(turns.items(), key=lambda kv: -sum(p.cost for p in kv[1])):
        best = [next(i for i in p.right if i in texts) for p in sorted(points, key=lambda p: -p.cost)]
        out.append((key, list(dict.fromkeys(best))[:PUT_IN]))
    return out


def replay(found: list[Lost], talks: dict[str, dict], args: argparse.Namespace) -> dict[str, dict]:
    """Every turn that lost something the shelf has, asked again with it and without it. By `<talk> <turn>`: which
    passages, and the marks and the words of each new answer."""
    known, price = threads.threads_by_name(), money.price(args.model)
    texts = {p.id: p for p in build.everything()}
    chosen = _worth_it(found, texts)[: args.first]
    out = {f"{k} {i}": {"passages": ids, "with": [], "without": []} for (k, i), ids in chosen}
    todo = collections.deque(
        (k, i, way, [texts[p] for p in ids] if way == "with" else [])
        for _ in range(args.replay) for (k, i), ids in chosen for way in ("with", "without")
    )  # fmt: skip
    print(f"{len(chosen)} turns, {len(todo)} answers to go. All paid runs so far: ${money.spent():.4f}.", flush=True)
    waiting: dict[Future, tuple[str, int, str, str]] = {}  # each with what is set aside for it
    with ProcessPoolExecutor(3, multiprocessing.get_context("spawn"), max_tasks_per_child=10) as pool:
        while todo or waiting:
            while todo and len(waiting) < 3:
                if not (aside := money.set_aside(args.budget)):
                    print(f"Stopped with {len(todo)} to go: the next one could go over the budget.", flush=True)
                    todo.clear()
                    break
                k, i, way, passages = todo.popleft()
                level = known[k.rpartition(".")[0]].level
                waiting[pool.submit(_again, level, talks[k], i, passages, args.model, price)] = k, i, way, aside
            for done in as_completed(waiting):
                k, i, way, aside = waiting.pop(done)
                new = done.result()
                money.settle(aside, new["usd"])
                if new["turn"]:
                    out[f"{k} {i}"][way].append({"said": new["turn"]["said"], "shown": new["turn"]["shown"]})
                print(f"{'ok ' if new['turn'] else 'NO '} {k} {i + 1} {way} {new.get('failed', '')}", flush=True)
                break
    asyncio.run(_mark_again(out, talks))
    return out


async def _mark_again(again: dict[str, dict], talks: dict[str, dict]) -> None:
    known, gate = threads.threads_by_name(), asyncio.Semaphore(3)

    async def one(key: str, new: dict) -> None:
        name, turn = key.split(" ")[0], int(key.split(" ")[1])
        thread, talk = known[name.rpartition(".")[0]], talks[name]
        turns = [*talk["turns"][:turn], talk["turns"][turn] | new]
        async with gate:
            now = marking.given(thread, talk | {"turns": turns}, turn)
            new["yes"] = (await marking.by_claude([now], [threads.points(thread, turn)], what=key))[0]

    await asyncio.gather(*(one(k, new) for k, found in again.items() for w in ("with", "without") for new in found[w]))


def prove(found: list[Lost], again: dict[str, dict]) -> None:
    """What the replays say about each point: does it come with the passage, and only with it?"""
    for one in found:
        ways = again.get(f"{one.talk} {one.turn}")
        if not (ways and one.right and ways["with"] and ways["without"]):
            continue
        met = {w: 2 * sum(bool(a["yes"][one.at]) for a in ways[w]) > len(ways[w]) for w in ("with", "without")}
        one.proof = "luck" if met["without"] else "passage" if met["with"] else "model"


def of_replays(again: dict[str, dict]) -> tuple[float, float]:
    """The mean mark of the turns that were asked again, with the passage and without it."""
    known, sums = threads.threads_by_name(), {"with": [], "without": []}
    for key, ways in again.items():
        name, turn = key.split(" ")
        if ways["with"] and ways["without"]:
            for way, kept in sums.items():
                marks = [marking.marks(known[name.rpartition(".")[0]], int(turn), a["yes"]) for a in ways[way]]
                kept.append(sum(map(marking.of_turn, marks)) / len(marks))
    n = len(sums["with"]) or 1
    return sum(sums["with"]) / n, sum(sums["without"]) / n


# ---------- the command ----------


def file(run: str) -> Path:
    return money.OUT / run / "blame.json"


def kept(run: str) -> tuple[list[Lost], dict[str, dict]]:
    if not file(run).exists():
        return [], {}
    told = json.loads(file(run).read_text(encoding="utf-8"))
    return [Lost(**one) for one in told["lost"]], told["again"]


def _keep(run: str, found: list[Lost], again: dict[str, dict]) -> None:
    told = {"lost": [dataclasses.asdict(one) for one in found], "again": again}
    file(run).write_text(json.dumps(told, indent=1, ensure_ascii=False), encoding="utf-8")


def table(found: list[Lost], conversations: int) -> str:
    """What each step cost of the mark of the run, the dearest first."""
    rows = []
    for step, title in STEPS.items():
        mine = [one for one in found if one.step == step]
        proofs = collections.Counter(one.proof for one in mine if one.proof)
        told = ", ".join(f"{n} {what}" for what, n in proofs.most_common()) or "-"
        rows += [(sum(one.cost for one in mine) / conversations, title, len(mine), told)] if mine else []
    out = ["| Step | Points | Of the mark | Asked again |", "|---|---|---|---|"]
    out += [f"| {title} | {n} | {cost:.3f} | {told} |" for cost, title, n, told in sorted(rows, reverse=True)]
    return "\n".join([*out, f"| together | {len(found)} | {sum(o.cost for o in found) / conversations:.3f} | |"])


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("run")
    ap.add_argument("--books", type=Path, help="a folder with the passages of books, to look into as well")
    ap.add_argument("--replay", type=int, default=0, help="so many times with the right passage, and as many without")
    ap.add_argument("--first", type=int, help="only so many turns, those that lost the most")
    ap.add_argument("--model", default=openrouter.DEFAULT_MODEL, help="for the replays, which cost money")
    ap.add_argument("--budget", type=float, help="needed for them: the most that all paid runs ever may have cost")
    args = ap.parse_args()
    if args.replay and not args.budget:
        sys.exit("Give --budget with --replay: the most that all paid runs together, ever, may have cost.")
    os.environ["CHESS_COACH_MEANING"] = "1"
    threads._own_data()
    talks = {f"{name}.{n}": talk for (name, n), talk in threads.talks(args.run).items()}
    found, again = kept(args.run)
    if not (found and args.replay):
        if not threads.kept_marks(args.run):
            sys.exit(f"Nobody has marked {args.run} yet: python -m evals.threads mark {args.run}")
        found, again = lost(args.run), {}
        find_steps(found, talks, args.books)
        _keep(args.run, found, again)
    if args.replay:
        again = replay(found, talks, args)
        prove(found, again)
        _keep(args.run, found, again)
        with_it, without = of_replays(again)
        print(f"\nThe turns that were asked again: {with_it:.2f} with the passage, {without:.2f} without it.")
    print("\n" + table(found, len(talks)))


if __name__ == "__main__":
    main()

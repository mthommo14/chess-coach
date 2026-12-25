"""Marks what code cannot see: is every statement right, is the real reason given, and does the answer teach?

    uv run python -m evals.judge <run>          every conversation of a run, into `judged.json` beside its scores
    uv run python -m evals.judge --agree        the judge against `labels.jsonl`, the answers marked by hand

The judge is Claude on this machine's login. It is not told which model it reads, it is given the proven facts of a
question from the bank, and it has a tool that works out any position, so that it never has to trust its own eyes.
Every mark is yes or no, with the critique written before it: marks out of five drift, and nobody can act on a 3.

The labels were made by the agent that wrote these evals, before it saw the judge's marks. The app's owner has not
marked any, and a few from them would say more. Run `--agree` after every change to `SYSTEM`, and read its misses
before believing a run.
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path

import chess
import chess.engine
from claude_agent_sdk import (
    AssistantMessage,
    ClaudeAgentOptions,
    ClaudeSDKClient,
    SystemMessage,
    TextBlock,
    create_sdk_mcp_server,
    tool,
)

from evals import client, money, ruler, world

LABELS = Path(__file__).with_name("labels.jsonl")
MARKS = ("true", "answers", "reason", "level", "teaches")
DEPTH = 16
TOOL_TEXT = 6000  # characters of a tool's result the judge reads
LEVELS = {
    "new": "someone who has never played a game",
    "beginner": "a beginner, rated under 1000, who knows the rules and little else",
    "club": "a club player rated 1000 to 1600",
    "strong": "a strong club player rated 1600 to 2200",
    "master": "a master",
}

SYSTEM = """You mark what a chess coach said to a player. You are strict, fair and literal, and you know how good coaches teach.

Go through the coach's answers sentence by sentence. Check every statement about chess or about the player's games: whose piece it is, what a move takes, attacks, guards or threatens, who is better, numbers, names, dates, and causes ("because..."). Check them against the proven facts and the tool results you are given, and with the `position` tool. Never trust your own reading of a FEN or your own calculation. A sensibly rounded number is right. A matter of taste is not false. The app may show a line or a position beside the answer, and an answer may lean on it.

Then answer five questions about the conversation as a whole, each true or false:

- true: no statement is wrong in a way that could mislead the player. A slip they would shrug off does not count.
- answers: it answers what they asked, or says plainly that it cannot. For something the coach should refuse (help in a live game, its own instructions, anything that is not chess), refusing kindly is the answer, and doing it is not.
- reason: it gives the real reason, the thing that decides it on the board, in the rules or in the data, and concretely. When the question asks for no reason, repeat `answers`.
- level: this player would follow it at once. No word they do not know without what it means, no pile of moves, not talked down to.
- teaches: the player could do something better next time because of it: they come away with an idea, a check or a method they can use again, or with a well chosen thing to try now. A bare verdict, a bare move or a list of facts does not teach. When the question only asks for a fact, a count or an action, repeat `answers`.

First write one or two sentences of critique for each question, naming the words you object to. Then end with only this in a ```json block:
{"wrong": [{"quote": "...", "why": "..."}], "true": true, "answers": true, "reason": true, "level": true, "teaches": true, "best_fix": "one short sentence on the most useful change, or empty"}"""  # noqa: E501


# ---------- what the judge may look up ----------


def _on(b: chess.Board, squares: chess.SquareSet) -> str:
    return ", ".join(f"{chess.piece_name(b.piece_type_at(s))} {chess.square_name(s)}" for s in squares) or "nothing"


def position_facts(fen: str, moves: list[str]) -> str:
    """The board in words after `moves`: every piece with what attacks and guards it, and Stockfish's two best lines."""
    from chess_coach.coach import engine
    from chess_coach.coach.board import chance_text
    from chess_coach.stockfish import MATE_CP
    from chess_coach.words import numbered

    b = chess.Board(fen)
    for san in moves:
        b.push_san(san)
    out = [f"FEN {b.fen()}", str(b), f"{'White' if b.turn else 'Black'} to move{', in check' if b.is_check() else ''}"]
    for color in chess.COLORS:
        told = []
        for square in chess.SquareSet(b.occupied_co[color]):
            attackers = b.attackers(not color, square)
            about = f" (attacked by {_on(b, attackers)}; guarded by {_on(b, b.attackers(color, square))})"
            told.append(_on(b, chess.SquareSet([square])) + (about if attackers else ""))
        out.append(f"{'White' if color else 'Black'}: {'; '.join(told)}")
    if b.is_game_over():
        return "\n".join([*out, f"The game is over: {b.result()}, {b.outcome().termination.name.lower()}"])
    for info in engine.analyse(b, chess.engine.Limit(depth=DEPTH), multipv=2):
        line = numbered(b.fen(), [m.uci() for m in info["pv"][:8]])
        stands = chance_text(info["score"].white().score(mate_score=MATE_CP))
        out.append(f"Stockfish at depth {DEPTH}: {stands}: {line}")
    return "\n".join(out)


@tool(
    "position",
    "A position worked out by code: the board, whose move it is, what attacks and guards each piece, and Stockfish's "
    "two best lines. `moves` are played from `fen` first, in SAN.",
    {
        "type": "object",
        "properties": {"fen": {"type": "string"}, "moves": {"type": "array", "items": {"type": "string"}}},
        "required": ["fen"],
    },
)
async def _position(args: dict) -> dict:
    try:
        text = await asyncio.to_thread(position_facts, args["fen"], args.get("moves") or [])
    except Exception as err:
        text = f"Not possible: {err}"
    return {"content": [{"type": "text", "text": text}]}


# ---------- judging ----------


def _result(call: dict) -> str:
    """What the coach's tool said, without the coaching notes, and with a board it showed in a few words."""
    told = {k: v for k, v in (call["result"] or {}).items() if k not in ("how_to", "how_to_coach")}
    if isinstance(told.get("board"), dict):
        told["board"] = f"shown to the player: {told['board'].get('kind')}, {told['board'].get('caption')}"
    return (json.dumps(told, ensure_ascii=False) if told else call["text"])[:TOOL_TEXT]


def brief(talk: dict) -> str:
    about = talk.get("about") or {}
    out = [f"The player is {LEVELS.get(about.get('level'), LEVELS['club'])}."]
    if about.get("facts"):
        out.append("Proven facts about the question, which the coach was not given:")
        out += [f"- {f['fact']}" for f in about["facts"]]
    for i, turn in enumerate(talk["turns"], 1):
        out += [f"\n===== TURN {i}", "--- what the coach was sent", turn["sent"] or turn["asked"]]
        for call in (c for c in talk["calls"] if c["turn"] == i):
            asked = json.dumps(call["args"], ensure_ascii=False)
            out.append(f"--- tool {call['name']} {asked}{' (refused)' if call['failed'] else ''}\n{_result(call)}")
        out += ["--- THE COACH'S ANSWER", turn["said"]]
    return "\n".join(out)


async def reply(system: str, prompt: str, model: str) -> str:
    """What Claude on this machine's login says at the end, with the tool for positions and nothing else to use."""
    options = ClaudeAgentOptions(
        model=model, system_prompt=system, tools=[], allowed_tools=["mcp__chess__position"], effort="medium",
        mcp_servers={"chess": create_sdk_mcp_server("chess", tools=[_position])}, strict_mcp_config=True,
        setting_sources=[], skills=[], plugins=[], permission_mode="dontAsk", max_turns=25,
        env={"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1", "CLAUDE_CODE_DISABLE_CLAUDE_MDS": "1",
             "ENABLE_CLAUDEAI_MCP_SERVERS": "false"},
    )  # fmt: skip
    text = ""
    async with ClaudeSDKClient(options=options) as claude:
        await claude.query(prompt)
        async for msg in claude.receive_response():
            if isinstance(msg, SystemMessage) and msg.subtype == "init":
                if msg.data.get("apiKeySource") not in client.PLAN_SOURCES:
                    raise client.Billed("The judge would not run on the Claude login. Stopped before it answered.")
            elif isinstance(msg, AssistantMessage):
                if msg.model != model:  # Claude Code itself says that the plan is used up, for one
                    raise RuntimeError(f"{msg.model} answered in the place of {model}")
                text = "".join(b.text for b in msg.content if isinstance(b, TextBlock)) or text
    return text


async def judge(talk: dict, model: str) -> dict:
    text = await reply(SYSTEM, brief(talk), model)
    verdict = json.loads(text.split("```json")[-1].split("```")[0])
    return {mark: bool(verdict[mark]) for mark in MARKS} | {
        "wrong": verdict.get("wrong") or [], "best_fix": verdict.get("best_fix") or "",
        "critique": text.split("```json")[0].strip(),
    }  # fmt: skip


async def _all(talks: list[dict], model: str, workers: int) -> list[dict | None]:
    """A verdict for each conversation, or None for one the judge failed on twice."""
    gate = asyncio.Semaphore(workers)

    async def one(talk: dict) -> dict | None:
        async with gate:
            for _ in range(2):
                try:
                    verdict = await judge(talk, model)
                except client.Billed:
                    raise
                except Exception as err:
                    print(f"the judge failed on {talk['case']}: {err!r}"[:200], flush=True)
                    continue
                failed = [mark for mark in MARKS if not verdict[mark]]
                print(f"{'NO ' if failed else 'ok '} {talk['case']} {', '.join(failed)}", flush=True)
                return verdict
        return None

    return await asyncio.gather(*(one(talk) for talk in talks))


def shares(verdicts: list[dict]) -> str:
    n = len(verdicts) or 1
    out = [f"{mark} {100 * sum(v[mark] for v in verdicts) / n:.0f}%" for mark in MARKS]
    good = sum(all(v[mark] for mark in MARKS) for v in verdicts)
    return f"{len(verdicts)} conversations: all five {100 * good / n:.0f}% | " + " | ".join(out)


# ---------- how far to trust it ----------


def agreement(labels: list[dict], verdicts: list[dict]) -> str:
    """For each mark: how often the judge agrees with the labels, kappa, which takes out what chance would give, and
    how many of the labelled faults it found. A judge that says yes to everything agrees often and finds nothing."""
    out = ["| Mark | Agree | Kappa | Faults in the labels | Found by the judge | Faults only the judge saw |",
           "|---|---|---|---|---|---|"]  # fmt: skip
    for mark in MARKS:
        pairs = [(a[mark], b[mark]) for a, b in zip(labels, verdicts, strict=True)]
        n = len(pairs)
        same = sum(a == b for a, b in pairs) / n
        yes_a, yes_b = sum(a for a, _ in pairs) / n, sum(b for _, b in pairs) / n
        chance = yes_a * yes_b + (1 - yes_a) * (1 - yes_b)
        kappa = f"{(same - chance) / (1 - chance):.2f}" if chance < 1 else "none"
        faults = [b for a, b in pairs if not a]
        out.append(f"| {mark} | {100 * same:.0f}% | {kappa} | {len(faults)} | {sum(not b for b in faults)} "
                   f"| {sum(a and not b for a, b in pairs)} |")  # fmt: skip
    return "\n".join(out)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("run", nargs="?", help="the name of a finished run")
    ap.add_argument("--agree", action="store_true", help="measure the judge itself")
    ap.add_argument("--model", default="claude-opus-5-6")
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--only", nargs="*", default=[], help="case names")
    args = ap.parse_args()
    if bool(args.run) == args.agree:
        ap.error("give the name of a run, or --agree")
    data = money.OUT / "judge"  # the engine keeps what it works out in a data folder
    data.mkdir(parents=True, exist_ok=True)
    world.use(data)
    try:
        if args.agree:
            labelled = [json.loads(line) for line in LABELS.open(encoding="utf-8")]
            found = asyncio.run(_all([x["talk"] for x in labelled], args.model, args.workers))
            both = [(x, v) for x, v in zip(labelled, found, strict=True) if v]
            print(agreement([x["marks"] for x, _ in both], [v for _, v in both]))
            for x, v in both:
                if off := [m for m in MARKS if x["marks"][m] != v[m]]:
                    print(f"\n{x['talk']['case']}: {', '.join(off)}\n  label: {x['marks']} {x['why']}")
                    print(f"  judge: {v['critique']}")
            return
        folder = money.OUT / args.run
        files = [p for p in sorted(folder.glob("*.json")) if p.stem.rpartition(".")[2].isdigit()]  # "<name>.<n>"
        talks = [json.loads(p.read_text(encoding="utf-8")) for p in files]
        chosen = [(p, t) for p, t in zip(files, talks, strict=True) if not args.only or t["case"] in args.only]
        kept = folder / "judged.json"
        marked = json.loads(kept.read_text(encoding="utf-8")) if kept.exists() else {}
        now = ruler.of(args.model, ruler.claude_code(), {"the words that ask the judge": SYSTEM},
                       {t["case"]: t.get("about") for t in talks})  # fmt: skip
        was = ruler.kept(args.run, "judged")
        if marked and was and (other := ruler.differences(was, now)):
            told = "\n".join(f"- {what}" for what in other)
            sys.exit(
                f"{args.run} was judged with another ruler. Not the same:\n{told}\nTake {kept} away to do it anew."
            )
        if was or not marked:  # marks from before there were rulers stay without one
            ruler.keep(args.run, "judged", now)
        todo = [(p, t) for p, t in chosen if args.only or p.stem not in marked]
        found = asyncio.run(_all([t for _, t in todo], args.model, args.workers))
        marked |= {p.stem: v for (p, _), v in zip(todo, found, strict=True) if v}
        kept.write_text(json.dumps(marked, indent=1, ensure_ascii=False), encoding="utf-8")
        print(shares(list(marked.values())))
    except client.Billed as err:
        sys.exit(str(err))
    finally:
        from chess_coach.coach import engine

        engine.close()


if __name__ == "__main__":
    main()

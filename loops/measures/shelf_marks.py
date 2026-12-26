"""Claude's marks for the shelf: does a passage answer a question, and is an entry worth its place?

    python loops/measures/shelf_marks.py <asked.json> <marks.jsonl>

Each mark is written down as soon as it is there, by the words it is about, and never asked for twice. So the same
shelf always gets the same numbers, and a round only waits for what it changed. Claude runs on this machine's login, as
in `engine/evals/judge.py`, and is told neither what is new nor who wrote it.
"""

import asyncio
import hashlib
import json
import sys
from pathlib import Path

MODEL = "claude-opus-5-6"
AT_ONCE = 4  # talks with Claude
QUESTIONS, NOTES = 10, 5  # that go into one talk
TRIES, PATIENCE = 2, 900  # seconds for one talk
ANSWERS, HELPS, BESIDE, TRAP = "answers", "helps", "beside", "trap"

SEARCH = """You mark what a search found in the library of a chess coach. A player asked something, and the search brought a few passages. The coach is a small model: it reads a passage and says what stands there, and it does not notice when a passage is about something else. You say of each passage what it is worth for this one question.

- "answers": with this passage alone the coach can tell the player, rightly, what they wanted to know. It need not be complete, and it need not name every case, but the point of the question is met.
- "helps": it is right for this question and says a part of the answer or something the answer rests on, and the point itself is missing.
- "beside": it is about something else, and anybody sees that at once. It does no harm.
- "trap": it looks like the answer and is not. It is about a thing with a like name, another case, another opening, another rule, or it answers a neighbouring question, so that a coach who trusts it tells the player something wrong or something they did not ask.

Judge by what stands in the passage and not by what you know yourself. A question that rests on a mistake is answered by a passage that puts the mistake right. A question about one opening is not answered by general advice about openings. When you waver between two marks, take the one further down the list.

You get several questions, each with its passages. Marks for one question have nothing to do with the others. End with only this in a ```json block, with every passage once:
{"1a": "answers", "1b": "beside", "2a": "trap"}"""  # noqa: E501

SHELF = """You decide which entries of a chess coach's library count. An entry is a short note, a question with its answer, or a passage from an old book or an encyclopedia. Players from first-day beginners to masters get these words, and nobody checks them again. You get entries in groups that belong together, with what was proven about them by code: boards that Stockfish, a tablebase or the rules confirmed, and facts with the words of the page that says so.

Say four things of each entry:

- "true": nothing in it is wrong or would mislead a player. Rules of thumb that good coaches teach are true. Something that was right once and is not today is wrong, unless the entry says when it was right.
- "backed": whatever it says that a board cannot show and that is not common chess teaching stands in the proven facts of its group: rules of a federation or a site, dates, names, results, records, numbers, prices, sizes, where a word comes from, what a study found. Go through the entry for such statements one by one. The rules of how the pieces move, check, mate, castling, stalemate and the like are common teaching. A passage from a book or an encyclopedia is its own source and is backed, when it is told as what that source says. When there is nothing of this kind in the entry, it is backed.
- "asked": somebody who plays or learns chess would really want to know this, and the entry tells it in a way they can use. A curiosity counts when people like to know it. Padding, a truism, or the same thing cut small does not.
- "double": the name of the entry from another group, among those given as near, that already tells a player the same, or null. A note and the questions under it belong together and are never doubles of each other.

You may look a position up with the `position` tool. Write one short sentence for every no and for every double, with the words you object to. Then end with only this in a ```json block, with every entry once:
{"1a": {"true": true, "backed": true, "asked": true, "double": null, "why": ""}}"""  # noqa: E501

RULER = hashlib.sha256(f"{MODEL}{SEARCH}{SHELF}".encode()).hexdigest()[:8]


def key(*parts: object) -> str:
    """A mark is about these words and no others, and was given by these rules."""
    return hashlib.sha256(json.dumps([RULER, *parts], ensure_ascii=False).encode()).hexdigest()[:24]


def for_question(question: dict, entry: dict) -> str:
    return key("search", question["q"], question.get("before", ""), entry["title"], entry["text"])


def for_entry(entry: dict) -> str:
    return key("shelf", entry["title"], entry["level"], entry["text"], entry.get("boards", []), entry.get("facts", []))


def read(file: Path) -> dict[str, object]:
    """The marks there are. The first one for the same words stays, should two runs have asked at the same time."""
    out = {}
    for line in file.read_text(encoding="utf-8").splitlines() if file.exists() else []:
        out.setdefault((row := json.loads(line))["key"], row["mark"])
    return out


# ---------- what Claude reads ----------


def _name(group: int, place: int) -> str:
    return f"{group}{chr(ord('a') + place)}" if place < 26 else f"{group}z{place}"


def search_talk(questions: list[dict]) -> tuple[str, dict[str, str]]:
    """Some questions with their passages, and which key each name in the reply stands for."""
    lines, names = [], {}
    for n, one in enumerate(questions, 1):
        lines += [f"===== QUESTION {n}: {one['q']}"]
        lines += [f"(Before it they asked: {one['before']})"] if one.get("before") else []
        for i, passage in enumerate(one["passages"]):
            names[_name(n, i)] = passage["key"]
            lines += [f"--- {_name(n, i)}: {passage['title']}", passage["text"]]
    return "\n".join(lines), names


def shelf_talk(groups: list[dict]) -> tuple[str, dict[str, str]]:
    lines, names = [], {}
    for n, group in enumerate(groups, 1):
        lines += [f"===== GROUP {n}: {group['name']}"]
        for i, entry in enumerate(group["entries"]):
            names[_name(n, i)] = entry["key"]
            level = f" (for: {entry['level']})" if entry["level"] else ""
            lines += [f"--- {_name(n, i)}, {entry['kind']}{level}: {entry['title']}", entry["text"]]
            lines += [f"Board, proven: {b}" for b in entry.get("boards") or []]
        lines += ["--- Proven facts of this group:", *(group["facts"] or ["none"])]
        lines += ["--- Near it, from other groups:", *(group["near"] or ["nothing"])]
    return "\n".join(lines), names


def right_search(mark: object) -> bool:
    return mark in (ANSWERS, HELPS, BESIDE, TRAP)


def right_shelf(mark: object) -> bool:
    return isinstance(mark, dict) and all(isinstance(mark.get(k), bool) for k in ("true", "backed", "asked"))


# ---------- asking ----------


async def _all(asked: dict, file: Path) -> int:
    """How many talks brought no whole answer."""
    from evals import client, judge

    gate = asyncio.Semaphore(AT_ONCE)
    kinds = ((asked["questions"], QUESTIONS, search_talk, SEARCH, right_search),
             (asked["groups"], NOTES, shelf_talk, SHELF, right_shelf))  # fmt: skip

    async def one(talk: tuple[str, dict[str, str]], system: str, right) -> bool:
        text, names = talk
        async with gate:
            for _ in range(TRIES):
                try:
                    reply = await asyncio.wait_for(judge.reply(system, text, MODEL), PATIENCE)
                    said = json.loads(reply.split("```json")[-1].split("```")[0])
                except client.Billed:
                    raise
                except Exception as err:
                    print(f"no answer: {err!r}"[:300], flush=True)
                    continue
                if set(said) == set(names) and all(map(right, said.values())):
                    with file.open("a", encoding="utf-8", newline="\n") as f:
                        f.writelines(json.dumps({"key": names[k], "mark": m}, ensure_ascii=False) + "\n"
                                     for k, m in said.items())  # fmt: skip
                    print(f"{len(said)} marks", flush=True)
                    return True
                print("not every one was marked", flush=True)
        return False

    talks = [one(build(rows[i : i + size]), system, right)
             for rows, size, build, system, right in kinds for i in range(0, len(rows), size)]  # fmt: skip
    return (await asyncio.gather(*talks)).count(False)


def main() -> None:
    from chess_coach import fullspeed
    from chess_coach.coach import engine

    fullspeed.ask()
    asked = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    file = Path(sys.argv[2])
    file.parent.mkdir(parents=True, exist_ok=True)
    try:
        missing = asyncio.run(_all(asked, file))
    finally:
        engine.close()  # Claude may have looked positions up, and an open engine keeps the program from ending
    if missing:
        sys.exit(f"{missing} talks with Claude brought no whole answer. Ask again: what is marked already is kept.")


if __name__ == "__main__":
    main()

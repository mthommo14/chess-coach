"""Asks the coach of this checkout a conversation that is still being written, and prints what it answered.

    python -m loops.talks.play <draft.toml>

A draft looks like a file of `engine/evals/threads/tuning/`, and it needs no points yet: `kind`, `level`, and for each
turn what the player `says`, with a `board` where they have one. Read the answer, add the next turn, and call it again.
What was said before is not asked again, so it stays as it was. `--again` asks all of it afresh.
"""

import argparse
import json
import shutil
import sys
import tomllib
from pathlib import Path

from loops import places
from loops.talks.ask import Stand, ask

SHOWN = 1200  # characters of what a tool returned


def _written(draft: Path, to: Path) -> Path:
    """The draft as a conversation that `evals/threads.py` can read, with something in the place of missing points."""
    text = draft.read_text(encoding="utf-8")
    turns = text.split("[[turn]]")
    if len(turns) - 1 != len(tomllib.loads(text)["turn"]):
        raise SystemExit("Begin every turn with [[turn]] on a line of its own.")
    filled = [turns[0] if "about" in tomllib.loads(turns[0]) else f'about = "a draft"\n{turns[0]}']
    filled += [t if "want" in tomllib.loads(t) else f'\nwant = [[1, "Answers"], [1, "Is short"]]{t}' for t in turns[1:]]
    shutil.rmtree(to, ignore_errors=True)
    places.write(to / "tuning" / draft.name, "[[turn]]".join(filled))
    shutil.copy(places.BASE / "engine/evals/threads/always.toml", to)
    return to


def _told(talk: dict, turn: int) -> str:
    out = [f"PLAYER: {talk['turns'][turn]['asked']}"]
    for s in talk["traces"][turn]["steps"]:
        if s["step"] == "tool":
            out.append(f"  tool {s['name']} {json.dumps(s['args'], ensure_ascii=False)}: {str(s['result'])[:SHOWN]}")
    worded = any(s["step"] == "model" and s["what"] == "the answer" for s in talk["traces"][turn]["steps"])
    out.append(f"  worded by {'the model' if worded else 'code'}")
    out += [f"  beside it: {e['event']} {json.dumps(e['data'], ensure_ascii=False)[:300]}"
            for e in talk["turns"][turn]["shown"]]  # fmt: skip
    return "\n".join([*out, f"COACH: {talk['turns'][turn]['said']}"])


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("draft", type=Path)
    ap.add_argument("--again", action="store_true", help="ask all of it afresh")
    ap.add_argument("--all", action="store_true", help="print every turn, and not only the last")
    args = ap.parse_args()
    home = args.draft.resolve().parent / f"play-{args.draft.stem}"
    if args.again:
        shutil.rmtree(home, ignore_errors=True)
    shutil.rmtree(home / "talks", ignore_errors=True)
    stand = Stand(places.BASE, home, questions=_written(args.draft, home / "questions"))
    ask(stand, [(args.draft.stem, 1)], workers=1)
    talk = stand.talk((args.draft.stem, 1))
    turns = range(len(talk["turns"]))
    print("\n\n".join(_told(talk, i) for i in (turns if args.all else turns[-1:])))


if __name__ == "__main__":
    main()

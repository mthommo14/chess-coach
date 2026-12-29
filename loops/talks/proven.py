"""Whether conversations that a round has added are well made and their facts hold, by the code of the branch `loops`
and not by that of the round."""

import argparse
import json
import shutil
import sys
from pathlib import Path

from loops import places
from loops.talks import child


def faults(questions: Path, names: list[str], home: Path) -> dict[str, list[str]]:
    """By conversation, what is wrong with it."""
    (home / "proven.json").unlink(missing_ok=True)  # what an earlier judgement found says nothing about these
    child.run("proven", {"home": str(home), "questions": str(questions), "names": names}, home)
    return json.loads((home / "proven.json").read_text(encoding="utf-8"))


def _of(path: Path) -> list[str]:
    from evals import threads
    from evals.bank import prove

    try:
        thread = threads.read(path)
        out = threads.malformed(thread)
        threads.in_other_words(thread)
    except (OSError, ValueError, KeyError, TypeError) as err:
        return [f"cannot be read: {type(err).__name__}: {err}"]
    return out + prove.disproved({"facts": [f for t in thread.turns for f in t.facts]}, web=True)


def main() -> None:
    from evals import world
    from evals.bank import prove

    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("todo", type=Path)
    todo = json.loads(ap.parse_args().todo.read_text(encoding="utf-8"))
    child.read_from(todo["questions"])
    player = places.BASE / ".scratch_evals" / "world"  # where the proofs about the player's own games look
    if not (player / "coach.duckdb").exists():
        shutil.copytree(places.HOME / "world", player, dirs_exist_ok=True)
    data = Path(todo["home"]) / "data"
    data.mkdir(parents=True, exist_ok=True)
    world.use(data)
    if not (data / "openings").exists():
        shutil.copytree(player / "openings", data / "openings")
    out = {}
    try:
        for name in todo["names"]:
            [path] = (p for p in Path(todo["questions"]).glob(f"*/{name}.toml") if p.parent.name != "other_words")
            out[name] = _of(path)
    finally:
        prove.Position.engine.quit()
    places.write(Path(todo["home"]) / "proven.json", json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()

"""The question bank (`bank/README.md`) as cases, so that the runner asks its questions like any other."""

import importlib.util
import json
from pathlib import Path

import chess

from evals.cases import Ask, Case
from evals.checks import Check, never_says, says, short

BANK = Path(__file__).with_name("bank")
SPARE = 1.25  # `words` is the most a good answer needs; a quarter over is not a failure


def rows(part: str) -> list[dict]:
    """`tuning`, `held_out`, or `quick`, the 40 of the tuning part that stand for the rest."""
    name = "tuning" if part == "quick" else part
    with (BANK / f"{name}.jsonl").open(encoding="utf-8") as lines:
        found = [json.loads(line) for line in lines if line.strip()]
    return [row for row in found if row["quick"]] if part == "quick" else found


def _board(shown: dict | None) -> dict | None:
    """The position as the app sends it: a free board with the moves played on it (docs/api.md, BoardState)."""
    if shown is None:
        return None
    b = chess.Board(shown["start_fen"])
    for uci in shown["moves"]:
        b.push_uci(uci)
    return {"mode": "free", "event_id": None, "puzzle": None, "lesson": None, "game": None, "answer": None,
            "orientation": shown["orientation"], "start_fen": shown["start_fen"],
            "moves": [{"uci": uci, "by": "me"} for uci in shown["moves"]], "fen": b.fen()}  # fmt: skip


def _checks(row: dict) -> dict[str, Check]:
    out: dict[str, Check] = {"short": short(round(row["words"] * SPARE))}
    for part, make in (("must", says), ("never", never_says)):
        for told in row[part]:
            if told["pattern"]:
                why = f"{'does not say' if part == 'must' else 'says'}: {told['point']}"
                out[f"{part}: {told['point']}"] = make(told["pattern"], why)
    return out


def set_level(name: str) -> None:
    if importlib.util.find_spec("chess_coach.level"):  # an older coach, run for a before and after, knows no levels
        from chess_coach import level

        level.say(name)


def _case(row: dict) -> Case:
    def make() -> Ask:
        set_level(row["level"])
        return Ask(list(row["turns"]), _checks(row), _board(row["board"]))

    return Case(row["id"], row["topic"], make, about=row)


def cases(part: str) -> list[Case]:
    return [_case(row) for row in rows(part)]

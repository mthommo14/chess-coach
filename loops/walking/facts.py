"""Looks for chess that is false: a puzzle whose answer is not the best move, a label that Stockfish does not
agree with at all, a sentence about a move that the rules say is wrong.

    python -m loops.walking.ground loops.walking.facts <checkout> [--seed 7] [--puzzles 40] [--moves 60] [--port 8130]

Every sentence about a move is read each time, because the rules cost nothing. Of the puzzles, the labels and the
answers in the encyclopedia each seed takes others, because Stockfish needs seconds for each. What it finds is looked at
a second time with four times the work, and written as a script for the list.
"""

import argparse
import json
import random
import re
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

import chess

from loops import places
from loops.walking import ground, truth, writing

NEAR = 10  # points of win chance that the answer of a puzzle may be behind the best move
FAR = 20  # and that a move called good may lose
THEMES = ("fork", "pin", "hangingPiece", "mateIn1", "mateIn2", "mateIn3", "endgame", "skewer", "discoveredAttack",
          "deflection", "backRankMate", "promotion", "defensiveMove", "quietMove", "opening")  # fmt: skip


@dataclass
class Untruth:
    name: str
    says: str
    lines: list[str]  # of the proof

    @property
    def shape(self) -> str:
        """The same for sentences that are false in the same way, which is one bug and not a thousand."""
        said = re.split(" is said of |, and ", self.says)
        return (
            self.name if len(said) < 3 else re.sub(rf"{truth.PIECE}|{truth.SQUARE}|\d+", "#", f"{said[0]} {said[-1]}")
        )

    def script(self) -> str:
        return writing.told(self.says, "false chess", "desk", False, self.lines)


class Told:
    """What the server of a checkout tells its page."""

    def __init__(self, url: str):
        self.url = url

    def __call__(self, path: str, body: dict | None = None):
        data = None if body is None else json.dumps(body).encode()
        asked = urllib.request.Request(self.url + path, data, {"Content-Type": "application/json"})
        with urllib.request.urlopen(asked, timeout=300) as got:
            return json.load(got)


def sentences(told: Told) -> tuple[list[Untruth], int]:
    """Every sentence that the pages of the player's games and of the encyclopedia say about a move."""
    out, read = [], 0
    for game in told("/api/games?limit=50")["games"]:
        if not game["analysed"]:
            continue
        at = f"/api/games/{game['id']}"
        for n, move in enumerate(told(at)["moves"]):
            lines = {
                '[{**move, "says": move["comment"]}]': [{**move, "says": move["comment"]}],
                'move["best_line"]': move["best_line"],
            }
            after = chess.Board(move["fen_before"])
            after.push_uci(move["uci"])
            lines['move["reply_line"]'] = move["reply_line"]
            for how, line in lines.items():
                fen = after.fen() if "reply" in how else move["fen_before"]
                read += len(line or [])
                if why := truth.untrue(fen, line or []):
                    where = "player.after(move)" if "reply" in how else 'move["fen_before"]'
                    out.append(Untruth(f"sentence-{game['id']}-{n}", why, [
                        f'move = player.told("{at}")["moves"][{n}]',
                        f'player.must(not player.untrue({where}, {how}), "A sentence about this move is false.")',
                    ]))  # fmt: skip
    return out, read


def boards(told: Told) -> list[tuple[str, int, dict]]:
    """Every board of the encyclopedia: the address of its page, its number there, and what it shows."""
    pages = [n["id"] for topic in told("/api/encyclopedia")["topics"] for n in topic["notes"]]
    return [
        (f"/api/encyclopedia/{p}", n, b) for p in pages for n, b in enumerate(told(f"/api/encyclopedia/{p}")["boards"])
    ]


def _only_shows(checkout: Path, at: str, n: int) -> bool:
    """A board that claims no more than that a move is allowed: "Move your pawn two squares ahead" is no best move."""
    page = checkout / "engine" / "src" / "chess_coach" / "knowledge" / f"{at.removeprefix('/api/encyclopedia/')}.md"
    every = re.findall(r"^- `[^`]+` \| ([^|\n]+)", page.read_text(encoding="utf-8"), re.M) if page.exists() else []
    return n < len(every) and every[n].strip().startswith(("legal", "illegal"))


def of_the_book(
    told: Told, judge: truth.Judge, dice: random.Random, most: int, checkout: Path
) -> tuple[list[Untruth], int]:
    """The encyclopedia: every line has to be possible, and an answer has to be about as good as the best move."""
    out, every = [], boards(told)
    for at, n, board in every:
        line = [{**m, "says": ""} for m in board["moves"]]
        if why := truth.untrue(board["start_fen"], line):
            out.append(Untruth(f"line-{at.split('/')[-1]}-{n}", why, [
                f'board = player.told("{at}")["boards"][{n}]',
                'player.must(not player.untrue(board["start_fen"], board["moves"]), "A line of this page is not possible.")',  # noqa: E501
            ]))  # fmt: skip
    asked = [(at, n, b) for at, n, b in every if b["answer"] and not _only_shows(checkout, at, n)]
    for at, n, board in dice.sample(asked, min(most, len(asked))):
        if _bad(judge, board["start_fen"], board["answer"]["uci"], FAR):
            best = chess.Board(board["start_fen"]).san(chess.Move.from_uci(judge.best(board["start_fen"])))
            out.append(Untruth(f"answer-{at.split('/')[-1]}-{n}", f"The page {at.removeprefix('/api')} calls {board['answer']['san']} the answer, and Stockfish says {best} is far better.", [  # noqa: E501
                f'board = player.told("{at}")["boards"][{n}]',
                f'player.must(player.loses(board["start_fen"], board["answer"]["uci"]) <= {FAR}, "The answer on this page is a bad move.")',  # noqa: E501
            ]))  # fmt: skip
    return out, len(every)


def _bad(judge: truth.Judge, fen: str, uci: str, most: int) -> bool:
    """Whether the move loses more than `most`, and still does when Stockfish looks at it for longer."""
    return judge.loses(fen, uci, truth.NODES // 4) > most and judge.loses(fen, uci) > most


def puzzles(told: Told, judge: truth.Judge, dice: random.Random, most: int) -> tuple[list[Untruth], int]:
    out, seen = [], {}
    while len(seen) < most:
        ask = {"count": 10, "source": dice.choice(("mine", "library", "library")), "harder": dice.randint(-2, 2)}
        if ask["source"] == "library":
            ask["theme"] = dice.choice(THEMES)
        try:
            made = told(f"/api/puzzle-sets/{told('/api/training-sets', ask)['id']}")
        except urllib.error.HTTPError:  # none like this
            continue
        before = len(seen)
        seen |= {p["id"]: p for p in made["puzzles"]}
        if len(seen) == before and ask["source"] == "mine" and dice.random() < 0.2:
            break
    for puzzle in list(seen.values())[:most]:
        answers = puzzle["solution"][:1] or puzzle["acceptable"]
        line = [{**m, "says": ""} for m in puzzle["solution"]]
        why = truth.untrue(puzzle["fen"], line)
        bad = why or next((a["san"] for a in answers if _bad(judge, puzzle["fen"], a["uci"], NEAR)), "")
        if not bad and any(t.startswith("mateIn") for t in puzzle["themes"]) and puzzle["solution"]:
            board = chess.Board(puzzle["fen"])
            for m in puzzle["solution"]:
                board.push_uci(m["uci"])
            bad = "" if board.is_checkmate() else "the last move"
        about_best = puzzle["flavour"] == "safe_move" and not bad and puzzle["acceptable"]
        if about_best and (over := judge.oversold(puzzle["fen"], answers[0]["uci"], puzzle["explanation"] or "")):
            out.append(Untruth(f"wins-{puzzle['id'].replace(':', '-')}", over, [
                f'puzzle = player.puzzle("{puzzle["id"]}")',
                'won = puzzle and player.oversold(puzzle["fen"], puzzle["acceptable"][0]["uci"], puzzle["explanation"])',  # noqa: E501
                'player.must(not won, "The words of this puzzle say that a move wins what it does not win.")',
            ]))  # fmt: skip
        if bad:
            out.append(Untruth(f"puzzle-{puzzle['id'].replace(':', '-')}", why or f"The puzzle {puzzle['id']} takes {bad} for right, and Stockfish finds something far better in {puzzle['fen']}.", [  # noqa: E501
                f'puzzle = player.puzzle("{puzzle["id"]}")',
                'answers = puzzle["solution"][:1] or puzzle["acceptable"] if puzzle else []',
                f'player.must(all(player.loses(puzzle["fen"], a["uci"]) <= {NEAR} for a in answers), "An answer of this puzzle is not the best move.")',  # noqa: E501
            ]))  # fmt: skip
    return out, min(most, len(seen))


def labels(told: Told, judge: truth.Judge, dice: random.Random, most: int) -> tuple[list[Untruth], int]:
    """A move called a mistake that loses nothing, and one called good that loses a lot."""
    every = []
    for game in told("/api/games?limit=50")["games"]:
        if game["analysed"]:
            at = f"/api/games/{game['id']}"
            every += [(at, n, m) for n, m in enumerate(told(at)["moves"]) if m["label"]]
    slips = [x for x in every if x[2]["label"] in ("Mistake", "Blunder")]
    fine = [x for x in every if x[2]["label"] in ("Best", "Excellent", "Good")]
    out, taken = [], [*dice.sample(slips, min(most // 2, len(slips))), *dice.sample(fine, min(most // 2, len(fine)))]
    for at, n, move in taken:
        slip = move["label"] in ("Mistake", "Blunder")
        fen, uci = move["fen_before"], move["uci"]
        quick = judge.loses(fen, uci, truth.NODES // 4)
        if (quick > 1 if slip else quick < FAR) or (judge.loses(fen, uci) > 1 if slip else judge.loses(fen, uci) < FAR):
            continue
        right = "> 1" if slip else f"< {FAR}"
        out.append(Untruth(f"label-{at.split('/')[-1]}-{n}", f"{move['san']} is called {move['label']}, and Stockfish says it loses {judge.loses(fen, uci)} points of win chance.", [  # noqa: E501
            f'move = player.told("{at}")["moves"][{n}]',
            f'player.must(move["label"] != "{move["label"]}" or player.loses(move["fen_before"], move["uci"]) {right}, "The label of this move is wrong.")',  # noqa: E501
        ]))  # fmt: skip
    return out, len(taken)


def look(checkout: Path, url: str, seed: int, puzzles_: int, moves: int, tell=print) -> list[Untruth]:
    told, judge, dice, out = Told(url), truth.Judge(), random.Random(seed), []
    try:
        for what, find in (
            ("sentences about moves", lambda: sentences(told)),
            ("boards of the encyclopedia", lambda: of_the_book(told, judge, dice, puzzles_, checkout)),
            ("puzzles", lambda: puzzles(told, judge, dice, puzzles_)),
            ("labels", lambda: labels(told, judge, dice, moves)),
        ):
            began = time.monotonic()
            found, read = find()
            ways = {one.shape: one for one in reversed(found)}  # the first of each
            out += reversed(ways.values())
            tell(f"{what}: {read} looked at, {len(found)} false in {len(ways)} ways, {time.monotonic() - began:.0f} s")
    finally:
        judge.close()
    return out


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("checkout", type=Path)
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--seed", type=int, default=int(time.time()) // 3600)
    ap.add_argument("--puzzles", type=int, default=40)
    ap.add_argument("--moves", type=int, default=60)
    ap.add_argument("--out", type=Path, default=places.HOME / "walks" / f"facts-{time.strftime('%m%d-%H%M%S')}")
    args = ap.parse_args()
    with ground.standing_on(args.checkout.resolve(), args.port) as on:
        found = look(args.checkout.resolve(), on.url, args.seed, args.puzzles, args.moves)
    for one in found:
        places.write(args.out / f"{one.name}.py", one.script())
        print(f"   {one.name}: {one.says}")
    print(f"{len(found)} false, their scripts in {args.out}")


if __name__ == "__main__":
    main()

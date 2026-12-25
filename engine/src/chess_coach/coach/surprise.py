"""Three ideas for a surprise in the opening, each with White's chance and what the other side has to know.

A model names the one surprise that everybody knows. The opening book has hundreds of side lines, so here they are
picked by what makes one work for a single game: the player is the one who leaves the usual path, the other side only
has to make usual moves for it to come about, few named lines go on from there, and Stockfish says that it is sound.
"""

from collections import Counter
from collections.abc import Sequence

import chess
import chess.engine

from chess_coach import openings
from chess_coach.coach import board as practice
from chess_coach.coach import engine
from chess_coach.stockfish import MATE_CP

IDEAS = 3
FURTHER = 7  # half moves after the moves that are given, in which the surprise has to come
USUAL = 0.2  # of the named lines go through a move that the other side can be counted on to play
RARE = 0.12  # at the most go through the surprise itself
LITTLE_THEORY = 25  # named lines that go on from it
ROUGHLY = chess.engine.Limit(depth=12)  # for all of them
CLOSELY = chess.engine.Limit(depth=20, time=1.5)  # for the best of those
LOOKED_AT = 7
SOUND = 75  # centipawns the other side may be better by
ENOUGH = {"white": -10, "black": -45}  # sounder than this makes no better surprise: the quiet main lines are that
ONLY = 30  # centipawns the next best answer is worse by, before the best one is something they have to know
SHOWN = 5  # half moves of the other side's best line


class SurpriseError(ValueError):
    """What is wrong with the question, for the coach to put right."""


def find(after: Sequence[str], side: str) -> list[dict]:
    """The ideas for this side after these moves (UCI), the best one first."""
    book = openings.fetched_book()
    start, us = tuple(after), side == "white"
    through = Counter(o.uci[:n] for o in book.openings for n in range(len(o.uci) + 1))

    def share(moves: tuple[str, ...]) -> float:
        return through[moves] / sum(book.continuations(moves[:-1]).values())

    def fits(moves: tuple[str, ...]) -> bool:
        if moves[: len(start)] != start or not len(start) < len(moves) <= len(start) + FURTHER:
            return False
        theirs = [moves[:n] for n in range(len(start) + 1, len(moves)) if (n % 2 == 1) != us]
        return share(moves) <= RARE and through[moves] <= LITTLE_THEORY and all(share(m) >= USUAL for m in theirs)

    def worth(answers: list[dict], moves: tuple[str, ...]) -> float:
        """Sound enough, one good answer to find rather than several, and little to read about it."""
        hard = 0 if _is_plain(_board(moves), answers[0]["pv"][0]) else min(_gap(us, answers), 100)
        return min(_for(us, answers[0]), ENOUGH[side]) + hard - 2 * through[moves]

    known = {o.uci: o for o in reversed(book.openings) if o.mover == side and fits(o.uci)}
    rough = []
    for moves, opening in known.items():
        answers = engine.analyse(_board(moves), ROUGHLY, multipv=2)
        if _for(us, answers[0]) >= -SOUND:
            rough.append((worth(answers, moves), opening))
    rough.sort(key=lambda found: -found[0])

    ideas, first = [], []
    for _, opening in rough:  # two ideas in one opening are one surprise
        if opening.family not in {o.family for o in first}:
            first.append(opening)
    index = openings.game_index(side)
    for opening in first[:LOOKED_AT]:
        answers = engine.analyse(_board(opening.uci), CLOSELY, multipv=2)
        if _for(us, answers[0]) < -SOUND:
            continue
        played = len(index.games_at(openings.key(_board(opening.uci)))) if index else 0
        told = _told(opening, answers, _gap(us, answers)) | ({"their_games_with_it": played} if index else {})
        ideas.append((worth(answers, opening.uci) - 50 * (played > 0), told))
    return [idea for _, idea in sorted(ideas, key=lambda found: -found[0])[:IDEAS]]


def _board(moves: Sequence[str]) -> chess.Board:
    board = chess.Board()
    for uci in moves:
        board.push_uci(uci)
    return board


def _for(us: chess.Color, found: dict) -> int:
    return found["score"].pov(us).score(mate_score=MATE_CP)


def _is_plain(board: chess.Board, answer: chess.Move) -> bool:
    """An answer that everybody plays: it takes what has just moved, or saves the piece that move attacks."""
    came_to = board.peek().to_square
    return answer.to_square == came_to or answer.from_square in board.attacks(came_to)


def _gap(us: chess.Color, answers: list[dict]) -> int:
    """How much the other side loses with the second best answer."""
    return _for(us, answers[1]) - _for(us, answers[0]) if len(answers) > 1 else MATE_CP


def _chance(found: dict) -> str:
    return practice.chance_text(found["score"].white().score(mate_score=MATE_CP))


def _told(opening: openings.Opening, answers: list[dict], gap: int) -> dict:
    board = _board(opening.uci)
    them = "White" if board.turn else "Black"
    line = openings.numbered_san(_san(board, answers[0]["pv"][:SHOWN]), len(opening.uci))
    if gap >= ONLY and not _is_plain(board, answers[0]["pv"][0]):
        knows = f"{them} has to find {line}."
        if len(answers) > 1:
            other = openings.numbered_san(_san(board, answers[1]["pv"][:1]), len(opening.uci))
            knows += f" The next best, {other}, gives {_chance(answers[1])}."
    else:
        knows = f"The best for {them} is {line}."
    return {"name": opening.name, "line": opening.numbered(), "san": list(opening.san), "chance": _chance(answers[0]),
            "depth": answers[0].get("depth"), "what_they_have_to_know": knows}  # fmt: skip


def _san(board: chess.Board, moves: Sequence[chess.Move]) -> list[str]:
    after = board.copy(stack=False)
    return [after.san_and_push(move) for move in moves]


def told(args: dict, session_id: str | None) -> dict:
    board, after, sans = chess.Board(), [], []
    for text in args.get("after") or []:
        try:
            move = practice.parse_move(board, str(text).split(".")[-1])
        except ValueError as err:
            raise SurpriseError(f"{text} is not legal in {board.fen()}.") from err
        after.append(move.uci())
        sans.append(board.san_and_push(move))
    side = args["side"]
    ideas = find(after, side)
    if not ideas:
        raise SurpriseError("The opening book has no sound side line there. Give fewer moves.")
    where = f" after {openings.numbered_san(sans)}" if sans else ""
    rows = [f"{n}. **{i['name']}**, {i['line']}: {i['chance']}. {i['what_they_have_to_know']}"
            for n, i in enumerate(ideas, start=1)]  # fmt: skip
    best = ideas[0]
    practice.remember(session_id, [chess.Board()])
    shown = practice.show_line(
        {"fen": chess.STARTING_FEN, "line": best.pop("san"), "caption": best["name"], "orientation": side}, session_id
    )
    for idea in ideas[1:]:
        idea.pop("san")
    says = "\n".join((f"Side lines for {side}{where}:\n", *rows))
    return {"ideas": ideas, "says": says, "summary": f"Found {len(ideas)} ideas",
            "app": {"board": shown["board"], "next": "The first idea is on the board. Give all of them, one line each: "
                    "the name with its moves, the chance and whose it is, and what the other side has to know."},
            }  # fmt: skip

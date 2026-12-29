"""Several arrows on the board are a plan, in the order they were drawn: the knight goes here, then there, then takes.

The plan is played out against Stockfish. Between two moves of the same side the other side gives its best reply, which
is what a plan has to stand up to. It ends with the first move that loses something, or where an arrow can no longer be
played.
"""

import contextlib
from collections.abc import Sequence
from dataclasses import dataclass

import chess

from chess_coach import commentary, exchange
from chess_coach.analyse import classify
from chess_coach.coach import board as practice
from chess_coach.coach import explain, facts
from chess_coach.stockfish import MATE_CP, MATE_FROM, win_pct
from chess_coach.words import numbered

MOST = 4  # drawn moves that are played out: each takes a search or two, and the player is waiting
WRONG = ("Mistake", "Blunder")  # an inaccuracy does not end a plan
NEAR = 2  # moves: a mate as near as this is named when a plan passes it by, however well it stands afterwards
_IS = {
    "Best": "the best move there is", "Excellent": "a good move", "Good": "a good move",
    "Inaccuracy": "not the best move, though it costs little", "Mistake": "a mistake", "Blunder": "a blunder",
}  # fmt: skip

Arrow = tuple[chess.Square, chess.Square]


@dataclass(frozen=True)
class Step:
    before: chess.Board
    move: chess.Move
    cp: int = 0  # after the move, White's
    label: str = ""  # only of a move that was drawn: the ones between them are Stockfish's
    mate: chess.Move | None = None  # what would have mated, or begun to, where the move that was drawn lets that go
    mate_in: int = 0


@dataclass(frozen=True)
class Plan:
    steps: tuple[Step, ...]
    stopped: str = ""  # the move drawn next, which could not be played any more
    left: tuple[Arrow, ...] = ()  # what was drawn after the plan ended
    pointing: tuple[Arrow, ...] = ()  # arrows that were never a move

    @property
    def drawn(self) -> list[Step]:
        return [step for step in self.steps if step.label]

    @property
    def wrong(self) -> Step | None:
        """The move that spoils it, which is always the last one."""
        return self.steps[-1] if self.steps and self.steps[-1].label in WRONG else None

    @property
    def end(self) -> chess.Board:
        return after(self.steps[-1].before, self.steps[-1].move)


def move(board: chess.Board, arrow: Arrow) -> chess.Move | None:
    """The legal move an arrow is. One to the king points at it. A pawn that promotes becomes a queen."""
    if board.piece_type_at(arrow[1]) == chess.KING:
        return None
    with contextlib.suppress(ValueError):
        return board.find_move(*arrow)
    return None


def after(board: chess.Board, played: chess.Move) -> chess.Board:
    out = board.copy(stack=False)
    out.push(played)
    return out


def choice(board: chess.Board, arrows: Sequence[Arrow]) -> list[chess.Move]:
    """The moves of one piece that were all drawn from where it stands: they ask which one is better."""
    found = [move(board, arrow) for arrow in dict.fromkeys(arrows)]
    same = len(found) > 1 and len({start for start, _ in arrows}) == 1
    return [one for one in found if one] if same and all(found) else []


def in_order(board: chess.Board, arrows: Sequence[Arrow]) -> list[chess.Board]:
    """The board on which each arrow means what it means when the other side only waits: nothing is searched for it."""
    b, out = board.copy(stack=False), []
    for arrow in arrows:
        if move(b, arrow) is None and move(waited := exchange._other_to_move(b), arrow):
            b = waited
        out.append(b)
        if played := move(b, arrow):
            b = after(b, played)
    return out


def read(board: chess.Board, arrows: Sequence[Arrow]) -> Plan:
    b, steps, pointing, played = board.copy(stack=False), [], [], 0
    arrows = list(dict.fromkeys(arrows))
    for i, arrow in enumerate(arrows):
        if played == MOST or b.is_game_over():
            return Plan(tuple(steps), "", tuple(arrows[i:]), tuple(pointing))
        now = move(b, arrow)
        if now is None and b.color_at(arrow[0]) == (not b.turn):  # the other side has a move before it
            reply = explain._search(b, explain.EXTEND_DEPTH)["pv"][0]
            then, waited = after(b, reply), exchange._other_to_move(b)
            now, wanted = move(then, arrow), move(waited, arrow)
            if now or wanted:
                steps.append(Step(b, reply))
                b = then
            if wanted and not now:
                stopped = waited.san(wanted).rstrip("+#")
                return Plan(tuple(steps), stopped, tuple(arrows[i + 1 :]), tuple(pointing))
        if now is None:
            pointing.append(arrow)
            continue
        steps.append(step := _step(b, now))
        played, b = played + 1, after(b, now)
        if step.label in WRONG:
            return Plan(tuple(steps), "", tuple(arrows[i + 1 :]), tuple(pointing))
    return Plan(tuple(steps), "", (), tuple(pointing))


def _step(b: chess.Board, played: chess.Move) -> Step:
    step = _judged(b, played, explain.EXTEND_DEPTH)
    if step.label not in WRONG:
        return step
    # The coach tells the reason from a deeper search (`explain_move`), so what ends a plan has to stand up to that one.
    return _judged(b, played, max(explain.deep_enough(b), explain.deep_enough(after(b, played))))


def _judged(b: chess.Board, played: chess.Move, depth: int) -> Step:
    then, found = after(b, played), explain._search(b, depth)
    cp = 0
    if then.is_checkmate():
        cp = MATE_CP if b.turn else -MATE_CP
    elif not then.is_game_over():
        cp = explain._search(then, depth)["score"].white().score(mate_score=MATE_CP)
    before, now = found["score"].white().score(mate_score=MATE_CP), cp
    lost = win_pct(before) - win_pct(now) if b.turn else win_pct(now) - win_pct(before)
    label = classify(max(0.0, lost / 100), then.is_checkmate() or played == found["pv"][0])
    # From a won game hardly any chance can be lost, so the label says nothing of a mate that was there.
    mate_in, keeps_one = found["score"].pov(b.turn).mate() or 0, (cp if b.turn else -cp) >= MATE_FROM
    if not then.is_checkmate() and 0 < mate_in <= (1 if keeps_one else NEAR):
        return Step(b, played, cp, label, found["pv"][0], mate_in)
    return Step(b, played, cp, label)


def told(plan: Plan, voice: facts.Voice, session_id: str | None) -> list[str]:
    """What came of it, for the coach."""
    if not plan.steps:
        return []
    moves = numbered(plan.steps[0].before.fen(), [step.move.uci() for step in plan.steps])
    out = [f"Stockfish has played it out from here with the best reply to every move: {moves}."]
    if not plan.steps[0].label:
        out.append(_first_to_move(plan, voice))
    for step in plan.drawn:
        if step is not plan.wrong:
            out.append(f"{_named(step)} is {_IS[step.label]}: {facts.move(step.before, step.move, voice)}.")
            if not after(step.before, step.move).is_game_over():
                out[-1] += f" After it {explain._stands(step.cp, voice, about=True)}."
            if step.mate:
                out[-1] += f" {_passed_by(step)}"
    if wrong := plan.wrong:
        out.append(f"The plan goes wrong with {_named(wrong)}, and that is what the answer is about. "
                   f"{_why(wrong, session_id)}")  # fmt: skip
    elif plan.stopped:
        out.append(_stopped(plan, voice))
    elif plan.end.is_game_over():
        out.append(f"The plan ends in checkmate. {explain._mated(plan.end, voice)}" if plan.end.is_checkmate()
                   else "The plan ends in a draw on the board.")  # fmt: skip
    else:
        out.append(f"{_holds(plan, voice)} {facts.change(plan.steps[0].before, _settled(plan), voice)}")
    if plan.left:
        out.append("What was drawn after that was not looked at.")
    return out


def answer(plan: Plan, voice: facts.Voice, session_id: str | None) -> str:
    """The same in a few sentences for the player, who asked no more than what to think of it."""
    moves = numbered(plan.steps[0].before.fen(), [step.move.uci() for step in plan.steps])
    first = "" if plan.steps[0].label else f"{_first_to_move(plan, voice)} "
    if wrong := plan.wrong:
        before = numbered(plan.steps[0].before.fen(), [step.move.uci() for step in plan.steps[:-1]])
        after_that = f", after {before}" if before else ""
        return f"{first}The plan goes wrong with {_named(wrong)}{after_that}. {_why(wrong, session_id)}"
    if plan.stopped:
        return f"{first}{_stopped(plan, voice)}"
    if plan.end.is_checkmate():
        return f"{first}That works: {moves}. {explain._mated(plan.end, voice)}"
    stands = explain._stands(plan.steps[-1].cp, voice, about=True)
    if passed := next((step for step in plan.drawn if step.mate), None):
        return f"{first}{_passed_by(passed)} With the best replies the plan goes {moves}, and then {stands}."
    slow = next((step for step in plan.drawn if step.label == "Inaccuracy"), None)
    slow = f" {_named(slow)} is {_IS[slow.label]}." if slow else ""
    return f"{first}No move of that plan is a mistake. With the best replies it goes {moves}, and then {stands}.{slow}"


def _first_to_move(plan: Plan, voice: facts.Voice) -> str:
    first, verb = plan.steps[0], "moves" if voice.player is None else "move"
    who = facts.capital(voice.who(first.before.turn))
    return f"{who} {verb} first here, and the best move is {_named(first)}."


def _passed_by(step: Step) -> str:
    """The mate that was there. A move that is no mistake keeps the game won, or it would have lost more than that."""
    there = numbered(step.before.fen(), [step.mate.uci()]) if step.mate else ""
    return f"{_named(step)} wins, but {there} is mate{f' in {step.mate_in}' if step.mate_in > 1 else ''}."


def _why(wrong: Step, session_id: str | None) -> str:
    """What is wrong with the move, which has just been named."""
    told = explain.explain_move({"fen": wrong.before.fen(), "move": wrong.move.uci()}, session_id)
    return facts.about_it(facts.not_yet(told["answer"]), _named(wrong))


def _stopped(plan: Plan, voice: facts.Voice) -> str:
    b, reply = plan.end, plan.steps[-1]
    said = (f"After {_named(reply)} the next move of the plan, {plan.stopped}, cannot be played any more: "
            f"{facts.move(reply.before, reply.move, voice)}.")  # fmt: skip
    if b.is_game_over():
        return said
    best = explain._search(b, explain.EXTEND_DEPTH)["pv"][0]
    return f"{said} The best move is then {numbered(b.fen(), [best.uci()])}."


def _holds(plan: Plan, voice: facts.Voice) -> str:
    """How a plan without a mistake leaves its side. Four moves that each cost a little can cost a lot together."""
    side = plan.drawn[0].before.turn
    start = explain._search(plan.steps[0].before, explain.EXTEND_DEPTH)["score"].white().score(mate_score=MATE_CP)
    before, now = (win_pct(cp if side else -cp) for cp in (start, plan.steps[-1].cp))
    if before - now < explain.INACCURACY:
        return "The plan holds: no move of it is a mistake."
    stood, stands = (explain._stands(cp, voice, about=True) for cp in (start, plan.steps[-1].cp))
    return f"No move of the plan is a mistake, but together they cost something. Before it {stood}, after it {stands}."


def line(plan: Plan) -> list[chess.Move]:
    """The plan for the board, with what comes after its last move: what punishes it, or how it goes on."""
    last, moves = plan.steps[-1], [step.move for step in plan.steps]
    if plan.stopped or plan.end.is_game_over():
        return moves
    pv = explain._search(plan.end, explain.EXTEND_DEPTH)["pv"]
    follows = [last.move.uci(), *explain._line(plan.end, pv, 2 * explain.AHEAD)]
    follows = explain._told(last.before, follows, asked=False, quiet=plan.wrong is None)
    return [*moves[:-1], *map(chess.Move.from_uci, follows)][: practice.MAX_LINE]


def shown(plan: Plan, voice: facts.Voice) -> dict:
    """The same as `show_line` takes it: a few words beside every move, and its drawn moves as arrows."""
    start = plan.steps[0].before
    b, sans, notes = start.copy(stack=False), [], []
    for played in line(plan):
        sans.append(b.san(played))
        notes.append(_note(b, played, voice))
        b.push(played)
    arrows = [
        {"from": chess.square_name(step.move.from_square), "to": chess.square_name(step.move.to_square),
         "tone": "bad" if step.label in commentary.BAD else "good"}
        for step in plan.drawn
    ]  # fmt: skip
    return {"fen": start.fen(), "line": sans, "notes": notes, "caption": _caption(plan, voice), "arrows": arrows}


def _caption(plan: Plan, voice: facts.Voice) -> str:
    whose = facts.capital(voice.whose((plan.drawn or plan.steps)[0].before.turn))
    if wrong := plan.wrong:
        return f"{whose} plan goes wrong with {_named(wrong)}."
    if plan.end.is_checkmate():
        return f"{whose} plan ends in checkmate."
    if plan.stopped:
        return f"After {_named(plan.steps[-1])} there is no {plan.stopped} any more."
    return f"{whose} plan against the best replies."


def _named(step: Step) -> str:
    return numbered(step.before.fen(), [step.move.uci()])


def _note(b: chess.Board, played: chess.Move, voice: facts.Voice) -> str:
    said = facts.capital(facts.move(b, played, voice))
    while len(said) >= practice.MAX_NOTE and " and " in said:
        said = said.rpartition(" and ")[0]
    return f"{said}."[: practice.MAX_NOTE]


def _settled(plan: Plan) -> list[str]:
    """The moves up to where the material may be counted: the plan can end in the middle of a trade."""
    moves = [played.uci() for played in line(plan)]
    points = exchange.settled(plan.steps[0].before, moves)
    first = [ply for ply, _ in points if ply >= len(plan.steps)]
    return moves[: first[0]] if first else [step.move.uci() for step in plan.steps]

"""Answers that need no model.

"Why is 14.Rhe1 bad?" and "so who is better?" have one right answer, and `explain_move` has worked it out and put it
in words. A small model that is asked to say it again often adds a wrong reason of its own. So a plain question gets
those words at once, and everything else goes to the model, which has the same facts to go by.
"""

import re
from collections.abc import Sequence

import chess

from chess_coach import events, exchange
from chess_coach.coach import facts, stands
from chess_coach.coach.facts import look_for
from chess_coach.coach.first import CLUE, LINE, in_trouble

LONGEST = 30  # words: a longer question asks for more than one thing

# For a player who writes that they do not want to live. It is said the same way every time, by code, and never left to
# a model. Lifeline is Australia's; the page after it lists a line for every country.
CARE = (
    "That matters far more than any chess, and I'm glad you said it. Please talk to someone now: a person you trust, "
    "or a crisis line. In Australia, Lifeline is on 13 11 14 at any hour, and findahelpline.com has a number for every "
    "other country. If you are in danger right now, call your local emergency number."
)

# Asks for a way of thinking, a hint or a lesson, which is the model's work.
_OPEN = re.compile(
    r"\b(?:clue|hint|explain|teach|plan|idea|in general|always|usually|remember|detail|lesson|understand|mean)\b"
    r"|\bpuzzles?\b|\bhow (?:do|can|would|does) i\b", re.I
)  # fmt: skip
_HOW_TO = re.compile(r"\b(?:explain|teach|plan|detail|lesson|how (?:do|can|would) i)\b", re.I)
_WHY = re.compile(
    r"\bwhy\b|\bwrong with\b|\bwhat'?s wrong\b|\binstead\b|\b(?:good|bad|fine|mistake|blunder|inaccuracy)\b"
    r"|\bwhat (?:if|about)\b|\bhow about\b|\bcan'?t i\b|\bcould i\b|\bworks?\b", re.I
)  # fmt: skip
_REASON = re.compile(r"\bwhy\b|\bpoint\b|\bsense\b", re.I)
_STILL_WHY = re.compile(
    r"\bwhy (?:was|is|were) (?:that|it|this)(?: one| move)?\b.*\b(?:bad|wrong|mistake|blunder|losing)\b", re.I
)
_THEY_CAN = re.compile(
    r"\b(?:can|can'?t|cannot|could|couldn'?t) (?:they|he|she|white|black)\b|\bwhat if (?:they|he|she|white|black)\b"
    r"|\b(?:they|he|she|white|black) (?:can|could) just\b", re.I
)  # fmt: skip
# Asks for something to be made, which is not answered with what the player gets wrong.
_MAKE = re.compile(r"\bpuzzles?\b|\ba set\b|\b(?:make|give|build|set) me\b|\btrain me\b", re.I)
_VERSUS = re.compile(
    r"\bbetter than\b|\bworse than\b|\bor\b|\bversus\b|\bvs\b|\bcompare|\bwhich (?:\w+ ){0,3}(?:better|best)\b", re.I
)
_LOOKED_FOR = re.compile(
    r"\blook(?:ed|ing)? for\b|\bshould i have seen\b|\bhow (?:could|should) i have (?:seen|spotted|known)\b"
    r"|\bhow (?:was|am) i (?:meant|supposed) to (?:see|spot|know|find)\b",
    re.I,
)

# A move they have played and lost by, and a move they think of playing. Each has one answer when the move is bad.
_WENT_WRONG = re.compile(
    r"\bwhy\b|\bwhat (?:just )?happened\b|\bwhat did i do\b|\b(?:go|went|gone|did i do|what'?s|is|was) wrong\b"
    r"|\bblunder\b|\bmistake\b|\bbad\b|\blos(?:e|t|ing)\b|\bonly drew\b", re.I
)  # fmt: skip
_SHALL_I = re.compile(
    r"\b(?:should|shall|can|could|do) i\b|\bi (?:just )?(?:take|play|go|push|castle)\b.*\bright\b"
    r"|\bstill (?:take|play)\b|\b(?:serious|good|ok|okay|sound|playable|possible|worth)\b", re.I
)  # fmt: skip
_WANTS_MORE = re.compile(
    r"\b(?:clue|hint|explain|teach|plan|lesson|puzzles?|find me|show me|in general|always|usually|never|which)\b"
    r"|\bhow (?:do|can|would|does|should) i\b|\bstop\b|\bresign\b|\boffer\b|\bgames\b|\bkeep\b", re.I
)  # fmt: skip
_TWO = re.compile(r"\b(?:better|worse) than\b|\bor\b|\bcompare", re.I)

_WORST = re.compile(r"\b(?:worst|mistakes?|wrong|cost|bad)\b", re.I)
_BACK = re.compile(r"\b(?:take|capture|win) (?:it |that )?back\b|\brecapture\b", re.I)
_LEFT = re.compile(
    r"\bwho has more\b|\bwhat'?s left\b|\bwhat (?:do|have) (?:i|they|we) (?:have|got) left\b|\bwho is up\b", re.I
)
_LOSE = re.compile(r"\bwhat (?:do|did|would) (?:i|they) (?:lose|win|get)\b|\bhow much (?:do|did|would) i\b", re.I)
_NEXT = re.compile(r"\bhappens? (?:next|after)\b|\bshow me the (?:moves|line)\b|\bthen what\b|\bcomes next\b", re.I)
_BEST = re.compile(
    r"\b(?:best|better|right|correct) move\b|\bwhat should i have (?:done|played)\b|\bwhat (?:to|do i) play instead\b",
    re.I,
)


def answer(
    question: str, fresh: list[dict], earlier: Sequence[dict] = (), opening: str = "", here: stands.Here | None = None
) -> str | None:
    """The whole answer in ready words, or None when the question is one for the model.

    `fresh` are the moves explained for this question, `earlier` those explained before it, and `opening` is how a
    played-on game went, what the app said of the move that ended the puzzle on the board, or a clue to it (`first.py`).
    `here` is the position they see, where that is known: an earlier move says nothing of how another one stands."""
    if in_trouble(question):
        return CARE
    question = LINE.sub(" ", question)
    if len(question.split()) > LONGEST:
        return None
    if CLUE.search(question):
        return opening or None
    if _OPEN.search(question):
        return None
    if opening:
        return _played_on(question, fresh, opening)
    if len(fresh) == 2:
        wrong, other = fresh
        if _VERSUS.search(question) or not _is_better(other, wrong):
            return _versus(question, other, wrong)
        fresh = [wrong]  # the better move is on the board, and the answer about the wrong one names it
    told = fresh[-1] if fresh else earlier[-1] if earlier else None
    if here and not fresh and stands.asked(question) and not (told and stands.was_told(told, here.screen, question)):
        return here.stands or None
    if told is None:
        return None
    if _BACK.search(question):
        return None if "opponent" in told["by"] else _taken_back(told)  # the reply to their move is the player's own
    if not fresh:
        told = _with_a_reason(told, earlier)
        return _why_again(question, told) or _how_to_see_it(question, told) or _field(question, told)
    if _BEST.search(question):
        return _one(question, told, _checks_told(earlier))  # why the one was bad belongs to it
    return (
        _they_can(question, told) or _field(question, told) or _one(question, told, _checks_told(earlier))
        or verdict(question, fresh, earlier)
    )  # fmt: skip


def verdict(question: str, fresh: Sequence[dict], earlier: Sequence[dict] = ()) -> str | None:
    """What is wrong with the one bad move of theirs that was explained for this question, whoever asked for that: a
    model that looked the move up itself has nothing true to add to it."""
    bad = [t for t in fresh if t["label"] in ("Inaccuracy", "Mistake", "Blunder") and "opponent" not in t["by"]]
    if len({t["move"] for t in bad}) != 1 or not isinstance(bad[-1].get("better"), dict):
        return None
    told, question = bad[-1], LINE.sub(" ", question)
    if len(question.split()) > LONGEST or _WANTS_MORE.search(question) or _TWO.search(question):
        return None
    if not facts.says_something(told["why"]):
        return None
    check = told.get("next_time") or ""
    check = f" {check}" if check and check not in _checks_told(earlier) else ""
    if not _WENT_WRONG.search(question) and _SHALL_I.search(question):
        return f"No. {facts.not_yet(told['answer'])}{check}"
    return told["answer"] + check if _WENT_WRONG.search(question) or "??" in question else None


def _checks_told(earlier: Sequence[dict]) -> str:
    return " ".join(told.get("next_time") or "" for told in earlier)


def about_a_sacrifice(question: str, results: Sequence[dict], fresh: list[dict]) -> str | None:
    """Why it works to give something up: what follows when it is taken, and when it is not. When the move is not
    brilliant, that comes first only for a player who asked for it by that name."""
    found = next((r for r in reversed(results) if "why_it_is_hard_to_see" in r), None)
    if found is None or len(question.split()) > LONGEST or _OPEN.search(question):
        return None
    if found["brilliant"]:
        return found["answer"]
    return f"{found['answer']} {fresh[-1]['answer']}" if fresh and "brilliant" in question.lower() else None


def about_the_player(question: str, results: Sequence[dict], said: Sequence[str] = ()) -> str | None:
    """What to work on, or the game they threw away: the tool has worked it out and says it in `answer`. `said` is
    what they were told before, so that nobody reads the same numbers twice."""
    found = next((r for r in results if ("patterns" in r or "worst" in r) and r.get("answer")), None)
    if found is None or len(question.split()) > LONGEST or _HOW_TO.search(question) or _MAKE.search(question):
        return None
    if "patterns" not in found:
        return found["answer"]
    again = any(found["answer"] in s for s in said)
    out = found["patterns"][0]["habit"] if again else found["answer"]
    left = f" Last time we left this to check: {checks[0]['text']}" if (checks := found.get("open_checks")) else ""
    return f"{out}{left} Ask me for puzzles on it and I will make you a set."


def _with_a_reason(told: dict, earlier: Sequence[dict]) -> dict:
    """The same better move can have been explained against another move, where there was more to say for it."""
    better = told.get("better")
    if not isinstance(better, dict) or better["why"]:
        return told
    for other in reversed(earlier):
        same = other.get("better")
        if other["position"] != told["position"] or not isinstance(same, dict):
            continue
        if same["why"] and same["move"] == better["move"]:
            return told | {"better": same}
    return told


def _they_can(question: str, told: dict) -> str | None:
    if not _THEY_CAN.search(question) or not told["by"].endswith("the opponent"):
        return None
    back = _takes_back(told)
    if told["label"] not in ("Inaccuracy", "Mistake", "Blunder"):
        said, back = f". {told['in_short']}", ""
    elif re.search(r" is an? \w+\.$", told["in_short"]):  # nothing to say about it but its label
        said = ", but it does not help them."
        back = back or _still(told)
    else:
        said = f", but {told['in_short']}"
    return " ".join(x for x in (f"They can{said}", back, told["now"]) if x)


def _takes_back(told: dict) -> str:
    """`15...fxe6 takes back.` when the reply does, and nothing before it has said so."""
    square = told["move"].rstrip("+#")[-2:]
    if "x" not in told["move"] or len(told["what_follows"]) < 2:
        return ""
    reply = told["what_follows"][1].partition(":")[0]
    return f"{reply} takes back." if f"x{square}" in reply and " lets " not in told["in_short"] else ""


def _still(told: dict) -> str:
    """The count, for a move that changes nothing about it."""
    same = re.match(r"(.+)\. The count does not change: (.+)", told["count"])
    return f"{same[1]}, and {same[2].replace(' are ', ' are still ', 1)}" if same else ""


def _one(question: str, told: dict, said: str = "") -> str | None:
    """The whole of it, with what to look at next time, unless `said` before this has that already."""
    if not (_WHY.search(question) or _BEST.search(question)):
        return None
    if _REASON.search(question) and not facts.says_something(told["why"]):
        return None  # that it is the best move does not say why
    check = told.get("next_time")
    return told["answer"] if check is None or check in said else f"{told['answer']} {check}"


def _why_again(question: str, told: dict) -> str | None:
    """They were told what was wrong and ask again, so this time move by move."""
    if not _STILL_WHY.search(question) or told["label"] not in ("Inaccuracy", "Mistake", "Blunder"):
        return None
    return " ".join(x for x in (*_captures(told), told["count"], look_for(told)) if x)


def _how_to_see_it(question: str, told: dict) -> str | None:
    """The check that finds it, and what it finds, for a player who has been told already what was wrong."""
    if not _LOOKED_FOR.search(question) or told["label"] not in ("Inaccuracy", "Mistake", "Blunder"):
        return None
    check = look_for(told)
    if not check or (told["why"] or "").startswith("Misses"):
        return check or None
    return f"{check} Here that finds {told['what_follows'][1].partition(':')[0]}."


def _field(question: str, told: dict) -> str | None:
    """A question about the move just explained, answered by the field that holds it."""
    if stands.asked(question):
        who = told["who_is_better"]
        if told["label"] == "Best":
            return who  # the best move changes nothing about it, and they may not have asked about one
        return f"After {told['move']}, {who[0].lower()}{who[1:]}"
    if _LEFT.search(question):
        have = told["at_the_end"]
        return f"At the end of that line, {have[0].lower()}{have[1:]}."
    if _LOSE.search(question):
        return " ".join([*_captures(told), told["count"]])
    if _NEXT.search(question):
        return f"{_moves(told['what_follows'])}. {told['count']}"
    if _BEST.search(question):
        better = told.get("better")
        if better is None:
            return f"{told['move']} was the best move."
        return _what_it_does(better) if isinstance(better, dict) else None  # words: they are still solving it
    return None


def _captures(told: dict) -> list[str]:
    """`14...hxg5 takes your knight on g5.` for the captures of a line, when they are few enough to follow."""
    takes = [(m[1], m[2]) for step in told["what_follows"] if (m := re.match(r"(\S+): .*?\b(takes .*?)(?:,|$)", step))]
    return [f"{move} {does}." for move, does in takes] if len(takes) <= 3 else []


def _what_it_does(better: dict) -> str:
    """Why the better move was better, and what it does on the board when that does not say so."""
    does = re.search(r"\b(?:takes|attacks|protects|threatens) .*", better["what_follows"][0].partition(": ")[2])
    said = better["in_short"]
    return said if does is None or does[0].split()[0] in said else f"{said} It {does[0]}."


def _moves(follows: list[str]) -> str:
    """`37.Rb1 e4 38.Rb8+ Kg7` from what each move does."""
    out: list[str] = []
    for step in follows:
        move = step.partition(":")[0]
        out.append(move.partition("...")[2] if out and "..." in move else move)
    return " ".join(out)


def _taken_back(told: dict) -> str | None:
    """Why the player cannot, or should not, take back. What taking back runs into is worked out on the board: a line
    that goes on without it does not say why."""
    follows = told["what_follows"]
    if len(follows) < 2:
        return None
    reply, _, does = follows[1].partition(": ")
    if " takes " not in does:
        said = _if_they_take(told, reply) or _taken_later(told)
        return said or f"Nothing was taken, so there is nothing to take back. After {reply}, {does}."
    square = reply.rstrip("+#")[-2:]
    back = next((s for s in follows[2:3] if "x" + square in s.partition(":")[0]), None)
    if back is not None:
        return f"You can: {back.partition(':')[0]} takes back. {told['count']}"
    board, moved = _after(told, reply)
    return _taking_back(board, board, moved.to_square)


def _after(told: dict, reply: str) -> tuple[chess.Board, chess.Move]:
    """The board after the move and its reply, and the reply."""
    board = chess.Board(told["position"])
    for san in (told["move"], reply):
        moved = board.push_san(san.split(".")[-1])
    return board, moved


def _taking_back(start: chess.Board, board: chess.Board, square: chess.Square, taken: str = "") -> str | None:
    """What it costs the player, who is to move on `board`, to take back on `square`: counted from `start`, after
    `taken`, their capture there. None when it costs nothing: Stockfish then has another reason not to, which has to
    be looked up."""
    mover, played = board.turn, [taken] if taken else []
    board = board.copy(stack=False)
    take = _cheapest(board, square)
    if take is None:
        return f"Nothing of yours can take back{f' if they play {taken}' if taken else ''}."
    while take:
        played.append(board.san(take))
        board.push(take)
        take = _cheapest(board, square) if events._exchange_gain(board.copy(stack=False), square) > 0 else None
    if exchange.balance(board, mover) >= exchange.balance(start, mover):
        return None
    won = exchange.haul(start, board, not mover)
    return f"You can take back, but it costs you: after {', '.join(played[:-1])} and {played[-1]}, they win {won}."


def _cheapest(board: chess.Board, square: chess.Square) -> chess.Move | None:
    """The capture on a square with the piece that is worth least."""
    takes = [m for m in board.legal_moves if m.to_square == square and board.is_capture(m)]
    return min(takes, key=lambda m: board.piece_type_at(m.from_square) or 0, default=None)


def _if_they_take(told: dict, reply: str) -> str | None:
    """The reply attacks something of the player's, and they ask why they cannot let it be taken and take back. The
    piece that moved comes first, then the dearest."""
    board, moved = _after(told, reply)
    if board.is_check():
        return None
    start, went_to = board.copy(stack=False), board.move_stack[0].to_square
    board.push(chess.Move.null())
    takes = [m for m in board.legal_moves if m.from_square == moved.to_square and board.is_capture(m)]
    for take in sorted(takes, key=lambda m: (m.to_square != went_to, -(board.piece_type_at(m.to_square) or 0))):
        then = board.copy(stack=False)
        then.push(take)
        if said := _taking_back(start, then, take.to_square, board.san(take)):
            return said
    return None


def _taken_later(told: dict) -> str | None:
    """The first thing of the player's that the line takes, and whether the line takes back."""
    follows = told["what_follows"]
    i = next((i for i in range(3, len(follows), 2) if " takes " in follows[i]), None)
    if i is None:
        return None
    move, _, does = follows[i].partition(": ")
    square = move.rstrip("+#")[-2:]
    back = next((s.partition(":")[0] for s in follows[i + 1 : i + 2] if f"x{square}" in s.partition(":")[0]), None)
    return f"{move} comes later: {does}. {f'{back} takes back. ' if back else ''}{told['count']}"


def _is_better(other: dict, wrong: dict) -> bool:
    better = wrong.get("better")
    return wrong["position"] == other["position"] and isinstance(better, dict) and better["move"] == other["move"]


_HAS = re.compile(r"(?:(?:You|They) have|It is) (?:\d+%|mate in \d+)(?: for \w+)?")


def _leaves(asked: dict, other: dict) -> str:
    """`You have 54% after 6.d4, and 41% after 6.Bxc6.` for somebody who is told numbers, and "" for everybody else."""
    a, b = (_HAS.match(told["who_is_better"]) for told in (asked, other))
    if a is None or b is None:
        return ""
    then = b[0].removeprefix("You have ") if a[0][:8] == b[0][:8] == "You have" else f"{b[0][0].lower()}{b[0][1:]}"
    return f"{a[0]} after {asked['move']}, and {then} after {other['move']}."


def _versus(question: str, asked: dict, other: dict) -> str | None:
    if not _VERSUS.search(question) or asked["position"] != other["position"]:
        return None
    a, b = asked["win_chance_after"], other["win_chance_after"]
    # The numbers told after it are the player's own, and a better move of the other side leaves them less.
    whom = " for them" if "opponent" in asked["by"] else ""
    if abs(a - b) < 3:
        out = ["There is little between them."]
    elif re.search(r"\bbetter than\b", question, re.I):
        out = [f"Yes, {asked['move']} is better{whom}." if a > b else f"No, {asked['move']} is worse{whom}."]
    else:
        out = [f"{(asked if a > b else other)['move']} is better{whom}."]
    out += [_leaves(asked, other), asked["in_short"], other["in_short"]]
    better = [b for b in (asked.get("better"), other.get("better")) if isinstance(b, dict)]
    best = next((b for b in better if b["why"]), better[0] if better else None)
    if best and best["move"] not in (asked["move"], other["move"]):
        out.append(best["in_short"].replace(" was better:", f" was better{whom} than both:", 1))
    return " ".join(part for part in out if part)


def _played_on(question: str, fresh: list[dict], opening: str) -> str:
    looked = _LOOKED_FOR.search(question)
    if not fresh:
        opening = opening.removeprefix("You did well: ") if _WORST.search(question) else opening
        return f"{opening[0].upper()}{opening[1:]}{' There was nothing you had to spot.' if looked else ''}"
    told, *best = fresh
    better = told.get("better")
    if best and (best[0]["move"] == told["move"] or not isinstance(better, dict)):
        return opening  # Stockfish finds nothing better this time, and that would only confuse
    said = re.sub(rf"^{re.escape(told['move'])} is (?:an? \w+|fine)\. ", "", told["answer"])  # how good it was is said
    said = re.sub(rf"^{re.escape(told['move'])} ", "It ", said)
    if best and best[0]["move"] not in said:
        said += f" {better['in_short']}"
    return f"{opening} {said} {look_for(told)}" if looked else f"{opening} {said}"

"""Answers that need no model.

"Why is 14.Rhe1 bad?" and "so who is better?" have one right answer, and `explain_move` has worked it out and put it
in words. A small model that is asked to say it again often adds a wrong reason of its own. So a plain question gets
those words at once, and everything else goes to the model, which has the same facts to go by.
"""

import re

from chess_coach.coach.first import LINE

LONGEST = 30  # words: a longer question asks for more than one thing

# Asks for a way of thinking, a hint or a lesson, which is the model's work.
_OPEN = re.compile(
    r"\b(?:clue|hint|explain|teach|plan|idea|in general|always|usually|remember|detail|lesson|understand|mean)\b"
    r"|\bpuzzles?\b|\bhow (?:do|can|would|does) i\b", re.I
)  # fmt: skip
_WHY = re.compile(
    r"\bwhy\b|\bwrong with\b|\bwhat'?s wrong\b|\binstead\b|\b(?:good|bad|fine|mistake|blunder|inaccuracy)\b"
    r"|\bwhat (?:if|about)\b|\bhow about\b|\bcan'?t i\b|\bcould i\b|\bworks?\b", re.I
)  # fmt: skip
_THEY_CAN = re.compile(
    r"\b(?:can|can'?t|cannot|could|couldn'?t) (?:they|he|she|white|black)\b|\bwhat if (?:they|he|she|white|black)\b"
    r"|\b(?:they|he|she|white|black) (?:can|could) just\b", re.I
)  # fmt: skip
_VERSUS = re.compile(r"\bbetter than\b|\bworse than\b|\bor\b|\bversus\b|\bvs\b|\bcompare", re.I)
_LOOKED_FOR = re.compile(
    r"\blook(?:ed|ing)? for\b|\bshould i have seen\b|\bhow (?:could|should) i have (?:seen|spotted|known)\b", re.I
)

_BACK = re.compile(r"\b(?:take|capture|win) (?:it |that )?back\b|\brecapture\b", re.I)
_WHO = re.compile(
    r"\bwho(?:'?s| is)? (?:\w+ )?(?:better|winning|ahead)\b|\bam i (?:\w+ )?(?:better|winning|losing|worse)\b", re.I
)
_LEFT = re.compile(
    r"\bwho has more\b|\bwhat'?s left\b|\bwhat (?:do|have) (?:i|they|we) (?:have|got) left\b|\bwho is up\b", re.I
)
_LOSE = re.compile(r"\bwhat (?:do|did|would) (?:i|they) (?:lose|win|get)\b|\bhow much (?:do|did|would) i\b", re.I)
_NEXT = re.compile(r"\bhappens? (?:next|after)\b|\bshow me the (?:moves|line)\b|\bthen what\b|\bcomes next\b", re.I)
_BEST = re.compile(
    r"\b(?:best|better|right|correct) move\b|\bwhat should i have (?:done|played)\b|\bwhat (?:to|do i) play instead\b",
    re.I,
)


def answer(question: str, fresh: list[dict], before: dict | None = None, opening: str = "") -> str | None:
    """The whole answer in ready words, or None when the question is one for the model.

    `fresh` are the moves explained for this question, `before` is the last one explained for an earlier one, and
    `opening` is how a played-on game went (`first.opening`)."""
    question = LINE.sub(" ", question)
    if len(question.split()) > LONGEST or _OPEN.search(question):
        return None
    if opening:
        return _played_on(question, fresh, opening)
    if len(fresh) == 2:
        return _versus(question, *reversed(fresh))
    told = fresh[-1] if fresh else before
    if told is None:
        return None
    if _BACK.search(question):
        return _taken_back(told)
    if not fresh:
        return _field(question, told)
    if _BEST.search(question):
        return _one(question, told)  # why the one was bad belongs to it
    return _they_can(question, told) or _field(question, told) or _one(question, told)


def _they_can(question: str, told: dict) -> str | None:
    if not _THEY_CAN.search(question) or not told["by"].endswith("the opponent"):
        return None
    if told["label"] not in ("Inaccuracy", "Mistake", "Blunder"):
        said = f". {told['in_short']}"
    elif re.search(r" is an? \w+\.$", told["in_short"]):  # nothing to say about it but its label
        said = ", but it does not help them."
    else:
        said = f", but {told['in_short']}"
    return f"They can{said} {told['now']}"


def _one(question: str, told: dict) -> str | None:
    if not (_WHY.search(question) or _BEST.search(question)):
        return None
    return f"{told['answer']} {_look_for(told)}" if _LOOKED_FOR.search(question) else told["answer"]


def _field(question: str, told: dict) -> str | None:
    """A question about the move just explained, answered by the field that holds it."""
    if _WHO.search(question):
        who = told["who_is_better"]
        return f"After {told['move']}, {who[0].lower()}{who[1:]}"
    if _LEFT.search(question):
        have = told["at_the_end"]
        return f"At the end of that line, {have[0].lower()}{have[1:]}."
    if _LOSE.search(question):
        return told["count"]
    if _NEXT.search(question):
        return f"{_moves(told['what_follows'])}. {told['count']}"
    if _BEST.search(question):
        better = told.get("better")
        if better is None:
            return f"{told['move']} was the best move."
        return better["in_short"] if isinstance(better, dict) else None  # words: they are still solving it
    return None


def _moves(follows: list[str]) -> str:
    """`37.Rb1 e4 38.Rb8+ Kg7` from what each move does."""
    out: list[str] = []
    for step in follows:
        move = step.partition(":")[0]
        out.append(move.partition("...")[2] if out and "..." in move else move)
    return " ".join(out)


def _taken_back(told: dict) -> str | None:
    follows = told["what_follows"]
    if len(follows) < 2:
        return None
    reply, _, does = follows[1].partition(": ")
    if " takes " not in does:
        return f"Nothing was taken, so there is nothing to take back. After {reply}, {does}."
    square = reply.rstrip("+#")[-2:]
    back = next((s for s in follows[2:3] if "x" + square in s.partition(":")[0]), None)
    if back is None:
        return None  # what taking back would run into has to be looked up
    return f"You can: {back.partition(':')[0]} takes back. {told['count']}"


def _versus(question: str, asked: dict, other: dict) -> str | None:
    if not _VERSUS.search(question) or asked["position"] != other["position"]:
        return None
    a, b = asked["win_chance_after"], other["win_chance_after"]
    if abs(a - b) < 3:
        out = ["There is little between them."]
    elif re.search(r"\bbetter than\b", question, re.I):
        out = [f"Yes, {asked['move']} is better." if a > b else f"No, {asked['move']} is worse."]
    else:
        out = [f"{(asked if a > b else other)['move']} is better."]
    out += [asked["in_short"], other["in_short"]]
    best = asked.get("better") or other.get("better")
    if isinstance(best, dict) and best["move"] not in (asked["move"], other["move"]):
        out.append(best["in_short"].replace(" was better:", " was better than both:", 1))
    return " ".join(out)


def _played_on(question: str, fresh: list[dict], opening: str) -> str:
    if not fresh:
        return opening
    told = fresh[-1]
    said = re.sub(rf"^{re.escape(told['move'])} (?!is )", "It ", told["answer"])
    return f"{opening} {said} {_look_for(told)}" if _LOOKED_FOR.search(question) else f"{opening} {said}"


def _look_for(told: dict) -> str:
    """The one check that would have found it, from what the reply is."""
    if (told["why"] or "").startswith("Misses"):
        return "Before you move, look at every check and capture you have."
    if len(told["what_follows"]) < 2:
        return ""
    reply = told["what_follows"][1].partition(":")[0]
    if "+" in reply or "#" in reply:
        return "Before you move, look at every check they have."
    if "x" in reply:
        return "Before you move, look at everything they can take."
    return "Before you move, ask what their next move could attack."

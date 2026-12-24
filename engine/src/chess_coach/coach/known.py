"""Questions that have one checked answer, which the player gets word for word.

The notes hold what people ask and what to say to it (`## Asked`, and the opening words of a note that has none). A
small model that reads the right note and words the answer itself still gets about one in seven wrong, and it often
reads the wrong note. Here it does the one thing it is good at: it says which question this is, by its number. Code
says the answer, so that nothing false can be added to it.

A true answer to a question close by is no answer: on questions these were not written for, four in ten left out what
was asked ("is that cheating?"). So the model is asked once more, whether this answer says it. When it does not, the
coach words its own, with the note before it. On 139 answers that were judged it kept 121 of the 130 that answered,
and caught 5 of the 9 that did not.

Those are two calls, of 1.1 seconds together. So Jev (`jev.py`) is asked first, about every question with a checked
answer in the notes nearest to the message, and where it is sure the two are not made (`sure_of`). Of 252 first
messages it was sure of 159, and 229 came out right, against 226 with the two calls alone.

In the middle of a conversation the same true words are often the wrong ones: "so it's like a lawnmower" got the text on
two rooks again. There the player gets a checked answer only when Jev is sure of it and it was not said before.
Everything else goes to the coach with the notes that answer it (`streams.py`), and it words them for this moment. Of
206 such messages Jev was sure of 38, and all 38 answers were right. The two calls are only made there without Jev.
"""

import asyncio
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from functools import lru_cache

import httpx

from chess_coach import harness, knowledge, notesearch
from chess_coach.coach import jev

CHOOSE = harness.step("choose")
SURE = CHOOSE.share("sure of the checked answer")
NONE = CHOOSE.share("no checked answer")
YES = CHOOSE.share("a plain yes")
NOTES = CHOOSE.count("notes with checked answers")
FITS = CHOOSE.words("does the checked answer fit")
SAME = CHOOSE.words("is it the known question")
ENGLISH = CHOOSE.words("is it English")
_RULES = CHOOSE.words("which checked answer")
COVERS = CHOOSE.words("does the answer say it")
MOST = CHOOSE.count("checked answers")
LONGEST = CHOOSE.count("words of a plain question")
THINKING = CHOOSE.count("thinking of the slower model")
PATIENCE = CHOOSE.number("patience for the slower model")  # seconds
ON_THE_BOARD = "A position is on the board beside the chat."

MAX_TOKENS = 16  # of the reply: a number or two
MOST_WORDS = 48  # of a note's opening, where the note has no questions of its own
NOT_ASKED = ("first-steps", "openings")  # lessons, and the openings: the model tells those with the moves on the board

_SENTENCE = re.compile(r'(?<=[.!?])(?<!\.\.\.)\s+(?=[A-Z"0-9])')
_WHO = "people"


@dataclass(frozen=True)
class Known:
    question: str
    answer: str
    note: str  # its id


def _opening(note: knowledge.Note) -> str:
    """The first sentences of a note, as many as make an answer."""
    out: list[str] = []
    for sentence in _SENTENCE.split(" ".join(note.text.split())):
        if out and len(" ".join([*out, sentence]).split()) > MOST_WORDS:
            break
        out.append(sentence)
    return " ".join(out)


@lru_cache(maxsize=1)
def questions() -> tuple[Known, ...]:
    """Every question with a checked answer. Its number is its place, from 1."""
    out = []
    for note in knowledge.notes().values():
        out += [Known(q, a, note.id) for q, a in note.asked]
        if not note.asked and note.topic not in NOT_ASKED:
            out.append(Known(f"{'Who is' if note.topic == _WHO else 'What is'} {note.title}?", _opening(note), note.id))
    return tuple(out)


async def sure_of(
    question: str, before: tuple[str, str] | None = None, *, said: Sequence[str] = (), on_the_board: bool = False,
    http: httpx.AsyncClient | None = None,
) -> list[Known] | None:  # fmt: skip
    """The question they ask, as far as Jev is sure: that one, whose answer then says what they want to know, or an
    empty list when none is to be said as it stands. None when the slower model has to say: when Jev is not there, or is
    not sure of a first message. `before` is what they asked last and were told, and `said` all that the coach has said
    so far."""
    if not jev.enabled():
        return None
    near = await asyncio.to_thread(_near, question)
    about = {"player_wrote_before": before[0], "coach_said": before[1]} if before else {}
    about |= {"player_wrote": question} | ({"on_the_board": ON_THE_BOARD} if on_the_board else {})
    asks = {"english": jev.question(ENGLISH)}
    for n, k in enumerate(near):
        asks[f"fits:{n}"] = jev.question(FITS, answers_the_question=k.question, answer=k.answer)
        asks[f"same:{n}"] = jev.question(SAME, known_question=k.question)
    told = await jev.decide(about, asks, what="which known question it is", http=http)
    if told.failed:
        return None
    if before is None:
        return _settled(near, told.yes)
    return [k for k in _settled(near, told.yes) or [] if is_new(k.answer, [*said, before[1]])]


def is_new(answer: str, said: Sequence[str]) -> bool:
    """Whether the coach has not said this answer in this conversation yet."""
    return not any(answer in text for text in said)


def _near(question: str) -> list[Known]:
    """The questions with a checked answer in the notes that the search by words finds for a message."""
    ids = {note.id for note in notesearch.search(question, limit=NOTES)}
    return [k for k in questions() if k.note in ids]


def _settled(near: list[Known], yes: Mapping[str, float]) -> list[Known] | None:
    if yes["english"] < YES:
        return None
    likely = [(yes[f"fits:{n}"] + yes[f"same:{n}"]) / 2 for n in range(len(near))]
    best = max(likely, default=0)
    if best < NONE:
        return []
    return [near[likely.index(best)]] if best >= SURE else None


@lru_cache(maxsize=1)
def instructions() -> str:
    """The same for everybody, so that the provider keeps it."""
    return f"{_RULES}\n\n" + "\n".join(f"{n}. {k.question}" for n, k in enumerate(questions(), 1))


def asked(question: str, before: tuple[str, str] | None = None, *, on_the_board: bool = False) -> str:
    """What the model gets to sort: the message, with the question and the answer before it, if there were any."""
    lines = [f"({ON_THE_BOARD})"] if on_the_board else []
    if before:
        lines += [f"They asked before: {before[0]}", f"The coach said: {before[1]}", "Now they write:"]
    return "\n".join([*lines, question])


def is_the_same(question: str, found: list[Known]) -> bool:
    """Whether they asked it in the very words that it stands in, as a button does. Then there is nothing to ask."""
    return len(found) == 1 and _plain(question) == _plain(found[0].question)


def _plain(text: str) -> str:
    return " ".join(re.findall(r"\w+", text.lower()))


def covers(question: str, before: tuple[str, str] | None, answer: str) -> list[dict]:
    """What the model gets to say whether an answer is one to what they wrote."""
    asks = f"What the player wrote:\n{asked(question, before)}\n\nThe answer from the book:\n{answer}"
    return [{"role": "system", "content": COVERS}, {"role": "user", "content": asks}]


def chosen(reply: str) -> tuple[list[Known], bool]:
    """The questions a reply names, and whether they were asked in English. None for 0, and for a reply that is no
    list of numbers."""
    numbers = re.findall(r"\d+", reply)
    if not re.fullmatch(r"[\d\s,.*]+", reply.strip()) or len(numbers) > MOST:
        return [], True
    known = questions()
    return [known[int(n) - 1] for n in dict.fromkeys(numbers) if 0 < int(n) <= len(known)], "*" not in reply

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
answer in the notes nearest to the message, and where it is sure the two are not made (`sure_of`). Of 362 made-up
messages it was sure of 207, and 329 came out right, against 321 with the two calls alone.
"""

import asyncio
import re
from collections.abc import Mapping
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
CLEAR = CHOOSE.words("is it clear by itself")
ON_THE_BOARD = "A position is on the board beside the chat."

MOST = 2  # answers to one message: "what's an elo. is 400 bad" asks two things
LONGEST = 60  # words of a message that may be a plain question; a longer one tells of something the coach has to read
MAX_TOKENS = 16  # of the reply: a number or two
THINKING = 800  # tokens to find out whether an answer covers the question: without any, it refused one good one in five
PATIENCE = 6.0  # seconds for the number; after that the coach goes on without it
MOST_WORDS = 48  # of a note's opening, where the note has no questions of its own
NOT_ASKED = ("first-steps", "openings")  # lessons, and the openings: the model tells those with the moves on the board

COVERS = """You are given what a player wrote to a chess coach, and an answer from a book. Would the player have what they asked for, if they got that answer and nothing else?

Look for what they want to know: yes or no, whether it is allowed, who, when, how many, which one, what to do, why. Every part of the question counts. The answer must say it, or it must follow from the answer at once.
- YES when the answer says it. It may say more, and in other words.
- NO when it is about the same subject and leaves open what they asked, or a part of it.
- NO when it answers another question, or for somebody else: another side, another piece, another opening, another level.

Reply with YES or NO and nothing else."""  # noqa: E501 - prose, one rule per line

_SENTENCE = re.compile(r'(?<=[.!?])(?<!\.\.\.)\s+(?=[A-Z"0-9])')
_WHO = "people"

_RULES = """You sort questions for a chess coach. Below are questions the coach has a checked answer to, each with its number.
Read what the player wrote, in any language and with any spelling, and say which of these questions it is.

- Reply with one number when the answer to that question is what the player needs. A complaint counts as the question behind it: "beaten in four moves again" asks how to stop that. Reply with two numbers, the more important first, only when they ask two things.
- Reply 0 when none of them is what they ask, or when it is only on the same subject.
- Reply 0 when they name an opening, a player or moves that the question does not name.
- Reply 0 when the coach has to look at something first: the board, a position, a certain move or game, or how this player plays.
- Reply 0 when they want something done: a lesson, puzzles, a game, something shown or changed.
- Reply 0 when a position is on the board and they ask about what happened in it, or why a move there got its name.
- Reply 0 when they are in the middle of a game and want help with it.
- Reply 0 when they answer the coach, or go on with what was said before in a way that these questions leave out.
- Reply 0 when they want the last answer again in other words, simpler, shorter or longer.
- Put a star behind the number when they do not write in English: 12*

Reply with the number and nothing else.

"""  # noqa: E501 - prose, one rule per line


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
    question: str, before: tuple[str, str] | None = None, *, on_the_board: bool = False,
    http: httpx.AsyncClient | None = None,
) -> list[Known] | None:  # fmt: skip
    """The question they ask, as far as Jev is sure: that one, whose answer then says what they want to know, or an
    empty list when it is none of them. None when Jev is not sure or not there, and the slower model has to say."""
    if not jev.enabled():
        return None
    near = await asyncio.to_thread(_near, question)
    about = {"player_wrote_before": before[0], "coach_said": before[1]} if before else {}
    about |= {"player_wrote": question} | ({"on_the_board": ON_THE_BOARD} if on_the_board else {})
    asks = {"english": jev.question(ENGLISH)} | ({"clear": jev.question(CLEAR)} if before else {})
    for n, k in enumerate(near):
        asks[f"fits:{n}"] = jev.question(FITS, answers_the_question=k.question, answer=k.answer)
        asks[f"same:{n}"] = jev.question(SAME, known_question=k.question)
    told = await jev.decide(about, asks, what="which known question it is", http=http)
    return None if told.failed else _settled(near, told.yes)


def _near(question: str) -> list[Known]:
    """The questions with a checked answer in the notes that the search by words finds for a message."""
    ids = {note.id for note in notesearch.search(question, limit=NOTES)}
    return [k for k in questions() if k.note in ids]


def _settled(near: list[Known], yes: Mapping[str, float]) -> list[Known] | None:
    if yes["english"] < YES or yes.get("clear", 1) < YES:
        return None
    likely = [(yes[f"fits:{n}"] + yes[f"same:{n}"]) / 2 for n in range(len(near))]
    best = max(likely, default=0)
    if best < NONE:
        return []
    return [near[likely.index(best)]] if best >= SURE else None


@lru_cache(maxsize=1)
def instructions() -> str:
    """The same for everybody, so that the provider keeps it."""
    return _RULES + "\n".join(f"{n}. {k.question}" for n, k in enumerate(questions(), 1))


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

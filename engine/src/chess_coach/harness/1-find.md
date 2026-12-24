---
---
# 1. Find

Look widely for whatever could help with the question.
A wrong passage among forty does no harm here, because the next step throws it out.
A right one that is missing cannot be got back.

**Gets:** what the player wrote, the question and the answer before it, and the position on the board.

**Does:** looks in three ways, each by itself, and adds up the places they give.

- By words: the search over the notes, and the words of every passage on the shelf.
- By meaning: a small model turns the question into numbers, and the passages with the nearest numbers are taken.
- By position: whatever is about the very position on the board.

A question that goes on from the last one ("and if he takes?") is looked for twice, alone and with that one in front.

**Hands on:** a list of passages, best first, each with its place in every way that found it.

**You see that it worked** when the passage that answers is somewhere in the list of `chess-coach traces <n>`, taken or not.

**When it cannot work:** without the numbers for the meaning it goes by words and position, and without a shelf by the words of the notes.
It never stops an answer.

## Still in the code

- `shelf.finding.DEEP`: how many places each way gives
- `shelf.finding.SMOOTH`: how little the first places count for more than the next ones
- `shelf.finding.PER_NOTE`: how many passages of one note the search over the notes brings in
- `shelf.vectors.MODEL`: who turns a text into numbers
- `shelf.vectors.DIMENSIONS`: how many numbers are kept of each text
- `shelf.vectors.ASKED`: the words before the question, for that model
- `shelf.vectors.PATIENCE`: how many seconds it may take
- `shelf.passages.MOST_WORDS`: how long a passage is at the most

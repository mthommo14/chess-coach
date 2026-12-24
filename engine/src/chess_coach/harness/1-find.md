---
deep: 100       # places that each way gives
words: 0.5      # what a place counts for by words
meaning: 1      # by meaning
position: 1     # by position
smooth: 20      # a place counts 1 / (smooth + place): with more, the first places stand out less
of one note: 3  # passages of one note that the search over the notes may bring in
wait: 2         # seconds that a question may wait for its numbers
model: qwen/qwen3-embedding-8b  # who turns a text into numbers
numbers: 1024   # how many of them are kept
longest: 220    # words in one passage at the most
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

After a change of `model`, `numbers` or `longest`, `chess-coach shelf build` has to run again.
Without that, another `model` or other `numbers` leave only the words and the position.
`python -m evals.finding` says how often the right passage is found.

## Words: a question

Before the question goes to the small model.
The passages go to it as they are.

```
Instruct: Given what a player wrote to a chess coach, find the passages that answer it
Query: {{question}}
```

## Still in the code

- `shelf.store.TITLE`: what a word counts for in the title of a passage

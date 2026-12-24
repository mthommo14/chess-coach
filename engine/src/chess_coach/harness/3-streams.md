---
---
# 3. Streams

Put together what the coach gets to read for this one question, and no more than that.

**Gets:** the passages that were chosen, and what other places have: the player's own numbers and memory, and the board with what Stockfish says of it.

**Does:** lets every place find and choose by itself, all at the same time, and joins what is left.
Notes come before books, because every note is checked.
It never fills up the room just because there is some.

**Hands on:** a short text that goes to the model with the player's question.

**You see that it worked** in `chess-coach traces <n>`, under "Given to the coach": that text, word for word, with its length.

**When it cannot work:** a place that fails or is late gives nothing, and the others go in without it.

The notes are the first stream.
The others follow one at a time, each only when the marks say that it helps.
Until then the coach looks things up itself with its tools, and `coach/board.py` describes the board.

## Words: before what was looked up

For Claude, who gets the passages before the question.
One of the next three follows it.
The paid model gets them as the result of its own search, with only one of the next three.

```
Looked up for this question in your checked notes, as `search_knowledge` would.
```

## Words: they answer it

With passages that Jev chose.

```
These answer it. Build your answer from them: pick what this player needs at this point of the talk, and give its particulars, such as the test, the square or what to look for. `read_knowledge` with a note's id has the rest of the note and its boards.
```

## Words: nobody chose them

With the best passages of the search, when Jev was late.

```
These came closest, and nobody has checked that they answer it. Use only what fits the question.
```

## Words: nothing answers

When Jev let no passage in.

```
No note answers this.
```

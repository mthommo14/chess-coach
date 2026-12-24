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

## Still in the code

- `coach.streams.BESIDE`: the words before what was looked up
- `coach.streams.CHOSEN`: the words to passages that Jev chose
- `coach.streams.UNCHOSEN`: the words to passages that nobody chose, when Jev was late
- `coach.streams.NOTHING`: the words when no passage answers

---
---
# 6. Trace

Write down how the answer came to be, so that a bad one can be put down to the step that caused it.

**Gets:** a line from every other step, at the moment something happens.

**Does:** keeps them with the question and the answer, among the player's own data.
They are deleted with the conversation.
No model reads or writes anything here.

**Hands on:** one row for each turn.

**You see that it worked** when `chess-coach traces` lists your last question, and `chess-coach traces <n>` tells it from beginning to end.

**When it cannot work:** the answer goes out all the same.

No address of the app gives a trace out.

## Still in the code

- `coach.trace.LONGEST`: how much is kept of what one tool returned

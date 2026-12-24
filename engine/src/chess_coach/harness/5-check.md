---
broken promise: 0.8   # how likely it must be that the coach promises what the app cannot do, for that sentence to go
most words: 60   # of an answer; a longer one goes back, and three times as many are fine when they ask for detail
---
# 5. Check

Read the answer before the player does.

**Gets:** the answer, everything the tools returned, and the board.

**Does:** three readings.

- Code looks for what it can be sure of: a move or a number that no tool returned, a piece that does not stand there, a word the player does not know, too many words.
  Such an answer goes back to the model once, with what is wrong.
  What is still wrong after that is cut out, sentence by sentence.
- Then the model reads the answer once more, beside a list of what stands, guards and attacks on the board, and puts right each sentence that does not hold.
- At the same time Jev looks for sentences in which the coach says it did or will do what the app cannot, such as sending an email.
  Those are left out.

Only the paid model has its answers read like this.
Claude streams its answer straight to the player.

**Hands on:** the answer the player gets.

**You see that it worked** in `chess-coach traces <n>`, under "Not shown to the player": the answer as it was, and what was wrong with it.
The mark for "true" goes up when this step gets better (step 7).

**When it cannot work:** when nobody reads it again in time, the answer goes out as code left it.
Without Jev nobody looks for promises.
When nothing of it can stand, the player gets what the tool itself says in words.

## Words: sent back

After an answer with something wrong in it. The faults come one a line.

```
[From the app, not the player. Your answer was not shown yet. Write it again with these put right, and add nothing about the change:
{{faults}}]
```

## Words: too long

One of the faults. `{{fewer}}` is half of what an answer may have.

```
It is {{words}} words long. Say it in {{fewer}} words or fewer: one or two sentences.
```

## Words: empty

When the model sent nothing at all.

```
[From the app, not the player. Your answer came back empty. Answer what they asked in one or two sentences.]
```

## Words: what the coach can do

Jev holds every promise to this.
When the coach can do something new, add it here, or Jev takes a true sentence for a broken promise.

```
In this chat the coach can show positions, lines and games on the board beside it, make puzzles, lessons and a training plan, fetch the player's games from Chess.com or Lichess and analyse them, look at their numbers and at an opponent's public games, write a PGN, keep notes about the player for the next time, show buttons, watch the player solve puzzles, and let them play against Stockfish. It can do nothing outside of this app.
```

## Words: a promise it cannot keep

Asked of every sentence of the answer. `sentence` goes with it.

```
Does the coach say in `sentence` that it has done or will do something that `the_coach_can` leaves out?
```

## Still in the code

- `coach.proof.wrong`: the sentence for each fault that code can find
- `coach.openrouter.MOST_PROOFS`: how many times an answer goes back
- `coach.reread.SYSTEM`: the words for the second reading
- `coach.reread.PATIENCE`: how many seconds the second reading may take
- `coach.reread.MAX_TOKENS`: how much it may write, thinking included
- `coach.reread.MOST_BOARDS`: how many positions it is told about

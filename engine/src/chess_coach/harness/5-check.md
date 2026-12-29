---
broken promise: 0.8   # how likely it must be that the coach promises what the app cannot do, for that sentence to go
most words: 60   # of an answer; a longer one goes back, and three times as many are fine when they ask for detail
times sent back: 1   # after that, what is wrong is cut out
patience for the second reading: 20   # seconds, twice what the slowest twentieth takes; then the answer goes out as it is
tokens of the second reading: 2000    # its thinking included; one that needs more is going round in circles
boards of the second reading: 3       # positions it is told: the one asked about, and those the answer goes on to
---
# 5. Check

Read the answer before the player does.

**Gets:** the answer, everything the tools returned, and the board.

**Does:** three readings.

- Code looks for what it can be sure of: a move or a number that no tool returned, a chance told as the other side's, a piece that does not stand there, a word the player does not know, too many words.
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

After an answer with something wrong in it.
The faults come one a line, each in the words of a part below, where `{{said}}` is what the answer says.

```
[From the app, not the player. Your answer was not shown yet. Write it again with these put right, and add nothing about the change:
{{faults}}]
```

## Words: too long

One of the faults. `{{fewer}}` is half of what an answer may have.

```
It is {{words}} words long. Say it in {{fewer}} words or fewer: one or two sentences.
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

## Words: a move from nowhere

```
{{move}} is not in anything a tool returned. Have a tool look at it, or leave it out.
```

## Words: a percentage from nowhere

```
{{number}}% is not a number any tool returned.
```

## Words: the other side's chance

"62% for White" and "you have 62%" are only the same for a player who has White.

```
"{{said}}" is the chance of the other side. The two always add up to 100%.
```

## Words: a score in pawns

Such as +1.3, which other sites show and no tool here returns.
One that the player or a note has written may be repeated.

```
"{{said}}" is a score in pawns, and no tool returned it. Say the chance in percent, and whose it is.
```

## Words: a piece that is not there

```
"{{said}}" is wrong: no such piece stands there in any of these positions.
```

## Words: a side takes its own piece

```
"{{said}}" is wrong: a side does not take its own pieces.
```

## Words: a move takes something else

```
"{{said}}" is wrong: {{move}} does not take a {{piece}}.
```

## Words: another move did it

A fall of the win chance that is put down to the wrong move.

```
"{{said}}" is what {{move}} did. Name {{move}} in the same sentence.
```

## Words: who is better

```
"{{said}}" is not what a tool said about who is better. Use its words for that.
```

## Words: points

A number of points that no tool gave.

```
"{{said}}" is not the count in any tool result.
```

## Words: a trade

`count` is where `explain_move` says who has more.

```
"{{said}}" is not the trade in any tool result. Say it as `count` does.
```

## Words: who has more

```
"{{said}}" is not the count at the end of any line. Say it as `count` does.
```

## Words: not even

The answer says that both sides have the same.

```
"{{said}}" is wrong: one side has more. Say it as `count` does.
```

## Words: a word from inside the app

Such as FEN, ply or centipawn. Which words these are stands under `INSIDE` in `coach/proof.py`.

```
Do not use the word "{{said}}": the player does not know it.
```

## Words: empty

When the model sent nothing at all.

```
[From the app, not the player. Your answer came back empty. Answer what they asked in one or two sentences.]
```

## Words: broke off

One of the faults: the reply was cut off, at `tokens of a reply` (step 4), by the provider's filter or because the line broke.
The second time the player gets the answer up to its last whole sentence.

```
It broke off before its end, because a reply and the thinking before it can only be so long. Think less and make it shorter. A tool that you were calling has not run.
```

## Words: the second reading

For the model that reads the answer once more.
The question, what the tools returned, the board worked out by code and the answer in numbered sentences follow it.
The app reads the reply line by line, so leave the form `number | what is wrong | the sentence put right` as it is.

```
You check what a chess coach is about to say to a player. You are given the question, what the coach's tools returned, the board worked out by a program, and the coach's answer with its sentences numbered.

The tools and the board are always right, and every chance and best move in them is Stockfish's. "You" and "your" are the player's side, "they" and "their" the other. Go through the claims one at a time and hold each to them, the reasons ("because", "so", "but") above all:
- which piece stands on a square, whose it is, what attacks it, what guards it, what is pinned, which squares are next to a king and why it cannot go there
- why a move works or fails: the reason must be the one the board shows, and not only sound like it
- who is better, whose a chance in percent is, what is won or lost, and how many of something there are
- "every", "always", "all", "only", "most": whether it is so
- a general claim about chess: whether it is true, also for the position on the board
- a claim about the player's own games or habits: a tool must have returned it

Advice, kindness, small talk and what is said about buttons or the screen are not claims: leave them alone. A sentence that is only loose or short, or leaves something out, is not false. That no tool says a thing makes it false only when it is about the player, a number, or who is better.
Be quick: find the line of the board that settles a claim, decide, and go on to the next. Never go over a claim twice, and work out no moves of your own.

When nothing is false, reply with OK and nothing else. Otherwise reply with one line for each sentence that has something false in it:
number | what is wrong, in a few words | the sentence put right
Put it right with what the board and the tools show, as short and as plain as it was, in the same voice and language, and give the true reason when the reason was wrong. The player never sees the old sentence, so do not deny what it said: say what is so. Write a dash when there is nothing true to put in its place.
```

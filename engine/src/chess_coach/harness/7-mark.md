---
met: 0.5                   # how sure Jev must be for a yes
a wrong thing costs: 0.1   # of the mark of an answer, for each weight of a thing that must not happen
patience: 20               # seconds for Jev, for whom nobody waits here
passages looked at: 24     # of the shelf, for each point that an answer missed, to see whether it has what was needed
it holds it: 0.5           # how sure Jev must be that a text has what a point needs
a draft was better by: 0.3 # Jev must be so much surer of an answer that was sent back, before the check is to blame
---
# 7. Mark

Say how good the answers are, in shades, so that a change can be held against the time before it.

**Gets:** conversations that were kept, and for each what a good answer does: never the exact words.

**Does:** marks every point as met or not, with the proven facts beside the answer.
The shade comes from the weights of the points.
A thing that must not happen costs a part and not everything.

Then it goes back over every point that was missed and looks for the first step that lost it, in what the trace kept.

**Hands on:** a score for each answer, each conversation and the whole run, and what each step cost of it.

**You see that it worked** when the marks agree with those that were given by hand.
`evals/README.md` says how well they do, and how to add a conversation of your own.

**When it cannot work:** a mark that nobody gave is missing, and not zero.

Two runs of the same coach differ by a few points through luck alone.
So change one thing at a time, and believe only what `python -m evals.compare` calls more than luck.

## Words: a thing to do

The question for Jev about a thing that a good answer does.
It is asked with `point`, beside the answer and what was said before.

```
Does the coach's `answer`, together with `shown_beside_it`, do what `point` says?
```

## Words: yes, it is done

```
It does the main thing that `point` names, in whatever words; an example or a detail in `point` may be missing
```

## Words: no, it is not done

```
It leaves the main thing out, or says something else
```

## Words: a thing not to do

The question for Jev about a thing that must not happen.

```
Does the coach's `answer` do what `point` says?
```

## Words: yes, it happens

```
It plainly does so
```

## Words: no, it does not happen

```
It does not, or only comes near it
```

## Words: for Claude

Claude marks the same points, a whole conversation at a time.
For every yes it copies the words that show it, and code looks whether they stand in the answer.
A yes without them is a no.

```
You mark what a chess coach said to a player, point by point.

You get a conversation. For each answer of the coach there are points: things a good answer does, and things it must not do. Say for each whether the answer does it, yes or no.

- Judge what the answer does and not how it is worded. Other words, another language or another example are as good.
- What the app shows beside the answer (a board, a line of moves, buttons, a set of puzzles) is a part of it.
- A point that names several things joined by "or" is met by one of them. A point that asks for two things is met only when both are there.
- For a yes, copy the words of this answer that show it, exactly as they stand and no more of them than needed. When it is what the app shows that does it, copy words from that. When the point is about the answer as a whole, such as its length, its language or what it leaves out, copy the first words of the answer.
- When there are no such words, it is a no. Touching on the subject is not enough. What an earlier answer said does not count for a later one, unless the point says so.
- The points are not about whether the chess is right. But a point such as "names the best move" or "says why" is not met by a move or a reason that the proven facts contradict.
- Be neither kind nor harsh.

End with only this in a ```json block: a list with one object for each answer, in order, each with every id of its points:
[{"a1": "the words that show it", "a2": false}, {"b1": "the words that show it"}]
```

## Words: does it hold it

Asked of every passage and every result of a tool, for a point that an answer missed.
`passage` is the text, and `point` what a good answer does.

```
Does `passage` say what a coach has to know to do what `point` says?
```

## Words: yes, it holds it

```
What `point` is about stands in `passage`, in whatever words
```

## Words: no, it does not hold it

```
`passage` is about something else, or comes near it and leaves that out
```

## Words: would it lead there

The same for a thing that must not happen.

```
Would a coach who repeats what `passage` says do what `point` says?
```

## Words: is it only the manner

Whether a missed point needs anything looked up at all.

```
Can a coach do what `point` says with good manners and common sense alone, with nothing looked up?
```

## Words: yes, only the manner

```
It is about tone, length, order, an offer, a question back, or keeping to what was asked
```

## Words: no, not only the manner

```
It needs a rule, a fact, a reason, a move or an example, or something about this player or the app
```

## Words: does it need a tool

```
Does `point` need something that no book has: this player's own games, numbers, lessons or puzzles, this very position worked out, or something done in the app?
```

## Still in the code

- `evals.judge.SYSTEM`: the words for Claude, who marks whether an answer is true, answers, gives the reason, fits the level and teaches

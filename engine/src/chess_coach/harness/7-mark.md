---
a wrong thing costs: 0.1   # of the mark of an answer, for each weight of a thing that must not happen
passages looked at: 24     # of the shelf, for each point that an answer missed, to see whether it has what was needed
---
# 7. Mark

Say how good the answers are, in shades, so that a change can be held against the time before it.

**Gets:** conversations that were kept, and for each what a good answer does: never the exact words.

**Does:** Claude marks every point as met or not, with the proven facts beside the answer.
Nobody else marks: Jev has a part in what the coach is given, so it has no say in how good the answer is.
The shade comes from the weights of the points.
A thing that must not happen costs a part and not everything.

Then Claude goes back over every point that was missed, and code names the first step that lost it, in what the trace kept.

**Hands on:** a score for each answer, each conversation and the whole run, and what each step cost of it.

**You see that it worked** when the marks agree with those that were given by hand.
`evals/README.md` says how well they do, and how to add a conversation of your own.

**When it cannot work:** a mark that nobody gave is missing, and not zero.

Two runs of the same coach differ by a few points through luck alone.
So change one thing at a time, and hold two runs against each other with `python -m evals.threads report <run> <before>`, which says what is more than luck.

## Words: for the one who marks

Claude gets a whole conversation at a time, with the points of every answer.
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

## Words: for the one who looks for the step

Claude gets one answer, the points that it missed, and every text that may hold them.
For every text that it names it copies the words that say it, and code looks whether they stand there.

```
An answer of a chess coach missed some points, or did what it must not. You find out where each of them was lost, so that the right part of the coach is mended.

You get what the player wrote, the answer, what went wrong with it (p1, p2, ...), and texts. H1, H2, ... are what the coach had before it when it answered. S1, S2, ... are passages of its library that it may not have seen. D1, D2, ... are answers of its own that a check sent back before the player saw them.

For a point that it missed:

- `needs` is "manner" when good manners and common sense are enough and nothing has to be looked up: tone, length, order, an offer, a question back, or keeping to what was asked. It is "tool" when it needs something that no book has: this player's own games, numbers, lessons or puzzles, this very position worked out, or something done in the app. For a rule, a fact, a reason, a move or an example it is "knowledge".
- `texts` are the H and S texts that say what a coach has to know to do the point, in whatever words, and the D texts that plainly do the point where the answer does not come near it. The best come first. A text that is about the subject and leaves out what the point needs is not one of them. There may be none.

For a thing that it did and must not do, `texts` are the H texts that would lead a coach there who only repeats what they say.

Give for each text the words in it that show it, exactly as they stand there and no more of them than needed.

End with only this in a ```json block, with every p:
{"p1": {"needs": "knowledge", "texts": {"H2": "the words in it", "S5": "the words in it"}}, "p2": {"needs": "manner", "texts": {}}}
```

## Still in the code

- `evals.judge.SYSTEM`: the words for Claude, who marks whether an answer is true, answers, gives the reason, fits the level and teaches

---
---
# 7. Mark

Say how good the answers are, in shades, so that a change can be held against the time before it.

**Gets:** conversations that were kept, and for each what a good answer does: never the exact words.

**Does:** marks every point as met or not, with the proven facts beside the answer.
The shade comes from the weights of the points.
A thing that must not happen costs a part and not everything.

**Hands on:** a score for each answer, each conversation and the whole run.

**You see that it worked** when the marks agree with those that were given by hand.
`evals/README.md` says how well they do, and how to add a conversation of your own.

**When it cannot work:** a mark that nobody gave is missing, and not zero.

Two runs of the same coach differ by a few points through luck alone.
So change one thing at a time, and believe only what `python -m evals.compare` calls more than luck.

## Still in the code

- `evals.marking.ASK_WANT`: the question for Jev about a thing a good answer does
- `evals.marking.WANT_YES`: what a yes to it means
- `evals.marking.WANT_NO`: what a no to it means
- `evals.marking.ASK_NEVER`: the question for Jev about a thing that must not happen
- `evals.marking.NEVER_YES`: what a yes to it means
- `evals.marking.NEVER_NO`: what a no to it means
- `evals.marking.MET`: how sure Jev must be for a yes
- `evals.marking.NEVER_COSTS`: what a thing that must not happen costs, for each of its weights
- `evals.marking.SYSTEM`: the words for Claude, who marks the same points
- `evals.judge.SYSTEM`: the words for Claude, who marks whether an answer is true, answers, gives the reason, fits the level and teaches

---
---
# 4. Answer

The model connects: it reads the question and what was put beside it, uses a tool where a fact is missing, and words the answer.

**Gets:** who it is and its rules (`coach/playbook/`), the list of tools, the conversation so far, the text of step 3, and the question with the board described.

**Does:** answers, or asks for tools and answers after them.
Stockfish and the player's games speak through the tools, and the model works out no chess of its own.

**Hands on:** the text of an answer, which the player does not see yet.

**You see that it worked** when the marks for "answers", "reason" and "teaches" go up (step 7).
A trace shows every tool it used, with what it was given and what it returned.

**When it cannot work:** the day's money is spent, or nobody answers.
Then the player is told so in one sentence, and nothing is made up.

What the coach is told stays in `coach/playbook/`, in small files with a map of their own.
A rule for how the coach speaks or behaves belongs there and not here.

## Still in the code

- `coach.openrouter.DEFAULT_MODEL`: the paid model
- `coach.openrouter.MODELS`: who may answer for it, and at what price
- `coach.openrouter.MAX_ROUNDS`: how many times it may ask for tools
- `coach.openrouter.MAX_TOKENS`: how much it may write, thinking included
- `coach.openrouter.WHOLE_TURNS`: how many of the last turns it gets with everything the tools returned
- `coach.openrouter.SHORT_TURNS`: how many before those it gets as question and answer only
- `coach.chat.DEFAULT_MODEL`: the model on the Claude login
- `coach.chat.SHORT`: the reminder to be short, for Claude alone
- `coach.recap.LONGEST`: how much Claude is told of one message when it has no record of the conversation

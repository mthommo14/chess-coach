---
paid model: deepseek/deepseek-v4.1-flash-1214   # who may answer for it, and at what price, stands in `coach/openrouter.py`
claude: claude-opus-5-5          # the model on the Claude login of this computer
rounds with tools: 12            # how many times in one answer the paid model may ask for tools
tokens of a reply: 6000          # its thinking included
whole turns: 3                   # the last turns, which the paid model gets with everything the tools returned
short turns: 20                  # those before them, of which it gets the question and the answer
# Claude keeps a conversation itself. It is told what the app answered without it, and all of one it has no record of:
told of the last answers: 2000   # characters
told of a conversation: 12000    # characters
told of a message: 600           # characters of one question or one answer
---
# 4. Answer

The model connects: it reads the question and what was put beside it, uses a tool where a fact is missing, and words the answer.

**Gets:** who it is and its rules (`coach/playbook/`), the list of tools, the conversation so far, the text of step 3, and the question with the board described.

**Does:** answers, or asks for tools and answers after them.
Stockfish and the player's games speak through the tools, and the model works out no chess of its own.

**Hands on:** the text of an answer, which the player does not see yet.

**You see that it worked** when the marks for "answers", "reason" and "teaches" go up (step 7).
A trace shows every tool it used, with what it was given and what it returned.

**Code looks first.** When the question plainly needs one look-up, such as "why is that bad?" or "what now?", code runs it before the model is asked (`coach/first.py`).
Its line is on the board at once, and the words follow.
"Show me this on the board" is answered by code alone, with the line of the last answer (`coach/again.py`).

**When it cannot work:** the day's money is spent, or nobody answers.
Then the player is told so in one sentence, and nothing is made up.

What the coach is told stays in `coach/playbook/`, in small files with a map of their own.
A rule for how the coach speaks or behaves belongs there and not here.

## Words: be short

After every question to Claude.
The rules say it too, but Claude wrote 56 words at the median until it stood here: then 36, with more of it right.
The answers of the paid model are counted instead (step 5).

```
[Answer in one or two sentences, under 35 words, unless they ask for more.]
```

## Words: looked up already

Before the question, when code has run one of Claude's tools for it.
The paid model gets the same as the result of its own tool.

```
[Your tool {{tool}} has run for this question already, with {{asked}}. It returned:
{{returned}}]
```

## Words: here it is

What the app says to "show me this on the board", with the line it puts there.

```
Here it is on your board: {{line}}.
```

## Words: it is there already

What the app says to the same words when the board shows that line.

```
It is on your board now: {{line}}. Step through it with the arrows.
```

## Still in the code

- `coach.openrouter.MODELS`: who may answer for the paid model, and at what price

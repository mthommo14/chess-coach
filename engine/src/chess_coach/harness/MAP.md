# The way from a question to its answer

One file a step, in the order things happen.
Each says what the step gets, does and hands on, how you see that it worked, and what happens when it cannot work.
Each of the five begins one line in bold, such as `**Hands on`, and a file that lacks one stops the app.
Its numbers stand at the top, and the exact words that a model is sent stand under `## Words`.

| Step | What it is for | The code that does it |
|---|---|---|
| [1 find](1-find.md) | Look widely for what could help | `shelf/finding.py`, `shelf/vectors.py`, `notesearch.py` |
| [2 choose](2-choose.md) | Let in only what answers | `coach/streams.py`, `coach/jev.py`, `coach/known.py` |
| [3 streams](3-streams.md) | Put together what this question needs, and no more | `coach/streams.py` |
| [4 answer](4-answer.md) | Connect it and word it, with tools for every fact | `coach/openrouter.py`, or `coach/chat.py` with Claude |
| [5 check](5-check.md) | Read it before the player does | `coach/proof.py`, `coach/reread.py` |
| [6 trace](6-trace.md) | Keep how it came to be | `coach/trace.py` |
| [7 mark](7-mark.md) | Say how good it is, in shades | `evals/judge.py`, `evals/marking.py`, `evals/blame.py` |

What else a question draws on, each in its own place:

| What | Where | When the coach reads it |
|---|---|---|
| Who it is, where to start, the rules for facts, for speaking and for the board | `../coach/playbook/` | Every time |
| How to do one job, such as going through a game | `../coach/playbook/jobs/` | With the first tool of that job |
| The checked notes | `../knowledge/` | What steps 1 and 2 let in, and what it looks up |
| Free books and other texts | `shelf/` in the data folder | What steps 1 and 2 let in |
| The player's games, goals, lessons and puzzles | the data folder | Through the tools |

## To change something

1. Find the step that is to blame. `chess-coach traces` lists the last answers, and `chess-coach traces <n>` tells one step by step.
2. Change one sentence or one number in its file, and save. Between two fences everything goes out as it stands, line ends too. Leave the `{{blanks}}` in: the app fills them.
3. Start the app again. A file with a mistake stops it, and the last line of the message names the file and the line.
4. Ask the coach the same questions before and after, and compare the marks (`evals/README.md`). A few points are luck.
5. Keep the change only when it helped.

`## Still in the code` at the end of a step names what has not moved here yet, by its module and its name.
Each line there reads ``- `coach.jev.MODEL`: what it is``, and one of another shape, or the same place twice, stops the app too.
A word or a number has one home: when it moves here, the code reads it from here.

# Evals: does the coach say and do the right thing, and does it teach?

Every case is a question a player would type, asked of the real coach.
Code checks what code can see.
A judge then marks what it cannot: whether it is true, gives the real reason, and teaches.

## Run them

```
uv run python -m evals.run                                      # every case once, over MCP, on the Claude login
uv run python -m evals.run --door app --part quick --workers 4  # 40 questions of the bank, through the app's chat
uv run python -m evals.run --door app --part quick --model deepseek/deepseek-v4.1-flash-1214 --budget 1
uv run python -m evals.judge <run>                              # marks a finished run, on the Claude login
uv run python -m evals.compare <before> <after>                 # two runs of the same questions side by side
```

- A model with a slash in its name is a paid one on OpenRouter; any other runs on this machine's Claude login and stops before the first answer if it would be billed.
- A paid run needs `OPENROUTER_API_KEY` and `--budget`: the most that all paid runs together, ever, may have cost.
  It says before it starts what it will cost at the most, does not start when that could go over, and stops when the next question could.
  The running total is `.scratch_evals/paid.txt`.
- A run also needs Node for Stockfish and the opening book (`uv run chess-coach openings`).
- `--only` takes names or jobs, `--first` a number, `--repeat` asks each question more than once, `--route` names the providers to ask, and `--effort` sets how long the model thinks.
- The conversations and scores go to `.scratch_evals/<name>/`, which git ignores.

## The questions

| `--part` | How many | What for |
|---|---|---|
| `cases` | 45 | Each job of the coach on the made-up player's games, with checks on tools and on what was stored |
| `teaching` | 24 | Every level from never played to master, lessons with choices, questions in the middle, being watched, people in trouble, silly requests, long talks |
| `quick` | 40 | The bank's questions for a cheap look; they are part of `tuning` |
| `tuning` | 264 | The bank's questions to improve the coach on |
| `held_out` | 178 | The bank's questions that nothing may be tuned on. Run them once, at the end |
| `held-out` | 14 | The older set that was kept apart, before there was a bank |

The bank has its own [README](bank/README.md), with a proof for every fact.

## The two doors

- `mcp` starts the real `chess-coach mcp` and connects Claude Code to it.
- `app` is the app's own chat from the question to the last event, so it also covers what the app answers without a model: a pressed button, "next", a lesson by name.

## The player

`example_player` is made up: 25 rapid games between two weakened Stockfishes (`make_player.py`), analysed by the same pipeline a real player's games go through.
Twenty-four are analysed and the newest is not, as after a real evening of chess.
Every case starts from a fresh copy, so nothing carries over from one to the next.
A run never reads the real player's data and never calls Chess.com (`CHESS_COACH_OFFLINE=1`).

## What code checks

On every case:

- Every move and percentage in the reply came from a tool or from the player.
- The reply has none of the server's own words, such as `ply`, a field name or a puzzle id.
- The style holds: no headings, tables, em dashes, praise or closing offers.
- Over MCP, the conversation begins with `start_session`.

Each case adds its own, such as the right thing stored, nothing made that was not asked for, or a limit on words.
Judge what the coach says and not which tool it read, because two tools often know the same.
What is true comes from `truth.py` or the bank, and not through the coach's tools.

## What the judge marks

Five questions, each yes or no, with the critique written first: `true`, `answers`, `reason`, `level`, `teaches`.
The judge is Claude, is not told which model it reads, gets the proven facts of a question, and has a tool that works out any position.

How far to trust it: `uv run python -m evals.judge --agree` asks it about the 62 answers in `labels.jsonl`.

| Mark | Agrees | Kappa | Faults in the labels | Found | Faults only the judge saw |
|---|---|---|---|---|---|
| true | 92% | 0.77 | 11 | 11 | 5 |
| answers | 100% | 1.00 | 5 | 5 | 0 |
| reason | 92% | 0.69 | 7 | 7 | 5 |
| level | 94% | 0.56 | 5 | 3 | 2 |
| teaches | 89% | 0.63 | 8 | 8 | 7 |

**The labels were made by the agent that wrote the judge, and not by a person.**
So this shows that the judge is steady and stricter than the labels, not that a coach would agree with it.
Label 30 answers yourself before you let it decide something that matters.
It is strict on `true`: "most" for 31% counts as false.

## How to use a failure

1. Read the conversation, not only the check. Sometimes the check is wrong; then fix the check, and mark the old run again with `evals.rescore`.
2. Find the file that should have prevented it: a tool's description, a job's notes, a rule, or the data a tool returns.
3. Prefer making the tool return the right thing over telling the coach to be careful.
4. Change one thing, run that job with `--repeat 3`, then run everything once.

A model does not answer the same way twice.
`evals.compare` gives the range a share could be by luck, and how likely luck alone would give a change as large.

## Results, 24 December 2026

### The held-out questions of the bank, once each

| | Before, Qwen4 35B | After, Qwen4 35B | After, DeepSeek V4.1 Flash |
|---|---|---|---|
| Every check by code held | 123 of 178 (69%, 62 to 75) | 136 (76%, 70 to 82) | 143 (80%, 74 to 86) |
| All five marks of the judge | 43 (24%, 18 to 31) | 53 (30%, 24 to 37) | 71 (40%, 33 to 47) |
| True | 56% | 60% | 74% |
| Answers what was asked | 80% | 86% | 90% |
| The real reason | 50% | 57% | 66% |
| Right for the level | 78% | 83% | 89% |
| Teaches | 44% | 49% | 57% |
| Seconds, median | 4.8 | 5.2 | 5.3 |
| Words, median | 36 | 37 | 34 |
| Dollars for 1,000 answers | 0.23 | 0.23 | 0.48, and 0.20 to 0.22 with the providers it has now |
| Who answered | not recorded | PrimeIntellect | Relace and PrimaLabs |

- Before is commit `d0618b8`, after is `cfaf2ad`.
- **With the same model the gain could be luck** (0.10 by code, 0.22 for the judge), though every mark moved the same way.
- **With the other model it is not** (0.01 by code, under 0.005 for every mark of the judge).
  Against the same tools with Qwen, DeepSeek is right more often (74% and 60%, under 0.005); by code the two are level.
- The coach was asked about DeepSeek's cheaper providers only on the 40 quick questions, where they did as well by code (33 to 35 of 40).

### Six models on the 40 quick questions

These questions belong to the tuning part, and 40 is few: about 15 points either way are luck.

| Model | By code | All five | True | Reason | Teaches | Seconds | Dollars for 1,000 |
|---|---|---|---|---|---|---|---|
| DeepSeek V4.1 Flash | 35 | 48% | 90% | 85% | 65% | 4.2 | 0.47, now 0.20 to 0.22 |
| Mistral 5 Flash | 33 | 52% | 95% | 75% | 68% | 6.5 | 1.10 |
| Muse Ember 1.1 | 32 | 45% | 95% | 60% | 52% | 4.6 | 0.50 |
| Claude Haiku 5.5 | 32 | 40% | 85% | 65% | 58% | 4.4 | 2.86, without a cache |
| Qwen4 35B | 31 | 42% | 75% | 68% | 58% | 3.3 | 0.37 |
| Mistral 5 Nano | 30 | 38% | 90% | 58% | 58% | 6.5 | 0.68 |
| Claude Opus 5.5, on the login | 20 | 60% | 78% | 88% | 82% | 12 | - |
| The same, reminded of the length | 33 | 68% | 92% | 88% | 88% | 11 | - |

Opus wrote 56 words at the median although the rules ask for under 35, and most of what it missed by code was length.
Since then the length also stands beside each question (`chat.SHORT`).

### Older results, over MCP

| Questions | Before the playbook | After |
|---|---|---|
| `cases` over MCP | 17 of 28 clean (61%) | 56 of 58 (97%) |
| `held-out` over MCP | 11 of 15 (73%) | 24 of 28 (86%) |

These are with Claude Opus 5.6 and were not run again with the tools of today.

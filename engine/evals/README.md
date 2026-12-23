# Evals: does the coach say and do the right thing?

Every case is a question a player would type, asked of the real coach, with checks made by code.
No model marks the answers.

## Run them

```
uv run python -m evals.run                                  # every case once, over MCP
uv run python -m evals.run --door app                       # the same through the app's own chat
uv run python -m evals.run --only training --repeat 3       # one job, three times
uv run python -m evals.run --model claude-sonnet-5-5        # another model
```

A run needs Claude Code signed in on this machine, Node for Stockfish, and the opening book (`uv run chess-coach openings`).
It uses the Claude plan's limits, and stops before the first answer if it would be billed to an API key.
The conversations and scores go to `.scratch_evals/<name>/`, which git ignores.

## The player

`example_player` is made up: 25 rapid games between two weakened Stockfishes (`make_player.py`), analysed by the same pipeline a real player's games go through.
Twenty-four are analysed and the newest is not, as after a real evening of chess.
Every case starts from a fresh copy, so nothing carries over from one to the next.
A run never reads the real player's data and never calls Chess.com (`CHESS_COACH_OFFLINE=1`).

## What is checked

On every case:

- Every move and percentage in the reply came from a tool or from the player.
- The reply has none of the server's own words, such as `ply`, a field name or a puzzle id.
- The style holds: no headings, tables, em dashes, praise or closing offers.
- Over MCP, the conversation begins with `start_session`.

Each case adds its own: the right tool with the right arguments, the right number, the right thing stored (ten puzzles means ten), nothing made that was not asked for, a limit on words and a limit on tool calls.
What is true comes from `truth.py`, which reads the data directly and not through the coach's tools.

## How to use a failure

1. Read the conversation, not only the check. Sometimes the check is wrong; then fix the check.
2. Find the file that should have prevented it: a tool's description, a job's notes, a rule, or the data a tool returns.
3. Prefer making the tool return the right thing over telling the coach to be careful.
4. Change one thing, run that job with `--repeat 3`, then run everything once.

A model does not answer the same way twice, so one pass or one failure proves little.

## Results, December 2026

Before is one 6,500-token prompt that held every rule; after is the playbook in `coach/playbook/`, with the tool changes the failures led to.
A clean conversation is one in which every check held.
All runs used Claude Opus 5.6 unless the row says otherwise.

| Questions | Before | After | Tool text read per conversation, before and after |
|---|---|---|---|
| Over MCP | 17 of 28 clean (61%) | 56 of 58 (97%) | 5,663 and 2,830 tokens |
| In the app | 22 of 33 (67%) | 61 of 66 (92%) | 813 and 1,186 tokens |
| Held out, over MCP | 11 of 15 (73%) | 24 of 28 (86%) | 5,235 and 2,714 tokens |
| Over MCP with Claude Sonnet 5.5 | not measured | 24 of 29 (83%) | 2,623 tokens |

Qwen4 35B on OpenRouter, the model for a hosted copy, was asked the 35 app questions once: 27 were clean (77%), against 34 for Claude Opus 5.6 the same day.
It cost about $0.0004 a conversation.
Its worst fault is naming a move no tool gave it, in 2 of the 35.
Run it with `--door app --model qwen/qwen4-35b-a3b`; it needs `OPENROUTER_API_KEY`, and stops once all paid runs together have cost `--budget` dollars (0.50 unless you say otherwise).

How far to trust this:

- The first two rows are the questions the coach was tuned on, so they flatter it. The held-out row is the fair one, and its gain is small enough to be partly luck.
- The two sides of a row do not hold exactly the same questions: three moved between groups or doors along the way, and five checks that were too strict were loosened after the first run. The before rows over MCP were run again with those checks; the last four checks changed after every run in the table.
- Before was run once and after twice.
- The checks catch invented moves and numbers, wrong counts, wrong tools and long answers. They do not say whether the advice is good; read the conversations for that.
- Seconds are left out because other work shared the machine.

What the failures led to, mostly in the tools and not in the words:

- "Review my last game" took up to five minutes, because the coach waited for the full analysis. It now answers from the first look, in about 80 seconds.
- A question about a famous position was answered from memory. The server's instructions now rule that out.
- A lesson could fail its own check when two lines met by a different order of moves.
- A set of mates in two could begin with a position where the player was the one about to be mated.
- A game lost on the clock was called playable when it was won, and the review said nothing about where the time went.
- The app's coach could not open a set the player already had.

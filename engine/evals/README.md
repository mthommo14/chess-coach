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

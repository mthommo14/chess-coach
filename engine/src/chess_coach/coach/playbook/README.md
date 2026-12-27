# The coach's playbook

Everything the coach is told, in small files, so it reads what the question needs and nothing else.
The layers follow Jake Van Clief's Interpretable Context Methodology: who you are, where to go, what to do there, the rules that always hold, and the work itself.
How material for an answer is found and chosen, and how the answer is checked and marked, is in [`harness/`](../../harness/MAP.md), one file a step.

| Layer | Question | Files | When the coach sees it |
|---|---|---|---|
| 0 | Who am I, and whom do I coach? | `who.md`, `who_text.md` | Always |
| 1 | Where do I go? | `routes.md` | Always |
| 2 | What do I do here? | `jobs/<job>.md` | With the result of the job's first tool, once in a conversation |
| 3 | What always holds? | `rules/facts.md`, `rules/voice.md`, and `rules/board.md` (app) or `rules/text.md` (MCP), with `rules/account.md` for an account's player on the hosted copy, `rules/hosted.md` for its owner's players and `rules/local.md` on every other copy | Always |
| 3 | What do I look up? | `../../knowledge/` | When asked for |
| 4 | What are we working on? | goals, checks, sets, lessons and games in `state.sqlite` | Through the tools |

A job file has up to four parts: what it reads, the steps, what the answer holds, and what to check before sending.
A short job is a plain list.
Its header names the tools that belong to it, and `prompts.contract` adds the file to the first result one of them returns.

`prompts.fill` puts in what differs from player to player: who they are, and the words that suit their level.

To change how the coach behaves, change the file the rule lives in, never the reply.
Then run the evals (`engine/evals/README.md`) and keep the change only if they say it helped.
A rule has one home: if two jobs need it, it belongs in `rules/`.

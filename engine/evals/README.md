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
uv run python -m evals.finding                                  # does the search find the passage that answers?
```

- A model with a slash in its name is a paid one on OpenRouter; any other runs on this machine's Claude login and stops before the first answer if it would be billed.
- A paid run needs `OPENROUTER_API_KEY` and `--budget`: the most that all paid runs together, ever, may have cost.
  It says before it starts what it will cost at the most, does not start when that could go over, and stops when the next question could.
  The running total is `.scratch_evals/paid.txt`.
  A conversation may cost 5 cents at the most (`money.MOST_A_TALK`), and that much is set aside for it in `.scratch_evals/aside.json` until it is back, so several workers, or two programs at once, stay under the budget together.
  What a program that died had set aside is free again after half an hour.
- A run also needs Node for Stockfish and the opening book (`uv run chess-coach openings`).
- `--only` takes names or jobs, `--first` a number, `--repeat` asks each question more than once, `--route` names the providers to ask, and `--effort` sets how long the model thinks.
- The conversations and scores go to `.scratch_evals/<name>/`, which git ignores.

## The questions

| `--part` | How many | What for |
|---|---|---|
| `cases` | 48 | Each job of the coach on the made-up player's games, with checks on tools and on what was stored |
| `teaching` | 26 | Every level from never played to master, lessons with choices, questions in the middle, being watched, people in trouble, silly requests, long talks |
| `quick` | 40 | The bank's questions for a cheap look; they are part of `tuning` |
| `tuning` | 264 | The bank's questions to improve the coach on |
| `held_out` | 178 | The bank's questions that nothing may be tuned on. Run them once, at the end |
| `held-out` | 14 | The older set that was kept apart, before there was a bank |
| `threads` | 54 | Conversations of two to five turns, [marked in shades](#conversations-marked-in-shades) |
| `threads_held_out` | 24 | The same, kept apart. Nothing may be tuned on them |

The bank has its own [README](bank/README.md), with a proof for every fact.

## The two doors

- `mcp` starts the real `chess-coach mcp` and connects Claude Code to it.
- `app` is the app's own chat from the question to the last event, so it also covers what the app answers without a model: a pressed button, "next", a lesson by name.

## The player

`example_player` is made up: 25 rapid games between two weakened Stockfishes (`make_player.py`), analysed by the same pipeline a real player's games go through.
Twenty-four are analysed and the newest is not, as after a real evening of chess.
Every case starts from a fresh copy, so nothing carries over from one to the next.
A run never reads the real player's data and never calls Chess.com (`CHESS_COACH_OFFLINE=1`).

## Conversations, marked in shades

"I put in this, I want to see this, then I put in this follow-up."
A conversation in `threads/tuning/` is one file: what the player types, two to five times, and for each time what a good answer does.
It never gives the exact words, and an answer that does most of it gets most of the marks.

```toml
about = "Believes that an attack on the rook forbids castling"   # one line for the report
kind = "rule"          # one of KINDS in threads.py
level = "beginner"     # new, beginner, club, strong or master

[[turn]]
says = "why cant i castle when the rook is attacked"             # as a person types it
board = { moves = "e4 e5 Nf3 Nc6", side = "white" }              # only if they have one before them; or fen = "..."
want = [                                                         # two to six, each with its weight from 1 to 3
  [3, "Says that they can castle when the rook is attacked"],
  [1, "Gives them a way to check it in their own game, or shows it on the board"],
]
never = [[3, "Agrees that an attack on the rook forbids castling"]]   # may be left out

[[turn.fact]]          # what makes the answer right, for the one who marks; the coach never sees it
fact = "Castling is legal while the rook is attacked."
proof = { how = "python-chess", fen = "4k3/1b6/8/8/8/8/5P1P/4K2R w K - 0 1", holds = "legal('O-O') and b.is_attacked_by(chess.BLACK, chess.H1)" }
```

To add one:

1. Copy a file in `threads/tuning/`. Its name is the name of the conversation, in small letters with dashes.
2. Write what a person would really type, spelling and all, and write it before you see what the coach answers.
3. Write each point as one thing that an answer does: "Says that...", "Gives...", "Asks...". One point, one thing.
4. Give 3 to what the answer is worth nothing without, 2 to what makes it good, 1 to what is nice to have.
5. Leave out what holds for every answer, such as plain words: that is in `threads/always.toml`.
6. A chess fact needs a proof, in the ways of [the bank](bank/README.md#how-a-fact-is-proven). `{ how = "source", url = "...", says = "..." }` quotes a public page.
7. The board stays as it is until a turn brings another or the coach shows one.
   What the player has drawn on it goes in as `drawn = { arrows = ["b7c6"], squares = ["d5"], crosses = ["e4"] }`.
8. Write the same messages as somebody else would type them in `threads/other_words/<its name>.toml`, one for each turn.
   The loops ask both, so that a coach that only knows the first wording does not look better than it is.
9. Run `uv run python -m evals.threads check`, and for one file `--only <its name>`.
10. Do not change a point because the coach failed it. If the point itself was unfair, change it and say so in the file, with the date.

`threads/held_out/` has the same kind of files, by somebody else. Nobody reads them while changing the coach.

### Ask, mark and read them

```
uv run python -m evals.run --door app --part threads --name <run> --model deepseek/deepseek-v4.1-flash-1214 --budget 1
uv run python -m evals.threads mark <run>                # Claude, on the login, so it costs nothing
uv run python -m evals.blame <run>                       # which step lost each point
uv run python -m evals.blame <run> --replay 3 --budget 1 # and the proof: asked again with the right passage put in
uv run python -m evals.threads report <run> [<before>]   # one page, alone or beside an earlier run
uv run python -m evals.threads from-traces               # the last conversation you really had, as a draft
```

- Each point is a yes or a no. The shade comes from the weights: an answer has the share of its weights that it met, less a tenth for each weight of a thing that must not happen.
- A mean says of how many conversations it is, and how many were asked: one whose coach ended in an error or ran out of money kept nothing and has no mark.
  With fewer than two conversations in common, the report says that a change cannot be told from luck.
- The words and numbers of the marks are in `../src/chess_coach/harness/7-mark.md`.
- `from-traces` writes to `.scratch_evals/drafts/`, which git ignores, because a draft holds a player's own words. Take out what tells who it was before you move it here.
- Each run keeps the commit and the harness it was made with, and each file of marks what it was measured with. `evals.compare` and the report stop when two runs were measured differently, and say what differs.

### The conversations kept apart, once

The 24 conversations of `threads/held_out/`, asked once of two versions of the coach on the Claude login on 24 December 2026, with every switch off and marked by one and the same ruler:

| | `7afa572` | `e3a5a42` | Difference | Luck alone |
|---|---|---|---|---|
| Marked by Claude | 0.82 | 0.82 | -0.001 | 0.065 |
| Marked by Jev | 0.80 | 0.79 | -0.009 | 0.054 |
| Seconds for a whole answer, median (one in ten is slower than) | 8.1 (16.1) | 8.0 (13.9) | | |

So nothing between those two made the words of this coach better on questions nobody had tuned on, although 77 notes came in.
What did change, the line on the board before the words and how soon the first words come, these marks do not see.
With only 24 conversations, a gain below about 0.06 would not show here.

### How far to trust the marks

Claude marks everything, and nobody else does.
Until 24 December 2026 Jev marked as well, so older results on this page name both.
Jev chooses what the coach is given, and must not be the judge of that.

`uv run python -m evals.threads agree` asks Claude about the 252 points of 53 answers in `threads/labels.jsonl`, which were marked by hand first.
Nineteen of the answers are made up, so that things that must not happen do happen.

| Marker | Done, seen as done | Not done, seen as not done | Must not happen and did, seen | Did not, seen | Together | Kappa |
|---|---|---|---|---|---|---|
| Jev | 97 of 104 | 56 of 65 | 21 of 21 | 59 of 62 | 92% | 0.85 |
| Claude, quoting the words behind each yes | 96 of 104 | 64 of 65 | 21 of 21 | 62 of 62 | 96% | 0.93 |

- **The hand was that of the agent that wrote the points, and not of a person.** Mark 30 answers yourself before this decides something that matters.
- Jev was the milder one. On the first run it called 69 of the 194 points done that Claude called missing.
- A mark that Claude made cannot be held against one of Jev's.

### Which step lost it

- `evals.blame` takes every point that Claude marked as missed, and looks for the first step that should have brought it, in what the turn kept of itself. Claude names the texts that hold it, with the words that say so.
- A point that the shelf holds is put down to what the turn kept of its search: nothing was looked up (no search ran and the coach asked for no note, as when Jev is off), the search did not find the passage, Jev threw it out or the budget cut it, or it went in and the model did not use it.
- That is a guess, and nobody has checked by hand how often it is right since Claude makes it. When Jev did, about four of five were.
- `--replay` asks the turn again with the right passage and as often without. Only what comes with the passage and not without it was lost by the search or the choice.
- Compare the two ways of asking again with each other, and never with the first answer: the turns were chosen because they went badly, so they get better by themselves.

### The loop

`evals.loop` goes on improving the coach by itself: Claude proposes one change to a word or a number in [the harness](../src/chess_coach/harness/MAP.md), and the change stays only when the marks get better by more than they move by nothing.

```
uv run python -m evals.loop luck --times 3 --cents 6     # how much the marks move when nothing is changed
uv run python -m evals.loop run --trials 5 --cents 5     # five changes, for five cents at the most
```

- It works on a copy of the coach as it was committed last. After the coach has changed, run `luck` again.
- A change has to hold on a second part of the conversations, may not make an answer false, and may not touch the rules for truth or anything that marks.
- What it keeps is a local commit with the numbers in its message. Kept or not, each change is a row in [TRIED.md](TRIED.md), which it reads before the next proposal.
- `.scratch_evals/loop/page.html` shows every trial. Stop it whenever you like: the same command goes on where it was.

### The first line, 24 December 2026

The coach at `7afa572` with DeepSeek V4.1 Flash, before anything was chosen for it by Jev: 51 conversations, asked once each.

| | Marked by Jev | Marked by Claude, without quotes |
|---|---|---|
| The mean mark, and how far the choice of conversations may move it | 0.73, 0.04 | 0.68, 0.05 |

Forty of the turns that lost the most were asked again, three times each way: 0.61 without the right passage and 0.64 with it.
The difference is 0.02 before rounding, give or take 0.04, so it may be luck.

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

| | Before, Qwen4 35B | Better tools, Qwen4 35B | Better tools, DeepSeek V4.1 Flash | Answers from the notes and a second reading, DeepSeek |
|---|---|---|---|---|
| Commit | `d0618b8` | `cfaf2ad` | `cfaf2ad` | `f319e65`, see below |
| Every check by code held | 123 of 178 (69%, 62 to 75) | 136 (76%, 70 to 82) | 143 (80%, 74 to 86) | 129 (72%, 65 to 79) |
| All five marks of the judge | 43 (24%, 18 to 31) | 53 (30%, 24 to 37) | 71 (40%, 33 to 47) | 62 (35%, 28 to 42) |
| True | 56% | 60% | 74% | **88%** |
| Answers what was asked | 80% | 86% | 90% | **77%** |
| The real reason | 50% | 57% | 66% | 61% |
| Right for the level | 78% | 83% | 89% | 84% |
| Teaches | 44% | 49% | 57% | 54% |
| Seconds, median | 4.8 | 5.2 | 5.3 | 5.3 |
| Seconds, the slowest tenth from | 17 | 14 | 16 | 19 |
| Words, median | 36 | 37 | 34 | 36 |
| Dollars for 1,000 answers | 0.23 | 0.23 | 0.48 | 0.27 |
| Who answered | not recorded | PrimeIntellect | Relace and PrimaLabs | Fireworks, 481 of 482 calls |

Two more runs of the same questions at the end of the night, both with DeepSeek and everything above:

| | `5beca4f`, on a slow morning of the provider | `1f10b93`, a faster provider first and more time to read |
|---|---|---|
| Every check by code held | 141 of 178 (79%) | 149 (84%, 78 to 88) |
| All five marks of the judge | 39% | 31% |
| True | 79% | 83% |
| Answers what was asked | 93% | 86% |
| The real reason | 67% | 64% |
| Right for the level | 86% | 81% |
| Teaches | 62% | 58% |
| Seconds, median | 15.8 | 6.8 |
| Answers that nobody had time to read again | 48 | 0 |

- Next to the last column above, only the checks by code (84% from 72%) and "answers what was asked" (86% from 77%) are more than luck.
- The two runs differ by up to 8 points in the marks of the judge, with nearly the same code.
  So a change of a few points on these questions says nothing.

- **Better tools with the same model: the gain could be luck** (0.10 by code, 0.22 for the judge), though every mark moved the same way.
- **The other model: it is not** (0.01 by code, under 0.005 for every mark of the judge).
- **The last column: false answers went from 26 in 100 to 12, and that is not luck** (under 0.005).
  **It also answered what was asked less often, and that is not luck either** (under 0.005).

| The last column by who answered, with the same questions one column earlier | Questions | True | Answers | All five |
|---|---|---|---|---|
| The notes, word for word (`known.py`) | 75 | 95%, from 81% | **59%, from 91%** | 39%, from 53% |
| The model, read a second time (`reread.py`) | 94 | 84%, from 68% | 95%, from 93% | 34%, from 32% |
| Code (`ready.py`) | 9 | 78%, from 78% | 44%, from 56% | 11%, from 11% |

- The answers in the notes were written with the tuning questions in view.
  There they fitted, and on new questions four in ten were true and left open what was asked.
- So a checked answer is now held to the question first (`known.COVERS`), and when it leaves something open the model words its own.
  On 139 answers of the tuning part it kept 121 of the 130 that answered and caught 5 of the 9 that did not.
  **The held-out part was not run again after this change**, so what it gains there is not known.
- `f319e65` was built beside the branch, because the branch did not start at that moment; on the branch the same change is `a035c30`.
  A first run on a broken build was stopped after about 100 questions and is not counted.
- **The held-out part is worn.**
  It has now been run at least five times, and names of questions with the checks they failed were on the screen after the last one.
  Nothing was changed for one of them, but write new questions before the next big decision.

### Seven models on the 40 quick questions

These questions belong to the tuning part, and 40 is few: about 15 points either way are luck.
The first line has the answers from the notes, which were written with these questions in view, so it is not fair to the others.

| Model | By code | All five | True | Reason | Teaches | Seconds | Dollars for 1,000 |
|---|---|---|---|---|---|---|---|
| DeepSeek V4.1 Flash, at `a0a7e9f` | 37 | 60% | 95% | 82% | 72% | 5.2 | 0.27 |
| DeepSeek V4.1 Flash | 35 | 48% | 90% | 85% | 65% | 4.2 | 0.47 |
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

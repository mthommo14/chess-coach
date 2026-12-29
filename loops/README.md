# The loops: ChessBrain gets better by itself

A loop is one thing that can always be better and can be measured: the coach's answers, how smooth the page is, the encyclopedia, the bugs.
Every so often an agent with a fresh head takes one loop, changes one thing, and code decides by numbers whether it stays.
What stays goes to `main` through the same gate as any other change.
Nothing goes live by itself.

**They are stopped.**
The owner ended them on 29 December 2026, after four days.
`ledger/` has what each round tried and what came of it, `ideas/` what could be tried next, and `proofs/open/` the bugs that are known and not mended.
To go on, delete `.scratch_loops/PAUSE` and turn the schedule on again.
Two files that they need are only on the owner's computer: `.scratch_loops/private.py`, which knows the private words that must not get into the repository, and `.scratch_loops/REQUEST.md`, what the owner asked for.

## The way of a change

```
next -> a checkout of its own -> one change -> judge -> keep or drop -> the ledger
                                                          |
                                                 five kept -> tests, gate, pull request -> main
```

1. A schedule starts a fresh agent, which asks `loops.run next` whose turn it is.
2. It gets a checkout, a port, the loop's page, what was tried before, and the ideas nobody took yet.
3. It changes one thing and calls `judge`. The judge runs from this branch and not from the agent's checkout, so nobody marks their own work. It refuses files that are not the loop's, anything private and tests that were taken out; runs every test of the parts that changed; measures the old and the new side by side; and has a Claude that saw none of the work look at the change once.
4. Better by more than luck, and nothing worse: `keep` lands it on the branch `loops`. Otherwise `drop` throws it away and keeps the patch.
5. Either way there is a line in the ledger, so that nobody tries the same thing twice.

## The files

| File | What it is | Who changes it |
|---|---|---|
| `<loop>.md` | One loop: its goal, what it may touch, how it is measured, what is out of bounds | A person |
| `ROUND.md`, `SHIP.md` | What an agent does in one round, and in one that brings changes to `main` | A person |
| `ideas/<loop>.jsonl` | What could be tried next | `idea`, from any round |
| `ledger/<loop>.jsonl` | What was tried, the numbers, what was learned | `keep` and `drop` |
| `proofs/open/`, `proofs/mended/` | The list of bugs, each a script that shows it, and those that are mended | The loop `walks`, and `keep` |
| `walking/` | Hands and eyes on the app in a browser: what finds bugs and runs their scripts | A person |
| `measures/<loop>.py` | How a loop is measured: `run(a, b, work)` gives numbers of both sides | A person |
| `run.py`, `verdict.py` | Whose turn it is, and what the numbers mean | A person |
| `places.py`, `stand.py`, `heavy.py`, `limits.py` | Checkouts, servers for a measure, heavy jobs one after the other, the Claude plan's limit | A person |

What can be made again or is private stays in `.scratch_loops/`, which git ignores: checkouts, builds, logs, pictures, dropped patches.

## By hand

From the top of the checkout of the branch `loops`:

```
python -m loops.run status                     what happened, what is open, how much of the week's limit is used
python -m loops.run next --lane 9 --only quick  one round of one loop, now
python -m loops.run idea smooth --what "..." --why "..." --worth 4
```

- To stop everything after the rounds that are running: write a file `.scratch_loops/PAUSE` with the reason in it. Delete it to go on.
- To rest one loop: `paused = "why"` in its page.
- `status` also lists what waits for the owner: signing in, accounts, players' data and where the site runs (`OWNERS` in `book.py`). No round may touch those files.
- `loops.limits` stops new rounds when the loops run ahead of the week, and leaves the last 15% of the week's limit to the owner.

## Why it is built like this

People who ran agents for days and wrote down what happened agree on a few things, and each is in here for a reason.

- **A fresh agent each round, and files between them.** Long sessions forget and give up, and a stop hook that sends one agent back is broken on Windows today.
- **One task a round.** More than one, and none gets finished.
- **The scorer is out of reach.** Agents make tests pass by changing the test.
- **Counts before times.** On a busy laptop a time says little; bytes, queries, layouts and jumps say the same twice.
- **A missing number is not a zero.** One project kept three days of changes for the worse because of that.
- **What was dropped is written down.** Otherwise every agent finds the same bug again.
- **Somebody tries to prove an idea wrong before it is built.** A round costs an hour, and that costs minutes.
- **Few loops, each with its own files.** Many agents on the same code wait for each other and break each other's work.
- **No waiting for the clock.** Half the hours of the agents that built this went into waiting for tools, and fixed pauses and whole test suites were the largest parts of it.
- **A loop rests when it brings nothing.** Finished loops polish for ever.

## To add a loop

1. Write `measures/<name>.py`. Show that it says "same" for the same code three times, "worse" for a fault you plant and "better" for a mend.
2. Write `<name>.md`, with the settings of `Loop` in `book.py` at its head.
3. Give it a few ideas. The next free turn takes it up.

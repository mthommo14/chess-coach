+++
goal = "Find bugs that a player meets, and put each on the list with a script that shows it."
may = ["loops/proofs/open/**"]
adds = ["loops/proofs/open/**"]
measure = "walks"
weight = 1.0
most_lines = 600
beside = true
rest_after = 3
+++

# Walks through the app that find what is wrong

This loop mends nothing.
It walks through the app the way people do and writes down what is wrong, so that the loop `bugs` always has something worth mending.

## What better means

New bugs on the list, each counted by how bad it is for a player: 8 for lost work, a wrong board or false chess, down to 1 for a button without a name (`loops/walking/kinds.py`).
A bug counts when its script meets it three times in a row in a fresh browser, on the checkout as it is.
A script that shows nothing, or a bug that is on the list already, is a no for the whole round: take it out and judge again.
One that is false costs more than one that was missed, because an agent will spend a round on it.

## The three finders

All run from the top of the checkout of `loops`, as `python -m loops.walking.ground loops.walking.<finder> <your checkout> --port <your port>`.
What they find goes to `.scratch_loops/walks/`, with pictures.

| Finder | What it does | What it finds | How long |
|---|---|---|---|
| `walker` | Many random steps by code with a seed: click, tap, type, drag, draw, Back, reload, two windows, no connection, another size, dark, keyboard. After each step it reads the page and compares the board with its position. | Lost moves, wrong pieces, errors, buttons out of reach, cut words | 20 minutes walk about 28 seeds and 1,400 steps; to shorten what it met and see it three times takes 5 minutes more, and up to 40 when much is wrong |
| `facts` | Every sentence about a move against the rules, and some puzzles, labels and answers against Stockfish | False chess | 8 minutes for 22,000 sentences, 460 boards, 40 puzzles and 60 labels |
| `people` | Claude as six people with a goal and a device, who see pictures and report what is wrong for them | What makes no sense, which no code can tell | 2 minutes each, all six in 11, for 3,000 to 5,300 tokens written and 0.3 to 0.75 million read by each, most of them from the cache |

What `walker` and `facts` print as shown is written as a script already.
What `people` report is a lead, with the steps that led to it, and nothing more.

## What a round does

1. Run `walker` without `--seeds`: it takes seeds that nobody has walked.
   Then run `facts` with a new `--seed`, or two or three of the `people`, whichever the last rounds did not.
2. Look at the picture of each finding before you believe it.
   Ask whether this player at this place would call it wrong, and read what `app/docs/desktop-ux.md` and `docs/DESIGN.md` say about that place.
   What was meant to be so is no bug.
3. For each lead of the `people` write a script that begins at `player.opens(...)` and looks at the one thing that is wrong.
   `loops/walking/listed.py` says how a script looks, and the methods of `Player` in `loops/walking/player.py` are all it may use.
4. Run it: `python -m loops.walking.ground loops.walking.proving <your checkout> <file> --port <your port>`.
   Three times "wrong" in the same words, and it is a bug.
   Otherwise find out what the step was that made it so, or let it go.
   A script must not end with "right" because it never got to the place.
   A key goes nowhere while the page still opens, and nobody notices; a button that is not there stops the script.
   So go there by names, and ask with `must_read` or `box` for what has to be there before the look.
5. Make the script short and its words plain, for the one who mends it: what the player does, what they meet, what should be there.
   Put it in `loops/proofs/open/` under a name that says what it is.
6. Commit and judge.
7. A check that cried wolf, or something that no check sees, goes into `--learned` and as an idea to this loop: only a person changes the finders.

## What to try first

Leads that have no script yet, and more places to walk, are in `loops/ideas/walks.jsonl`.

1. **People where nobody was yet.**
   The six began at the start page each time.
   Send them to Progress, the encyclopedia, "You" and a game against the computer that is nearly over, with `--at progress --goal "..."`.
   Of the 22 leads that they brought on 26 December in eleven walks, 12 were true, for nine bugs, and eight of these no check had met before.
2. **The states of the server at small sizes**: no connection, a coach that is away, a page that takes long.
   Three of the first bugs are such notices that take the room of something else on a phone 360 wide.
   `player.connection("none")` and `"slow"` do that in a script.
3. **`facts` with more puzzles**: `--puzzles 200` asks Stockfish for each, about two seconds a puzzle.
   One false "wins a pawn" in 40 means that there are more, with other words.
   One script for each way of being wrong is enough, not one for each puzzle.
4. **The end of long things**: a game of 80 moves, a talk with 30 answers, a lesson with its last step done.
   The walker seldom gets that far, because it goes somewhere else after a few steps.
5. **Two windows at once**: the same game in both, a move in one, then the other.
   The walker opens a second window, and has found nothing there yet.
6. **Keyboard alone, from the first Tab to a finished puzzle**, written as a script by hand.
   `people keyboard` reported nothing, and one walk is little.

## What is out of bounds

- Anything but new files in `loops/proofs/open/`.
  Whoever finds a bug does not mend it in the same round, because then nobody else has seen it.
- Wishes and taste.
- The coach's answers: the loops `coach` and `questions` have them.
  Walks run with the coach switched off, so nothing is asked of a model.
- Real players' names, games or messages in a script: only `example_player`, called Alex.
- The live site, and any address but the one that the finder opens.

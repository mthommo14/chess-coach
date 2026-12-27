+++
goal = "Somebody who opens the app gets to the board sooner, learns more from their own mistakes, and leaves knowing what comes next"
may = ["app/src/**", "engine/src/chess_coach/**", "!engine/src/chess_coach/harness/**", "!engine/src/chess_coach/knowledge/**", "engine/tests/**", "docs/api.md", "docs/shared.json"]
measure = "learn"
most_lines = 400
+++

A round makes one thing about learning, or about the fun of it, better, and a player would notice it without being told.
"I learn best by doing" is the owner's sentence, and the board comes before any text.

## What better means

- The board asks for a move after a press or two, and not after a talk.
- What went wrong comes back on another day, about 1, 3 and 7 days later, until it goes right.
- Puzzles are mixed, so that nobody knows beforehand which idea to look for, and hard enough to be worth it.
- Whoever stops knows what comes next, by name and with an end to it.

## How it is measured

Eight made-up learners use the version as it is and the one with the change, for a week of their time, in a real browser.
`loops/learning/cast.py` says who they are: a newcomer, a child, somebody bored on the sofa, a club player, somebody who only plays blitz, a strong player, one on a phone, and one who comes now and then.
They press what the page offers and move the pieces.
Who reads does what a lesson tells them, and who does not read presses the light button.
Their moves come from Stockfish held back: it does not think of some moves, does not see what some run into, and is worse at quiet moves, defence and loose pieces, which is what the made-up player's own games show.
What they forget follows the curve that spaced repetition goes by.
Everything that is luck hangs on a seed, so both versions meet the same person.

| Goal | What it counts |
|---|---|
| presses until a piece moves | Presses in a visit before the first move of theirs. A visit without a move counts 20. |
| own slips put right | Puzzles that went wrong, came back once on another day and were solved then: the average of the shares within 1, 3 and 7 days. A set done over and over does not count |
| own game mistakes practised | Different mistakes from their own games that they solved or met as puzzles in the week |
| learned and kept | Puzzles they could not do before and will still know two weeks after the last visit, by the forgetting curve |
| neighbours with another idea | Puzzles whose main idea is not that of the one before |
| puzzles that fit | New puzzles that this learner would solve at the first try with a chance between 40% and 90% |
| visits with a next step | Visits that end with something in sight that names a next step or a day |

What must not get worse: moves for each press, seconds until a piece moves, dead ends, the same puzzle twice on one day, words on the page, claims about a position that are false, and errors.

A dead end is a place with nothing to press that leads on, or only with what they have pressed there twice already.
A claim is checked when it names a move with its number, where a piece stands, a mate, what a move wins, or the win chance that a move leads to.
Code and Stockfish decide it, and nobody's opinion.

By yourself: `python -m loops.measures.learn <the checkout of loops> <yours> <your work folder>`, through `loops/heavy.py`.
Each learner leaves `log.json` there, with everything they saw and did, and the first five leave pictures of day 0 and day 3.
A run takes about 25 minutes, and the wait for the heavy slot comes on top.
The same version twice gives nearly the same numbers: all eight did the same things in the last check, and only one page had scrolled a little further.
So a difference that is more than a hair comes from the change.
But one press more or less also changes what a learner does after it, so a number counts only when it moved for most of the eight.
Read the log of one learner before you believe a number.

## What a round does

1. Take one idea, and play through it yourself as one of the eight before you change anything.
2. Say which number should move, and for whom.
3. Change it where it comes from, for the phone and for the desk, light and dark.
4. Run the measure by yourself, and read one log beside the pictures.
5. Look at the page once more as the person it was meant for: would they come back tomorrow?

## What this can tell, and what it cannot

There are two real players, so no test with two groups of people can say anything: that would take hundreds.
This stands in for it, and it is honest about less.

It can tell:
- what the app does to somebody who behaves like this: what it offers, how soon, how often a mistake comes back, where it leads nowhere;
- whether a change did that on purpose or by accident, because both versions meet the same eight people with the same luck.

It cannot tell:
- whether slips that hardly come back come back even less. "Own slips put right" stands at 0.14 today, because most days begin with yesterday's whole set. A planted mend took it to 0.54, and a planted fault that kept slips away for weeks only to 0.06, which is within luck;
- whether anybody has fun. Nothing here smiles, gets bored or tells a friend. A change that is only for the fun of it moves no number, and this loop turns it down. A blind panel, in which Claude as five different learners compares both versions, was planned for this and is not built;
- whether a change flatters. Points for pressing were tried on it and got a no, because they moved no number, and not because anybody saw through them. Points beside a real mend would get a yes, so whoever reads the change has to object;
- whether a real player gets better. "Learned and kept" is a model of memory from the research, with guessed numbers in it. It is good for comparing two versions, and says nothing about a rating;
- what somebody does who reads slowly, asks the coach, or presses something unexpected. The coach's model is never asked here;
- the very first visit of somebody without any games. The newcomer here is the made-up player who told the app that they are new;
- lessons that are given by the coach. They are the loop `coach`'s;
- how well the easiest puzzles do. The library of the made-up player begins at a rating of 800, so a set for somebody new is refused there, which is not counted as an error;
- how good a game against Stockfish is. From step 4 on its slips come from the clock and cannot be repeated, so it plays here without them, and a learner has had enough of it after eight moves a day.

The best number of all is missing: what the two real players do from one week to the next.
Idea 8 is about keeping it.

## Out of bounds

- Points, medals, confetti and streaks for pressing. They wear off, and no number here moves. A streak that breaks has to be one that can be mended.
- Racing. Whoever rushes through puzzles gets worse, so nothing may ask for speed.
- Words on the page that are there for the measure: a "next step" that is none, a "your move" where nothing waits.
- Easier puzzles to make the share that is solved look better, or the same ones again on the same day.
- The coach's harness and the knowledge: other loops have them.
- A changed table, except as a new step at the end of `migrations.py`. A player's history is never thrown away.
- Anything that leaves the player's own data. What is kept about them is for them, and is not sent anywhere.
- New words for the main things of the page without need. The learners know the light button (the one that Enter presses, or the light one of a phone's pill), "Your move", "... to play", "Show me", "Once more" and "More of the talk". They press any other button by its place, so a new one works, but a light button that is no longer marked is not seen.

## First ideas

They come from the logs and the pictures of a club player, of a newcomer and of a child who does not read, read beside docs/DESIGN.md and what the owner asked for.
The list that a round is handed is `loops/ideas/learn.jsonl`, with the same numbers.

| | What | Why it should help | What should move |
|---|---|---|---|
| 1 | After a set the light button leads on to the next step or to what is due, and "Once more" becomes a small one beside it. | Today the button that Enter presses says "Once more". So in a week the child ends the same set of two puzzles thirteen times, and the club player meets only ten different ones. The next step is there already, as a small chip. | same puzzle again that day, learned and kept, own game mistakes practised |
| 2 | A puzzle that went wrong comes back the next day, then after 3 days and after 7, and after 21 as now (`WAITS` in comeback.py). | The first wait is 2 days now, and the second 7. What was seen once is half gone by then. The research on own mistakes says 1, 3 and 7. | own slips put right, learned and kept |
| 3 | Coming back on another day opens the start page of that day, with the finished set of yesterday one press away, and not the finished set itself. | The page opens on yesterday's result with "Once more" under it. The day's offers, and the puzzles that are due, are only behind the plus sign. | presses until a piece moves, own slips put right, same puzzle again that day |
| 4 | What is due comes first on the start page, before the last game and a half-read lesson. | It is the one thing there that is about their own mistakes and gets worse by waiting, and it begins on the board. In `waysOf` it stands third. | own slips put right, presses until a piece moves |
| 5 | Going through a game asks for the better move at each moment before it shows it: the board says "You played Nf6. Find better", and a move answers. | "Go through it" is six presses of "Next moment" and no move of theirs. "Try it again" is there, small and grey. This is the owner's own wish: to analyse their games and to learn by doing. | presses until a piece moves, moves for each press, own game mistakes practised |
| 6 | The moments of a game that they got wrong again, or never tried, come back as puzzles like any other slip. | A mistake that was looked at in a game review is not kept as one to practise, so it is seen once and is gone. | own game mistakes practised, own slips put right |
| 7 | The puzzles of a set are mixed: at least three ideas among eight, the weak spot among them more than once, and no title that gives the idea away before the set is over. | A set is called "Hanging piece" and has eight of them in a row, so nobody has to find out what to look for. Mixed practice did about twice as well as blocks in a later test (72% against 38%), though it feels harder. | neighbours with another idea, learned and kept |
| 8 | Keep what the numbers of this loop need from the real players, in their own data: a table for visits (when it began and ended, what was offered first, what was pressed) and one for tries (puzzle, move, seconds, right or wrong, why this puzzle was chosen: due, own game, library), and a page of their own that shows it. | `attempts` keeps how many wrong moves there were and not which, nothing says when a visit began or ended or what was offered, and nobody can tell afterwards why a puzzle was chosen. With it the two real players can be followed from week to week, which no made-up learner replaces. Privacy first: it stays in the player's own state, goes with everything else when they delete their data, and nothing sends it anywhere. A new step at the end of `migrations.py`, and docs/api.md with it. | none here: it is for what these numbers cannot tell, so it has to go in with a test and by the owner's word |
| 9 | The last sentence of a set is in sight when it is over: "7 of 8 the first time. The one that got away comes back on Monday." | The talk is not scrolled down to it, so the one finite next step that the app names is below the edge. | visits with a next step |
| 10 | Every way out of the app names one next thing with an end to it: "Tomorrow: 3 of your own positions, about 4 minutes". | After a game against Stockfish, a review or a lesson there is only what was. A plan with an end is what keeps people going, more than points do. | visits with a next step, dead ends |
| 11 | After a wrong move the board shows what it runs into, the reply as an arrow and one reason under it, until the next move is made. | "That takes you from 82% to 7%" says how bad it is and not why, and goes away by itself. One reason at the moment of the mistake is worth more than a line in the end. `POST /api/wrong-move` has it already (`why`, `line`). | words on the page must not grow; learned and kept does not see it, so judge it by the pictures |
| 12 | New puzzles are chosen so that about two of three go right the first time, by how the last ones went and not only by the rating. | Of ten new puzzles the made-up players get 3 to 6 right at the first try. What is always right teaches nothing, and what mostly goes wrong makes people stop. | puzzles that fit, learned and kept |
| 13 | Enter works after a press on the talk. | After a click on the words of the coach the focus is on the sheet, and Enter does nothing until one clicks elsewhere. The light button promises it. | none here: show it with a test. It is a fault that everybody meets who reads |
| 14 | A mistake that they make again and again gets one page of its own: "You leave the back rank open: 4 games", with the positions to solve, one after the other, and how it goes from week to week. | "Identify recurring mistakes" is the owner's first wish. The clusters are there (GET /api/progress), as text and numbers. | own game mistakes practised, neighbours with another idea must not fall |
| 15 | In a first lesson everything that is said after a move comes at once, so that the next board is one press away and not two. | After each right move somebody new presses "Go on" twice: once after "Yes. There it goes." and once after the rest of the same thought. There are 29 such steps in the first eight lessons, and the newcomer goes through all of them in three days. | moves for each press, presses until a piece moves |
| 16 | A set is never two puzzles long: the puzzles from one game are filled up to six with others of the same idea, from their own games first and then from the library. | The last game gives two. They are done in a minute, and then the page says "2 of 2 done" and "Once more", so the child does the same two again and again, all week. | same puzzle again that day, own game mistakes practised, learned and kept |
| 17 | On a tablet and on a phone the start page shows what is worth doing today without scrolling. | On a screen of 1024 by 768, and on a phone, only the card of the last game is in sight. The puzzles, the lesson and the game against Stockfish are below the edge, and who does not scroll never learns that they are there. | presses until a piece moves, own slips put right |
| 18 | A game against Stockfish that is over or was given up offers one thing from it: the move where it turned, to be found on the board. | The light button starts the next game, and nothing else is in sight. So the child plays, gives up and has an empty board again, and what went wrong in that game is never looked at. | own game mistakes practised, dead ends |
| 19 | After a good move that is not the answer the light button goes on with the set, and "Keep playing" is the small one beside it. | Today the light button leads out of the set and into a game against Stockfish. Whoever presses it plays on for two to three minutes of a visit of twelve, and the puzzles that are left wait for another day. | own game mistakes practised, learned and kept |
| 20 | The word about a game that was left stands somewhere else than the question, so that the next puzzle says at once what is asked. | For ten seconds "You left your game" and its Undo stand where "White to play and win" would be, so the first puzzle after a game has no question. | none here: show it with two pictures |

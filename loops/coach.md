+++
goal = "Find the most frequent cause of lost points in the coach's answers, and mend it in tools, context, routing or code."
may = ["engine/src/chess_coach/**", "engine/tests/**", "docs/api.md", "!engine/src/chess_coach/harness/7-mark.md", "!engine/src/chess_coach/coach/playbook/rules/**", "!engine/src/chess_coach/coach/openrouter.py"]
measure = "coach"
weight = 2.0
most_lines = 500
tries = 2
+++

# A coach that answers better, by better tools and not by better words

The model is a librarian: it picks a small tool or two and passes on what they return.
Everything that code can do, code does.
So a round looks for what the code gave the model, did not give it, or let through.
Changing the words of the instructions was tried many times (`engine/evals/TRIED.md`) and brought next to nothing.

## What better means

The mark of the answers, from 0 to 1, over conversations that the round has not read.
A point counts by its weight, and a thing that must not happen takes some away.
Nothing else may get worse for it: false answers, checks by code, tool calls, calls of the model and tokens for each answer, the characters of the standing instructions, and the seconds that the code itself takes.

## How it is measured

`loops/measures/coach.py` asks the coach before and after the same conversations through the app's own chat.
In the place of the paid model stands Claude Haiku 5.5 with low effort, on the login of this computer.
Claude Opus marks both, twice for each conversation, and a third time where the two readings differ.

- A round reads the 31 conversations of the kinds `rule`, `endgame`, `game`, `puzzle`, `nerves`, `meant` and `talk`, as they are written.
- What decides are all the others in two wordings, and those that a round reads in other words.
  With what the loop `questions` had added by 29 December 2026 that is 103 conversations on each side, counted as 67 pairs.
- A request that both versions send alike has one answer for both, so a change only shows where it does something.
- With a gain under 0.005 it ends there.
  With more it asks what the change touched again: once when that is most of them, and up to three times when it is few.
- A second judgement keeps the answers of the first wherever the coach still sends the same, so only what the mend changed can move.
- `coach.md` in your work folder says after each judgement how many of the 67 your change touched, and what it gained in each.

What it can see, worked out with the spread of the coach's answers in the last days of December 2026 (one answer moves by 0.10 when nothing changes):

| Conversations that the change touches | What it gains in each | Called better |
|---|---|---|
| 5 | 0.10 | 19 of 100 |
| 5 | 0.20 | 89 of 100 |
| 8 | 0.10 | 66 of 100 |
| 8 | 0.15 | 95 of 100 |
| 10 | 0.10 | 81 of 100 |
| 15 | 0.05 | 50 of 100 |
| 15 | 0.08 | 83 of 100 |
| 25 | 0.05 | 62 of 100 |
| any number | nothing | 0 to 2 of 100 |

So a mend has to help about ten of the 67, and a small gain has to be broad: go after what happens often.
Two rounds of 28 December gained 0.03 and 0.04 in what they had read and 0.009 at most in the rest, because their rules heard the wordings that they were built with and few others.
Before you judge, make up thirty questions of the kind that you mend, in words of your own and on boards that no conversation has, and count in how many of them the code now does something else.
When it is less than two in three, the rule is too narrow and a judgement is three hours for nothing.
It is as blind to harm in a few: a planted fault that ruined two conversations and left the others alone was called "same".
So look with `try` at what the change does to the conversations that it was not meant for.

The stand-in is no copy of the paid model.
On an older version that both were asked, its mean was 0.60 and that of the paid model 0.68, over 51 conversations.
It agrees with the paid model about which conversations are hard as well as it agrees with itself on another day (0.56 and 0.58).

## What a round does

1. Read the ledger, so that you do not try the same again.
2. Look at what the coach loses now.
   `python -m loops.measures.coach try <name> ...` asks conversations that you may read, and prints the lost points and what was false.
   Take ten of them, the weak ones first, and read the answers and their traces in the folder that it names.
3. For each lost point ask what went wrong first: nothing looked up, the wrong passage, the wrong tool, no tool for it, too many tools, a tool that gave the wrong thing, something that the model had and ignored, code that answered beside the question, a check that took it out, too long, or false.
4. Choose the cause that costs the most over all of them, and not the worst conversation.
5. Mend it where it begins, for every question like it.
   A mend that names a conversation, a player or a wording from the test is no mend.
6. Write a test for it, and try the same conversations again.
   One answer is mostly luck, so look at whether the cause is gone and not at the mark.
7. Commit, merge `loops`, and judge.
   A judgement works for about 25 minutes when the change touches everything, as long again when the base has to be asked first, and 40 minutes more after a gain.
   Waiting for the other heavy programs comes on top and can take longer than all of it, so do not use a judgement to find out whether something works.

## What to try first

From the marks and answers of the coach as it is: 0.638 over 108 conversations, and 0.593 over the 27 that a round may read.
Something false stood in half of all conversations, by two readings.
Weakest are plans and their own games (0.50), nerves (0.53), endgames (0.55) and wrong beliefs (0.59).
These were read by hand in the twelve weakest that a round may read.
`loops/ideas/coach.jsonl` has them too, and there each is crossed off when it is done.

1. A follow up without its subject.
   "why the 4th row and not the 5th" and "ok so f4 comes, what do i do" are looked up as they stand, and what comes back is about something else.
   Carry over what the answer before was about: the passage, the opening, the position and the ending.
2. A name in the question that code does not hear.
   "why do i keep losing to the vienna" is answered by code with all mistakes of all openings.
   Filter their games by the opening, the way it was lost, the colour and the day that they name.
3. The wrong game.
   "won and lost on time last week" brought a game that ended by mate.
   The search for a game has to know how it ended, and an answer about a game has to keep to the game they named.
4. Endings without their method.
   Stockfish's line comes back and nothing says what the plan is.
   Tell from the pieces on the board which ending it is, and hand over the passage that teaches it with the line: king and pawn, rook and pawn, two rooks against a king.
5. A pasted game of which one move is explained.
   Go through all of it: the first mistake, the move that decided it, how it ended, and the name of the trap when it has one.
6. Talk about the tools.
   "The tools give no chance figure after that move" was said to players in four of the twelve.
   A check can send that back or take the sentence out.
7. "Am I winning" is answered with "about level".
   The tool has to return why, in a sentence for this level.
8. Chess words that a new player does not know, such as rank, file and box in.
   A list by level can find them, and put the plain word in their place.
9. A plan of 13 steps for somebody who only asked what to do tomorrow.
   Look at when code may answer without the model, and what it does when the question has a mood in it.
10. Something false that a tool had right, such as a time or a game that is mixed up with another.
    `coach/proof.py` could hold numbers, names and dates of the answer to what the tools returned in this conversation.

## What is out of bounds

- Everything that marks, and the conversations themselves.
- Reading the conversations of the other kinds, those in other words, or `held_out`: a gain on what you have read says nothing.
- `playbook/rules`: what the coach must hold to about truth is not up for trial.
- `coach/openrouter.py`: it is the door to the paid model, and what goes wrong there costs money that nobody sees here.
- `CHESS_COACH_JEV` and `CHESS_COACH_MEANING`: both cost money and are off in the measure.
- `chat._prompt`, `chat.options` and `turn.translator.feed` keep their names: `engine/evals/client.py` takes hold of them, and without them no conversation can be asked.
- Longer instructions, one more question to the model for each answer, and one more tool that does nearly what another does.

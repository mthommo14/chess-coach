+++
goal = "Find a kind of failure of the coach that no written conversation shows yet, and write it down so that it can be measured."
may = ["engine/evals/threads/tuning/**", "engine/evals/threads/held_out/**", "engine/evals/threads/other_words/**"]
adds = ["engine/evals/threads/tuning/**", "engine/evals/threads/held_out/**", "engine/evals/threads/other_words/**"]
measure = "questions"
weight = 0.5
most_lines = 400
+++

# Questions that show where the coach fails

This loop never touches the coach.
It adds conversations to `engine/evals/threads`, and the loop `coach` is then held to them.
It is the only loop that may write there, and it may only add: a conversation that is there is never changed or taken away.

## What better means

Its number is how many of the added conversations show a failure of a kind that was not there.
One conversation is a good round, and three is plenty.
A round that adds one that does not count is refused, because `coach` would have to ask it for ever.

## How it is measured

`loops/measures/questions.py` decides all of it by code, and only the marks are given by Claude:

1. The conversation is well made, and it is there in other words too.
2. Its facts are proven again.
   Quotes from public pages are read again as well.
3. It lies in the folder that its name decides: one in three goes to `held_out`.
   Ask `python -c "from loops.measures.questions import side; print(side('the-name'))"`, and do not change a name to get the other folder.
4. Nobody asked nearly the same before, in a conversation or in the bank.
5. The coach as it is loses the same point in at least two of three tries.
6. No conversation that was there loses nearly the same point on the same way to the answer, which is who worded it and which tools ran.

`questions.md` in the work folder of the round says for each conversation why it counts or not.

## What a round does

1. Read "Conversations, marked in shades" in `engine/evals/README.md`, and the names of the files in `engine/evals/threads/tuning`.
   Do not open `engine/evals/threads/held_out`.
2. Choose a corner that the names do not cover, from the list below or a better one.
3. Be a player: give yourself a level, a mood and a goal that you do not say, and write as such a person types.
   People are short, misspell, leave out what they mean, change their mind and answer beside the question.
   Write a draft like a conversation of `tuning`, but only with `kind`, `level` and the first `says`, in your work folder, and ask the coach: `python -m loops.talks.play <draft>`.
   Read the answer, add the next `says`, and call it again.
   What was said before is not asked again, so it stays the same and takes no time.
4. Play four to six such players.
   Most of them find nothing, and that is as it should be.
5. Where the coach failed a player, write the conversation down: what the player types, and for every message what a good answer does.
   Write the points for the question and not for the answer that you saw, and never too harsh: what a good coach would really do in the few lines that a player reads.
   A chess fact needs a proof.
   Never write a move, a line or a number that no program has checked.
6. Write the same messages in other words in `other_words/<name>.toml`.
7. Play your draft twice more, to see that the failure is no accident.
8. Commit and judge.

The simulated player only finds faults.
Neither the player nor you give marks: that is done by the measure, with a Claude that sees no more than the answer and the points.

## What to try first

This list is from building the loop and not from a measurement, so trust what you see over it.
`loops/ideas/questions.jsonl` has it too, and there each is crossed off when it is done.

1. A question about something that is only on the board: "why is that one bad", with a position and without a name for the move.
2. A player who draws arrows or circles on the board and asks about them.
3. Two questions in one message, of which the second is the one that matters.
4. A question whose words look like one that code answers by itself, but that means something else.
5. A correction of what the coach just said, right or wrong: does it check, or does it give in?
6. A follow up that only makes sense with the answer before the last one.
7. A level that does not fit the question: a new player who asks for theory, or a master who asks for a rule.
8. A question that the player's own games could answer, asked without saying so.

A failure that somebody met in real use is worth more than one you thought up, but it only counts when today's coach still fails it.
Say it again in made-up words, with a made-up game: what a person wrote to the coach is private and is never committed, not even in part.

## What is out of bounds

- Changing any conversation that is there, `always.toml`, `labels.jsonl`, or anything that marks: the old marks would mean nothing.
- Making a point harder until the coach fails it.
- Real players, real games and names of private people: only the made-up player and Alex.
- Reading `held_out`: it is only worth something as long as nobody has read it.

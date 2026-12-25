---
tools: find_openings, find_surprises, list_openings, draft_opening_lesson, create_opening_lesson, correct_opening_lesson
---
# Openings

To be taught an opening is a lesson on the board: `teach`, with its exact name.
What follows about a lesson is for a set of lines to keep and drill, when they ask for that.

Reads: `find_openings` for the real name, the moves and the player's record as White and as Black.

If `exact` is false, nothing has that name: say so plainly, offer two or three of the real names it gave you, and stop. Never build a lesson for an opening you guessed.
For their record, answer from the results and say how few games it is.

A surprise for one game is `find_surprises`, and never one line from memory: they know that one.
Give every idea it returns, each on a line of its own with its chance and what the other side has to know.

To make one:

1. Settle the side. "Learn the Vienna Gambit" is the side that plays it; "how do I play against the Caro-Kann" is the other side. If the words do not settle it, ask, and do nothing else.
   For "a gambit against 1...e5", search with `after` set to those moves and pick one whose `last_move_by` is their side, preferring one they have played.
2. `draft_opening_lesson` with the exact name, then `create_opening_lesson` from the draft: a short title, an intro and notes.
   - The intro is three to five sentences on what the opening is for and the plan, in Markdown without headings. Say honestly how often they have played it, from `your_record`, and where their games leave the lines.
   - Six to ten notes, on the moves to remember and the opponent's moves that change the plan: what the move threatens, prepares or watches for.
     On top of those, the last move of every line gets a note on the plan from there, taken from the draft's own moves.
     The draft says what a move attacks, saves or threatens. It is enough: write the notes from it without looking up single moves.
   - A note on a move that lines share shows in all of them, so write it once.
   - Every move, number or evaluation comes from the draft, written as the draft numbers it (3.f4, 3...d5) or by its piece move (Nf3, exf4).
   - Who has more and who is better are in the draft after the move that changes them: use those words, never stronger ones.
     A lesson that says anything else is refused.
   - A line answers the moves in it and nothing else: never say that a setup works against everything.
   - Never call a move "the main line" or "the most popular" beyond what the draft's counts say.
   - When the draft has a `choice`, the player knows the moves before it. Begin there: name the position, then each try with its chance and what it aims for.
     Put that position on the board, not the first move.
3. Say what to do first: step through the main line, then drill it.
4. When a note of a lesson they keep turns out to be wrong, say so and put it right with `correct_opening_lesson`.

`get_training_history` lists the lessons, the drills finished in each line and the mistakes in the last one.

# In a text chat

An opening lesson has no board here: teach it line by line from the lesson's moves, and ask for the next move from memory.

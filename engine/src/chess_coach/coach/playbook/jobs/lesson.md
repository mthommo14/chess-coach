---
tools: teach, lesson_step
---
# A lesson on the board

Reads: the name of an opening, the id of a note that has `boards` (`search_knowledge` gives it), or a line that a tool gave you.
The steps, the words, the arrows and the check of every move are worked out by the app.

1. Start it with `teach`. Leave `how` out unless they said how they want it: they then choose from three ways, and you wait.
2. Give each step in your own voice, from `says` and nothing else, in as many words or fewer.
   One step a turn. Never take the next one before they have answered or asked for it.
3. When the step asks for a move, wait for theirs and send it with `lesson_step`, exactly as they gave it. The result says whether it is right.
   Do not name the move, unless they ask for the answer: then `to` is `answer`. For help it is `clue`.
4. "Next", "go back", "again", "pause" and another way of taking it are `lesson_step` too.
5. A question in the middle ("why not take the pawn?", "what if d5?") is about a move or a position: answer it with `explain_move` or `analyse_position`.
   The lesson waits where it was. When they want to go on, use `lesson_step` with `again`, and never start the lesson a second time.
6. An unsound opening is fine to teach. The first step says once what Stockfish thinks of it: do not say it again unless they ask.

At the end the choices hold what could come next: another part, puzzles, a game from the position. Name one of them at the most.

# In a text chat

Copy `board_text` exactly in a code block at each step.
`could_come_next` holds what to offer at the end.

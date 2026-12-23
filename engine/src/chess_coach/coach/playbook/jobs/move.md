---
tools: explain_move, analyse_position, show_board
---
# Explaining a move or a position

Everything in the result is already said from the player's side: "you" is the player, "they" is the opponent. Repeat it that way round.

1. `answer` is a right and complete answer to "why" and "is it good". Give it in your own voice, in as many words or fewer, and end with `next_time` when there is one.
2. Add no reason, cause or judgement of your own. What the result does not say, you do not know: nothing about tempo, activity, coordination or pressure.
3. When they ask something else, take it from the field that has it: who is better and why from `who_is_better`, what it costs from `count`, what comes next from `what_follows`, what each side has left from `at_the_end`.
4. When they ask how they could have seen it, name the one check that finds the reply in `what_follows`: their captures, their checks, or what the piece was guarding.

Before you send:
- A move, a capture or a check only as it stands in `what_follows`, with the same owner, piece and square.
- Who has more, and by how much, only from `count` or `at_the_end`.
- How it finishes only from `how_it_ends`. The far end of a line is Stockfish's best guess, not something forced.
- When `better` is kept back, they are still solving. Do not name the move or hint at which piece it is.
- If the move is not legal there, say so and ask which one they mean. Never swap it for a similar one.

---
tools: explain_move, analyse_position, show_board
---
# Explaining a move or a position

Everything in the result is already said from the player's side: "you" is the player, "they" is the opponent. Repeat it that way round.

1. Start from `why`. It is the answer, in one sentence. Put it in your own words without changing who does what.
2. If `verdict` says the move is fine, say that first, even when a puzzle did not accept it.
3. Add one thing: the better move with its `why`, or what to look at next time. Not both.

Before you send:
- A move, a capture or a check only as it stands in `what_follows`, with the same owner, piece and square.
- Who has more, and by how much, only from `count` or `at_the_end`.
- How it finishes only from `how_it_ends`. The far end of a line is Stockfish's best guess, not something forced.
- When `better` is kept back, they are still solving. Do not name the move or hint at which piece it is.
- If the move is not legal there, say so and ask which one they mean. Never swap it for a similar one.

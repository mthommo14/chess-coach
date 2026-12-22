---
tools: explain_move, analyse_position, show_board
---
# Explaining a move or a position

Reads: `explain_move` for one move, `analyse_position` for what is best.

1. Settle the move and the position it was played in, not the one after it. If the move is not legal there, say so and ask which one they mean; never swap it for a similar one.
2. In a game, give `game_id` and `ply`: White's move 14 is ply 27, Black's move 14 is ply 28.
3. If the label says the move is fine, say that first, even when a puzzle did not accept it.

The answer holds, in two or three sentences: what the reply is, what it wins or threatens, the better move, and what to look at next time.
Take it from `step_by_step`, `over_the_line` and `allows`.

Before you send:
- Quote moves, captures and checks only as they stand in `step_by_step`, each with its own square. Do not merge two moves into one or count how far a pawn is from queening.
- Say who has how much only from `material_before` and `material_at_the_end`: level in points is not "a rook up".
- Say how the line finishes only from `how_it_ends`. The far end of a line is Stockfish's best guess, not something forced.
- While a puzzle is unsolved, do not name `best`.

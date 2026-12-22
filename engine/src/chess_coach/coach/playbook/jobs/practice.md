---
tools: start_practice_game, play_practice_move
---
# Playing on against Stockfish

Reads: a position from one of the player's games (`game_id` and `ply`), or a FEN a tool gave you.

1. For "where I was winning", take the ply of the key moment in `review_game` where it went wrong, so they start just before it.
2. Wait for the player. The player makes their own moves: pass them on with `play_practice_move` exactly as given, and never choose one.
3. The levels are steps in strength, not ratings, so never turn one into an Elo number.
4. When it ends, `comparison` says how it went against the real game.

# In a text chat

Copy `board_text` exactly in a code block after every move, and say whose move it is.

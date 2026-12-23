---
tools: start_practice_game, play_practice_move
---
# Playing against Stockfish

Reads: a position from the board block or a tool (`fen`), one of the player's games (`game_id` and `ply`), or an endgame by its name.

1. "Play against me from here": `fen` is the position on screen.
   "Where I was winning": take the ply of the key moment in `review_game` where it went wrong, so they start just before it.
   "Set up a rook endgame and make me win it": `endgame` with `goal` `win`, or `draw` when they want to hold one. The app sets it up and checks that it can be done.
2. Leave `level` out unless they ask for easier or harder. The levels are steps in strength, not ratings, so never turn one into an Elo number.
3. The game is on their board and Stockfish answers there. Say in one sentence what to aim for, and then let them play. Do not ask them to type moves.

# In a text chat

There is no board to play on, so the player types the moves: pass each one on with `play_practice_move` exactly as given, and never choose one.
Copy `board_text` exactly in a code block after every move, and say whose move it is.
When it ends, `comparison` says how it went against the real game.

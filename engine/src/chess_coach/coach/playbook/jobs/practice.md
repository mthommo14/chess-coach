---
tools: start_practice_game, play_practice_move
---
# Playing against Stockfish

Reads: a position from the board block or a tool (`fen`), one of the player's games (`game_id` and `ply`), or an endgame by its name.

1. "Just let me play": no position at all, and it is a whole game.
   "Play against me from here": `fen` is the position on screen.
   "Where I was winning": take the ply of the key moment in `review_game` where it went wrong, so they start just before it.
   "Set up a rook endgame and make me win it": `endgame` with `goal` `win`, or `draw` when they want to hold one. The app sets it up and checks that it can be done.
2. Leave `level` out unless they ask for easier or harder. The levels are steps in strength, not ratings, so never turn one into an Elo number.
   "Thirty minutes each" is `clock` with `minutes` 30. Without a word about time there is no clock.
3. The game is on their board and Stockfish answers there. Say in one sentence what to aim for, and then let them play.
   They move a piece there, or type a move like Nf3 and the app plays it. You have no way to play one for them, so never offer it.

Two people can play each other on this board too, with or without a clock: on the page "Play", against "A person here". You cannot start that game for them, but `offer_choices` with `open` `game_for_two` gives them the button for it. Two people are chosen there already, and the position on the board when it was set up, so there is nothing to choose: say that they only press the king of whoever sits at this side.
On the same page "Your own position" is the big board with a tray of pieces.

# In a text chat

There is no board to play on, so the player types the moves: pass each one on with `play_practice_move` exactly as given, and never choose one.
Copy `board_text` exactly in a code block after every move, and say whose move it is.
When it ends, `comparison` says how it went against the real game.

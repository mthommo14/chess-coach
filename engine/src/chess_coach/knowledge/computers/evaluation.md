---
title: What the evaluation number means
level: everyone
keywords: what does +1.5 mean, centipawn, eval bar, plus minus, minus 0.8, M5, mate in number, who is winning number, centipawns, what do plus and minus mean, evaluation bar, number beside the board, evaluation jumps around, why does the evaluation change, engine says +1 but why, no idea why it is better
related: computers/engines, computers/accuracy, training/using-an-engine
---

The number says how much better one side stands, in pawns: plus is good for White, minus is good for Black.
So +1.5 means White's position is worth about a pawn and a half more, even if the pieces are equal.
Engines count in centipawns, which are hundredths of a pawn.
An M or # with a number is a forced mate in that many moves.
As a rough guide, up to half a pawn is a normal game, more than a pawn is a clear advantage, and three or more is usually winning.
The number assumes perfect play from both sides, so a small plus means little in a game between people.

## Asked

- What does the evaluation number mean, such as +1.5?
  How much better one side stands, counted in pawns: plus for White, minus for Black.
  Up to half a pawn is a normal game, more than one a clear advantage, three or more usually winning.
  It assumes perfect play by both.
- What does M5, #4 or "mate in 5" mean?
  A forced checkmate in five moves: whatever the other side does, it is mate by then.
  The side that is ahead has to find every move of it, so look at the line once to see how it ends.
- I am ahead in material, but the engine says it is equal. Why?
  The number judges how the game would end with perfect play, and not what is on the board.
  Extra pawns can be impossible to use, as with bishops of opposite colours, or the other side has an attack for them.
- What is the bar beside the board?
  It shows who is more likely to win by Stockfish's judgement: the more of it is White's, the better White stands.
  A big jump after a move is where the game changed, so go back to those.
- What does 0.00 mean?
  The engine sees an equal position with best play from both sides.
  It need not be quiet: often one side has a single way to hold.
  So look whose moves are easier to find, not only at the number.
- Why does the evaluation jump around so much?
  A big jump after a move means that the move changed the game, mostly by a mistake.
  A small wobble while you wait is the engine looking deeper.
  Look at the jumps first: ask what the best reply is, and there is your lesson.
- The engine says +1 and I see no reason. How do I find it?
  Count the pieces first, then compare the kings, the most active pieces and the weak pawns of both sides.
  If you still see nothing, play the engine's line for a few moves and see what changes.
  Often it is one piece that never gets into the game.

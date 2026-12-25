---
title: What the evaluation number means
level: everyone
keywords: what does 62 percent mean, chance to win, winning chances, win chance, win probability, percent beside the board, 50 50, what does +1.5 mean, centipawn, eval bar, plus minus, minus 0.8, M5, mate in number, who is winning number, centipawns, what do plus and minus mean, evaluation bar, number beside the board, evaluation jumps around, why does the evaluation change, engine says +1 but why, no idea why it is better
related: computers/engines, computers/accuracy, training/using-an-engine
---

This app says how good a position is as a chance to win, in percent for each side, and the two add up to 100.
Stockfish judges the position, and games of strong players on Lichess say how often such a position is won, with half of the draws for each side.
Up to 55 percent is about level, up to 70 a little better, up to 85 clearly better, and more is winning.
Only a forced mate is 100 percent.
Between beginners a lead is lost far more often than these numbers say.

Other sites and books count in pawns: plus is good for White, minus is good for Black, and a centipawn is a hundredth of a pawn.
So +1.5 means that White's position is worth about a pawn and a half more, even if the pieces are equal, and that is a chance of about 63 percent.
An M or # with a number is a forced mate in that many moves.

## Asked

- What does the evaluation number mean, such as +1.5?
  How much better one side stands, counted in pawns: plus for White, minus for Black.
  In this app the same is a chance to win: +1.5 is about 63 percent for White, and +3 about 75.
- What does the percentage beside the board mean?
  It is each side's chance to win from this position, and the two add up to 100.
  Stockfish judges the position, and games of strong players on Lichess say how often such a position is won, with half of the draws for each side.
  A game begins at 50 and 50, and only a forced mate is 100.
- What does M5, #4 or "mate in 5" mean?
  A forced checkmate in five moves: whatever the other side does, it is mate by then.
  The side that is ahead has to find every move of it, so look at the line once to see how it ends.
- I am ahead in material, but the engine says it is equal. Why?
  The number judges how the game would end with perfect play, and not what is on the board.
  Extra pawns can be impossible to use, as with bishops of opposite colours, or the other side has an attack for them.
- What is the bar beside the board?
  It shows how likely each side is to win, by Stockfish's judgement: the more of it is White's, the better White stands.
  A big jump after a move is where the game changed, so go back to those.
- What does 0.00 mean?
  The engine sees an equal position with best play from both sides, which is 50 percent for each in this app.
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

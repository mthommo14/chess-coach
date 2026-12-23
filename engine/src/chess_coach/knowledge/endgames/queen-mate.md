---
title: Mate with king and queen
level: beginner
keywords: checkmate with a queen, king and queen against king, KQK, queen and king mate, how to finish with a queen, mate with the queen, avoid stalemate with the queen
patterns: endgame_slip, missed_mate
themes: queenEndgame
related: rules/stalemate, endgames/rook-mate, mates/ladder-mate
---

The queen shuts the king in a shrinking box, and your own king comes to help with the mate.
Put the queen a knight's move away from the enemy king and copy its steps: each time it moves, the box gets smaller.
Stop when the king is on the edge with two squares to shuffle between, because one step more would be stalemate.
Then walk your king up until it stands two squares in front of the enemy king, and give mate next to it.
Checks are not needed before the end.

## Asked

- How do I checkmate with a queen and king without stalemate?
  Put the queen a knight's move from the king and copy his steps, until he steps into a corner.
  Stop there: one step more would be stalemate.
  Put her on the row beside the edge, so that he only walks along it, and bring up your king.
  Then mate with her next to him, protected by your king.

## Boards

- `8/8/8/3k4/8/8/8/KQ6 w - - 0 1` | win | {Put the queen a knight's move away from their king. From there it gives no check, and it takes the king's room away.} 1.Qb4! Ke5 {Wherever it goes, you go after it, a knight's move away.} 2.Qc4! Kf5 3.Qd4 Kg5 4.Qe4 {The box gets smaller each time.} Kf6 5.Qd5 Kg7 6.Qe6 Kh7 7.Qf6 Kg8 8.Qe7! {The king is on the edge with two squares left. Stop here: one step more would be stalemate.} | White wins in at most ten moves from anywhere.
- `7k/4Q3/8/8/3K4/8/8/8 w - - 0 1` | win | {The queen stays where it is. Now your king walks up.} 1.Ke5! Kg8 2.Kf6! {Close enough to guard the queen.} Kh8 3.Qg7#! | The king comes to help, and the queen gives mate next to it.
- `7k/8/5KQ1/8/8/8/8/8 w - - 0 1` | best Qg7# | The king supports the queen, and the edge does the rest.
- `7k/5Q2/6K1/8/8/8/8/8 b - - 0 1` | stalemate | The accident to avoid: Black is to move, is not in check, and has no move.

## Practise

Mate Stockfish five times in a row without a single unnecessary check.

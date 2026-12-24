---
title: When the piece values lie
level: improver
keywords: value depends on the position, why is the engine happy a pawn down, material is not everything, relative value, when points do not matter, more points but losing, material up but worse, engine piece values, computer piece values, AlphaZero piece values, is a bishop worth more than a knight, exact piece values, three pawns against a piece in the endgame
patterns: quiet_mistake
themes: sacrifice
related: pieces/piece-values, strategy/piece-activity, terms/compensation, strategy/exchange-sacrifice
---

The usual numbers describe an average piece in an average position.
Four things change them most:

- Work: a knight on a safe square deep in the enemy half can be worth a rook, and a bishop behind its own pawns less than a knight.
- Kings: near an open king, attackers count and spare pawns on the other wing do not.
- Time left: a passed pawn two steps from the end can be worth a piece.
- What is left: rooks and queens gain as the board empties, and a pair of bishops likes open lines.

When the count and the feeling disagree, ask which of your pieces are taking part.

## Asked

- When are the piece values wrong?
  They describe an average piece.
  A knight deep in their half can be worth a rook, a pawn close to promotion a piece, and near an open king the attackers count for more than pawns far away.
  Ask which pieces are taking part.
- What piece values do strong engines use? Is a bishop worth more than a knight?
  AlphaZero's own games gave about 3.05 for a knight, 3.33 for a bishop, 5.63 for a rook and 9.5 for a queen, with a pawn as 1.
  So the bishop comes out slightly ahead on average.
  The position decides far more than that difference.

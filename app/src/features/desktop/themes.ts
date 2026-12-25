/**
 * The Lichess themes there are puzzles for, in the words a player would use, and what each is in one line. `note` is the
 * note of the encyclopedia about it, whose first board shows the motif.
 */
export const THEMES: readonly { readonly theme: string; readonly title: string; readonly about: string; readonly note?: string }[] = [
  { theme: 'fork', title: 'Forks', about: 'One piece attacks two', note: 'tactics/fork' },
  { theme: 'pin', title: 'Pins', about: 'It cannot move without losing more', note: 'tactics/pin' },
  { theme: 'skewer', title: 'Skewers', about: 'The big piece moves, the one behind it falls', note: 'tactics/skewer' },
  { theme: 'discoveredAttack', title: 'Discovered attacks', about: 'One piece moves away, another attacks', note: 'tactics/discovered-attack' },
  { theme: 'hangingPiece', title: 'Loose pieces', about: 'Something nobody guards', note: 'tactics/hanging-pieces' },
  { theme: 'trappedPiece', title: 'Trapped pieces', about: 'It has nowhere to go', note: 'tactics/trapped-piece' },
  { theme: 'deflection', title: 'Deflection', about: 'Pull the guard away', note: 'tactics/deflection' },
  { theme: 'defensiveMove', title: 'Defending', about: 'Find the move that holds', note: 'tactics/answering-an-attack' },
  { theme: 'mateIn1', title: 'Mate in one', about: 'This move ends the game', note: 'mates/finding-mate' },
  { theme: 'mateIn2', title: 'Mate in two', about: 'One move to prepare it, one to give it', note: 'mates/ladder-mate' },
  { theme: 'backRankMate', title: 'Back rank mate', about: 'The king is shut in by its own pawns', note: 'tactics/back-rank' },
  { theme: 'smotheredMate', title: 'Smothered mate', about: 'A knight, and a king with no air', note: 'mates/smothered-mate' },
  { theme: 'pawnEndgame', title: 'Pawn endings', about: 'Only kings and pawns are left', note: 'endgames/key-squares' },
  { theme: 'rookEndgame', title: 'Rook endings', about: 'Rooks, kings and pawns are left', note: 'endgames/lucena' },
];

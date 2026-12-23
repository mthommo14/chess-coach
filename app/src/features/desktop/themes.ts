/** The Lichess themes there are puzzles for, in the words a player would use, and what each is in one line. */
export const THEMES: readonly { readonly theme: string; readonly title: string; readonly about: string }[] = [
  { theme: 'fork', title: 'Forks', about: 'One piece attacks two' },
  { theme: 'pin', title: 'Pins', about: 'It cannot move without losing more' },
  { theme: 'skewer', title: 'Skewers', about: 'The big piece moves, the one behind it falls' },
  { theme: 'discoveredAttack', title: 'Discovered attacks', about: 'One piece moves away, another attacks' },
  { theme: 'hangingPiece', title: 'Loose pieces', about: 'Something nobody guards' },
  { theme: 'trappedPiece', title: 'Trapped pieces', about: 'It has nowhere to go' },
  { theme: 'deflection', title: 'Deflection', about: 'Pull the guard away' },
  { theme: 'defensiveMove', title: 'Defending', about: 'Find the move that holds' },
  { theme: 'mateIn1', title: 'Mate in one', about: 'This move ends the game' },
  { theme: 'mateIn2', title: 'Mate in two', about: 'One move to prepare it, one to give it' },
  { theme: 'backRankMate', title: 'Back rank mate', about: 'The king is shut in by its own pawns' },
  { theme: 'smotheredMate', title: 'Smothered mate', about: 'A knight, and a king with no air' },
  { theme: 'pawnEndgame', title: 'Pawn endings', about: 'Only kings and pawns are left' },
  { theme: 'rookEndgame', title: 'Rook endings', about: 'Rooks, kings and pawns are left' },
];

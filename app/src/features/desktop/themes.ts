/** The Lichess themes offered when making a set, in the words a player would use. */
export const THEMES: readonly { readonly theme: string; readonly title: string }[] = [
  { theme: 'mateIn1', title: 'Mate in one' },
  { theme: 'mateIn2', title: 'Mate in two' },
  { theme: 'hangingPiece', title: 'Hanging pieces' },
  { theme: 'fork', title: 'Forks' },
  { theme: 'pin', title: 'Pins' },
  { theme: 'skewer', title: 'Skewers' },
  { theme: 'discoveredAttack', title: 'Discovered attacks' },
  { theme: 'backRankMate', title: 'Back-rank mates' },
  { theme: 'deflection', title: 'Deflection' },
  { theme: 'trappedPiece', title: 'Trapped pieces' },
  { theme: 'defensiveMove', title: 'Defensive moves' },
  { theme: 'pawnEndgame', title: 'Pawn endings' },
  { theme: 'rookEndgame', title: 'Rook endings' },
];

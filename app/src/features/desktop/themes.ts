/**
 * A theme of Lichess there are puzzles for, in the words a player would use, and what it is in one line. `note` is the note of
 * the encyclopedia about it, whose first board shows it.
 */
interface Theme {
  readonly theme: string;
  readonly title: string;
  readonly about: string;
  readonly note?: string;
}

export const MOTIFS: readonly Theme[] = [
  { theme: 'fork', title: 'Forks', about: 'One piece attacks two', note: 'tactics/fork' },
  { theme: 'pin', title: 'Pins', about: 'It cannot move without losing more', note: 'tactics/pin' },
  { theme: 'skewer', title: 'Skewers', about: 'The big piece moves, the one behind it falls', note: 'tactics/skewer' },
  { theme: 'discoveredAttack', title: 'Discovered attacks', about: 'One piece moves away, another attacks', note: 'tactics/discovered-attack' },
  { theme: 'hangingPiece', title: 'Loose pieces', about: 'Something nobody guards', note: 'tactics/hanging-pieces' },
  { theme: 'trappedPiece', title: 'Trapped pieces', about: 'It has nowhere to go', note: 'tactics/trapped-piece' },
  { theme: 'deflection', title: 'Deflection', about: 'Pull the guard away', note: 'tactics/deflection' },
  { theme: 'defensiveMove', title: 'Defending', about: 'Find the move that holds', note: 'tactics/answering-an-attack' },
  { theme: 'pawnEndgame', title: 'Pawn endings', about: 'Only kings and pawns are left', note: 'endgames/key-squares' },
  { theme: 'rookEndgame', title: 'Rook endings', about: 'Rooks, kings and pawns are left', note: 'endgames/lucena' },
];

/**
 * Of the named mates only those whose puzzles all look as it says here. The tags of Lichess for the corner, the epaulette and
 * the kill box are wider than those names: up to half of their puzzles look different.
 */
export const MATES: readonly Theme[] = [
  { theme: 'mateIn1', title: 'Mate in one', about: 'This move ends the game', note: 'mates/finding-mate' },
  { theme: 'mateIn2', title: 'Mate in two', about: 'One move to prepare it, one to give it', note: 'mates/ladder-mate' },
  { theme: 'mateIn3', title: 'Mate in three', about: 'Two moves to prepare it, and then the mate' },
  { theme: 'backRankMate', title: 'Back rank mate', about: 'The king is shut in by its own pawns', note: 'tactics/back-rank' },
  { theme: 'smotheredMate', title: 'Smothered mate', about: 'A knight, and a king with no air', note: 'mates/smothered-mate' },
  { theme: 'operaMate', title: 'Opera mate', about: 'A rook beside the king, guarded by a bishop', note: 'mates/opera' },
  { theme: 'anastasiaMate', title: 'Anastasia’s mate', about: 'A knight shuts the king in at the side of the board', note: 'mates/anastasia' },
  { theme: 'arabianMate', title: 'Arabian mate', about: 'A rook beside the king in the corner, guarded by a knight', note: 'mates/arabian' },
  { theme: 'bodenMate', title: 'Boden’s mate', about: 'Two bishops on diagonals that cross', note: 'mates/boden' },
  { theme: 'hookMate', title: 'Hook mate', about: 'A pawn guards a knight, and the knight guards a rook beside the king', note: 'mates/hook' },
  { theme: 'dovetailMate', title: 'Dovetail mate', about: 'A queen diagonally beside the king, whose own pieces are in its way', note: 'mates/dovetail' },
  { theme: 'blindSwineMate', title: 'Blind swine mate', about: 'Two rooks side by side, right at the king', note: 'mates/blind-swine' },
];

export const THEMES: readonly Theme[] = [...MOTIFS, ...MATES];

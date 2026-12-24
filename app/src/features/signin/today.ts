// The opening on the board of the sign-in page: another one each day. Pure.
import { Chess } from 'chess.js';

/** As everybody plays them. The moves are played, so what is shown can only be a position that comes from them. */
const OPENINGS: readonly { readonly name: string; readonly moves: string }[] = [
  { name: 'The Italian Game', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5' },
  { name: 'The Sicilian Defense', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3' },
  { name: 'The Queen\'s Gambit', moves: 'd4 d5 c4 e6 Nc3 Nf6' },
  { name: 'The Spanish Game', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6' },
  { name: 'The French Defense', moves: 'e4 e6 d4 d5 Nc3 Nf6' },
  { name: 'The Caro-Kann Defense', moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5' },
  { name: 'The King\'s Indian Defense', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6' },
];

const DAY_MS = 24 * 60 * 60 * 1000;

export interface Opening {
  readonly name: string;
  readonly fen: string;
  readonly last: { readonly from: string; readonly to: string };
}

export function openingOf(now: Date): Opening {
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / DAY_MS);
  const { name, moves } = OPENINGS[day % OPENINGS.length]!;
  const chess = new Chess();
  for (const san of moves.split(' ')) chess.move(san);
  const { from, to } = chess.history({ verbose: true }).at(-1)!;
  return { name, fen: chess.fen(), last: { from, to } };
}

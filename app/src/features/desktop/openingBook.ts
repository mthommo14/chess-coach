// Openings to choose a lesson from: the ones the player meets most, then others that suit a club player. Pure.
import { Chess } from 'chess.js';

import type { Color, GameSummary } from '@/api/types';

import { familyOf } from './format';

export interface Opening {
  readonly name: string;
  /** The side the player has. */
  readonly side: Color;
  readonly fen: string;
  readonly lastMove: { readonly from: string; readonly to: string };
}

/** One the player has met, with the games it came from. */
export interface MetOpening extends Opening {
  readonly games: readonly GameSummary[];
}

function opening(name: string, side: Color, moves: string): Opening {
  const board = new Chess();
  const last = moves.split(' ').map((san) => board.move(san)).at(-1)!;
  return { name, side, fen: board.fen(), lastMove: { from: last.from, to: last.to } };
}

export const IDEAS: readonly Opening[] = [
  opening('Vienna Gambit', 'white', 'e4 e5 Nc3 Nf6 f4'),
  opening('Scotch Game', 'white', 'e4 e5 Nf3 Nc6 d4'),
  opening('Caro-Kann Defense', 'black', 'e4 c6 d4 d5'),
  opening('London System', 'white', 'd4 d5 Nf3 Nf6 Bf4'),
  opening('Italian Game', 'white', 'e4 e5 Nf3 Nc6 Bc4'),
  opening('French Defense', 'black', 'e4 e6 d4 d5'),
  opening("Queen's Gambit", 'white', 'd4 d5 c4'),
  opening("King's Indian Defense", 'black', 'd4 Nf6 c4 g6 Nc3 Bg7'),
];

/** The moves that give an opening its name, under the family names Chess.com uses.
    Its catch-alls, such as "King's Pawn Opening", are no subject for a lesson and are left out. */
const FAMILIES: Readonly<Record<string, string>> = {
  "Alekhine's Defense": 'e4 Nf6',
  "Bishop's Opening": 'e4 e5 Bc4',
  'Caro-Kann Defense': 'e4 c6',
  'Four Knights Game': 'e4 e5 Nf3 Nc6 Nc3 Nf6',
  'French Defense': 'e4 e6',
  'Italian Game': 'e4 e5 Nf3 Nc6 Bc4',
  "King's Gambit": 'e4 e5 f4',
  "King's Indian Defense": 'd4 Nf6 c4 g6',
  'Nimzowitsch Defense': 'e4 Nc6',
  "Petrov's Defense": 'e4 e5 Nf3 Nf6',
  'Philidor Defense': 'e4 e5 Nf3 d6',
  'Pirc Defense': 'e4 d6',
  'Ponziani Opening': 'e4 e5 Nf3 Nc6 c3',
  "Queen's Gambit": 'd4 d5 c4',
  'Ruy Lopez Opening': 'e4 e5 Nf3 Nc6 Bb5',
  'Scandinavian Defense': 'e4 d5',
  'Scotch Game': 'e4 e5 Nf3 Nc6 d4',
  'Sicilian Defense': 'e4 c5',
  'Slav Defense': 'd4 d5 c4 c6',
  'Vienna Game': 'e4 e5 Nc3',
};

const ROW = 4;
/** One game is no habit. */
const LEAST = 2;

/** The openings most of these games were, each with the side the player had. Empty unless they fill a row. */
export function mostMet(games: readonly GameSummary[]): MetOpening[] {
  const known = games.filter((game) => game.opening !== null && familyOf(game.opening) in FAMILIES);
  const groups = [...Map.groupBy(known, (game) => `${game.color} ${familyOf(game.opening!)}`).values()]
    .filter((group) => group.length >= LEAST)
    .sort((one, other) => other.length - one.length)
    .slice(0, ROW);
  if (groups.length < ROW) return [];
  return groups.map((group) => {
    const family = familyOf(group[0]!.opening!);
    return { ...opening(family === 'Ruy Lopez Opening' ? 'Ruy Lopez' : family, group[0]!.color, FAMILIES[family]!), games: group };
  });
}

/** Others to choose from: a row under the ones the player meets, or two rows without them.
    The ones the player has a lesson on come last. */
export function others(met: readonly Opening[], taught: readonly string[] = []): readonly Opening[] {
  const left = IDEAS.filter((one) => !met.some((other) => other.name === one.name && other.side === one.side));
  const fresh = left.filter((one) => !taught.includes(one.name));
  return [...fresh, ...left.filter((one) => taught.includes(one.name))].slice(0, met.length > 0 ? ROW : 2 * ROW);
}

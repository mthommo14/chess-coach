import { Chess, type Square } from 'chess.js';

import type { Color, GameSummary } from '@/api/types';

import { IDEAS, mostMet, others } from './openingBook';

const game = (opening: string | null, color: Color, outcome = 'won') => ({ opening, color, outcome }) as unknown as GameSummary;
const times = (count: number, ...of: Parameters<typeof game>) => Array.from({ length: count }, () => game(...of));
const placement = (name: string) => IDEAS.find((one) => one.name === name)!.fen.split(' ')[0];

test('every idea is a position of its own with the last move on the board', () => {
  expect(IDEAS).toHaveLength(8);
  expect(new Set(IDEAS.map((one) => one.fen)).size).toBe(8);
  for (const one of IDEAS) {
    const board = new Chess(one.fen);
    expect(board.get(one.lastMove.to as Square)?.color).toBe(board.turn() === 'w' ? 'b' : 'w');
    expect(board.get(one.lastMove.from as Square)).toBeFalsy();
  }
  expect(placement('London System')).toBe('rnbqkb1r/ppp1pppp/5n2/3p4/3P1B2/5N2/PPP1PPPP/RN1QKB1R');
  expect(placement("King's Indian Defense")).toBe('rnbqk2r/ppppppbp/5np1/8/2PP4/2N5/PP2PPPP/R1BQKBNR');
});

test('the openings met most come first, by side, without the catch-alls and the ones met once', () => {
  const met = mostMet([
    ...times(9, "King's Pawn Opening", 'white'),
    ...times(3, 'Sicilian Defense: Najdorf Variation', 'white'),
    ...times(2, 'Sicilian Defense', 'white', 'lost'),
    ...times(4, 'Ruy Lopez Opening: Classical Central Variation', 'black'),
    ...times(3, "Queen's Gambit", 'black'),
    ...times(2, 'Caro-Kann Defense', 'white'),
    game('French Defense', 'white'),
    game(null, 'white'),
  ]);
  expect(met.map((one) => [one.name, one.side, one.games.length])).toEqual([
    ['Sicilian Defense', 'white', 5],
    ['Ruy Lopez', 'black', 4],
    ["Queen's Gambit", 'black', 3],
    ['Caro-Kann Defense', 'white', 2],
  ]);
  expect(met[1]!.fen.split(' ')[0]).toBe('r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R');
});

test('without enough games there are two rows of ideas, and an idea is not shown twice', () => {
  expect(mostMet(times(5, 'Scotch Game', 'white'))).toEqual([]);
  expect(others([])).toHaveLength(8);
  const scotch = IDEAS.find((one) => one.name === 'Scotch Game')!;
  expect(others([scotch]).map((one) => one.name)).toEqual(['Vienna Gambit', 'Caro-Kann Defense', 'London System', 'Italian Game']);
  expect(others([scotch], ['Vienna Gambit']).map((one) => one.name)).toEqual(['Caro-Kann Defense', 'London System', 'Italian Game', 'French Defense']);
  expect(others([], ['Vienna Gambit']).at(-1)!.name).toBe('Vienna Gambit');
  // The same opening from the other side is another lesson.
  expect(others([{ ...scotch, side: 'black' }]).map((one) => one.name)).toContain('Scotch Game');
});

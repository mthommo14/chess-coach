import type { PlayedMove } from '@/features/puzzle/puzzleMachine';

import { rowsOf } from './sheetRows';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const moves = (...sans: string[]) => sans.map((san) => ({ san })) as unknown as PlayedMove[];
/** What was tried after so many moves, with the side and the number of its first one. */
const tried = (from: number, first: string, ...sans: string[]) => ({ from, start: `4k3/8/8/8/8/8/8/4K3 ${first[0]} - - 0 ${first.slice(1)}`, moves: moves(...sans) });
const drawn = (...args: Parameters<typeof rowsOf>) =>
  rowsOf(...args).map((row) => (row.kind === 'pair' ? `${row.number} ${row.white?.san ?? '-'} ${row.black?.san ?? '-'}` : `(${row.moves.map((move) => move.number + move.san).join(' ')})`));

test('two moves to a row, and the last one alone', () => {
  expect(drawn({ start: START, moves: moves('e4', 'e5', 'Nf3') })).toEqual(['1 e4 e5', '2 Nf3 -']);
  expect(drawn({ start: START, moves: [] })).toEqual([]);
});

test('a line that Black begins', () => {
  const line = { start: 'r1b1r1k1/ppq2ppp/2p5/4n3/3p4/1B4P1/PPP1NP1P/R2QR1K1 b - - 0 18', moves: moves('Nf3+', 'Kg2', 'Nxe1+') };
  expect(drawn(line)).toEqual(['18 - Nf3+', '19 Kg2 Nxe1+']);
  // Before its first move there is no row, and a row knows its place also where White has no move in it.
  expect(drawn({ start: line.start, moves: [] })).toEqual([]);
  expect(drawn({ start: line.start, moves: [] }, tried(0, 'b18', 'c5'))).toEqual(['(18...c5)']);
  expect(rowsOf(line).map((row) => row.kind === 'pair' && row.ply)).toEqual([0, 2]);
  expect(drawn(line, tried(0, 'b18', 'c5', 'c4'))).toEqual(['(18...c5 19.c4)', '18 - Nf3+', '19 Kg2 Nxe1+']);
});

test('what was tried stands under the move it left from', () => {
  const line = { start: START, moves: moves('e4', 'e5', 'Nf3', 'Nc6') };
  expect(drawn(line, tried(1, 'b1', 'c5', 'Nf3', 'd6'))).toEqual(['1 e4 e5', '(1...c5 2.Nf3 d6)', '2 Nf3 Nc6']);
  expect(drawn(line, tried(2, 'w2', 'f4'))).toEqual(['1 e4 e5', '(2.f4)', '2 Nf3 Nc6']);
  expect(drawn(line, tried(4, 'w3', 'Bb5'))).toEqual(['1 e4 e5', '2 Nf3 Nc6', '(3.Bb5)']);
  expect(drawn({ start: START, moves: [] }, tried(0, 'w1', 'd4'))).toEqual(['(1.d4)']);
});

test('a branch from a line that was shown is numbered from where it began', () => {
  // After 1.d4 Nf6 2.c4 e6 3.Nf3 b5 the coach shows 4.cxb5, and Black's answers are tried there.
  const line = { start: START, moves: moves('d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b5') };
  expect(drawn(line, tried(6, 'b4', 'c6', 'bxc6')).at(-1)).toBe('(4...c6 5.bxc6)');
});

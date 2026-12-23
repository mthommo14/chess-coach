import type { PlayedMove } from '@/features/puzzle/puzzleMachine';

import { rowsOf } from './sheetRows';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const moves = (...sans: string[]) => sans.map((san) => ({ san })) as unknown as PlayedMove[];
const drawn = (...args: Parameters<typeof rowsOf>) =>
  rowsOf(...args).map((row) => (row.kind === 'pair' ? `${row.number} ${row.white?.san ?? '-'} ${row.black?.san ?? '-'}` : `(${row.moves.map((move) => move.number + move.san).join(' ')})`));

test('two moves to a row, and the last one alone', () => {
  expect(drawn({ start: START, moves: moves('e4', 'e5', 'Nf3') })).toEqual(['1 e4 e5', '2 Nf3 -']);
  expect(drawn({ start: START, moves: [] })).toEqual([]);
});

test('a line that Black begins', () => {
  const line = { start: 'r1b1r1k1/ppq2ppp/2p5/4n3/3p4/1B4P1/PPP1NP1P/R2QR1K1 b - - 0 18', moves: moves('Nf3+', 'Kg2', 'Nxe1+') };
  expect(drawn(line)).toEqual(['18 - Nf3+', '19 Kg2 Nxe1+']);
  expect(drawn(line, { from: 0, moves: moves('c5', 'c4') })).toEqual(['(18...c5 19.c4)', '18 - Nf3+', '19 Kg2 Nxe1+']);
});

test('what was tried stands under the move it left from', () => {
  const line = { start: START, moves: moves('e4', 'e5', 'Nf3', 'Nc6') };
  expect(drawn(line, { from: 1, moves: moves('c5', 'Nf3', 'd6') })).toEqual(['1 e4 e5', '(1...c5 2.Nf3 d6)', '2 Nf3 Nc6']);
  expect(drawn(line, { from: 2, moves: moves('f4') })).toEqual(['1 e4 e5', '(2.f4)', '2 Nf3 Nc6']);
  expect(drawn(line, { from: 4, moves: moves('Bb5') })).toEqual(['1 e4 e5', '2 Nf3 Nc6', '(3.Bb5)']);
  expect(drawn({ start: START, moves: [] }, { from: 0, moves: moves('d4') })).toEqual(['(1.d4)']);
});

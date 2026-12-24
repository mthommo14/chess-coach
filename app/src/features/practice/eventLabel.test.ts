import type { BoardEvent } from '@/api/types';

import { eventLabel } from './eventLabel';

const line = (plies: number, caption: string) =>
  ({ kind: 'line', caption, moves: Array.from({ length: plies }, (_, index) => ({ uci: 'e2e4', san: index === 0 ? 'Nf3' : 'e4', note: null })) }) as unknown as BoardEvent;

test('a line is counted in full moves', () => {
  expect(eventLabel(line(11, 'The main line.'))).toBe('6 moves');
  expect(eventLabel(line(2, 'The main line.'))).toBe('1 move');
});

test('a line about its own first move counts what comes after it', () => {
  expect(eventLabel(line(11, '8.Nf3 is a blunder. This is what comes next.'))).toBe('5 moves ahead');
  expect(eventLabel(line(3, 'Nf3 is the best move. This is what comes next.'))).toBe('1 move ahead');
  expect(eventLabel(line(1, '8...Nf3 is the best move.'))).toBe('One move');
});

import { Chess } from 'chess.js';

import { openingOf } from './today';

const week = Array.from({ length: 7 }, (_, day) => openingOf(new Date(2026, 11, 20 + day, 12)));

it('shows another opening each day of the week, and comes back to the first', () => {
  expect(new Set(week.map(({ name }) => name)).size).toBe(7);
  expect(openingOf(new Date(2026, 11, 27, 12))).toEqual(week[0]);
});

it('shows the same one from morning to night', () => {
  expect(openingOf(new Date(2026, 11, 20, 0, 5)).name).toBe(week[0]!.name);
  expect(openingOf(new Date(2026, 11, 20, 23, 55)).name).toBe(week[0]!.name);
});

it('marks the move that led to the position', () => {
  for (const { fen, last } of week) {
    const chess = new Chess(fen);
    expect(chess.get(last.from as 'a1')).toBeFalsy();
    expect(chess.get(last.to as 'a1')).toBeTruthy();
  }
});

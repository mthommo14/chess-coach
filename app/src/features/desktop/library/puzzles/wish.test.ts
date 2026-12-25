import type { PuzzleStart } from '@/api/types';

import { firstOf, NO_END, requestOf, type Wish } from './wish';

const ANY: Wish = { source: 'mix', about: '', level: '', count: 10 };

test('what was picked is what is asked for', () => {
  expect(requestOf(ANY)).toEqual({ count: 10, source: 'mix' });
  expect(requestOf({ ...ANY, about: 'theme:fork', level: 'club' })).toEqual({ count: 10, source: 'mix', theme: 'fork', level: 'club' });
  expect(requestOf({ ...ANY, about: 'brilliant:queen' })).toEqual({ count: 10, source: 'mix', brilliant: 'queen' });
  expect(requestOf({ ...ANY, about: 'pattern:missed_mate' })).toEqual({ count: 10, source: 'mix', pattern: 'missed_mate' });
});

test('a level is not asked of the player’s own games, whose puzzles have no rating', () => {
  expect(requestOf({ ...ANY, source: 'mine', level: 'strong' })).toEqual({ count: 10, source: 'mine' });
});

test('one after another has no number', () => {
  expect(requestOf({ ...ANY, count: NO_END })).toEqual({ count: 1, source: 'mix', endless: true });
});

test('a set begins with the puzzle that is on the board, and there is none where only the server can say', () => {
  const start = (puzzle_id: string): PuzzleStart => ({ puzzle_id, fen: '', orientation: 'white', rating: 1200, last_move: null });
  const starts = { themes: { pin: start('p'), fork: start('f') }, kinds: { queen: start('q') } };
  const first = (wish: Partial<Wish>) => firstOf({ ...ANY, ...wish }, starts)?.puzzle_id;
  expect(first({ about: 'theme:fork' })).toBe('f');
  expect(first({ about: 'brilliant:any' })).toBe('q');
  expect(first({})).toBe('p');
  expect([{ about: 'theme:skewer' }, { about: 'pattern:missed_mate' }, { source: 'mine' as const }, { count: NO_END }].map(first)).toEqual([undefined, undefined, undefined, undefined]);
  expect(requestOf({ ...ANY, about: 'theme:fork' }, starts.themes.fork)).toEqual({ count: 10, source: 'mix', theme: 'fork', first: 'f' });
});

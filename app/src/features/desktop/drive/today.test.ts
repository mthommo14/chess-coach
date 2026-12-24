import type { AttemptRequest, BrilliantPage } from '@/api/types';

import { peek, provide } from '../resource';
import { resultToday, todayBegun, todayTried } from './today';

const solved = { set_id: 's', result: 'solved', first_try: true } as AttemptRequest;

test('the first try at the brilliant move of the day is how it went', () => {
  const open = { set_id: 's', result: null };
  expect(resultToday(open, solved)).toBe('solved');
  expect(resultToday(open, { ...solved, first_try: false })).toBe('failed');
  expect(resultToday(open, { ...solved, result: 'skipped' })).toBe('skipped');
  expect(resultToday({ ...open, result: 'failed' }, solved)).toBeNull();
  expect(resultToday(open, { ...solved, set_id: 'other' })).toBeNull();
  expect(resultToday({ set_id: null, result: null }, { ...solved, set_id: null })).toBeNull();
});

test('the page has it before the server was asked again', () => {
  todayBegun('s');
  expect(peek('brilliant')).toBeNull();
  provide('brilliant', { today: { puzzle_id: 'lichess:a', set_id: null, result: null }, tried: 1 });
  todayTried(solved);
  expect(peek<BrilliantPage>('brilliant')?.today?.result).toBeNull();
  todayBegun('s');
  todayTried(solved);
  expect(peek('brilliant')).toEqual({ today: { puzzle_id: 'lichess:a', set_id: 's', result: 'solved' }, tried: 1 });
});

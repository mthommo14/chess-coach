/** Escape leaves a page of the library one step at a time, and only its first place leads to the board. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { act } from 'react';

import type { Encyclopedia as Book, Note } from '@/api/types';

import { visit } from '../drive/actions';
import { provide } from '../resource';
import { workspace } from '../store/workspace';
import { Encyclopedia } from './Encyclopedia';
import { stepOut } from './out';

const NOTE = { id: 'tactics/fork', title: 'Forks', about: 'One piece, two targets.', text: 'One piece, two targets.', level: 'all', has_board: false, game: null, practise: null, related: [], lessons: [], puzzles: [], games: [], boards: [], board: null } as unknown as Note;
const BOOK = { count: 1, topics: [{ id: 'tactics', title: 'Tactics', about: 'Winning something by force.', notes: [NOTE] }] } as unknown as Book;

let drawn: Drawn;
beforeEach(async () => {
  jest.useFakeTimers();
  globalThis.fetch = () => new Promise(() => undefined);
  provide('encyclopedia', BOOK);
  provide(`note:${NOTE.id}`, NOTE);
  doing(() => visit('encyclopedia', NOTE.id));
  await act(async () => void (drawn = draw(<Encyclopedia />)));
});
afterEach(() => {
  drawn.end();
  jest.useRealTimers();
});

const out = () => doing(stepOut);
const place = () => [workspace.get().library, workspace.get().at];

test('from a note to its topic, from there to the start, and from the start to the board', () => {
  expect(out()).toBe(true);
  expect(place()).toEqual(['encyclopedia', 'tactics']);
  expect(out()).toBe(true);
  expect(place()).toEqual(['encyclopedia', null]);
  expect(out()).toBe(false);
});

test('from what was looked up to the place it was looked up from', () => {
  doing(() => visit('encyclopedia', '?two targets'));
  const box = drawn.box.querySelector('input')!;
  expect(box.value).toBe('two targets');
  expect(out()).toBe(true);
  expect(box.value).toBe('');
  expect(document.activeElement).toBe(box);
  expect(out()).toBe(false);
});

test('a page that is no longer open has no say in it', () => {
  doing(() => visit('puzzles'));
  expect(out()).toBe(false);
});

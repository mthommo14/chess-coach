import { draw } from '../../../dev/fake-page';

import { createElement } from 'react';

import { api } from '@/api/client';

import { EVERY, pageKey, useGamePage, type Asked } from './games';

jest.mock('@/api/client', () => ({ ...jest.requireActual('@/api/client'), api: { games: jest.fn(() => new Promise(() => undefined)) } }));
const games = api.games as jest.Mock;

function Reader({ asked, page }: { readonly asked: Asked; readonly page: number | null }) {
  useGamePage(asked, page);
  return null;
}

/** What the server is asked when a page of a list is drawn. */
function askedFor(asked: Partial<Asked>, page: number | null = 0) {
  games.mockClear();
  draw(createElement(Reader, { asked: { ...EVERY, ...asked }, page })).end();
  return games.mock.calls[0]?.[0];
}

test('a page of the list is asked for with what the list is narrowed to, and its order', () => {
  expect(askedFor({})).toEqual({ limit: 50, offset: 0, speed: 'all' });
  expect(askedFor({ outcome: 'lost', kind: 'blitz', words: 'alex' }, 2)).toEqual({ limit: 50, offset: 100, speed: 'blitz', outcome: 'lost', q: 'alex' });
  expect(askedFor({ sort: 'opponent', rising: true })).toEqual({ limit: 50, offset: 0, speed: 'all', sort: 'opponent', rising: true });
  expect(askedFor({ rising: true })).toEqual({ limit: 50, offset: 0, speed: 'all', sort: 'played', rising: true });
  expect(askedFor({ seen: true })).toEqual({ limit: 50, offset: 0, speed: 'all', analysed: true });
});

test('the games of others are asked for by themselves', () => {
  expect(askedFor({ kind: 'others' })).toEqual({ limit: 50, offset: 0, speed: 'all', yours: false });
});

test('no page is no question', () => {
  expect(askedFor({ words: 'nothing' }, null)).toBeUndefined();
});

test('every list has a name of its own, and the first page of all is the one that is kept for the next visit', () => {
  const lists: readonly Partial<Asked>[] = [{}, { outcome: 'won' }, { kind: 'rapid' }, { seen: true }, { words: 'up' }, { rising: true }, { sort: 'accuracy' }];
  const names = lists.flatMap((asked) => [0, 1].map((page) => pageKey({ ...EVERY, ...asked }, page)));
  expect(new Set(names).size).toBe(names.length);
  expect(names.filter((name) => name === 'games:first')).toEqual([names[0]]);
});

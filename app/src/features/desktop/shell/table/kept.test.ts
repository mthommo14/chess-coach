import '../../../../../dev/fake-page';

import { UNMOVED } from '../../geometry';
import { KEY, parseMoved, withSheet } from './kept';

/** The same as in a page that has just been loaded. */
function loaded() {
  jest.resetModules();
  return jest.requireActual<typeof import('./kept')>('./kept').kept;
}
beforeEach(() => window.localStorage.clear());
afterEach(() => jest.restoreAllMocks());

test('what a hand has moved is there again in the next page', () => {
  expect(loaded().get()).toEqual(UNMOVED);
  const moved = { ...UNMOVED, talk: { open: true, side: 'l', w: 512 }, score: { open: false, side: 'r', w: 240, h: 300 }, first: 'talk' } as const;
  loaded().set(moved);
  expect(loaded().get()).toEqual(moved);
});

test('one bad field falls back alone, and a size that no sheet can have is none', () => {
  const stored = { talk: { open: 'yes', side: 'l', w: 4000 }, score: { open: false, side: 'up', w: 200.4, h: 20 }, list: { open: 1, w: 260 }, first: 'list', newest: 'list' };
  expect(parseMoved(stored)).toEqual({
    talk: { open: true, side: 'l', w: null },
    score: { open: false, side: 'l', w: 200, h: null },
    list: { open: null, w: 260 },
    first: 'score',
    newest: 'list',
  });
  for (const nothing of [null, 7, 'table', [], {}]) expect(parseMoved(nothing)).toEqual(UNMOVED);
});

test('what cannot be read is as if nothing had been moved, and where nothing can be kept it holds until the page closes', () => {
  window.localStorage.setItem(KEY, '{"talk":');
  const kept = loaded();
  expect(kept.get()).toEqual(UNMOVED);
  jest.spyOn(Object.getPrototypeOf(window.localStorage), 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
  const without = withSheet(UNMOVED, 'score', false);
  kept.set(without);
  expect(kept.get()).toEqual(without);
});

test('a sheet that is opened is the newest, and the newest that goes leaves that to another', () => {
  const list = withSheet(UNMOVED, 'list', true);
  expect(list).toMatchObject({ newest: 'list', list: { open: true } });
  expect(withSheet(list, 'list', false)).toMatchObject({ newest: 'talk', list: { open: false } });
  expect(withSheet(list, 'talk', false)).toMatchObject({ newest: 'list', talk: { open: false } });
  expect(withSheet(UNMOVED, 'talk', false).newest).toBe('score');
});

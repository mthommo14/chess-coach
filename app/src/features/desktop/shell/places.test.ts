import { isChatEvent } from '@/api/shapes';

import shared from '../../../../../docs/shared.json';

import { LIBRARIES } from '../store/persist';
import { MENU_PLACES, showsOne, sidePlaces } from './places';

const facts = (given: Partial<Parameters<typeof sidePlaces>[0]>) => sidePlaces({ name: null, games: null, due: null, live: false, ...given }).map((one) => [one.label, one.fact]);

test('the pages are those the server knows, by the names it has for them, and a button of the coach opens each place', () => {
  const { pages, windows } = shared.places;
  expect([...LIBRARIES].sort()).toEqual(Object.keys(pages).sort());
  expect(Object.fromEntries(sidePlaces({ name: null, games: null, due: null, live: false }).map(({ view, label }) => [view, label]))).toEqual(pages);
  const opens = (place: string) => isChatEvent({ event: 'choices', data: { prompt: null, options: [{ label: 'Go there', message: 'Go there', open: place }] } });
  for (const place of [...Object.keys(pages), ...windows]) expect([place, opens(place)]).toEqual([place, true]);
  expect(opens('settings')).toBe(false);
});

test('the menu has every page once, with the name it has in the list, and the one about the player below them', () => {
  const listed = Object.fromEntries(sidePlaces({ name: null, games: null, due: null, live: false }).map(({ view, label }) => [view, label]));
  expect(Object.fromEntries(MENU_PLACES.map(({ goes, label }) => [goes, label]))).toEqual(Object.fromEntries(Object.entries(listed).filter(([view]) => view !== 'you')));
  expect(new Set(MENU_PLACES.map(({ goes }) => goes)).size).toBe(MENU_PLACES.length);
});

test('in a hand a page has a board only when it is about one thing', () => {
  const one = [['encyclopedia', 'tactics/fork'], ['lessons', 'step:loose-pieces'], ['lessons', 'l_1'], ['you', 'looks']] as const;
  const many = [['encyclopedia', null], ['encyclopedia', 'tactics'], ['encyclopedia', '?king and/or rook'], ['lessons', null], ['lessons', 'any'], ['you', 'mind'], ['progress', 'hanging'], ['puzzles', 'found'], ['games', null]] as const;
  expect(one.map(([view, at]) => showsOne(view, at))).toEqual(one.map(() => true));
  expect(many.map(([view, at]) => showsOne(view, at))).toEqual(many.map(() => false));
});

test('somebody without a name yet is called You', () => {
  expect(facts({ name: '' }).at(-1)).toEqual(['You', null]);
});

test('a place has a fact only when there is one', () => {
  expect(facts({})).toEqual([['Play', null], ['Games', null], ['Puzzles', null], ['Lessons', null], ['AI games', null], ['Encyclopedia', null], ['Progress', null], ['You', null]]);
  expect(facts({ games: 0, due: 0 }).every(([, fact]) => fact === null)).toBe(true);
  expect(facts({ name: 'Alex', games: 1412, due: 4, live: true })).toEqual([
    ['Play', null], ['Games', '1,412'], ['Puzzles', '4 to repeat'], ['Lessons', null], ['AI games', '1 live'], ['Encyclopedia', null], ['Progress', null], ['Alex', null],
  ]);
});

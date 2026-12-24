import { doing, draw } from '../../../../dev/fake-page';

import { firstOf, useDrawn } from './drawn';
import type { Entry } from './messages';

const talk = (size: number) => Array.from({ length: size }, (_, index) => ({ kind: 'item', item: { kind: 'user', id: `q${index}` } }) as unknown as Entry);

test('a short talk is drawn whole, and of a long one the end, with what is needed of it', () => {
  expect(firstOf(talk(40), [])).toBe(0);
  expect(firstOf(talk(300), [])).toBe(276);
  // The reader left it in the middle, or the board is there.
  expect(firstOf(talk(300), ['q100', 'q290'])).toBe(94);
  expect(firstOf(talk(300), ['gone'])).toBe(276);
  expect(firstOf(talk(300), ['q2'])).toBe(0);
});

afterEach(() => jest.useRealTimers());

test('what was said before comes over it by and by, and nothing that is there goes away', () => {
  jest.useFakeTimers();
  const seen: number[] = [];
  function Talk({ entries }: { readonly entries: readonly Entry[] }) {
    seen.push(useDrawn(entries, () => []));
    return null;
  }
  const page = draw(<Talk entries={talk(100)} />);
  expect(seen.at(-1)).toBe(76);
  for (let i = 0; i < 6; i += 1) doing(() => jest.runAllTimers());
  expect(seen.at(-1)).toBe(0);
  expect(seen).toEqual(seen.toSorted((a, b) => b - a));
  page.again(<Talk entries={talk(102)} />);
  expect(seen.at(-1)).toBe(0);
  page.end();
});

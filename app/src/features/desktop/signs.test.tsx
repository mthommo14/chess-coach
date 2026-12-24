/** Loading signs by one rule: nothing for 200 ms, then slowly the shape of it, and an answer never waits for that. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { draw, type Drawn } from '../../../dev/fake-page';

import { act } from 'react';

import { useResource } from './resource';
import { Skeleton } from './ui';

function Page({ name, load }: { readonly name: string; readonly load: () => Promise<string> }) {
  const { data, error } = useResource(name, load);
  return data !== null || error !== null ? <p>{data ?? error}</p> : <Skeleton label="Loading" />;
}

const after = (ms: number, what: () => string) => () => new Promise<string>((done, fail) => setTimeout(() => {
  try {
    done(what());
  } catch (error) {
    fail(error as Error);
  }
}, ms));
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

let page: Drawn;
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  page.end();
  jest.useRealTimers();
});

test.each([20, 180, 230, 400, 900])('an answer that takes %i ms stands the moment it is there, however long its sign has been up', async (ms) => {
  page = draw(<Page name={`after ${ms}`} load={after(ms, () => 'here')} />);
  await wait(ms - 1);
  expect(page.box.querySelector('.skeleton')).not.toBeNull();
  await wait(1);
  expect(page.box.textContent).toBe('here');
});

test('a failure as well', async () => {
  page = draw(<Page name="failed" load={after(230, () => { throw new Error('no'); })} />);
  await wait(229);
  expect(page.box.querySelector('.skeleton')).not.toBeNull();
  await wait(1);
  expect(page.box.textContent).toBe('Something went wrong while loading this.');
});

test('the shape is not seen at first and comes in slowly, and with less motion it is there at once but later', () => {
  const css = readFileSync(join(__dirname, 'styles/parts.css'), 'utf8');
  expect(css).toMatch(/\n\.skeleton \{[^}]*animation: late 500ms 200ms ease-in backwards;/);
  // Less motion makes every animation 1 ms long. The delay before it stays.
  expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.skeleton \{\s*animation-delay: 500ms;/);
});

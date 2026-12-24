/** Loading signs by one rule: nothing for 200 ms, then at least 400 ms. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { draw, type Drawn } from '../../../dev/fake-page';

import { act } from 'react';

import { useResource } from './resource';
import { QUIET_MS, SEEN_MS } from './signs';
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

test('an answer that is quick stands at once, before a sign could be seen', async () => {
  page = draw(<Page name="quick" load={after(QUIET_MS - 20, () => 'here')} />);
  await wait(QUIET_MS - 20);
  expect(page.box.textContent).toBe('here');
});

test('a sign that has just come up stands long enough to be read', async () => {
  page = draw(<Page name="slow" load={after(QUIET_MS + 30, () => 'here')} />);
  await wait(QUIET_MS + 30);
  expect(page.box.querySelector('.skeleton')).not.toBeNull();
  await wait(SEEN_MS - 31);
  expect(page.box.querySelector('.skeleton')).not.toBeNull();
  await wait(1);
  expect(page.box.textContent).toBe('here');
});

test('one that has stood for long goes with the answer, also when that is a failure', async () => {
  page = draw(<Page name="slower" load={after(QUIET_MS + SEEN_MS + 50, () => { throw new Error('no'); })} />);
  await wait(QUIET_MS + SEEN_MS + 49);
  expect(page.box.querySelector('.skeleton')).not.toBeNull();
  await wait(1);
  expect(page.box.textContent).toBe('Something went wrong while loading this.');
});

test('the sheet of styles waits as long as this says, also with less motion', () => {
  const css = readFileSync(join(__dirname, 'styles/parts.css'), 'utf8');
  // Less motion makes every animation 1 ms long. The delay before it stays.
  expect(css).toContain(`animation: late 1ms ${QUIET_MS}ms steps(1) backwards;`);
});

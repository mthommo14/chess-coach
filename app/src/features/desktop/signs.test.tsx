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

const ms = (time: string) => parseFloat(time) * (time.endsWith('ms') ? 1 : 1000);

/** How the shape comes in, by the style that it has on a page with its sheets: what it waits before, and what it takes then. */
function comesIn(motion: 'usual' | 'less') {
  const styles = ['base.css', 'parts.css'].map((name) => {
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = readFileSync(join(__dirname, 'styles', name), 'utf8');
    return style;
  });
  const rules = styles.flatMap(({ sheet }) => [...sheet!.cssRules]);
  // jsdom knows of no wish for less motion, and takes only what is said for a screen.
  const wishes = rules.flatMap((rule) => ('media' in rule ? [rule.media as MediaList] : [])).filter(({ mediaText }) => mediaText.includes('prefers-reduced-motion'));
  if (motion === 'less') for (const wish of wishes) wish.appendMedium('screen');
  page = draw(<div className="cc"><Skeleton label="Loading" /></div>);
  const { animation, animationDelay, animationDuration } = getComputedStyle(page.box.querySelector('.skeleton')!);
  const [takes, waits] = animation.match(/[\d.]+m?s/g)!;
  const steps = rules.find((rule) => 'name' in rule && rule.name === animation.split(' ')[0]) as CSSKeyframesRule;
  for (const style of styles) style.remove();
  // Until then it is as in the first step, which is not to be seen.
  expect([animation.split(' ').at(-1), (steps.cssRules[0] as CSSKeyframeRule).style.opacity]).toEqual(['backwards', '0']);
  return { waits: ms(animationDelay || waits!), takes: ms(animationDuration || takes!) };
}

test('the shape is not seen at first and comes in slowly, and with less motion it is there at once but later', () => {
  expect(comesIn('usual')).toEqual({ waits: 200, takes: 500 });
  page.end();
  expect(comesIn('less')).toEqual({ waits: 500, takes: 1 });
});

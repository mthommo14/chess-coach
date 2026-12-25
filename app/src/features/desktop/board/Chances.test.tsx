/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import type { Color } from '@/api/types';

import { appearance, setAppearance } from '../appearance';
import { Chances, chancesInWords, Shares } from './Chances';

let page: Drawn;
afterEach(() => {
  page?.end();
  setAppearance({ engine: true });
});

const all = (what: string) => [...page.box.querySelectorAll<HTMLElement>(what)];
/** The numbers from the far end to the near one, and how much of the bar is of the side at its foot. */
const seen = () => [...all('.shares > b').map((one) => `${one.dataset.side} ${one.textContent}`), all('.shares > i')[0]!.style.getPropertyValue('--share')];
const shares = (cp: number | null, near: Color = 'white', looking = false) => <Shares cp={cp} looking={looking} near={near} />;

test('each side has its number at its own end, and the side the player sits at is at the foot', () => {
  page = draw(shares(0));
  expect(seen()).toEqual(['black 50%', 'white 50%', '50%']);
  page.again(shares(-221));
  expect(seen().slice(0, 2)).toEqual(['black 69%', 'white 31%']);
  page.again(shares(-221, 'black'));
  expect(seen().slice(0, 2)).toEqual(['white 31%', 'black 69%']);
  expect(parseFloat(seen()[2]!)).toBeCloseTo(69.3, 1);
});

test('only a mate is 100 and 0, and both numbers stand on the colour of the side that gives it', () => {
  page = draw(shares(5000));
  expect(seen()).toEqual(['black 1%', 'white 99%', '99%']);
  expect(all('.shares')[0]!.dataset.all).toBeUndefined();
  page.again(shares(-9998));
  expect(seen()).toEqual(['black 100', 'white 0', '0%']);
  expect(all('.shares')[0]!.dataset.all).toBe('black');
});

test('while Stockfish looks at a new position there is no number of the old one, and the bar does not move', () => {
  page = draw(shares(300));
  const [, , before] = seen();
  page.again(shares(null, 'white', true));
  expect(seen()).toEqual(['black ', 'white ', before]);
  expect(all('.shares.unknown .dots')).toHaveLength(1);
  // Nobody looks, as on a board that waits for its game.
  page.again(shares(null));
  expect(all('.dots')).toHaveLength(0);
});

test('the words say the chances of both, who is better, and how soon it is mate, where 100 and 0 have no percent sign as on the bar', () => {
  expect([0, 133, 5000, 10_000, -9998].map(chancesInWords)).toEqual(['White 50%, Black 50%. Level.', 'White 62%, Black 38%. White is a little better.', 'White 99%, Black 1%. White is winning.', 'White 100, Black 0. Checkmate.', 'White 0, Black 100. Black mates in 2.']);
});

test('one switch takes the bar away and brings it back, stays where it is, and is kept', () => {
  page = draw(<Chances near="white" across={false} small={false} />);
  const engine = () => all('[role=switch]')[0]!;
  expect([engine().getAttribute('aria-label'), engine().getAttribute('aria-checked'), all('.chance').length]).toEqual(['Engine', 'true', 1]);
  doing(() => engine().click());
  expect([engine().getAttribute('aria-checked'), all('.chance').length, appearance().engine]).toEqual(['false', 0, false]);
  doing(() => engine().click());
  expect([engine().getAttribute('aria-checked'), all('.chance').length, appearance().engine]).toEqual(['true', 1, true]);
});

test('the bar can be come to by keyboard, and says what its numbers mean', () => {
  page = draw(<Chances near="white" across={false} small={false} />);
  const bar = all('.chance')[0]!;
  expect([bar.tabIndex, bar.getAttribute('role')]).toEqual([0, 'img']);
  expect(bar.getAttribute('aria-label')).toMatch(/^White 50%, Black 50%\. Level\.\nThat is how often each side wins .* Lichess, with half of the draws counted for each\.$/);
  expect(bar.dataset.tip).toBe(bar.getAttribute('aria-label'));
});

test('a press with the mouse leaves the keyboard where it was, so that the next Enter goes on', () => {
  page = draw(<Chances near="white" across={false} small={false} />);
  const down = (what: string) => doing(() => all(what)[0]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })));
  // What is prevented is that the focus goes there.
  expect(['.chance', '[role=switch]'].map(down)).toEqual([false, false]);
});

test('the numbers of the ranks stand between the bar and the frame around a board that the coach shows something on', () => {
  const css = readFileSync(join(__dirname, '../styles/stage.css'), 'utf8');
  const of = (selector: string, what: RegExp) => Number(what.exec(css.slice(css.indexOf(`\n${selector} {`)))![1]);
  const [frame, away, wide, bar] = [of('.board-wrap.coach::before', /inset: -(\d+)px/), of("[data-bar='side'] > .ranks", /right: calc\(100% \+ (\d+)px\)/), of("[data-bar='side'] > .ranks", /width: (\d+)px/), of('.chances', /right: calc\(100% \+ (\d+)px\)/)];
  expect(away).toBeGreaterThanOrEqual(frame);
  expect(bar).toBe(away + wide);
});

test('the smallest board has the bar and no switch', () => {
  page = draw(<Chances near="white" across small />);
  expect([all('.chance').length, all('[role=switch]').length]).toEqual([1, 0]);
});

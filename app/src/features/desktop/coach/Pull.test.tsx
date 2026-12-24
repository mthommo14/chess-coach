import { useState } from 'react';

import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';
import { frame, hand, newHand, pull } from '../../../../dev/fake-hand';

import { planOf, UNMOVED, type Frame, type Thing } from '../geometry';
import { thing, useTable } from '../shell/table/things';
import { Pull } from './Pull';

const PHONE: Frame = { width: 390, height: 844 };
const [low, high] = [false, true].map((up) => planOf(PHONE, { up }).things) as [ReturnType<typeof planOf>['things'], ReturnType<typeof planOf>['things']];
let page: Drawn;

/** A phone with its board and its sheet, as the page lays it (shell/Workspace.tsx). */
function Phone() {
  const [up, setUp] = useState(false);
  const lying = { up };
  useTable(planOf(PHONE, lying), lying, UNMOVED);
  return (
    <>
      <main ref={thing('board')} />
      <section ref={thing('talk')}>
        <Pull up={up} label="More of the talk" onUp={setUp}>
          <h1>Talk</h1>
        </Pull>
      </section>
    </>
  );
}

beforeEach(() => {
  newHand();
  page = draw(<Phone />);
});
afterEach(() => {
  page.end();
  jest.useRealTimers();
});

const handle = () => page.box.querySelector<HTMLElement>('.pull')!;
const isUp = () => handle().getAttribute('aria-expanded') === 'true';
const numbers = (what: string) => /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(page.box.querySelector<HTMLElement>(what)!.style.transform)!.slice(1).map(Number) as [number, number, number];
const top = () => numbers('section')[1];
/** How wide the board is seen. */
const wide = () => numbers('main')[2] * (isUp() ? high : low).board!.w;
const from: readonly [number, number] = [200, low.talk!.y + 10];
const at = (up: number): readonly [number, number] => [200, from[1] - up];

test('a press on the handle takes the sheet up and down', () => {
  doing(() => handle().click());
  expect([isUp(), top(), wide()]).toEqual([true, high.talk!.y, high.board!.w]);
  doing(() => handle().click());
  expect([isUp(), top(), wide()]).toEqual([false, low.talk!.y, low.board!.w]);
});

test('it follows the finger, the board becomes smaller by the same measure, and the page says that a hand has it', () => {
  const way = low.talk!.y - high.talk!.y;
  pull(handle(), from, at(way / 2));
  expect(top()).toBeCloseTo(low.talk!.y - way / 2);
  expect(wide()).toBeCloseTo((low.board!.w + high.board!.w) / 2);
  expect(document.documentElement.dataset.pulls).toBe('sheet');
  hand('pointerup', ...at(way / 2), 200);
  expect([isUp(), top(), wide()]).toEqual([true, high.talk!.y, high.board!.w]);
  expect(document.documentElement.dataset.pulls).toBeUndefined();
});

test('a finger that hardly pulls leaves it where it was, unless it is quick', () => {
  pull(handle(), from, at(25));
  hand('pointerup', ...at(25), 200);
  expect([isUp(), top()]).toEqual([false, low.talk!.y]);
  hand('pointerdown', ...from, 10, {}, handle());
  hand('pointermove', ...at(12));
  hand('pointermove', ...at(25));
  hand('pointerup', ...at(25));
  expect([isUp(), top()]).toEqual([true, high.talk!.y]);
});

test('past its two places it goes a quarter of the way, and back', () => {
  pull(handle(), from, at(-40));
  expect(top()).toBeCloseTo(low.talk!.y + 10);
  // The board stays under the hanging ones, and is hardly larger.
  expect(wide() / low.board!.w).toBeLessThan(1.05);
  hand('pointerup', ...at(-40), 200);
  expect([isUp(), top()]).toEqual([false, low.talk!.y]);
});

test('Escape and the browser put everything back, and the page says nothing more of a hand', () => {
  for (const end of [() => press('Escape'), () => hand('pointercancel', ...at(150))]) {
    pull(handle(), from, at(150));
    expect(document.documentElement.dataset.pulls).toBe('sheet');
    end();
    frame();
    expect([isUp(), top(), wide()]).toEqual([false, low.talk!.y, low.board!.w]);
    expect(document.documentElement.dataset.pulls).toBeUndefined();
    hand('pointerup', ...at(150));
  }
});

test('its shapes are those of the plan', () => {
  // What the numbers of these tests stand on: up there the board is small and the talk high.
  for (const name of ['board', 'talk'] satisfies Thing[]) expect(high[name]!.y).toBeLessThanOrEqual(low[name]!.y);
  expect(high.board!.w).toBeLessThan(low.board!.w);
});

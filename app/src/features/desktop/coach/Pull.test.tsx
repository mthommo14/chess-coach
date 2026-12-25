import { useState } from 'react';

import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';
import { frame, hand, newHand, pull } from '../../../../dev/fake-hand';

import { planOf, UNMOVED, type Frame, type Thing } from '../geometry';
import { thing, useTable } from '../shell/table/things';
import { Pull } from './Pull';
import { sheetInHand, usePulledWords } from './pulled';

const PHONE: Frame = { width: 390, height: 844 };
const [low, high] = [false, true].map((up) => planOf(PHONE, { up }).things) as [ReturnType<typeof planOf>['things'], ReturnType<typeof planOf>['things']];
let page: Drawn;

/** A phone with its board and its sheet, as the page lays it (shell/Workspace.tsx). */
function Phone() {
  const [up, setUp] = useState(false);
  const lying = { up };
  const words = usePulledWords(up, setUp);
  useTable(planOf(PHONE, lying), lying, UNMOVED);
  return (
    <>
      <main ref={thing('board')} />
      <section ref={sheetInHand} data-hold="phone" data-up={up || undefined} {...words}>
        <Pull up={up} label="More of the talk" onUp={setUp}>
          <h1>Talk</h1>
        </Pull>
        <div className="scroll" style={{ overflowY: 'auto' }}>
          <p>11...Qxe7 takes your rook.</p>
        </div>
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

describe('by the words in it', () => {
  const words = () => page.box.querySelector<HTMLElement>('p')!;
  /** So much of the talk is over the words in sight, and so much under them. */
  const talk = (over: number, under: number) => {
    const box = page.box.querySelector<HTMLElement>('.scroll')!;
    for (const [name, value] of Object.entries({ clientHeight: 100, scrollHeight: over + 100 + under, scrollTop: over })) Object.defineProperty(box, name, { configurable: true, value });
  };
  /** What the browser asks before it scrolls: false when the page keeps the finger. */
  const touch = (type: string, x: number, y: number) => {
    const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: [{ clientX: x, clientY: y }] });
    return doing(() => words().dispatchEvent(event));
  };

  test('a pull up raises it where there is nothing more to read under them, and one down lowers it where nothing is over them', () => {
    talk(300, 0);
    pull(words(), from, at(150));
    expect(document.documentElement.dataset.pulls).toBe('sheet');
    hand('pointerup', ...at(150), 200);
    expect([isUp(), top()]).toEqual([true, high.talk!.y]);
    talk(0, 300);
    pull(words(), from, at(-150));
    hand('pointerup', ...at(-150), 200);
    expect([isUp(), top()]).toEqual([false, low.talk!.y]);
  });

  test('a talk that can be scrolled is scrolled first, and so is one that is pulled to a side', () => {
    talk(0, 300);
    pull(words(), from, at(150));
    expect(top()).toBe(low.talk!.y);
    hand('pointerup', ...at(150), 200);
    talk(0, 0);
    pull(words(), from, [from[0] + 120, from[1] - 40]);
    expect(top()).toBe(low.talk!.y);
    hand('pointerup', from[0] + 120, from[1] - 40, 200);
    expect(isUp()).toBe(false);
  });

  test('it does not jump to the finger, and can be turned round', () => {
    talk(0, 0);
    hand('pointerdown', ...from, 10, {}, words());
    hand('pointermove', ...at(10));
    frame();
    expect(top()).toBeCloseTo(low.talk!.y);
    hand('pointermove', ...at(110));
    frame();
    expect(top()).toBeCloseTo(low.talk!.y - 100);
    hand('pointermove', ...at(12));
    hand('pointerup', ...at(12), 200);
    expect([isUp(), top()]).toEqual([false, low.talk!.y]);
  });

  test('the browser scrolls nothing meanwhile, and keeps a finger that it has', () => {
    talk(0, 0);
    touch('touchstart', ...from);
    expect(touch('touchmove', ...at(3))).toBe(false);
    talk(0, 300);
    touch('touchstart', ...from);
    expect(touch('touchmove', ...at(20))).toBe(true);
    talk(300, 0);
    expect(touch('touchmove', ...at(60))).toBe(true);
  });

  test('a mouse marks words there', () => {
    talk(0, 0);
    const down = new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: from[0], clientY: from[1] });
    Object.defineProperty(down, 'pointerType', { value: 'mouse' });
    doing(() => words().dispatchEvent(down));
    hand('pointermove', ...at(150));
    frame();
    expect(top()).toBe(low.talk!.y);
  });
});

test('its shapes are those of the plan', () => {
  // What the numbers of these tests stand on: up there the board is small and the talk high.
  for (const name of ['board', 'talk'] satisfies Thing[]) expect(high[name]!.y).toBeLessThanOrEqual(low[name]!.y);
  expect(high.board!.w).toBeLessThan(low.board!.w);
});
